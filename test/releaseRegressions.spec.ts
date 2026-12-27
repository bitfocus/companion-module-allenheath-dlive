import type { CompanionActionContext, CompanionActionEvent, TCPHelper } from '@companion-module/base'

import { UpdateActions } from '../src/actions.js'
import { FeedbackHandler } from '../src/FeedbackHandler.js'
import { UpdateFeedbacks } from '../src/feedbacks.js'
import { ModuleInstance } from '../src/main.js'
import { MockModuleInstance } from './utils/MockModuleInstance.js'

jest.mock('@companion-module/base', () => ({
	...jest.requireActual('@companion-module/base'),
	runEntrypoint: jest.fn(),
	InstanceBase: class {},
}))

function setup() {
	const instance = new MockModuleInstance({})
	instance.config = { host: '127.0.0.1', midiChannel: 2, midiPort: 51325, target: 'mixrack', useCustomPort: false }
	instance.feedbackHandler = new FeedbackHandler(instance)
	UpdateActions(instance)
	UpdateFeedbacks(instance)
	const sent = jest.spyOn(instance, 'sendMidiToDlive')
	const run = async (actionId: string, id: string, options: Record<string, unknown> = {}) => {
		const def = instance.actionDefinitions[actionId]
		if (!def?.callback) throw new Error('Missing action: ' + actionId)
		const defaults = Object.fromEntries(def.options.map((f) => [f.id, 'default' in f ? f.default : undefined]))
		await def.callback(
			{
				actionId,
				id,
				controlId: id,
				surfaceId: undefined,
				options: { ...defaults, ...options },
			} as CompanionActionEvent,
			{} as CompanionActionContext,
		)
	}
	return { instance, sent, run }
}

it('applies two rotary steps when both arrive before the initial MIDI value', async () => {
	const { instance, sent, run } = setup()
	const a = run('faderLevelIncrement', 'step1')
	const b = run('faderLevelIncrement', 'step2')
	instance.feedbackHandler.processMidiData(Buffer.from([0xb2, 0x63, 0, 0x62, 0x17, 0x06, 100]))
	await Promise.all([a, b])
	const levels = sent.mock.calls
		.map(([v]) => v)
		.filter((v) => v[0] === 0xb2 && v[4] === 0x17)
		.map((v) => v[6])
	expect(levels).toEqual([102, 104])
})

it('applies two mute toggles when both arrive before the initial MIDI value', async () => {
	const { instance, sent, run } = setup()
	const a = run('muteToggle', 'press1')
	const b = run('muteToggle', 'press2')
	instance.feedbackHandler.processMidiData(Buffer.from([0x92, 0, 0x3f]))
	await Promise.all([a, b])
	const levels = sent.mock.calls
		.map(([v]) => v)
		.filter((v) => v[0] === 0x92)
		.map((v) => v[2])
	expect(levels).toEqual([0x7f, 0x3f])
})

it('keeps the last of two rapid main assignment changes without a MIDI echo', async () => {
	const { instance, run } = setup()
	const path = { channelType: 'input' as const, channelNo: 0, parameter: 'main_assignment' as const }
	instance.feedbackHandler.mapFeedback('feedback', path)
	await Promise.all([
		run('assignToMainMix', 'first', { assign: true }),
		run('assignToMainMix', 'second', { assign: false }),
	])
	expect(instance.feedbackHandler.getValue(path)).toBe(0x3f)
})

it('preserves a fresh console reply even if it repeats the value cached before the write', async () => {
	const { instance } = setup()
	const handler = instance.feedbackHandler
	const path = { channelType: 'input' as const, channelNo: 0, parameter: 'mute' as const }
	handler.mapFeedback('feedback', path)
	const unmuted = Buffer.from([0x92, 0, 0x3f])
	handler.processMidiData(unmuted)
	await handler.updateAfterSend(path, true, async () => {
		handler.processMidiData(unmuted)
		return true
	})
	expect(handler.getValue(path)).toBe(false)
})

it('keeps device state unknown when a Mute command cannot reach a socket', async () => {
	const { instance, sent, run } = setup()
	delete instance.midiSocket
	sent.mockImplementation(ModuleInstance.prototype.sendMidiToDlive)
	const path = { channelType: 'input' as const, channelNo: 0, parameter: 'mute' as const }
	instance.feedbackHandler.mapFeedback('feedback', path)
	await run('mute', 'mute1', { mute: true })
	expect(instance.feedbackHandler.getValue(path)).toBeNull()
})

it.each([false, new Error('write failed')])('does not report a failed MIDI write (%s)', async (failure) => {
	const { instance, sent, run } = setup()
	instance.midiSocket = {
		send: failure instanceof Error ? jest.fn().mockRejectedValue(failure) : jest.fn().mockResolvedValue(failure),
	} as unknown as TCPHelper
	sent.mockImplementation(ModuleInstance.prototype.sendMidiToDlive)
	const path = { channelType: 'input' as const, channelNo: 0, parameter: 'mute' as const }
	instance.feedbackHandler.mapFeedback('feedback', path)
	await run('mute', 'mute1', { mute: true })
	expect(instance.feedbackHandler.getValue(path)).toBeNull()
})

it('discards relative actions queued on a previous connection', async () => {
	const { instance, sent, run } = setup()
	const first = run('muteToggle', 'press1')
	const second = run('muteToggle', 'press2')
	instance.feedbackHandler.resetConnection()
	await Promise.all([first, second])
	expect(sent.mock.calls.some(([bytes]) => bytes[0] === 0x92)).toBe(false)
})

it('keeps saved scene and cue feedback definitions across connection target changes', () => {
	const { instance } = setup()
	expect(instance.feedbackDefinitions.protocol_scene).toBeDefined()
	if (!instance.config) throw new Error('Missing configuration')
	instance.config.target = 'surface'
	UpdateFeedbacks(instance)
	expect(instance.feedbackDefinitions.protocol_scene).toBeDefined()
	expect(instance.feedbackDefinitions.protocol_cue).toBeDefined()
})
