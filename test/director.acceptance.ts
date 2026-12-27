import type {
	CompanionActionDefinitions,
	CompanionFeedbackDefinitions,
	CompanionOptionValues,
	CompanionPresetDefinitions,
} from '@companion-module/base'

import { SYSEX_HEADER } from '../src/constants.js'
import { ModuleInstance } from '../src/main.js'
import { protocolDefinitions } from '../src/protocolDefinitions.js'
import type { ProtocolValue } from '../src/ProtocolState.js'
import { eqGainToMidiValue, eqWidthToMidiValue, preampGainToMidiValue } from '../src/utils/index.js'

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
const externalChannel = Number(process.env.DLIVE_DIRECTOR_PROBE_CHANNEL ?? (midiChannel >= 11 ? 1 : 16)) - 1
if (!Number.isInteger(midiChannel) || midiChannel < 0 || midiChannel > 11) throw new Error('Choose MIDI channel 1–12')
if (!Number.isInteger(input) || input < 0 || input > 127) throw new Error('Choose test input 1–128')
if (
	!Number.isInteger(externalChannel) ||
	externalChannel < 0 ||
	externalChannel > 15 ||
	(externalChannel >= midiChannel && externalChannel < midiChannel + 5)
) {
	throw new Error('Choose an unused probe channel outside the mixer’s five MIDI channels')
}

function recallPair(value: string | undefined, min: number, max: number): [number, number] | undefined {
	if (!value) return undefined
	const numbers = value.split(',').map(Number)
	if (
		numbers.length !== 2 ||
		numbers[0] === numbers[1] ||
		numbers.some((entry) => !Number.isInteger(entry) || entry < min || entry > max)
	) {
		throw new Error(`Choose two distinct recall numbers in the range ${min}–${max}`)
	}
	return [numbers[0], numbers[1]]
}
const scenes = recallPair(process.env.DLIVE_DIRECTOR_SCENES, 1, 500)
const cues = recallPair(process.env.DLIVE_DIRECTOR_CUES, 0, 1999)
const unusedRecallIds = recallPair(process.env.DLIVE_DIRECTOR_UNUSED_RECALL_IDS, 0, 499)
const eventBaselineEnabled = writeEnabled && process.env.DLIVE_DIRECTOR_EVENT_BASELINE === '1'
const surfaceProbeCC =
	process.env.DLIVE_DIRECTOR_SURFACE_CC === undefined ? undefined : Number(process.env.DLIVE_DIRECTOR_SURFACE_CC)
if (surfaceProbeCC !== undefined && (!Number.isInteger(surfaceProbeCC) || surfaceProbeCC < 0 || surfaceProbeCC > 127)) {
	throw new Error('Choose an unused Surface MIDI CC number from 0–127')
}

interface RecallMarker {
	query: string
	options: CompanionOptionValues
	values: [ProtocolValue, ProtocolValue]
}
function getRecallMarkers(): RecallMarker[] {
	const raw = process.env.DLIVE_DIRECTOR_RECALL_MARKER
	if (!raw) return []
	const parsed = JSON.parse(raw) as RecallMarker | RecallMarker[]
	const markers = Array.isArray(parsed) ? parsed : [parsed]
	if (
		!markers.length ||
		markers.some(
			(marker) =>
				!marker ||
				typeof marker.query !== 'string' ||
				!marker.options ||
				!Array.isArray(marker.values) ||
				marker.values.length !== 2 ||
				marker.values[0] === marker.values[1],
		)
	) {
		throw new Error('Provide a recall marker with a query, options and two different expected values')
	}
	return markers
}
const recallMarkers = getRecallMarkers()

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

async function connect(target: ConnectionTarget): Promise<DirectorInstance> {
	const instance = new DirectorInstance({})
	const port = target === 'mixrack' ? 51325 : 51328
	try {
		await instance.init({ host: '127.0.0.1', target, midiChannel, midiPort: port, useCustomPort: false })
		await waitFor(() => instance.midiSocket?.isConnected || undefined, `a TCP connection to ${target}`)
		return instance
	} catch (error) {
		await instance.destroy()
		throw error
	}
}

const hex = (bytes: number[]): string => bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' ')

async function verifyFeedback(
	receiver: DirectorInstance,
	id: string,
	overrides: CompanionOptionValues,
	expected: ProtocolValue,
	matches = true,
): Promise<void> {
	const feedback = receiver.feedbacks[id]
	if (!feedback || feedback.type !== 'boolean') throw new Error(`Missing feedback ${id}`)
	const event = {
		type: 'boolean' as const,
		id: 'director-feedback',
		controlId: 'director-test',
		feedbackId: id,
		options: { ...defaults(feedback.options), ...overrides, expected },
	}
	const context = { parseVariablesInString: async (text: string) => text }
	try {
		expect(await feedback.callback(event, context)).toBe(matches)
	} finally {
		await feedback.unsubscribe?.(event, context)
	}
}

async function waitForEvent(
	receiver: DirectorInstance,
	id: string,
	options: CompanionOptionValues,
	expected: ProtocolValue,
): Promise<void> {
	const definition = protocolDefinitions(receiver).find((candidate) => candidate.id === id)
	if (!definition) throw new Error(`Missing event definition ${id}`)
	const path = definition.path({ ...defaults(definition.options), ...options })
	const wireExpected =
		id === 'customMidi' && typeof expected === 'string' ? expected.replace(/\s+/g, '').toLowerCase() : expected
	await waitFor(() => (receiver.protocolState.get(path) === wireExpected ? true : undefined), `${id} event ${expected}`)
	await verifyFeedback(receiver, `protocol_${id}`, options, expected)
}

describe.each(targets)('Director $target on localhost:$port', ({ target, port }) => {
	let instance: DirectorInstance
	let peer: DirectorInstance
	const channel: CompanionOptionValues = { channelType: 'input', input }
	const write = writeEnabled ? it : it.skip

	beforeAll(async () => {
		instance = await connect(target)
		if (writeEnabled) peer = await connect(target === 'mixrack' ? 'surface' : 'mixrack')
	})
	afterAll(async () => {
		await peer?.destroy()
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
	async function verifyQuery(id: string, overrides: CompanionOptionValues): Promise<void> {
		const definition = protocolDefinitions(instance).find((candidate) => candidate.id === id)
		if (!definition) throw new Error(`Missing definition ${id}`)
		const value = await read(id, overrides)
		const expected = definition.boolean && typeof value === 'number' ? value >= 64 : value
		await verifyFeedback(instance, `protocol_${id}`, overrides, expected)
	}
	it.each(queryIds)('queries %s and evaluates received-state feedback', async (id) => {
		await verifyQuery(id, id.startsWith('socket') ? {} : channel)
	})
	it.each(Array.from({ length: 15 }, (_, index) => 0x1b + index))(
		'queries the additional PEQ parameter %i',
		async (parameter) => {
			await verifyQuery('peq', { ...channel, parameter })
		},
	)
	it('executes custom MIDI Get and evaluates the received mute and note-release feedbacks', async () => {
		const muted = await read('muteStatus', channel)
		instance.protocolState.reset()
		await press('customMidi', { message: hex([...SYSEX_HEADER, midiChannel, 5, 9, input, 0xf7]) })
		await waitForEvent(instance, 'muteStatus', channel, muted)
		// Director sends the status Note On followed by its zero-velocity release.
		// The note feedback intentionally reports the last observed note velocity.
		await waitForEvent(instance, 'midiNote', { midiChannel: midiChannel + 1, note: input }, 0)
	})
	it('gates target-specific actions on the wrong endpoint', async () => {
		const send = jest.spyOn(instance, 'sendMidiToDlive')
		try {
			if (target === 'surface') await press('recallScene')
			else for (const id of ['recallCueList', 'goNextPrevious', 'actionMidiRecall']) await press(id)
			expect(send).not.toHaveBeenCalled()
		} finally {
			send.mockRestore()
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

	it.each([
		{ query: 'muteStatus', feedbackId: 'channel_muted', parameter: 'mute' as const },
		{ query: 'faderValue', feedbackId: 'fader_level', parameter: 'fader' as const },
		{ query: 'mainAssignment', feedbackId: 'main_assignment', parameter: 'main_assignment' as const },
	])('evaluates existing $feedbackId feedback from a fresh subscription', async ({ query, feedbackId, parameter }) => {
		const reported = await read(query, channel)
		const feedback = instance.feedbacks[feedbackId]
		if (!feedback || feedback.type !== 'boolean') throw new Error(`Missing ${feedbackId}`)
		const event = {
			type: 'boolean' as const,
			id: 'legacy-feedback',
			controlId: 'director-test',
			feedbackId,
			options: {
				...defaults(feedback.options),
				...channel,
				...(parameter === 'fader' ? { condition: 'eq', level: reported } : {}),
			},
		}
		const context = { parseVariablesInString: async (text: string) => text }
		instance.feedbackHandler.resetConnection()
		try {
			await feedback.subscribe?.(event, context)
			await waitFor(
				() => instance.feedbackHandler.getValue({ channelType: 'input', channelNo: input, parameter }) ?? undefined,
				`${feedbackId} value`,
			)
			expect(await feedback.callback(event, context)).toBe(parameter === 'fader' || enabled(reported))
		} finally {
			await feedback.unsubscribe?.(event, context)
		}
	})

	write('relays a UFX parameter CC on an unused MIDI channel and evaluates CC feedback', async () => {
		peer.protocolState.reset()
		const options = { midiChannel: externalChannel + 1, controlNumber: 119, controlValue: 42 }
		await press('setUfxUnitParameter', options)
		await waitForEvent(peer, 'midiCC', options, 42)
		await waitForEvent(peer, 'customMidi', {}, hex([0xb0 + externalChannel, 119, 42]))
	})
	write('relays a custom MIDI note on and off and evaluates note feedback', async () => {
		peer.protocolState.reset()
		const options = { midiChannel: externalChannel + 1, note: 126 }
		try {
			await press('customMidi', { message: hex([0x90 + externalChannel, 126, 64]) })
			await waitForEvent(peer, 'midiNote', options, 64)
		} finally {
			await press('customMidi', { message: hex([0x80 + externalChannel, 126, 0]) })
			await waitForEvent(peer, 'midiNote', options, 0)
		}
	})
	write('relays MIDI Machine Control Stop and evaluates MMC feedback', async () => {
		peer.protocolState.reset()
		await press('midiTransport', { transport: 1 })
		await waitForEvent(peer, 'mmc', {}, 1)
	})

	const eventBaseline = eventBaselineEnabled ? it : it.skip
	eventBaseline('assigns and unassigns the test input to DCA 24, observing both membership events', async () => {
		const options = { ...channel, destinationDca: 23 }
		const feedbackOptions = { ...channel, member: 24 }
		const set = async (assign: boolean): Promise<void> => {
			peer.protocolState.reset()
			await press('dcaAssign', { ...options, assign })
			await waitForEvent(peer, 'dcaAssignment', feedbackOptions, assign)
		}
		try {
			await set(false)
			await set(true)
		} finally {
			await set(false)
		}
	})
	eventBaseline('assigns and unassigns the test input to Mute Group 8, observing both membership events', async () => {
		const options = { ...channel, destinationMuteGroup: 7 }
		const feedbackOptions = { ...channel, member: 8 }
		const set = async (assign: boolean): Promise<void> => {
			peer.protocolState.reset()
			await press('muteGroupAssign', { ...options, assign })
			await waitForEvent(peer, 'muteGroupAssignment', feedbackOptions, assign)
		}
		try {
			await set(false)
			await set(true)
		} finally {
			await set(false)
		}
	})
	eventBaseline('changes UFX global key and observes the received key, returning to C', async () => {
		const set = async (key: number): Promise<void> => {
			peer.protocolState.reset()
			await press('setUfxGlobalKey', { key })
			await waitForEvent(peer, 'ufxKey', {}, key)
		}
		try {
			await set(0)
			await set(7)
		} finally {
			await set(0)
		}
	})
	eventBaseline('changes UFX global scale and observes the received scale, returning to Major', async () => {
		const set = async (scale: number): Promise<void> => {
			peer.protocolState.reset()
			await press('setUfxGlobalScale', { scale })
			await waitForEvent(peer, 'ufxScale', {}, scale)
		}
		try {
			await set(0)
			await set(1)
		} finally {
			await set(0)
		}
	})
	const surfaceProbe = writeEnabled && target === 'surface' && surfaceProbeCC !== undefined ? it : it.skip
	surfaceProbe('relays the Go/Next/Previous and Action MIDI Recall CCs to a MixRack listener', async () => {
		if (surfaceProbeCC === undefined) throw new Error('Missing unused Surface probe CC')
		for (const [id, controlValue] of [
			['goNextPrevious', 41],
			['actionMidiRecall', 42],
		] as const) {
			peer.protocolState.reset()
			await press(id, { controlNumber: surfaceProbeCC, controlValue })
			await waitForEvent(peer, 'midiCC', { midiChannel: midiChannel + 1, controlNumber: surfaceProbeCC }, controlValue)
		}
	})

	async function restoreRaw(
		query: string,
		overrides: CompanionOptionValues,
		original: number,
		send: (value: number) => Promise<boolean>,
		tolerance = 2,
	): Promise<void> {
		let last: ProtocolValue | undefined
		for (const offset of [0, 1, -1, 2, -2].filter((offset) => Math.abs(offset) <= tolerance)) {
			const candidate = original + offset
			if (candidate < 0 || candidate > 127) continue
			if (!(await send(candidate))) throw new Error(`Failed to restore ${query}`)
			last = await read(query, overrides)
			if (last === original) return
		}
		throw new Error(`Could not restore ${query}: expected ${original}, received ${last}`)
	}
	write('changes and restores preamp gain on offline socket 1', async () => {
		const original = await read('socketGain')
		if (typeof original !== 'number') throw new Error('Missing original numeric socket gain')
		const gain = original === preampGainToMidiValue(20) ? 30 : 20
		try {
			await press('setSocketPreampGain', { gain })
			const received = await read('socketGain')
			process.stdout.write(`${target} preamp gain: requested ${preampGainToMidiValue(gain)}, received ${received}\n`)
			expect(
				typeof received === 'number' ? Math.abs(received - preampGainToMidiValue(gain)) : Infinity,
			).toBeLessThanOrEqual(1)
		} finally {
			await restoreRaw('socketGain', {}, original, async (value) =>
				instance.sendMidiToDlive([0xe0 + midiChannel, 0, value]),
			)
		}
	})
	const writeEach = writeEnabled ? it.each : it.skip.each
	writeEach([0, 1, 2, 3])('changes and restores all four PEQ parameters in band %i', async (band) => {
		const parameters = Array.from({ length: 4 }, (_, index) => 0x1a + band * 4 + index)
		const originals: number[] = []
		for (const parameter of parameters) {
			const value = await read('peq', { ...channel, parameter })
			if (typeof value !== 'number') throw new Error(`Missing original PEQ parameter ${parameter}`)
			originals.push(value)
		}
		const requested = [0, 72, eqWidthToMidiValue(1), eqGainToMidiValue(3)]
		const failures: unknown[] = []
		try {
			await press('parametricEq', {
				...channel,
				band,
				band0Type: 'bell',
				band3Type: 'bell',
				[`band${band}Frequency`]: 72,
				[`band${band}Width`]: 1,
				[`band${band}Gain`]: 3,
			})
			const values: ProtocolValue[] = []
			for (const parameter of parameters) values.push(await read('peq', { ...channel, parameter }))
			process.stdout.write(
				`${target} PEQ band ${band + 1}: requested ${requested.join(',')}, received ${values.join(',')}\n`,
			)
			expect(values[0]).toBe(requested[0])
			expect(values[2]).toBe(requested[2])
			for (const index of [1, 3])
				expect(
					typeof values[index] === 'number' ? Math.abs(Number(values[index]) - requested[index]) : Infinity,
				).toBeLessThanOrEqual(1)
		} catch (error) {
			failures.push(error)
		}
		for (const [index, parameter] of parameters.entries()) {
			try {
				await restoreRaw(
					'peq',
					{ ...channel, parameter },
					originals[index],
					async (value) => instance.sendMidiToDlive([0xb0 + midiChannel, 0x63, input, 0x62, parameter, 6, value]),
					index === 0 || index === 2 ? 0 : 2,
				)
			} catch (error) {
				failures.push(error)
			}
		}
		if (failures.length)
			throw new AggregateError(
				failures,
				`PEQ band ${band + 1} test or restoration failed; original values ${originals.join(',')}`,
			)
	})

	const recallIds = target === 'mixrack' ? scenes : cues
	const recall = writeEnabled && recallIds ? it : it.skip
	recall(
		'recalls both configured memories and verifies a received bank/program event, then restores the first',
		async () => {
			if (!recallIds) throw new Error('Missing recall fixture')
			const receiver = await connect(target)
			const id = target === 'mixrack' ? 'scene' : 'cue'
			const invoke = async (number: number, index: 0 | 1): Promise<void> => {
				receiver.protocolState.reset()
				await press(
					target === 'mixrack' ? 'recallScene' : 'recallCueList',
					target === 'mixrack' ? { scene: number - 1 } : { recallId: number },
				)
				await waitForEvent(receiver, id, {}, number)
				if (recallMarkers.length) {
					await delay(300)
					for (const marker of recallMarkers) {
						const actual = await read(marker.query, marker.options)
						process.stdout.write(`${target} ${id} ${number}: ${marker.query} = ${actual}\n`)
						expect(actual).toEqual(marker.values[index])
					}
				}
			}
			try {
				if (recallMarkers.length) await invoke(recallIds[0], 0)
				await invoke(recallIds[1], 1)
			} finally {
				try {
					await invoke(recallIds[0], 0)
				} finally {
					await receiver.destroy()
				}
			}
		},
	)
	const unusedRecall = writeEnabled && unusedRecallIds ? it : it.skip
	unusedRecall(
		'sends correct bank/program bytes for empty memories and characterizes any received recall event',
		async () => {
			if (!unusedRecallIds) throw new Error('Missing unused recall IDs')
			const receiver = await connect(target)
			const send = jest.spyOn(instance, 'sendMidiToDlive')
			const kind = target === 'surface' ? 'cue' : 'scene'
			try {
				for (const recallId of unusedRecallIds) {
					const bank = Math.floor(recallId / 128)
					const program = recallId % 128
					receiver.protocolState.reset()
					peer.protocolState.reset()
					send.mockClear()
					await press(
						target === 'surface' ? 'recallCueList' : 'recallScene',
						target === 'surface' ? { recallId } : { scene: recallId },
					)
					expect(send).toHaveBeenCalledWith([0xb0 + midiChannel, 0, bank, 0xc0 + midiChannel, program])
					// Director may echo bank/program messages even for empty memories.
					// Observe both endpoints and keep the distinction from execution visible.
					await delay(300)
					for (const [listener, parameter] of [
						[receiver, kind],
						[peer, kind === 'scene' ? 'cue' : 'scene'],
					] as const) {
						const expected = parameter === 'scene' ? recallId + 1 : recallId
						const observed = listener.protocolState.get({ parameter, midiChannel })
						process.stdout.write(`${target} empty recall ${recallId}: ${parameter} event ${observed ?? 'none'}\n`)
						if (observed !== undefined) expect(observed).toBe(expected)
						await verifyFeedback(listener, `protocol_${parameter}`, {}, expected, observed !== undefined)
					}
				}
			} finally {
				send.mockRestore()
				await receiver.destroy()
			}
		},
	)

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
