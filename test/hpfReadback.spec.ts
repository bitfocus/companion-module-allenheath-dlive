import type { CompanionActionContext, CompanionActionEvent } from '@companion-module/base'

import { UpdateActions } from '../src/actions.js'
import { FeedbackHandler } from '../src/FeedbackHandler.js'
import { UpdateFeedbacks } from '../src/feedbacks.js'
import { UpdatePresets } from '../src/presets.js'
import { MockModuleInstance } from './utils/MockModuleInstance.js'

jest.mock('@companion-module/base', () => ({
	...jest.requireActual('@companion-module/base'),
	runEntrypoint: jest.fn(),
	InstanceBase: class {},
}))

it('refreshes HPF feedback after an explicit Set without an unsolicited MIDI echo', async () => {
	jest.useFakeTimers()
	try {
		const instance = new MockModuleInstance({})
		instance.config = { host: '127.0.0.1', midiChannel: 2, midiPort: 51325, target: 'mixrack', useCustomPort: false }
		instance.feedbackHandler = new FeedbackHandler(instance)
		UpdateActions(instance)
		const sent = jest.spyOn(instance, 'sendMidiToDlive')
		const path = { parameter: 'nrpn:49', midiChannel: 2, note: 0 }
		instance.protocolState.subscribe('feedback', path)
		instance.feedbackHandler.processMidiData(Buffer.from([0xb2, 0x63, 0, 0x62, 0x31, 0x06, 0]))
		expect(instance.protocolState.get(path)).toBe(0)
		sent.mockClear()
		const action = instance.actionDefinitions.setHpfOnOff
		await action?.callback?.(
			{
				id: '1',
				actionId: 'setHpfOnOff',
				controlId: '1',
				surfaceId: undefined,
				options: { input: 0, hpf: true },
			} as CompanionActionEvent,
			{} as CompanionActionContext,
		)
		jest.advanceTimersByTime(750)
		expect(sent.mock.calls.some(([bytes]) => bytes[0] === 0xf0 && bytes[11] === 0x31)).toBe(true)
	} finally {
		jest.useRealTimers()
	}
})

describe('HPF toggle and confirmation', () => {
	function setup(target: ConnectionTarget = 'mixrack') {
		const instance = new MockModuleInstance({})
		Object.defineProperty(instance, 'label', { value: 'FOH' })
		instance.config = { host: '127.0.0.1', midiChannel: 2, midiPort: 51325, target, useCustomPort: false }
		instance.feedbackHandler = new FeedbackHandler(instance)
		UpdateActions(instance)
		UpdateFeedbacks(instance)
		UpdatePresets(instance)
		const send = jest.spyOn(instance, 'sendMidiToDlive')
		const receive = (input: number, value: number): void => {
			instance.feedbackHandler.processMidiData(Buffer.from([0xb2, 0x63, input, 0x62, 0x31, 6, value]))
		}
		const press = async (input = 0): Promise<void> => {
			await instance.actionDefinitions.toggleHpf?.callback?.(
				{ id: 'a', controlId: 'button', surfaceId: undefined, actionId: 'toggleHpf', options: { input } },
				{} as CompanionActionContext,
			)
		}
		const writes = () => send.mock.calls.map(([bytes]) => bytes).filter((bytes) => bytes[0] === 0xb2)
		const value = (input = 0) => instance.protocolState.get({ parameter: 'nrpn:49', midiChannel: 2, note: input })
		return { instance, send, receive, press, writes, value }
	}

	beforeEach(() => jest.useFakeTimers())
	afterEach(() => jest.useRealTimers())

	it.each(['mixrack', 'surface'] as const)(
		'reads the selected input afresh and uses confirmed state on %s',
		async (target) => {
			const { send, receive, press, writes, value, instance } = setup(target)
			const input = 127
			let desk = 64
			receive(input, 0) // Cached state must never determine the next toggle.
			send.mockImplementation(async (bytes) => {
				if (bytes[0] === 0xf0) receive(bytes[12], desk)
				else desk = bytes[6]
				return true
			})
			const feedback = jest.spyOn(instance, 'checkFeedbacksById')
			instance.protocolState.subscribe('feedback', { parameter: 'nrpn:49', midiChannel: 2, note: input })
			// Also verify the toggle ignores a stale cached value after subscription.
			receive(input, 0)
			send.mockClear()
			await press(input)
			expect(writes()).toEqual([[0xb2, 0x63, input, 0x62, 0x31, 6, 0]])
			expect(value(input)).toBe(64)
			await jest.advanceTimersByTimeAsync(100)
			expect(value(input)).toBe(0)
			expect(feedback).toHaveBeenCalledWith('feedback')
			await jest.advanceTimersByTimeAsync(1000)
			expect(send.mock.calls.filter(([bytes]) => bytes[0] === 0xf0)).toHaveLength(2)
		},
	)

	it('orders rapid toggles across a delayed, unacknowledged Set', async () => {
		const { send, receive, press, writes, value } = setup()
		let desk = 0
		send.mockImplementation(async (bytes) => {
			if (bytes[0] === 0xf0) receive(bytes[12], desk)
			else
				setTimeout(() => {
					desk = bytes[6]
				}, 250)
			return true
		})
		const first = press()
		const second = press()
		await first
		expect(writes().map((bytes) => bytes[6])).toEqual([64])
		await jest.advanceTimersByTimeAsync(100)
		expect(value()).toBe(0)
		expect(writes().map((bytes) => bytes[6])).toEqual([64])
		await jest.advanceTimersByTimeAsync(400)
		await second
		expect(writes().map((bytes) => bytes[6])).toEqual([64, 0])
		expect(value()).toBe(64)
		await jest.advanceTimersByTimeAsync(500)
		expect(value()).toBe(0)
	})

	it('does not send a Set after timeout or connection reset, even with an old value', async () => {
		const { instance, send, receive, press, writes } = setup()
		receive(127, 64)
		const timedOut = press(127)
		receive(0, 0) // A reply for another input is unrelated.
		await jest.advanceTimersByTimeAsync(1000)
		await timedOut
		expect(writes()).toEqual([])
		const first = press(127)
		const second = press(127)
		instance.protocolState.reset()
		await Promise.all([first, second])
		await jest.advanceTimersByTimeAsync(1500)
		expect(send.mock.calls).toHaveLength(2)
		expect(writes()).toEqual([])
	})

	it('orders an explicit Set with a subsequent toggle on the same input', async () => {
		const { instance, send, receive, press, writes } = setup()
		let desk = 0
		send.mockImplementation(async (bytes) => {
			if (bytes[0] === 0xf0) receive(bytes[12], desk)
			else
				setTimeout(() => {
					desk = bytes[6]
				}, 250)
			return true
		})
		const set = instance.actionDefinitions.setHpfOnOff?.callback?.(
			{
				id: 'set',
				controlId: 'button',
				surfaceId: undefined,
				actionId: 'setHpfOnOff',
				options: { input: 0, hpf: true },
			},
			{} as CompanionActionContext,
		)
		const toggle = press()
		await set
		await jest.advanceTimersByTimeAsync(500)
		await toggle
		expect(writes().map((bytes) => bytes[6])).toEqual([64, 0])
		await jest.advanceTimersByTimeAsync(500)
	})

	it('retains the reported state and skips verification when the Set fails', async () => {
		const { send, receive, press, writes, value } = setup()
		send.mockImplementation(async (bytes) => {
			if (bytes[0] === 0xf0) {
				receive(0, 0)
				return true
			}
			return false
		})
		await press()
		await jest.advanceTimersByTimeAsync(1500)
		expect(writes()).toHaveLength(1)
		expect(send).toHaveBeenCalledTimes(2)
		expect(value()).toBe(0)
	})
})
