import type { CompanionActionContext } from '@companion-module/base'
import { InstanceStatus, TCPHelper } from '@companion-module/base'

import type { DLiveParameterPath } from '../src/FeedbackHandler.js'
import { MockModuleInstance } from './utils/MockModuleInstance.js'

jest.mock('@companion-module/base', () => {
	const { EventEmitter } = jest.requireActual<typeof import('node:events')>('node:events')

	return {
		...jest.requireActual('@companion-module/base'),
		runEntrypoint: jest.fn(),
		InstanceBase: class {
			label = 'FOH'
			updateStatus = jest.fn()
		},
		TCPHelper: jest.fn(() => {
			const socket = new EventEmitter()
			return Object.assign(socket, {
				destroy: jest.fn(() => socket.removeAllListeners()),
			})
		}),
	}
})

describe('connection configuration lifecycle', () => {
	const validConfig = { host: '127.0.0.1', midiChannel: 0, midiPort: 51325, target: 'mixrack', useCustomPort: true }
	const badConfig = { ...validConfig, midiPort: 0 }
	const mutePath: DLiveParameterPath = { channelType: 'input', channelNo: 0, parameter: 'mute' }
	let instance: MockModuleInstance

	beforeEach(() => {
		jest.clearAllMocks()
		instance = new MockModuleInstance({})
		delete instance.midiSocket
	})

	it('registers working feedback and actions after an invalid initial configuration is fixed', async () => {
		await instance.init(badConfig)

		expect(instance.updateStatus).toHaveBeenLastCalledWith(InstanceStatus.BadConfig)
		expect(TCPHelper).not.toHaveBeenCalled()

		await instance.configUpdated(validConfig)

		expect(TCPHelper).toHaveBeenCalledWith(validConfig.host, validConfig.midiPort)
		expect(instance.feedbackDefinitions).toMatchObject({
			channel_muted: expect.anything(),
			fader_level: expect.anything(),
			main_assignment: expect.anything(),
		})
		const action = instance.actionDefinitions.muteToggle
		if (!action?.callback || !instance.midiSocket) throw new Error('Expected a working connection and mute action')
		const options = Object.fromEntries(
			action.options.map((option) => [option.id, 'default' in option ? option.default : undefined]),
		)
		const requestMuteStatus = jest.spyOn(instance, 'requestMuteStatus')
		const pending = action.callback(
			{ actionId: 'muteToggle', controlId: 'button', id: 'action', surfaceId: undefined, options },
			{} as CompanionActionContext,
		)
		expect(requestMuteStatus).toHaveBeenCalledTimes(1)
		instance.midiSocket.emit('data', Buffer.from([0x90, 0, 0x3f]))
		await pending
		expect(instance.feedbackHandler.getValue(mutePath)).toBe(true)
	})

	it('closes the previous socket and clears its cached state when an updated configuration is rejected', async () => {
		await instance.init(validConfig)
		const oldSocket = instance.midiSocket
		if (!oldSocket) throw new Error('Expected an initial MIDI connection')
		instance.feedbackHandler.mapFeedback('button', mutePath)
		oldSocket.emit('data', Buffer.from([0x90, 0, 0x7f]))
		expect(instance.feedbackHandler.getValue(mutePath)).toBe(true)

		await instance.configUpdated(badConfig)

		expect(oldSocket.destroy).toHaveBeenCalledTimes(1)
		expect(instance.midiSocket).toBeUndefined()
		expect(instance.feedbackHandler.getValue(mutePath)).toBeNull()
		oldSocket.emit('status_change', InstanceStatus.Ok, undefined)
		expect(instance.updateStatus).toHaveBeenLastCalledWith(InstanceStatus.BadConfig)

		await instance.configUpdated({ ...validConfig, midiPort: 51330 })
		expect(TCPHelper).toHaveBeenLastCalledWith(validConfig.host, 51330)
		instance.midiSocket?.emit('data', Buffer.from([0x90, 0, 0x7f]))
		expect(instance.feedbackHandler.getValue(mutePath)).toBe(true)
	})
})
