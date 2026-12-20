import type {
	CompanionActionDefinitions,
	CompanionFeedbackDefinitions,
	CompanionOptionValues,
	CompanionPresetDefinitions,
} from '@companion-module/base'

import { ModuleInstance } from '../src/main.js'
import { protocolDefinitions } from '../src/protocolDefinitions.js'
import type { ProtocolValue } from '../src/ProtocolState.js'

// Keep Companion's real TCPHelper and the module's normal action callbacks. Only
// the host IPC boundary is replaced, so the peer is the actual Director process.
jest.mock('@companion-module/base', () => ({
	...jest.requireActual('@companion-module/base'),
	runEntrypoint: jest.fn(),
	InstanceBase: class {
		label = 'Director acceptance'
	},
}))

class DirectorInstance extends ModuleInstance {
	actions: CompanionActionDefinitions = {}
	feedbacks: CompanionFeedbackDefinitions = {}
	setActionDefinitions(definitions: CompanionActionDefinitions): void {
		this.actions = definitions
	}
	setFeedbackDefinitions(definitions: CompanionFeedbackDefinitions): void {
		this.feedbacks = definitions
	}
	setPresetDefinitions(_definitions: CompanionPresetDefinitions): void {
		return
	}
	setVariableDefinitions(): void {
		return
	}
	setVariableValues(): void {
		return
	}
	checkFeedbacksById(): void {
		return
	}
	updateStatus(): void {
		return
	}
	log(): void {
		return
	}
}

const writeEnabled = process.env.DLIVE_DIRECTOR_WRITE_TESTS === '1'
jest.setTimeout(15000)
const midiChannel = Number(process.env.DLIVE_DIRECTOR_MIDI_CHANNEL ?? 1) - 1
const input = Number(process.env.DLIVE_DIRECTOR_TEST_INPUT ?? 128) - 1
if (!Number.isInteger(midiChannel) || midiChannel < 0 || midiChannel > 11) throw new Error('Choose MIDI channel 1–12')
if (!Number.isInteger(input) || input < 0 || input > 127) throw new Error('Choose test input 1–128')

const delay = async (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor<T>(read: () => T | undefined, description: string): Promise<T> {
	const deadline = Date.now() + 1500
	do {
		const result = read()
		if (result !== undefined) return result
		await delay(20)
	} while (Date.now() < deadline)
	throw new Error(`Director did not provide ${description}`)
}

function defaults(fields: { id: string; default?: unknown }[]): CompanionOptionValues {
	return Object.fromEntries(fields.map((field) => [field.id, field.default])) as CompanionOptionValues
}

const targets = [
	{ target: 'mixrack' as const, port: 51325 },
	{ target: 'surface' as const, port: 51328 },
]

describe.each(targets)('Director $target on localhost:$port', ({ target, port }) => {
	let instance: DirectorInstance
	const channel: CompanionOptionValues = { channelType: 'input', input }
	const write = writeEnabled ? it : it.skip

	beforeAll(async () => {
		instance = new DirectorInstance({})
		await instance.init({ host: '127.0.0.1', target, midiChannel, midiPort: port, useCustomPort: false })
		await waitFor(() => instance.midiSocket?.isConnected || undefined, 'a TCP connection')
	})
	afterAll(async () => {
		await instance?.destroy()
	})

	async function press(actionId: string, overrides: CompanionOptionValues = {}): Promise<void> {
		const action = instance.actions[actionId]
		if (!action?.callback) throw new Error(`Missing action ${actionId}`)
		await action.callback(
			{
				actionId,
				id: 'director-test',
				controlId: 'director-test',
				surfaceId: undefined,
				options: { ...defaults(action.options), ...overrides },
			},
			{
				parseVariablesInString: async (text: string) => text,
				setCustomVariableValue: () => {
					return
				},
			},
		)
	}

	async function read(id: string, overrides: CompanionOptionValues = {}): Promise<ProtocolValue> {
		const definition = protocolDefinitions(instance).find((candidate) => candidate.id === id && candidate.query)
		if (!definition) throw new Error(`Missing query ${id}`)
		const options = { ...defaults(definition.options), ...overrides }
		const path = definition.path(options)
		// A fresh response is required. ProtocolState is received-only and the reset
		// removes any earlier reply or optimistic action state from this assertion.
		await delay(60)
		instance.protocolState.reset()
		await press(`get_${id}`, options)
		return waitFor(() => instance.protocolState.get(path), `Get ${id} reply`)
	}

	const queryIds = [
		'muteStatus',
		'faderValue',
		'mainAssignment',
		'channelName',
		'channelColour',
		'sendLevel',
		'inputRouting',
		'socketGain',
		'socketPad',
		'socket48v',
		'hpfFrequency',
		'hpfEnabled',
		'peq',
	]
	it.each(queryIds)('queries %s and evaluates received-state feedback', async (id) => {
		const definition = protocolDefinitions(instance).find((candidate) => candidate.id === id)
		if (!definition) throw new Error(`Missing definition ${id}`)
		const overrides = id.startsWith('socket') ? {} : channel
		const value = await read(id, overrides)
		const feedbackId = `protocol_${id}`
		const feedback = instance.feedbacks[feedbackId]
		if (!feedback || feedback.type !== 'boolean') throw new Error(`Missing feedback ${feedbackId}`)
		const expected = definition.boolean && typeof value === 'number' ? value >= 64 : value
		const event = {
			type: 'boolean' as const,
			id: 'director-feedback',
			controlId: 'director-test',
			feedbackId,
			options: { ...defaults(feedback.options), ...overrides, expected },
		}
		const context = { parseVariablesInString: async (text: string) => text }
		try {
			expect(await feedback.callback(event, context)).toBe(true)
		} finally {
			await feedback.unsubscribe?.(event, context)
		}
	})

	async function roundTrip<T extends ProtocolValue>(
		query: string,
		set: (value: T) => Promise<void>,
		change: (original: T) => T,
		overrides: CompanionOptionValues = channel,
		normalize: (value: ProtocolValue) => T = (value) => value as T,
	): Promise<void> {
		const original = normalize(await read(query, overrides))
		const changed = change(original)
		try {
			await set(changed)
			expect(normalize(await read(query, overrides))).toEqual(changed)
		} finally {
			await set(original)
			expect(normalize(await read(query, overrides))).toEqual(original)
		}
	}
	const enabled = (value: ProtocolValue): boolean => (typeof value === 'number' ? value >= 64 : value === true)
	const alternate = (value: number): number => (value === 100 ? 80 : 100)

	write('changes and restores an input fader, including relative steps', async () => {
		const original = await read('faderValue', channel)
		if (typeof original !== 'number') throw new Error('Missing numeric fader reply')
		try {
			await press('faderLevel', { ...channel, level: 100 })
			expect(await read('faderValue', channel)).toBe(100)
			instance.feedbackHandler.resetConnection()
			await press('faderLevelIncrement', { ...channel, increment: 1 })
			expect(await read('faderValue', channel)).toBe(102)
			await press('faderLevelDecrement', { ...channel, decrement: 1 })
			expect(await read('faderValue', channel)).toBe(100)
		} finally {
			await press('faderLevel', { ...channel, level: original })
			expect(await read('faderValue', channel)).toBe(original)
		}
	})
	write('toggles mute and restores the original value', async () => {
		const original = enabled(await read('muteStatus', channel))
		try {
			instance.feedbackHandler.resetConnection()
			await press('muteToggle', channel)
			expect(enabled(await read('muteStatus', channel))).toBe(!original)
		} finally {
			await press('mute', { ...channel, mute: original })
			expect(enabled(await read('muteStatus', channel))).toBe(original)
		}
	})
	write('toggles HPF with a received confirmation and restores its original value', async () => {
		const original = enabled(await read('hpfEnabled', channel))
		const path = { parameter: 'nrpn:49', midiChannel, note: input }
		try {
			await press('toggleHpf', { input })
			await waitFor(() => {
				const value = instance.protocolState.get(path)
				return value !== undefined && enabled(value) !== original ? true : undefined
			}, 'HPF toggle confirmation')
			expect(enabled(await read('hpfEnabled', channel))).toBe(!original)
		} finally {
			await press('setHpfOnOff', { input, hpf: original })
			expect(enabled(await read('hpfEnabled', channel))).toBe(original)
		}
	})
	write('changes and restores HPF frequency', async () => {
		const original = await read('hpfFrequency', channel)
		if (typeof original !== 'number' || original === 126) {
			throw new Error('Choose an input with a restorable HPF MIDI frequency (Director may skip 126 on Set)')
		}
		const requested = original === 99 || original === 100 ? 80 : 100
		try {
			await press('hpfFrequency', { input, frequency: requested })
			const received = await read('hpfFrequency', channel)
			// Director 2.12 was observed to quantize interior request values down
			// by one (including 100 → 99). Keep that observation visible in the run.
			process.stdout.write(`${target} HPF frequency: requested ${requested}, received ${received}\n`)
			expect([requested, requested - 1]).toContain(received)
		} finally {
			await press('hpfFrequency', { input, frequency: original })
			let restored = await read('hpfFrequency', channel)
			if (restored === original - 1 && original < 127) {
				await press('hpfFrequency', { input, frequency: original + 1 })
				restored = await read('hpfFrequency', channel)
			}
			expect(restored).toBe(original)
		}
	})
	write('changes and restores channel name', async () => {
		await roundTrip<string>(
			'channelName',
			async (name) => press('setChannelName', { ...channel, name }),
			(name) => (name === 'TEST' ? 'CHECK' : 'TEST'),
		)
	})
	write('changes and restores channel colour', async () => {
		await roundTrip<number>(
			'channelColour',
			async (colour) => press('setChannelColour', { ...channel, colour }),
			(colour) => (colour + 1) % 8,
		)
	})
	write('changes and restores main mix assignment', async () => {
		await roundTrip<boolean>(
			'mainAssignment',
			async (assign) => press('assignToMainMix', { ...channel, assign }),
			(value) => !value,
			channel,
			enabled,
		)
	})
	write('changes and restores aux send level', async () => {
		const options = { ...channel, destinationChannelType: 'mono_aux', destinationMonoAux: 0 }
		await roundTrip<number>(
			'sendLevel',
			async (level) => press('auxFxMatrixSendLevel', { ...options, level }),
			alternate,
			options,
		)
	})
	write('changes and restores matrix send level', async () => {
		const options = { ...channel, destinationChannelType: 'mono_matrix', destinationMonoMatrix: 0 }
		await roundTrip<number>(
			'sendLevel',
			async (level) => press('auxFxMatrixSendLevel', { ...options, level }),
			alternate,
			options,
		)
	})
	write('changes and restores group assignment', async () => {
		const options = { ...channel, destinationChannelType: 'mono_group', destinationMonoGroup: 0 }
		await roundTrip<boolean>(
			'inputRouting',
			async (on) => press('inputToGroupAuxOn', { ...options, on }),
			(value) => !value,
			options,
			enabled,
		)
	})
	write('changes and restores aux assignment', async () => {
		const options = { ...channel, destinationChannelType: 'mono_aux', destinationMonoAux: 0 }
		await roundTrip<boolean>(
			'inputRouting',
			async (on) => press('inputToGroupAuxOn', { ...options, on }),
			(value) => !value,
			options,
			enabled,
		)
	})
	write('changes and restores the offline pad state of socket 1', async () => {
		await roundTrip<boolean>(
			'socketPad',
			async (pad) => press('setSocketPreampPad', { pad }),
			(value) => !value,
			{},
			enabled,
		)
	})
	write('changes and restores the offline 48V state of socket 1', async () => {
		await roundTrip<boolean>(
			'socket48v',
			async (phantom) => press('setSocketPreamp48v', { phantom }),
			(value) => !value,
			{},
			enabled,
		)
	})
	it('reconnects and refreshes a subscribed HPF feedback', async () => {
		const expected = await read('hpfEnabled', channel)
		const definition = protocolDefinitions(instance).find(({ id }) => id === 'hpfEnabled')
		if (!definition) throw new Error('Missing HPF definition')
		const path = definition.path(channel)
		instance.protocolState.subscribe('director-reconnect', path, () => definition.path(channel))
		try {
			await instance.configUpdated({ host: '127.0.0.1', target, midiChannel, midiPort: port, useCustomPort: false })
			await waitFor(() => instance.midiSocket?.isConnected || undefined, 'a reconnected TCP socket')
			expect(await waitFor(() => instance.protocolState.get(path), 'a refreshed HPF feedback')).toEqual(expected)
		} finally {
			instance.protocolState.unsubscribe('director-reconnect')
		}
	})
})
