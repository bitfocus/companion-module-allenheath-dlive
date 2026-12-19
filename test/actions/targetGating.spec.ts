import { CompanionActionContext, CompanionActionEvent } from '@companion-module/base'
import { noop } from 'lodash/fp'

import { UpdateActions } from '../../src/actions.js'
import { ModuleInstance } from '../../src/main.js'
import { SetMidiTransportAction } from '../../src/validators/index.js'
import { MockModuleInstance } from '../utils/MockModuleInstance.js'

jest.mock('@companion-module/base', () => {
	class MockInstanceBase {}

	return {
		...jest.requireActual('@companion-module/base'),
		runEntrypoint: noop,
		InstanceBase: MockInstanceBase,
	}
})

describe('connection target action gating', () => {
	const makeInstance = (target?: ConnectionTarget): MockModuleInstance => {
		const moduleInstance = new MockModuleInstance({})
		if (target) {
			moduleInstance.config = { host: '192.168.1.70', target, useCustomPort: false, midiPort: 51325, midiChannel: 0 }
		}
		UpdateActions(moduleInstance as unknown as ModuleInstance)
		return moduleInstance
	}

	const targetActions = [
		{ id: 'recallScene', name: 'Recall Scene', supported: 'mixrack', options: { scene: 499 } },
		{ id: 'recallCueList', name: 'Recall Cue List', supported: 'surface', options: { recallId: 1999 } },
		{
			id: 'goNextPrevious',
			name: 'Go Next/Previous',
			supported: 'surface',
			options: { controlNumber: 1, controlValue: 2 },
		},
		{
			id: 'actionMidiRecall',
			name: 'Action MIDI Recall',
			supported: 'surface',
			options: { controlNumber: 3, controlValue: 4 },
		},
	] as const

	it.each(targetActions)('keeps $name registered and sends MIDI only for the supported target', async (action) => {
		const instance = makeInstance(action.supported === 'mixrack' ? 'surface' : 'mixrack')
		const sendMidi = jest.spyOn(instance, 'sendMidiToDlive')
		const log = jest.spyOn(instance, 'log')
		const callback = instance.actionDefinitions[action.id]?.callback
		if (!callback) throw new Error(`Missing callback for ${action.id}`)
		const event: CompanionActionEvent = {
			id: 'saved',
			actionId: action.id,
			controlId: 'button',
			surfaceId: undefined,
			options: action.options,
		}
		const context = {} as CompanionActionContext

		await callback(event, context)
		expect(sendMidi).not.toHaveBeenCalled()
		expect(log).toHaveBeenCalledWith('warn', expect.stringContaining(action.name))

		if (!instance.config) throw new Error('Missing connection config')
		instance.config.target = action.supported
		await callback(event, context)
		expect(sendMidi).toHaveBeenCalled()
	})

	it.each(['mixrack', 'surface'] as const)('offers the MIDI transport action for %s', (target) => {
		expect(makeInstance(target).actionDefinitions.midiTransport).toBeDefined()
	})
})

describe('midiTransport action', () => {
	let moduleInstance: MockModuleInstance
	let sendMidiToDliveSpy: jest.SpyInstance

	beforeAll(() => {
		moduleInstance = new MockModuleInstance({})
		sendMidiToDliveSpy = jest.spyOn(moduleInstance, 'sendMidiToDlive')
		UpdateActions(moduleInstance as unknown as ModuleInstance)
	})

	beforeEach(() => {
		jest.clearAllMocks()
	})

	const baseAction = {
		options: {},
		actionId: '',
		controlId: '',
		id: '',
	}

	// Standard MMC command numbers
	const testCommands = [
		[0x01, 'stop'],
		[0x02, 'play'],
		[0x06, 'record strobe'],
	] as const

	it.each(testCommands)('sends an MMC message for command %s (%s)', (transport) => {
		const midiTransportAction: SetMidiTransportAction = {
			...baseAction,
			options: {
				transport,
			},
		}

		void moduleInstance.actionDefinitions.midiTransport?.callback?.(
			midiTransportAction as CompanionActionEvent,
			{} as CompanionActionContext,
		)

		expect(sendMidiToDliveSpy).toHaveBeenCalledTimes(1)
		// Standard MMC: F0 7F <deviceId=7F all-call> 06 <command> F7
		expect(sendMidiToDliveSpy).toHaveBeenCalledWith([0xf0, 0x7f, 0x7f, 0x06, transport, 0xf7])
	})
})
