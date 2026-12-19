import type {
	CompanionActionContext,
	CompanionActionEvent,
	CompanionButtonPresetDefinition,
	CompanionFeedbackBooleanEvent,
} from '@companion-module/base'
import { noop } from 'lodash/fp'

import { UpdateActions } from '../src/actions.js'
import {
	CHANNEL_TYPES,
	DCA_COUNT,
	FX_RETURN_COUNT,
	INPUT_CHANNEL_COUNT,
	MAIN_COUNT,
	MONO_AUX_COUNT,
	MONO_FX_SEND_COUNT,
	MONO_GROUP_COUNT,
	MONO_MATRIX_COUNT,
	STEREO_AUX_COUNT,
	STEREO_FX_SEND_COUNT,
	STEREO_GROUP_COUNT,
	STEREO_MATRIX_COUNT,
	STEREO_UFX_RETURN_COUNT,
	STEREO_UFX_SEND_COUNT,
	UFX_KEY_CHOICES,
	UFX_SCALE_CHOICES,
} from '../src/constants.js'
import { FeedbackHandler } from '../src/FeedbackHandler.js'
import { UpdateFeedbacks } from '../src/feedbacks.js'
import { ModuleInstance } from '../src/main.js'
import { UpdatePresets } from '../src/presets.js'
import { camelCaseStringLiteral } from '../src/utils/index.js'
import { MockModuleInstance } from './utils/MockModuleInstance.js'

jest.mock('@companion-module/base', () => {
	class MockInstanceBase {
		label = 'dLive'
	}

	return {
		...jest.requireActual('@companion-module/base'),
		runEntrypoint: noop,
		InstanceBase: MockInstanceBase,
	}
})

describe('presets', () => {
	let moduleInstance: MockModuleInstance

	beforeAll(() => {
		moduleInstance = new MockModuleInstance({})
		UpdatePresets(moduleInstance as unknown as ModuleInstance)
	})

	const totalChannelCount =
		INPUT_CHANNEL_COUNT +
		MONO_GROUP_COUNT +
		STEREO_GROUP_COUNT +
		MONO_AUX_COUNT +
		STEREO_AUX_COUNT +
		MONO_MATRIX_COUNT +
		STEREO_MATRIX_COUNT +
		MONO_FX_SEND_COUNT +
		STEREO_FX_SEND_COUNT +
		FX_RETURN_COUNT +
		MAIN_COUNT +
		DCA_COUNT +
		STEREO_UFX_SEND_COUNT +
		STEREO_UFX_RETURN_COUNT

	it('creates a rotary knob preset for every channel of every channel type', () => {
		const rotaryPresetIds = Object.keys(moduleInstance.presetDefinitions).filter((id) => id.startsWith('rotary_knob_'))
		expect(rotaryPresetIds).toHaveLength(totalChannelCount)
	})

	it('creates a rotary knob preset for a specific channel (input 15)', () => {
		const preset = moduleInstance.presetDefinitions.rotary_knob_input_15 as CompanionButtonPresetDefinition
		expect(preset).toBeDefined()
		expect(preset.name).toBe('Input 15 Rotary Knob')

		// Actions and feedbacks target channel index 14 (0-based)
		expect(preset.steps[0].down[0].options).toMatchObject({ channelType: 'input', input: 14 })
		expect(preset.feedbacks[0].options).toMatchObject({ channelType: 'input', input: 14 })
		expect(preset.feedbacks[1].options).toMatchObject({ channelType: 'input', input: 14 })

		// Button text references the channel 15 variables (1-based)
		expect(preset.style.text).toContain('dlive_input_15_name')
		expect(preset.style.text).toContain('dlive_input_15_fader')
	})

	it('respects the per-type channel counts at the boundaries', () => {
		expect(moduleInstance.presetDefinitions[`rotary_knob_main_${MAIN_COUNT}`]).toBeDefined()
		expect(moduleInstance.presetDefinitions[`rotary_knob_main_${MAIN_COUNT + 1}`]).toBeUndefined()
		expect(moduleInstance.presetDefinitions[`rotary_knob_dca_${DCA_COUNT}`]).toBeDefined()
		expect(moduleInstance.presetDefinitions[`rotary_knob_dca_${DCA_COUNT + 1}`]).toBeUndefined()
	})

	it('creates rotary knob presets for the stereo UFX sends and returns', () => {
		const sendPreset = moduleInstance.presetDefinitions.rotary_knob_stereo_ufx_send_8 as CompanionButtonPresetDefinition
		expect(sendPreset).toBeDefined()
		expect(sendPreset.name).toBe('Stereo UFX Send 8 Rotary Knob')
		expect(sendPreset.steps[0].down[0].options).toMatchObject({ channelType: 'stereo_ufx_send', stereoUfxSend: 7 })
		expect(sendPreset.style.text).toContain('dlive_stereo_ufx_send_8_name')

		const returnPreset = moduleInstance.presetDefinitions
			.rotary_knob_stereo_ufx_return_1 as CompanionButtonPresetDefinition
		expect(returnPreset).toBeDefined()
		expect(returnPreset.steps[0].down[0].options).toMatchObject({
			channelType: 'stereo_ufx_return',
			stereoUfxReturn: 0,
		})
		expect(moduleInstance.presetDefinitions[`rotary_knob_stereo_ufx_send_${STEREO_UFX_SEND_COUNT + 1}`]).toBeUndefined()
		expect(
			moduleInstance.presetDefinitions[`rotary_knob_stereo_ufx_return_${STEREO_UFX_RETURN_COUNT + 1}`],
		).toBeUndefined()
	})

	it('creates one mute button preset per channel type', () => {
		const mutePresetIds = Object.keys(moduleInstance.presetDefinitions).filter((id) => id.startsWith('mute_button_'))
		expect(mutePresetIds).toHaveLength(14)
		for (const id of mutePresetIds) {
			const button = moduleInstance.presetDefinitions[id] as CompanionButtonPresetDefinition
			expect(button.feedbacks.map((feedback) => feedback.feedbackId)).toEqual(['channel_muted'])
		}
	})

	it.each(['FOH', 'dLive_2'])('uses %s as the connection label in rotary, mute and fader step preset text', (label) => {
		const instance = new MockModuleInstance({})
		Object.defineProperty(instance, 'label', { value: label })
		UpdatePresets(instance)
		const rotary = instance.presetDefinitions.rotary_knob_input_15 as CompanionButtonPresetDefinition
		const mute = instance.presetDefinitions.mute_button_input as CompanionButtonPresetDefinition
		expect(rotary.style.text).toContain(`$(${label}:dlive_input_15_name)`)
		expect(rotary.style.text).toContain(`$(${label}:dlive_input_15_fader)`)
		expect(mute.style.text).toContain(`$(${label}:dlive_input_1_name)`)
		const fader = instance.presetDefinitions.fader_increment_input as CompanionButtonPresetDefinition
		expect(fader.style.text).toContain(`$(${label}:dlive_input_1_name)`)
	})

	it('offers one scene recall preset defaulting to Scene 1', () => {
		const scenePresetIds = Object.keys(moduleInstance.presetDefinitions).filter((id) => id.startsWith('scene_recall_'))
		expect(scenePresetIds).toEqual(['scene_recall_1'])
		const scene1 = moduleInstance.presetDefinitions.scene_recall_1 as CompanionButtonPresetDefinition
		expect(scene1.steps[0].down[0]).toEqual({ actionId: 'recallScene', options: { scene: 0 } })
	})

	it('offers one cue recall preset defaulting to ID 0', () => {
		const cuePresetIds = Object.keys(moduleInstance.presetDefinitions).filter((id) => id.startsWith('cue_recall_'))
		expect(cuePresetIds).toEqual(['cue_recall_0'])
		const cue0 = moduleInstance.presetDefinitions.cue_recall_0 as CompanionButtonPresetDefinition
		expect(cue0.steps[0].down[0]).toEqual({ actionId: 'recallCueList', options: { recallId: 0 } })
	})

	it('creates scene control and MIDI transport presets', () => {
		expect(moduleInstance.presetDefinitions.scene_control_go).toBeDefined()
		expect(moduleInstance.presetDefinitions.scene_control_next).toBeDefined()
		expect(moduleInstance.presetDefinitions.scene_control_previous).toBeDefined()

		const transportIds = Object.keys(moduleInstance.presetDefinitions).filter((id) => id.startsWith('midi_transport_'))
		expect(transportIds).toHaveLength(8)
		const play = moduleInstance.presetDefinitions.midi_transport_2 as CompanionButtonPresetDefinition
		expect(play.steps[0].down[0].options).toMatchObject({ transport: 2 })
	})

	describe.each(['mixrack', 'surface'] as const)('additional control presets (%s)', (target) => {
		const makeInstance = (): MockModuleInstance => {
			const instance = new MockModuleInstance({})
			instance.config = { host: '127.0.0.1', target, useCustomPort: false, midiPort: 51325, midiChannel: 0 }
			instance.feedbackHandler = new FeedbackHandler(instance)
			UpdateActions(instance)
			UpdateFeedbacks(instance)
			UpdatePresets(instance)
			return instance
		}
		const press = async (instance: MockModuleInstance, id: string): Promise<void> => {
			const preset = instance.presetDefinitions[id] as CompanionButtonPresetDefinition
			expect(preset).toBeDefined()
			const action = preset.steps[0].down[0]
			const callback = instance.actionDefinitions[action.actionId]?.callback
			expect(callback).toBeDefined()
			await callback?.(
				{ ...action, id: 'action', controlId: 'button' } as CompanionActionEvent,
				{} as CompanionActionContext,
			)
		}

		it('provides both fader step directions for every fader-capable channel type', async () => {
			const instance = makeInstance()
			const send = jest.spyOn(instance, 'sendMidiToDlive')
			const types = CHANNEL_TYPES.filter((type) => type !== 'mute_group')
			expect(Object.keys(instance.presetDefinitions).filter((id) => id.startsWith('fader_'))).toHaveLength(
				types.length * 2,
			)
			for (const type of types) {
				const path = { channelType: type, channelNo: 0, parameter: 'fader' as const }
				instance.feedbackHandler.ensureSubscription(path)
				for (const direction of ['increment', 'decrement'] as const) {
					instance.feedbackHandler.updateValue(path, 100)
					const id = `fader_${direction}_${type}`
					const preset = instance.presetDefinitions[id] as CompanionButtonPresetDefinition
					const action = preset.steps[0].down[0]
					expect(action.options).toMatchObject({ channelType: type, [camelCaseStringLiteral(type)]: 0, [direction]: 1 })
					expect(preset.feedbacks[0].options).toMatchObject({ channelType: type, [camelCaseStringLiteral(type)]: 0 })
					send.mockClear()
					await press(instance, id)
					expect(send).toHaveBeenCalledTimes(1)
					expect(send.mock.calls[0][0][6]).toBe(direction === 'increment' ? 102 : 98)
				}
			}
			instance.feedbackHandler.clear()
		})

		it('executes assignment, preamp, UFX, MIDI and recall presets with valid action options', async () => {
			const instance = makeInstance()
			const send = jest.spyOn(instance, 'sendMidiToDlive')
			const assignments = [
				'main',
				'dca',
				'mute_group',
				'mono_group',
				'stereo_group',
				'mono_aux',
				'stereo_aux',
				'mono_matrix',
				'stereo_matrix',
			]
			expect(Object.keys(instance.presetDefinitions).filter((id) => id.startsWith('assign_'))).toHaveLength(
				assignments.length * 2,
			)
			for (const name of assignments) {
				const on = `assign_${name}_on`
				const off = `assign_${name}_off`
				for (const id of [on, off]) {
					send.mockClear()
					await press(instance, id)
					expect(send).toHaveBeenCalledTimes(1)
				}
			}
			for (const id of [
				'socket_48v_on',
				'socket_48v_off',
				'ufx_unit_parameter',
				'custom_midi',
				...UFX_KEY_CHOICES.map(({ id }) => `ufx_key_${id}`),
				...UFX_SCALE_CHOICES.map(({ id }) => `ufx_scale_${id}`),
				target === 'surface' ? 'action_midi_recall' : 'scene_recall_1',
				...(target === 'surface' ? ['cue_recall_0'] : []),
			]) {
				send.mockClear()
				await press(instance, id)
				expect(send.mock.calls.length).toBeGreaterThan(0)
			}
			instance.feedbackHandler.clear()
		})

		it('uses the same input for the HPF action and received-only feedback', async () => {
			const instance = makeInstance()
			const preset = instance.presetDefinitions.hpf_toggle as CompanionButtonPresetDefinition
			expect(preset.steps[0].down[0]).toEqual({ actionId: 'toggleHpf', options: { input: 0 } })
			const { options, feedbackId } = preset.feedbacks[0]
			expect(options).toMatchObject({ channelType: 'input', input: 0, expected: true })
			const definition = instance.feedbackDefinitions[feedbackId]
			if (!definition || definition.type !== 'boolean') throw new Error('Missing HPF feedback')
			const event = { id: 'feedback', controlId: 'button', feedbackId, options } as CompanionFeedbackBooleanEvent
			const context = { parseVariablesInString: async (text: string) => text }
			expect(await definition.callback(event, context)).toBe(false)
			instance.feedbackHandler.processMidiData(Buffer.from([0xb0, 0x63, 0, 0x62, 0x31, 6, 64]))
			expect(await definition.callback(event, context)).toBe(true)
			instance.feedbackHandler.processMidiData(Buffer.from([0xb0, 0x63, 0, 0x62, 0x31, 6, 0]))
			expect(await definition.callback(event, context)).toBe(false)
		})
	})

	describe('connection target gating', () => {
		const makeInstanceWithTarget = (target: ConnectionTarget): MockModuleInstance => {
			const instance = new MockModuleInstance({})
			instance.config = { host: '192.168.1.70', target, useCustomPort: false, midiPort: 51325, midiChannel: 0 }
			UpdatePresets(instance as unknown as ModuleInstance)
			return instance
		}

		it('only offers scene presets for a MixRack target', () => {
			const instance = makeInstanceWithTarget('mixrack')
			expect(instance.presetDefinitions.scene_recall_1).toBeDefined()
			expect(instance.presetDefinitions.cue_recall_0).toBeUndefined()
			expect(instance.presetDefinitions.action_midi_recall).toBeUndefined()
			expect(instance.presetDefinitions.scene_control_go).toBeUndefined()
			expect(instance.presetDefinitions.midi_transport_2).toBeDefined()
		})

		it('only offers cue and scene control presets for a Surface target', () => {
			const instance = makeInstanceWithTarget('surface')
			expect(instance.presetDefinitions.scene_recall_1).toBeUndefined()
			expect(instance.presetDefinitions.cue_recall_0).toBeDefined()
			expect(instance.presetDefinitions.action_midi_recall).toBeDefined()
			expect(instance.presetDefinitions.scene_control_go).toBeDefined()
			expect(instance.presetDefinitions.midi_transport_2).toBeDefined()
		})
	})
})
