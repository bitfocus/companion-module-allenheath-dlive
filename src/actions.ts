import { CompanionActionDefinitions } from '@companion-module/base'

import {
	CHANNEL_COLOUR_CHOICES,
	CUE_LIST_COUNT,
	DCA_COUNT,
	EQ_MAXIMUM_GAIN,
	EQ_MAXIMUM_WIDTH,
	EQ_MINIMUM_GAIN,
	EQ_MINIMUM_WIDTH,
	EQ_TYPE_CHOICES,
	FADER_LEVEL_CHOICES,
	INPUT_CHANNEL_COUNT,
	MMC_COMMAND_CHOICES,
	MUTE_GROUP_COUNT,
	PREAMP_MAXIMUM_GAIN,
	PREAMP_MINIMUM_GAIN,
	SCENE_COUNT,
	UFX_KEY_CHOICES,
	UFX_SCALE_CHOICES,
} from './constants.js'
import { type DLiveParameterPath, pathKey } from './FeedbackHandler.js'
import { ModuleInstance } from './main.js'
import { protocolQueryActions } from './protocolDefinitions.js'
import {
	camelCaseStringLiteral,
	dbToFaderMidiValue,
	EQ_FREQUENCY_CHOICES,
	faderMidiValueToDb,
	getChannelSelectOptions,
	getSocketSelectOptions,
	HPF_FREQUENCY_CHOICES,
	makeDropdownChoices,
} from './utils/index.js'
import * as validators from './validators/index.js'

const inputSelector = () => ({
	type: 'dropdown' as const,
	label: 'Input Channel',
	id: 'input',
	default: 0,
	choices: makeDropdownChoices('Input Channel', INPUT_CHANNEL_COUNT),
	minChoicesForSearch: 0,
})

export const UpdateActions = (companionModule: ModuleInstance): void => {
	const actionDefinitions: CompanionActionDefinitions = {
		...protocolQueryActions(companionModule),
		mute: {
			name: 'Mute',
			description: 'Mute or unmute a channel',
			options: [
				...getChannelSelectOptions(),
				{
					type: 'checkbox',
					label: 'Mute',
					id: 'mute',
					default: true,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseMuteAction(action)
				const channelType = options.channelType
				const channelNo = options[camelCaseStringLiteral(channelType)]
				const path: DLiveParameterPath = { channelType, channelNo, parameter: 'mute' }
				await companionModule.feedbackHandler.runParameterAction(path, async () => {
					await companionModule.processCommand({
						command: options.mute ? 'mute_on' : 'mute_off',
						params: {
							channelType,
							channelNo,
						},
					})
				})
			},
		},

		muteToggle: {
			name: 'Mute Toggle',
			description: 'Toggle mute state of a channel (requires console feedback)',
			options: [...getChannelSelectOptions()],
			callback: async (action) => {
				const { options } = validators.parseMuteToggleAction(action)
				const channelType = options.channelType
				const channelNo = options[camelCaseStringLiteral(options.channelType)]
				const path: DLiveParameterPath = { channelType, channelNo, parameter: 'mute' }

				await companionModule.feedbackHandler.runParameterAction(path, async (isCurrent) => {
					const requestedOnSubscribe = companionModule.feedbackHandler.ensureSubscription(path)

					// Get current mute state from FeedbackHandler
					let currentValue = companionModule.feedbackHandler?.getValue(path)

					// If we don't have a current value, request it from the console and wait briefly for the reply
					if (typeof currentValue !== 'boolean') {
						companionModule.log('info', `Mute state for ${pathKey(path)} not available. Requesting from console...`)
						if (!requestedOnSubscribe) companionModule.requestMuteStatus(channelType, channelNo)
						currentValue = await companionModule.feedbackHandler.waitForValue(path)
						if (!isCurrent()) return
					}

					if (typeof currentValue !== 'boolean') {
						companionModule.log('warn', `No mute state received from the console for ${pathKey(path)}`)
						return
					}

					// Toggle the mute state
					await companionModule.processCommand({
						command: currentValue ? 'mute_off' : 'mute_on',
						params: {
							channelType: channelType,
							channelNo: channelNo,
						},
					})
				})
			},
		},

		faderLevel: {
			name: 'Fader Level',
			description: 'Set the fader level of a channel',
			options: [
				...getChannelSelectOptions({ exclude: ['mute_group'] }),
				{
					type: 'dropdown',
					label: 'Level',
					id: 'level',
					default: 0,
					choices: FADER_LEVEL_CHOICES,
					minChoicesForSearch: 0,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseFaderLevelAction(action)
				const channelType = options.channelType
				const channelNo = options[camelCaseStringLiteral(channelType)]
				const path: DLiveParameterPath = { channelType, channelNo, parameter: 'fader' }
				await companionModule.feedbackHandler.runParameterAction(path, async () => {
					await companionModule.processCommand({
						command: 'fader_level',
						params: {
							channelType,
							channelNo,
							level: options.level,
						},
					})
				})
			},
		},

		faderLevelIncrement: {
			name: 'Fader Level Increment',
			description: 'Increment the fader level of a channel by a specific dB amount',
			options: [
				...getChannelSelectOptions({ exclude: ['mute_group'] }),
				{
					type: 'dropdown',
					label: 'Increment Amount',
					id: 'increment',
					default: 1.0,
					choices: [
						{ id: 0.1, label: '0.1 dB' },
						{ id: 0.2, label: '0.2 dB' },
						{ id: 0.5, label: '0.5 dB' },
						{ id: 1.0, label: '1.0 dB' },
						{ id: 1.5, label: '1.5 dB' },
						{ id: 2.0, label: '2.0 dB' },
						{ id: 2.5, label: '2.5 dB' },
						{ id: 3.0, label: '3.0 dB' },
					],
				},
			],
			callback: async (action) => {
				const { options } = validators.parseFaderLevelIncrementAction(action)
				const channelType = options.channelType
				const channelNo = options[camelCaseStringLiteral(options.channelType)]
				const path: DLiveParameterPath = { channelType, channelNo, parameter: 'fader' }

				await companionModule.feedbackHandler.runParameterAction(path, async (isCurrent) => {
					const requestedOnSubscribe = companionModule.feedbackHandler.ensureSubscription(path)

					// Get current fader value from FeedbackHandler
					let currentValue = companionModule.feedbackHandler?.getValue(path)

					// If we don't have a current value, request it from the console and wait briefly for the reply
					if (typeof currentValue !== 'number') {
						companionModule.log('info', `Fader level for ${pathKey(path)} not available. Requesting from console...`)
						if (!requestedOnSubscribe) companionModule.requestFaderLevel(channelType, channelNo)
						currentValue = await companionModule.feedbackHandler.waitForValue(path)
						if (!isCurrent()) return
					}

					if (typeof currentValue !== 'number') {
						companionModule.log('warn', `No fader level received from the console for ${pathKey(path)}`)
						return
					}

					// Convert current MIDI value to dB, add increment, convert back to MIDI
					let currentDb = faderMidiValueToDb(currentValue)
					// Handle -Infinity: treat it as the minimum dB value for incrementing
					if (currentDb === -Infinity) {
						currentDb = -54
					}
					const newDb = currentDb + options.increment
					let newMidiValue = dbToFaderMidiValue(newDb)
					// The fader has ~0.5 dB resolution over MIDI (64/127 dB per step), so increments
					// smaller than one step would round back to the same value - always move at least one step
					if (newMidiValue <= currentValue) {
						newMidiValue = Math.min(127, currentValue + 1)
					}

					await companionModule.processCommand({
						command: 'fader_level',
						params: {
							channelType: channelType,
							channelNo: channelNo,
							level: newMidiValue,
						},
					})
				})
			},
		},

		faderLevelDecrement: {
			name: 'Fader Level Decrement',
			description: 'Decrement the fader level of a channel by a specific dB amount',
			options: [
				...getChannelSelectOptions({ exclude: ['mute_group'] }),
				{
					type: 'dropdown',
					label: 'Decrement Amount',
					id: 'decrement',
					default: 1.0,
					choices: [
						{ id: 0.1, label: '0.1 dB' },
						{ id: 0.2, label: '0.2 dB' },
						{ id: 0.5, label: '0.5 dB' },
						{ id: 1.0, label: '1.0 dB' },
						{ id: 1.5, label: '1.5 dB' },
						{ id: 2.0, label: '2.0 dB' },
						{ id: 2.5, label: '2.5 dB' },
						{ id: 3.0, label: '3.0 dB' },
					],
				},
			],
			callback: async (action) => {
				const { options } = validators.parseFaderLevelDecrementAction(action)
				const channelType = options.channelType
				const channelNo = options[camelCaseStringLiteral(options.channelType)]
				const path: DLiveParameterPath = { channelType, channelNo, parameter: 'fader' }

				await companionModule.feedbackHandler.runParameterAction(path, async (isCurrent) => {
					const requestedOnSubscribe = companionModule.feedbackHandler.ensureSubscription(path)

					// Get current fader value from FeedbackHandler
					let currentValue = companionModule.feedbackHandler?.getValue(path)

					// If we don't have a current value, request it from the console and wait briefly for the reply
					if (typeof currentValue !== 'number') {
						companionModule.log('info', `Fader level for ${pathKey(path)} not available. Requesting from console...`)
						if (!requestedOnSubscribe) companionModule.requestFaderLevel(channelType, channelNo)
						currentValue = await companionModule.feedbackHandler.waitForValue(path)
						if (!isCurrent()) return
					}

					if (typeof currentValue !== 'number') {
						companionModule.log('warn', `No fader level received from the console for ${pathKey(path)}`)
						return
					}

					// Convert current MIDI value to dB, subtract decrement, convert back to MIDI
					const currentDb = faderMidiValueToDb(currentValue)
					const newDb = currentDb - options.decrement
					let newMidiValue = dbToFaderMidiValue(newDb)
					// The fader has ~0.5 dB resolution over MIDI (64/127 dB per step), so decrements
					// smaller than one step would round back to the same value - always move at least one step
					if (newMidiValue >= currentValue) {
						newMidiValue = Math.max(0, currentValue - 1)
					}

					await companionModule.processCommand({
						command: 'fader_level',
						params: {
							channelType: channelType,
							channelNo: channelNo,
							level: newMidiValue,
						},
					})
				})
			},
		},

		assignToMainMix: {
			name: 'Assign Channel to Main Mix',
			options: [
				...getChannelSelectOptions({
					include: ['input', 'mono_group', 'stereo_group', 'fx_return', 'stereo_ufx_return'],
				}),
				{
					type: 'checkbox',
					label: 'Assign to Main Mix',
					id: 'assign',
					default: true,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseAssignChannelToMainMixAction(action)
				const channelType = options.channelType
				const channelNo = options[camelCaseStringLiteral(channelType)]
				const path: DLiveParameterPath = { channelType, channelNo, parameter: 'main_assignment' }
				await companionModule.feedbackHandler.runParameterAction(path, async () => {
					await companionModule.processCommand({
						command: options.assign ? 'channel_assignment_to_main_mix_on' : 'channel_assignment_to_main_mix_off',
						params: { channelType, channelNo },
					})
				})
			},
		},

		auxFxMatrixSendLevel: {
			name: 'Set Send Level',
			description: 'Set the send level from a channel to an aux / fx send / matrix',
			options: [
				...getChannelSelectOptions({
					include: ['input', 'mono_group', 'stereo_group', 'fx_return', 'stereo_ufx_return'],
				}),
				...getChannelSelectOptions({
					prefix: 'destination',
					include: [
						'mono_aux',
						'stereo_aux',
						'mono_fx_send',
						'stereo_fx_send',
						'mono_matrix',
						'stereo_matrix',
						'stereo_ufx_send',
					],
				}),
				{
					type: 'dropdown',
					label: 'Level',
					id: 'level',
					default: 0,
					choices: FADER_LEVEL_CHOICES,
					minChoicesForSearch: 0,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseAuxFxMatrixSendLevelAction(action)
				await companionModule.processCommand({
					command: 'aux_fx_matrix_send_level',
					params: {
						channelType: options.channelType,
						channelNo: options[camelCaseStringLiteral(options.channelType)],
						destinationChannelType: options.destinationChannelType,
						destinationChannelNo: options[camelCaseStringLiteral(`destination_${options.destinationChannelType}`)],
						level: options.level,
					},
				})
			},
		},

		inputToGroupAuxOn: {
			name: 'Assign Input to Group / Aux / Matrix',
			description: 'Assign or unassign an input to a group, aux or matrix',
			options: [
				{
					type: 'dropdown',
					label: 'Input Channel',
					id: 'input',
					default: 0,
					choices: makeDropdownChoices('Input Channel', INPUT_CHANNEL_COUNT),
					minChoicesForSearch: 0,
				},
				...getChannelSelectOptions({
					prefix: 'destination',
					include: ['mono_group', 'stereo_group', 'mono_aux', 'stereo_aux', 'mono_matrix', 'stereo_matrix'],
				}),
				{
					type: 'checkbox',
					label: 'Assign',
					id: 'on',
					default: true,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseInputToGroupAuxOnAction(action)
				await companionModule.processCommand({
					command: 'input_to_group_aux_on',
					params: {
						channelNo: options.input,
						destinationChannelType: options.destinationChannelType,
						destinationChannelNo: options[camelCaseStringLiteral(`destination_${options.destinationChannelType}`)],
						shouldEnable: options.on,
					},
				})
			},
		},

		dcaAssign: {
			name: 'Assign Channel to DCA',
			description: 'Assign a channel to a DCA',
			options: [
				...getChannelSelectOptions({
					exclude: ['dca', 'mute_group'],
				}),
				{
					type: 'dropdown',
					label: 'DCA',
					id: 'destinationDca',
					default: 0,
					choices: makeDropdownChoices('DCA', DCA_COUNT),
					minChoicesForSearch: 0,
				},
				{
					type: 'checkbox',
					label: 'Assign to DCA',
					id: 'assign',
					default: true,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseDcaAssignAction(action)
				await companionModule.processCommand({
					command: options.assign ? 'dca_assignment_on' : 'dca_assignment_off',
					params: {
						channelType: options.channelType,
						channelNo: options[camelCaseStringLiteral(options.channelType)],
						dcaNo: options.destinationDca,
					},
				})
			},
		},

		muteGroupAssign: {
			name: 'Assign Channel to Mute Group',
			description: 'Assign a channel to a mute group',
			options: [
				...getChannelSelectOptions({
					exclude: ['dca', 'mute_group'],
				}),
				{
					type: 'dropdown',
					label: 'Mute Group',
					id: 'destinationMuteGroup',
					default: 0,
					choices: makeDropdownChoices('Mute Group', MUTE_GROUP_COUNT),
					minChoicesForSearch: 0,
				},
				{
					type: 'checkbox',
					label: 'Assign to Mute Group',
					id: 'assign',
					default: true,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseMuteGroupAssignAction(action)
				await companionModule.processCommand({
					command: options.assign ? 'mute_group_assignment_on' : 'mute_group_assignment_off',
					params: {
						channelType: options.channelType,
						channelNo: options[camelCaseStringLiteral(options.channelType)],
						muteGroupNo: options.destinationMuteGroup,
					},
				})
			},
		},

		setSocketPreampGain: {
			name: 'Set Socket Preamp Gain',
			description: 'Set the preamp gain of a MixRack or DX card socket',
			options: [
				...getSocketSelectOptions(),
				{
					type: 'number',
					label: 'Gain',
					id: 'gain',
					default: 5,
					min: PREAMP_MINIMUM_GAIN,
					max: PREAMP_MAXIMUM_GAIN,
					range: true,
					step: 0.5,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetSocketPreampGainAction(action)
				await companionModule.processCommand({
					command: 'set_socket_preamp_gain',
					params: {
						socketType: options.socketType,
						socketNo: options[camelCaseStringLiteral(options.socketType)],
						gain: options.gain,
					},
				})
			},
		},

		setSocketPreampPad: {
			name: 'Set Socket Preamp Pad',
			description: 'Enable or disable the pad of a MixRack or DX card socket',
			options: [
				...getSocketSelectOptions(),
				{
					type: 'checkbox',
					label: 'Pad',
					id: 'pad',
					default: true,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetSocketPreampPadAction(action)
				await companionModule.processCommand({
					command: 'set_socket_preamp_pad',
					params: {
						socketType: options.socketType,
						socketNo: options[camelCaseStringLiteral(options.socketType)],
						shouldEnable: options.pad,
					},
				})
			},
		},

		setSocketPreamp48v: {
			name: 'Set Socket Preamp 48v',
			description: 'Enable or disable 48v of a MixRack or DX card socket',
			options: [
				...getSocketSelectOptions(),
				{
					type: 'checkbox',
					label: '48V',
					id: 'phantom',
					default: true,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetSocketPreamp48vAction(action)
				await companionModule.processCommand({
					command: 'set_socket_preamp_48v',
					params: {
						socketType: options.socketType,
						socketNo: options[camelCaseStringLiteral(options.socketType)],
						shouldEnable: options.phantom,
					},
				})
			},
		},

		setChannelName: {
			name: 'Set Channel Name',
			description: 'Set the name of a channel',
			options: [
				...getChannelSelectOptions(),
				{
					type: 'textinput',
					label: 'Name',
					id: 'name',
					default: '',
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetChannelNameAction(action)
				await companionModule.processCommand({
					command: 'set_channel_name',
					params: {
						channelType: options.channelType,
						channelNo: options[camelCaseStringLiteral(options.channelType)],
						name: options.name,
					},
				})
			},
		},

		setChannelColour: {
			name: 'Set Channel Colour',
			description: 'Set the colour of a channel',
			options: [
				...getChannelSelectOptions({ exclude: ['mute_group'] }),
				{
					type: 'dropdown',
					label: 'Colour',
					id: 'colour',
					default: 0,
					choices: CHANNEL_COLOUR_CHOICES,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetChannelColourAction(action)
				await companionModule.processCommand({
					command: 'set_channel_colour',
					params: {
						channelType: options.channelType,
						channelNo: options[camelCaseStringLiteral(options.channelType)],
						colour: options.colour,
					},
				})
			},
		},

		recallScene: {
			name: 'Recall Scene',
			description: 'Recall a scene on a MixRack connection',
			options: [
				{
					type: 'dropdown',
					label: 'Scene',
					id: 'scene',
					default: 0,
					choices: makeDropdownChoices('Scene', SCENE_COUNT),
					minChoicesForSearch: 0,
				},
			],
			callback: async (action) => {
				if (companionModule.config?.target === 'surface') {
					companionModule.log('warn', 'Recall Scene requires a MixRack connection')
					return
				}
				const { options } = validators.parseRecallSceneAction(action)
				await companionModule.processCommand({
					command: 'scene_recall',
					params: {
						sceneNo: options.scene,
					},
				})
			},
		},

		recallCueList: {
			name: 'Recall Cue (Surface Only)',
			description: 'Recall a cue from the cue list by recall ID on a Surface connection',
			options: [
				{
					type: 'dropdown',
					label: 'Recall ID',
					id: 'recallId',
					default: 0,
					// Cue recall IDs start at 0, so offset the label by -1.
					choices: makeDropdownChoices('ID', CUE_LIST_COUNT, { labelOffset: -1 }),
					minChoicesForSearch: 0,
				},
			],
			callback: async (action) => {
				if (companionModule.config?.target === 'mixrack') {
					companionModule.log('warn', 'Recall Cue requires a Surface connection')
					return
				}
				const { options } = validators.parseRecallCueListAction(action)
				await companionModule.processCommand({
					command: 'cue_list_recall',
					params: {
						recallId: options.recallId,
					},
				})
			},
		},

		goNextPrevious: {
			name: 'Go Next/Previous (Surface Only)',
			description: 'Trigger Go/Next/Previous on a Surface using the MIDI CC messages defined in its settings',
			options: [
				{
					type: 'number',
					min: 0,
					max: 127,
					label: 'Control Number',
					id: 'controlNumber',
					default: 0,
				},
				{
					type: 'number',
					min: 0,
					max: 127,
					label: 'Control Value',
					id: 'controlValue',
					default: 0,
				},
			],
			callback: async (action) => {
				if (companionModule.config?.target === 'mixrack') {
					companionModule.log('warn', 'Go Next/Previous requires a Surface connection')
					return
				}
				const { options } = validators.parseGoNextPreviousAction(action)
				await companionModule.processCommand({
					command: 'go_next_previous',
					params: {
						controlNumber: options.controlNumber,
						controlValue: options.controlValue,
					},
				})
			},
		},

		actionMidiRecall: {
			name: 'Action MIDI Recall (Surface Only)',
			description:
				'Trigger a surface Action using the MIDI CC message set for it in the console Action MIDI Recall settings',
			options: [
				{
					type: 'number',
					min: 0,
					max: 127,
					label: 'Control Number',
					id: 'controlNumber',
					default: 0,
				},
				{
					type: 'number',
					min: 0,
					max: 127,
					label: 'Control Value',
					id: 'controlValue',
					default: 0,
				},
			],
			callback: async (action) => {
				if (companionModule.config?.target === 'mixrack') {
					companionModule.log('warn', 'Action MIDI Recall requires a Surface connection')
					return
				}
				const { options } = validators.parseActionMidiRecallAction(action)
				await companionModule.processCommand({
					command: 'action_midi_recall',
					params: {
						controlNumber: options.controlNumber,
						controlValue: options.controlValue,
					},
				})
			},
		},

		parametricEq: {
			name: 'Parametric EQ',
			description: 'Set the type, frequency, width and gain of a parametric EQ band',
			options: [
				...getChannelSelectOptions({
					exclude: ['mute_group', 'dca', 'mono_fx_send', 'stereo_fx_send', 'stereo_ufx_send', 'stereo_ufx_return'],
				}),
				{
					type: 'dropdown',
					label: 'Band',
					id: 'band',
					default: 0,
					choices: makeDropdownChoices('Band', 4),
					minChoicesForSearch: 0,
				},
				{
					type: 'dropdown',
					label: 'Type',
					id: 'band0Type',
					default: 'bell',
					choices: EQ_TYPE_CHOICES.filter((choice) => !['hf_shelf', 'low_pass'].includes(choice.id)),
					minChoicesForSearch: 0,
					isVisibleExpression: `$(options:band) == 0`,
				},
				{
					type: 'dropdown',
					label: 'Type',
					id: 'band3Type',
					default: 'bell',
					choices: EQ_TYPE_CHOICES.filter((choice) => !['lf_shelf', 'high_pass'].includes(choice.id)),
					minChoicesForSearch: 0,
					isVisibleExpression: `$(options:band) == 3`,
				},
				{
					type: 'dropdown',
					label: 'Frequency',
					id: 'band0Frequency',
					default: 72, // 1kHz
					choices: EQ_FREQUENCY_CHOICES,
					isVisibleExpression: `$(options:band) == 0`,
				},
				{
					type: 'dropdown',
					label: 'Frequency',
					id: 'band1Frequency',
					default: 72, // 1kHz
					choices: EQ_FREQUENCY_CHOICES,
					isVisibleExpression: `$(options:band) == 1`,
				},
				{
					type: 'dropdown',
					label: 'Frequency',
					id: 'band2Frequency',
					default: 72, // 1kHz
					choices: EQ_FREQUENCY_CHOICES,
					isVisibleExpression: `$(options:band) == 2`,
				},
				{
					type: 'dropdown',
					label: 'Frequency',
					id: 'band3Frequency',
					default: 72, // 1kHz
					choices: EQ_FREQUENCY_CHOICES,
					isVisibleExpression: `$(options:band) == 3`,
				},
				{
					type: 'number',
					label: 'Width',
					id: 'band0Width',
					default: 1,
					max: EQ_MAXIMUM_WIDTH,
					min: EQ_MINIMUM_WIDTH,
					step: 0.05,
					range: true,
					isVisibleExpression: `$(options:band) == 0 && $(options:band0Type) == 'bell'`,
				},
				{
					type: 'number',
					label: 'Width',
					id: 'band1Width',
					default: 1,
					max: EQ_MAXIMUM_WIDTH,
					min: EQ_MINIMUM_WIDTH,
					step: 0.05,
					range: true,
					isVisibleExpression: `$(options:band) == 1`,
				},
				{
					type: 'number',
					label: 'Width',
					id: 'band2Width',
					default: 1,
					max: EQ_MAXIMUM_WIDTH,
					min: EQ_MINIMUM_WIDTH,
					step: 0.05,
					range: true,
					isVisibleExpression: `$(options:band) == 2`,
				},
				{
					type: 'number',
					label: 'Width',
					id: 'band3Width',
					default: 1,
					max: EQ_MAXIMUM_WIDTH,
					min: EQ_MINIMUM_WIDTH,
					step: 0.05,
					range: true,
					isVisibleExpression: `$(options:band) == 3 && $(options:band3Type) == 'bell'`,
				},
				{
					type: 'number',
					label: 'Gain',
					id: 'band0Gain',
					default: 0,
					min: EQ_MINIMUM_GAIN,
					max: EQ_MAXIMUM_GAIN,
					range: true,
					step: 0.5,
					isVisibleExpression: `$(options:band) == 0 && $(options:band0Type) !== 'high_pass' && $(options:band0Type) !== 'low_pass'`,
				},
				{
					type: 'number',
					label: 'Gain',
					id: 'band1Gain',
					default: 0,
					min: EQ_MINIMUM_GAIN,
					max: EQ_MAXIMUM_GAIN,
					range: true,
					step: 0.5,
					isVisibleExpression: `$(options:band) == 1`,
				},
				{
					type: 'number',
					label: 'Gain',
					id: 'band2Gain',
					default: 0,
					min: EQ_MINIMUM_GAIN,
					max: EQ_MAXIMUM_GAIN,
					range: true,
					step: 0.5,
					isVisibleExpression: `$(options:band) == 2`,
				},
				{
					type: 'number',
					label: 'Gain',
					id: 'band3Gain',
					default: 0,
					min: EQ_MINIMUM_GAIN,
					max: EQ_MAXIMUM_GAIN,
					range: true,
					step: 0.5,
					isVisibleExpression: `$(options:band) == 3 && $(options:band3Type) != 'high_pass' && $(options:band3Type) != 'low_pass'`,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseParametricEqAction(action)

				// Map band number to corresponding option values
				const typeMap: Record<number, EqType> = {
					0: options.band0Type,
					1: 'bell',
					2: 'bell',
					3: options.band3Type,
				}

				const frequencyMap: Record<number, number> = {
					0: options.band0Frequency,
					1: options.band1Frequency,
					2: options.band2Frequency,
					3: options.band3Frequency,
				}

				const widthMap: Record<number, number> = {
					0: options.band0Width,
					1: options.band1Width,
					2: options.band2Width,
					3: options.band3Width,
				}

				const gainMap: Record<number, number> = {
					0: options.band0Gain,
					1: options.band1Gain,
					2: options.band2Gain,
					3: options.band3Gain,
				}

				await companionModule.processCommand({
					command: 'parametric_eq',
					params: {
						channelType: options.channelType,
						channelNo: options[camelCaseStringLiteral(options.channelType)],
						bandNo: options.band,
						type: typeMap[options.band],
						frequency: frequencyMap[options.band],
						width: widthMap[options.band],
						gain: gainMap[options.band],
					},
				})
			},
		},

		hpfFrequency: {
			name: 'Set HPF Frequency',
			description: 'Set the high pass filter frequency of an input channel',
			options: [
				inputSelector(),
				{
					type: 'dropdown',
					label: 'Frequency',
					id: 'frequency',
					default: 72, // 1kHz
					choices: HPF_FREQUENCY_CHOICES,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseHpfFrequencyAction(action)
				await companionModule.processCommand({
					command: 'hpf_frequency',
					params: {
						channelNo: options.input,
						frequency: options.frequency,
					},
				})
			},
		},

		toggleHpf: {
			name: 'Toggle HPF',
			description: 'Read the input high pass filter state from the console and switch it on or off.',
			options: [inputSelector()],
			callback: async (action) => {
				const input = validators.channelOptions.input.parse(action.options.input)
				await companionModule.protocolState.runHpfAction(input, async (isCurrent) => {
					const value = await companionModule.protocolState.readHpf(input)
					if (!isCurrent()) return
					if (typeof value !== 'number') {
						companionModule.log(
							'warn',
							`Skipped HPF toggle for input ${input + 1} because no fresh state was available`,
						)
						return
					}
					await companionModule.processCommand({
						command: 'set_hpf_on_off',
						params: { channelNo: input, shouldEnable: value < 0x40 },
					})
				})
			},
		},

		setHpfOnOff: {
			name: 'Set HPF On/Off',
			description: 'Enable or disable the high pass filter of an input channel',
			options: [
				inputSelector(),
				{
					type: 'checkbox',
					label: 'HPF',
					id: 'hpf',
					default: true,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetHpfOnOffAction(action)
				await companionModule.protocolState.runHpfAction(options.input, async () => {
					await companionModule.processCommand({
						command: 'set_hpf_on_off',
						params: {
							channelNo: options.input,
							shouldEnable: options.hpf,
						},
					})
				})
			},
		},

		setUfxGlobalKey: {
			name: 'Set UFX Global Key',
			description: 'Set the global key for all UFX units',
			options: [
				{
					type: 'dropdown',
					label: 'Key',
					id: 'key',
					default: 0,
					choices: UFX_KEY_CHOICES,
					minChoicesForSearch: 0,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetUfxGlobalKeyAction(action)
				await companionModule.processCommand({
					command: 'set_ufx_global_key',
					params: {
						key: options.key,
					},
				})
			},
		},

		setUfxGlobalScale: {
			name: 'Set UFX Global Scale',
			description: 'Set the global scale for all UFX units',
			options: [
				{
					type: 'dropdown',
					label: 'Scale',
					id: 'scale',
					default: 0,
					choices: UFX_SCALE_CHOICES,
					minChoicesForSearch: 0,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetUfxGlobalScaleAction(action)
				await companionModule.processCommand({
					command: 'set_ufx_global_scale',
					params: {
						scale: options.scale,
					},
				})
			},
		},

		setUfxUnitParameter: {
			name: 'Set UFX Unit Parameter',
			description: 'Set a UFX parameter using the MIDI channel and control message defined in the console settings',
			options: [
				{
					type: 'number',
					min: 1,
					max: 16,
					label: 'MIDI Channel',
					id: 'midiChannel',
					default: 1,
				},
				{
					type: 'number',
					min: 0,
					max: 127,
					label: 'Control Number',
					id: 'controlNumber',
					default: 0,
				},
				{
					type: 'number',
					min: 0,
					max: 127,
					label: 'Control Value',
					id: 'controlValue',
					default: 0,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetUfxUnitParameterAction(action)
				await companionModule.processCommand({
					command: 'set_ufx_unit_parameter',
					params: {
						midiChannel: options.midiChannel - 1,
						controlNumber: options.controlNumber,
						value: options.controlValue,
					},
				})
			},
		},

		midiTransport: {
			name: 'MIDI Transport',
			description: 'Send a MIDI Machine Control (MMC) transport command',
			options: [
				{
					type: 'dropdown',
					label: 'Command',
					id: 'transport',
					default: 0x02,
					choices: MMC_COMMAND_CHOICES,
					minChoicesForSearch: 0,
				},
			],
			callback: async (action) => {
				const { options } = validators.parseSetMidiTransportAction(action)
				await companionModule.processCommand({
					command: 'midi_transport',
					params: {
						transportCommand: options.transport,
					},
				})
			},
		},
	}

	companionModule.setActionDefinitions(actionDefinitions)
}
