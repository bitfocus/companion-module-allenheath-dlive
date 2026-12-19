import type { CompanionActionContext, CompanionActionEvent } from '@companion-module/base'

import { UpdateActions } from '../src/actions.js'
import { FeedbackHandler } from '../src/FeedbackHandler.js'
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
