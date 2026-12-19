import type { CompanionVariableDefinition, CompanionVariableValues } from '@companion-module/base'

import { CHANNEL_TYPE_CHOICES } from './constants.js'
import type { DLiveParameter, DLiveParameterPath } from './FeedbackHandler.js'
import type { ModuleInstance } from './main.js'

const CHANNEL_LABELS = new Map(CHANNEL_TYPE_CHOICES.map(({ id, label }) => [id, label]))
const PARAMETER_LABELS: Record<DLiveParameter, string> = {
	mute: 'Mute',
	fader: 'Fader',
	main_assignment: 'Main Mix Assignment',
}

export function channelVariableId(
	channelType: ChannelType,
	channelNo: number,
	parameter: DLiveParameter | 'name',
): string {
	return `dlive_${channelType}_${channelNo + 1}_${parameter}`
}

function getVariableDefinitions(paths: DLiveParameterPath[]): CompanionVariableDefinition[] {
	const parameterVariables: CompanionVariableDefinition[] = []
	const nameVariables = new Map<string, CompanionVariableDefinition>()
	for (const { channelType, channelNo, parameter } of paths) {
		const channelLabel = `${CHANNEL_LABELS.get(channelType)} ${channelNo + 1}`
		parameterVariables.push({
			variableId: channelVariableId(channelType, channelNo, parameter),
			name: `${channelLabel} ${PARAMETER_LABELS[parameter]}`,
		})
		const variableId = channelVariableId(channelType, channelNo, 'name')
		nameVariables.set(variableId, { variableId, name: `${channelLabel} Name` })
	}
	return [...parameterVariables, ...nameVariables.values()]
}

/** Coalesce subscription changes and publish definitions before their values. */
export class DLiveVariables {
	private definedIds = new Set<string>()
	private pendingValues: CompanionVariableValues = {}
	private updateTimer?: ReturnType<typeof setImmediate>

	constructor(
		private readonly module: ModuleInstance,
		private readonly getPaths: () => DLiveParameterPath[],
	) {}

	definitionsChanged(): void {
		this.updateTimer ??= setImmediate(() => this.flush())
	}

	setValues(values: CompanionVariableValues): void {
		if (this.updateTimer) {
			Object.assign(this.pendingValues, values)
		} else {
			this.publish(values)
		}
	}

	flush(): void {
		if (!this.updateTimer) return
		clearImmediate(this.updateTimer)
		this.updateTimer = undefined
		const definitions = getVariableDefinitions(this.getPaths())
		this.definedIds = new Set(definitions.map(({ variableId }) => variableId))
		this.module.setVariableDefinitions(definitions)

		const values = this.pendingValues
		this.pendingValues = {}
		this.publish(values)
	}

	private publish(values: CompanionVariableValues): void {
		const definedValues = Object.fromEntries(Object.entries(values).filter(([id]) => this.definedIds.has(id)))
		if (Object.keys(definedValues).length > 0) this.module.setVariableValues(definedValues)
	}
}
