import type {
	CompanionButtonPresetDefinition,
	CompanionOptionValues,
	CompanionPresetDefinitions,
} from '@companion-module/base'

import {
	DCA_COUNT,
	FX_RETURN_COUNT,
	INPUT_CHANNEL_COUNT,
	MAIN_COUNT,
	MMC_COMMAND_CHOICES,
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
} from './constants.js'
import type { ModuleInstance } from './main.js'
import { prependPrefix } from './utils/index.js'

/**
 * Channel type configuration for preset generation
 */
interface ChannelTypeConfig {
	channelType: string
	optionKey: string
	displayName: string
	variablePrefix: string
	category: string
	/** Number of channels of this type on the console */
	channelCount: number
	/** Button background colour, following the dLive default channel colours */
	bgcolor: number
	/** Button text colour, chosen for legibility against bgcolor */
	color: number
}

/**
 * Default channel colours from the dLive Director template shows
 * (dLive colour codes: 1 Red = DCAs, 2 Green = Inputs, 3 Yellow = Mains,
 * 4 Blue = Groups, 5 Purple = Matrices, 6 Lt Blue = Auxes, 7 White = FX)
 */
const CHANNEL_COLOURS = {
	// Knocked back to 50% so the bright red mute feedback remains visible on DCAs
	red: 0x680000,
	green: 0x00c000,
	yellow: 0xffff00,
	blue: 0x0000d0,
	purple: 0xc000c0,
	lightBlue: 0x00c0c0,
	white: 0xffffff,
} as const

const BLACK_TEXT = 0x000000
const WHITE_TEXT = 0xffffff

/**
 * All channel types that support rotary knob presets
 */
const CHANNEL_TYPES: ChannelTypeConfig[] = [
	{
		channelType: 'input',
		optionKey: 'input',
		displayName: 'Input',
		variablePrefix: 'input',
		category: 'Inputs',
		channelCount: INPUT_CHANNEL_COUNT,
		bgcolor: CHANNEL_COLOURS.green,
		color: BLACK_TEXT,
	},
	{
		channelType: 'mono_group',
		optionKey: 'monoGroup',
		displayName: 'Mono Group',
		variablePrefix: 'mono_group',
		category: 'Groups',
		channelCount: MONO_GROUP_COUNT,
		bgcolor: CHANNEL_COLOURS.blue,
		color: WHITE_TEXT,
	},
	{
		channelType: 'stereo_group',
		optionKey: 'stereoGroup',
		displayName: 'Stereo Group',
		variablePrefix: 'stereo_group',
		category: 'Groups',
		channelCount: STEREO_GROUP_COUNT,
		bgcolor: CHANNEL_COLOURS.blue,
		color: WHITE_TEXT,
	},
	{
		channelType: 'mono_aux',
		optionKey: 'monoAux',
		displayName: 'Mono Aux',
		variablePrefix: 'mono_aux',
		category: 'Auxes',
		channelCount: MONO_AUX_COUNT,
		bgcolor: CHANNEL_COLOURS.lightBlue,
		color: BLACK_TEXT,
	},
	{
		channelType: 'stereo_aux',
		optionKey: 'stereoAux',
		displayName: 'Stereo Aux',
		variablePrefix: 'stereo_aux',
		category: 'Auxes',
		channelCount: STEREO_AUX_COUNT,
		bgcolor: CHANNEL_COLOURS.lightBlue,
		color: BLACK_TEXT,
	},
	{
		channelType: 'mono_matrix',
		optionKey: 'monoMatrix',
		displayName: 'Mono Matrix',
		variablePrefix: 'mono_matrix',
		category: 'Matrices',
		channelCount: MONO_MATRIX_COUNT,
		bgcolor: CHANNEL_COLOURS.purple,
		color: WHITE_TEXT,
	},
	{
		channelType: 'stereo_matrix',
		optionKey: 'stereoMatrix',
		displayName: 'Stereo Matrix',
		variablePrefix: 'stereo_matrix',
		category: 'Matrices',
		channelCount: STEREO_MATRIX_COUNT,
		bgcolor: CHANNEL_COLOURS.purple,
		color: WHITE_TEXT,
	},
	{
		channelType: 'mono_fx_send',
		optionKey: 'monoFxSend',
		displayName: 'Mono FX Send',
		variablePrefix: 'mono_fx_send',
		category: 'FX',
		channelCount: MONO_FX_SEND_COUNT,
		bgcolor: CHANNEL_COLOURS.white,
		color: BLACK_TEXT,
	},
	{
		channelType: 'stereo_fx_send',
		optionKey: 'stereoFxSend',
		displayName: 'Stereo FX Send',
		variablePrefix: 'stereo_fx_send',
		category: 'FX',
		channelCount: STEREO_FX_SEND_COUNT,
		bgcolor: CHANNEL_COLOURS.white,
		color: BLACK_TEXT,
	},
	{
		channelType: 'fx_return',
		optionKey: 'fxReturn',
		displayName: 'FX Return',
		variablePrefix: 'fx_return',
		category: 'FX',
		channelCount: FX_RETURN_COUNT,
		bgcolor: CHANNEL_COLOURS.white,
		color: BLACK_TEXT,
	},
	{
		channelType: 'main',
		optionKey: 'main',
		displayName: 'Main',
		variablePrefix: 'main',
		category: 'Mains',
		channelCount: MAIN_COUNT,
		bgcolor: CHANNEL_COLOURS.yellow,
		color: BLACK_TEXT,
	},
	{
		channelType: 'dca',
		optionKey: 'dca',
		displayName: 'DCA',
		variablePrefix: 'dca',
		category: 'DCAs',
		channelCount: DCA_COUNT,
		bgcolor: CHANNEL_COLOURS.red,
		color: WHITE_TEXT,
	},
	{
		channelType: 'stereo_ufx_send',
		optionKey: 'stereoUfxSend',
		displayName: 'Stereo UFX Send',
		variablePrefix: 'stereo_ufx_send',
		category: 'UFX',
		channelCount: STEREO_UFX_SEND_COUNT,
		bgcolor: CHANNEL_COLOURS.white,
		color: BLACK_TEXT,
	},
	{
		channelType: 'stereo_ufx_return',
		optionKey: 'stereoUfxReturn',
		displayName: 'Stereo UFX Return',
		variablePrefix: 'stereo_ufx_return',
		category: 'UFX',
		channelCount: STEREO_UFX_RETURN_COUNT,
		bgcolor: CHANNEL_COLOURS.white,
		color: BLACK_TEXT,
	},
]

/**
 * Creates a base options object with all channel type options set to 0
 */
function createBaseOptions(): Record<string, number> {
	return {
		input: 0,
		monoGroup: 0,
		stereoGroup: 0,
		monoAux: 0,
		stereoAux: 0,
		monoMatrix: 0,
		stereoMatrix: 0,
		monoFxSend: 0,
		stereoFxSend: 0,
		fxReturn: 0,
		main: 0,
		dca: 0,
		muteGroup: 0,
		stereoUfxSend: 0,
		stereoUfxReturn: 0,
	}
}

/**
 * Creates a rotary knob preset for a specific channel of a channel type
 * @param config Channel type configuration
 * @param channelIndex 0-based channel index (0 = channel 1 on the console)
 */
function createRotaryKnobPreset(
	config: ChannelTypeConfig,
	channelIndex: number,
	connectionLabel: string,
): CompanionButtonPresetDefinition {
	const channelNum = channelIndex + 1 // 1-based for display and variable names
	const channelOptions = {
		channelType: config.channelType,
		...createBaseOptions(),
		[config.optionKey]: channelIndex,
	}

	return {
		type: 'button',
		category: `Rotary Knob - ${config.category}`,
		name: `${config.displayName} ${channelNum} Rotary Knob`,
		style: {
			text: `$(${connectionLabel}:dlive_${config.variablePrefix}_${channelNum}_name)\\n$(${connectionLabel}:dlive_${config.variablePrefix}_${channelNum}_fader)`,
			size: 14,
			color: config.color,
			bgcolor: config.bgcolor,
		},
		previewStyle: {
			text: `${config.displayName} ${channelNum}\\nFader Level`,
			size: 14,
			color: config.color,
			bgcolor: config.bgcolor,
		},
		options: {
			rotaryActions: true,
		},
		steps: [
			{
				down: [
					{
						actionId: 'muteToggle',
						options: { ...channelOptions },
					},
				],
				up: [],
				rotate_left: [
					{
						actionId: 'faderLevelDecrement',
						options: {
							...channelOptions,
							decrement: 1,
						},
					},
				],
				rotate_right: [
					{
						actionId: 'faderLevelIncrement',
						options: {
							...channelOptions,
							increment: 1,
						},
					},
				],
			},
		],
		feedbacks: [
			{
				feedbackId: 'fader_level',
				options: {
					...channelOptions,
					condition: 'gte',
					level: 125,
				},
				style: {
					bgcolor: 0xff8000,
					color: 0x000000,
				},
			},
			{
				feedbackId: 'channel_muted',
				options: { ...channelOptions },
				style: {
					bgcolor: 0xff0000,
					color: 0xffffff,
				},
			},
		],
	}
}

/**
 * Creates a simple mute button preset for a specific channel type
 */
function createMuteButtonPreset(config: ChannelTypeConfig, connectionLabel: string): CompanionButtonPresetDefinition {
	const baseOptions = createBaseOptions()

	return {
		type: 'button',
		category: `Mute Buttons - ${config.category}`,
		name: `${config.displayName} Mute`,
		style: {
			text: `$(${connectionLabel}:dlive_${config.variablePrefix}_1_name)\\nMUTE`,
			size: 14,
			color: 0xffffff,
			bgcolor: 0x333333,
		},
		previewStyle: {
			text: `${config.displayName}\\nMUTE`,
			size: 14,
			color: 0xffffff,
			bgcolor: 0x333333,
		},
		steps: [
			{
				down: [
					{
						actionId: 'muteToggle',
						options: {
							channelType: config.channelType,
							...baseOptions,
						},
					},
				],
				up: [],
			},
		],
		feedbacks: [
			{
				feedbackId: 'channel_muted',
				options: {
					channelType: config.channelType,
					...baseOptions,
				},
				style: {
					bgcolor: 0xff0000,
					color: 0xffffff,
				},
			},
		],
	}
}

/**
 * Creates a Go/Next/Previous scene control preset (Surface targets only).
 * The CC number and value must be edited to match the console's
 * Utility / Control / MIDI settings - the console defines them, not the protocol.
 */
function createGoNextPreviousPreset(name: string, buttonText: string): CompanionButtonPresetDefinition {
	return {
		type: 'button',
		category: 'Scene Control',
		name: `${name} (set CC to match console MIDI settings)`,
		style: {
			text: buttonText,
			size: 18,
			color: 0xffffff,
			bgcolor: 0x333333,
		},
		steps: [
			{
				down: [
					{
						actionId: 'goNextPrevious',
						options: { controlNumber: 0, controlValue: 0 },
					},
				],
				up: [],
			},
		],
		feedbacks: [],
	}
}

/**
 * Creates a MIDI transport (MMC) preset for a transport command
 */
function createMidiTransportPreset(commandId: number, label: string): CompanionButtonPresetDefinition {
	return {
		type: 'button',
		category: 'Transport',
		name: `Transport ${label}`,
		style: {
			text: label.replace(' (Punch In)', '').replace(' (Punch Out)', ''),
			size: 14,
			color: 0xffffff,
			bgcolor: 0x333333,
		},
		steps: [
			{
				down: [
					{
						actionId: 'midiTransport',
						options: { transport: commandId },
					},
				],
				up: [],
			},
		],
		feedbacks: [],
	}
}

function actionButton(
	category: string,
	name: string,
	text: string,
	actionId: string,
	options: CompanionOptionValues,
): CompanionButtonPresetDefinition {
	return {
		type: 'button',
		category,
		name,
		style: { text, size: 'auto', color: WHITE_TEXT, bgcolor: 0x333333 },
		steps: [{ down: [{ actionId, options }], up: [] }],
		feedbacks: [],
	}
}

function addControlPresets(presets: CompanionPresetDefinitions, connectionLabel: string): void {
	const input = { ...createBaseOptions(), channelType: 'input' }
	const hpf = actionButton('Filters', 'Toggle Input 1 HPF', 'In 1\\nHPF', 'toggleHpf', { input: 0 })
	hpf.feedbacks.push({
		feedbackId: 'protocol_hpfEnabled',
		options: { ...input, expected: true },
		style: { bgcolor: 0x008000, color: WHITE_TEXT },
	})
	presets.hpf_toggle = hpf

	const destination = Object.fromEntries(
		Object.keys(createBaseOptions()).map((key) => [prependPrefix(key, 'destination'), 0]),
	)
	for (const enabled of [true, false]) {
		const state = enabled ? 'on' : 'off'
		const verb = enabled ? 'Assign' : 'Unassign'
		const direction = enabled ? 'to' : 'from'
		const assignment = (id: string, label: string, actionId: string, options: CompanionOptionValues) => {
			presets[`assign_${id}_${state}`] = actionButton(
				'Assignments',
				`${verb} Input 1 ${direction} ${label}`,
				`In 1\\n${label}\\n${state.toUpperCase()}`,
				actionId,
				options,
			)
		}
		assignment('main', 'Main Mix', 'assignToMainMix', { ...input, assign: enabled })
		assignment('dca', 'DCA 1', 'dcaAssign', { ...input, destinationDca: 0, assign: enabled })
		assignment('mute_group', 'Mute Group 1', 'muteGroupAssign', { ...input, destinationMuteGroup: 0, assign: enabled })
		for (const config of CHANNEL_TYPES) {
			if (!['Groups', 'Auxes', 'Matrices'].includes(config.category)) continue
			assignment(config.channelType, `${config.displayName} 1`, 'inputToGroupAuxOn', {
				...destination,
				input: 0,
				destinationChannelType: config.channelType,
				on: enabled,
			})
		}
		presets[`socket_48v_${state}`] = actionButton(
			'Preamps',
			`Set MixRack Socket 1 48V ${state}`,
			`Socket 1\\n48V ${state.toUpperCase()}`,
			'setSocketPreamp48v',
			{
				socketType: 'mixrack_sockets_1_to_64',
				mixrackSockets1To64: 0,
				mixrackDx1To2: 0,
				mixrackDx3To4: 0,
				phantom: enabled,
			},
		)
	}
	for (const config of CHANNEL_TYPES) {
		for (const direction of ['increment', 'decrement']) {
			const up = direction === 'increment'
			const channel = { ...createBaseOptions(), channelType: config.channelType }
			const button = actionButton(
				'Fader Steps',
				`${config.displayName} 1 ${up ? '+' : '-'}1 dB`,
				`$(${connectionLabel}:dlive_${config.variablePrefix}_1_name)\\n${up ? '+' : '-'}1 dB`,
				up ? 'faderLevelIncrement' : 'faderLevelDecrement',
				{ ...channel, [direction]: 1 },
			)
			button.previewStyle = { text: button.name }
			button.feedbacks.push({
				feedbackId: 'fader_level',
				options: { ...channel, condition: 'gte', level: 125 },
				style: { bgcolor: 0xff8000, color: BLACK_TEXT },
			})
			presets[`fader_${direction}_${config.channelType}`] = button
		}
	}
	for (const { id, label } of UFX_KEY_CHOICES) {
		presets[`ufx_key_${id}`] = actionButton(
			'UFX',
			`Set UFX Global Key to ${label}`,
			`UFX Key\\n${label}`,
			'setUfxGlobalKey',
			{ key: id },
		)
	}
	for (const { id, label } of UFX_SCALE_CHOICES) {
		presets[`ufx_scale_${id}`] = actionButton(
			'UFX',
			`Set UFX Global Scale to ${label}`,
			`UFX\\n${label}`,
			'setUfxGlobalScale',
			{ scale: id },
		)
	}
	presets.ufx_unit_parameter = actionButton(
		'UFX',
		'Set UFX Unit Parameter (edit channel and CC)',
		'UFX\\nParam',
		'setUfxUnitParameter',
		{ midiChannel: 1, controlNumber: 0, controlValue: 0 },
	)
	presets.custom_midi = actionButton('MIDI', 'Send Custom MIDI Message (edit bytes)', 'Custom\\nMIDI', 'customMidi', {
		message: 'B1 00 7F',
	})
}

/**
 * Updates the preset definitions for the module.
 * Scene, cue and Go/Next/Previous presets follow the configured connection target.
 * Scene recall is MixRack only. Cue recall, Action MIDI Recall and Go/Next/Previous are Surface only.
 * @param instance Module instance
 */
export function UpdatePresets(instance: ModuleInstance): void {
	const presets: CompanionPresetDefinitions = {}
	const target = instance.config?.target
	const connectionLabel = instance.label
	addControlPresets(presets, connectionLabel)

	// Generate a rotary knob preset for every channel of each channel type,
	// and a mute button preset per channel type
	for (const config of CHANNEL_TYPES) {
		for (let channelIndex = 0; channelIndex < config.channelCount; channelIndex++) {
			presets[`rotary_knob_${config.channelType}_${channelIndex + 1}`] = createRotaryKnobPreset(
				config,
				channelIndex,
				connectionLabel,
			)
		}
		presets[`mute_button_${config.channelType}`] = createMuteButtonPreset(config, connectionLabel)
	}

	// Scenes are displayed starting at 1, while cue recall IDs start at 0.
	if (target !== 'surface') {
		presets.scene_recall_1 = actionButton('Scenes', 'Recall Scene', 'Scene\\n1', 'recallScene', { scene: 0 })
	}

	if (target !== 'mixrack') {
		presets.cue_recall_0 = actionButton('Cue Lists', 'Recall Cue', 'Cue\\n0', 'recallCueList', { recallId: 0 })
		presets.action_midi_recall = actionButton(
			'MIDI',
			'Action MIDI Recall (set CC to match Surface)',
			'Action\\nMIDI',
			'actionMidiRecall',
			{ controlNumber: 0, controlValue: 0 },
		)
		presets.scene_control_go = createGoNextPreviousPreset('Scene Go', 'GO')
		presets.scene_control_next = createGoNextPreviousPreset('Scene Next', 'NEXT')
		presets.scene_control_previous = createGoNextPreviousPreset('Scene Previous', 'PREV')
	}

	// MIDI transport presets (both targets)
	for (const choice of MMC_COMMAND_CHOICES) {
		presets[`midi_transport_${choice.id}`] = createMidiTransportPreset(choice.id as number, choice.label)
	}

	instance.setPresetDefinitions(presets)
}
