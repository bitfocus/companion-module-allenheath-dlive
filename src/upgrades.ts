import type { CompanionStaticUpgradeScript } from '@companion-module/base'

import { MIXRACK_MIDI_TCP_PORT, SURFACE_MIDI_TCP_PORT } from './constants.js'

/**
 * Upgrade script for configs saved before the Connect To / custom port fields existed.
 * Infers the target from the previously configured port and preserves non-standard ports,
 * so existing connections keep working unchanged.
 */
const addConnectionTargetUpgrade: CompanionStaticUpgradeScript<Record<string, unknown>> = (_context, props) => {
	const config = props.config

	if (!config || config.target !== undefined) {
		return { updatedConfig: null, updatedActions: [], updatedFeedbacks: [] }
	}

	const midiPort = config.midiPort as number | undefined
	const updatedConfig: Record<string, unknown> = {
		...config,
		target: midiPort === SURFACE_MIDI_TCP_PORT || midiPort === 51329 ? 'surface' : 'mixrack',
		useCustomPort: midiPort !== undefined && midiPort !== MIXRACK_MIDI_TCP_PORT && midiPort !== SURFACE_MIDI_TCP_PORT,
	}

	return { updatedConfig, updatedActions: [], updatedFeedbacks: [] }
}

export const UpgradeScripts: CompanionStaticUpgradeScript<Record<string, unknown>>[] = [addConnectionTargetUpgrade]
