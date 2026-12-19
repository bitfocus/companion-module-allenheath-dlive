import { Regex, type SomeCompanionConfigField } from '@companion-module/base'

import {
	CONNECTION_TARGET_CHOICES,
	DEFAULT_CONNECTION_TARGET,
	DEFAULT_MIDI_CHANNEL,
	DEFAULT_MIDI_TCP_PORT,
	DEFAULT_TARGET_IP,
	MAIN_MIDI_CHANNEL_CHOICES,
	MAX_TCP_PORT,
	MIN_TCP_PORT,
	MIXRACK_MIDI_TCP_PORT,
	SURFACE_MIDI_TCP_PORT,
} from './constants.js'

export function GetConfigFields(): SomeCompanionConfigField[] {
	return [
		{
			type: 'static-text',
			id: 'info',
			width: 12,
			label: 'Information',
			value: 'This module is for the Allen & Heath dLive mixer',
		},
		{
			type: 'dropdown',
			id: 'target',
			label: 'Connect To',
			width: 6,
			tooltip:
				'Some functions are device specific: scene recall is MixRack only; cue list recall and Go/Next/Previous are Surface only',
			default: DEFAULT_CONNECTION_TARGET,
			choices: CONNECTION_TARGET_CHOICES,
		},
		{
			type: 'textinput',
			id: 'host',
			label: 'Target IP',
			tooltip: 'Default for mixrack is 192.168.1.70, default for surface is 192.168.1.71',
			width: 6,
			default: DEFAULT_TARGET_IP,
			regex: Regex.IP,
		},
		{
			type: 'checkbox',
			id: 'useCustomPort',
			label: 'Use Custom MIDI Port',
			width: 6,
			tooltip: `When unchecked, the standard unencrypted port is used: ${MIXRACK_MIDI_TCP_PORT} for MixRack, ${SURFACE_MIDI_TCP_PORT} for Surface`,
			default: false,
		},
		{
			type: 'number',
			id: 'midiPort',
			label: 'MIDI Port',
			width: 6,
			default: DEFAULT_MIDI_TCP_PORT,
			min: MIN_TCP_PORT,
			max: MAX_TCP_PORT,
			isVisibleExpression: '$(options:useCustomPort)',
		},
		{
			type: 'dropdown',
			id: 'midiChannel',
			label: 'Main MIDI Channels',
			width: 6,
			default: DEFAULT_MIDI_CHANNEL,
			choices: MAIN_MIDI_CHANNEL_CHOICES,
		},
	]
}
