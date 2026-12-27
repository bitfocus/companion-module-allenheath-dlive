import { type DLiveParameterPath, FeedbackHandler } from '../src/FeedbackHandler.js'
import type { ModuleInstance } from '../src/main.js'

const nextTurn = async () => new Promise<void>((resolve) => setImmediate(resolve))

const input = (channelNo: number, parameter: DLiveParameterPath['parameter'] = 'mute'): DLiveParameterPath => ({
	channelType: 'input',
	channelNo,
	parameter,
})

describe('channel name subscription lifecycle', () => {
	let handler: FeedbackHandler
	let values: Map<string, unknown>
	let definitions: Set<string>
	let requestName: jest.Mock

	beforeEach(() => {
		values = new Map()
		definitions = new Set()
		requestName = jest.fn()
		handler = new FeedbackHandler({
			baseMidiChannel: 0,
			log: jest.fn(),
			checkFeedbacksById: jest.fn(),
			requestChannelName: requestName,
			requestMuteStatus: jest.fn(),
			requestFaderLevel: jest.fn(),
			// Model Companion removing values for undefined variables, on API 1 or API 2.
			setVariableDefinitions: (next: unknown) => {
				definitions = new Set(
					Array.isArray(next)
						? next.map((definition: { variableId: string }) => definition.variableId)
						: Object.keys(next as object),
				)
				for (const id of values.keys()) if (!definitions.has(id)) values.delete(id)
			},
			setVariableValues: (next: Record<string, unknown>) => {
				for (const [id, value] of Object.entries(next)) if (definitions.has(id)) values.set(id, value)
			},
		} as unknown as ModuleInstance)
	})

	const nameId = (channelNo: number): string => `dlive_input_${channelNo + 1}_name`
	const receiveName = (channelNo: number, name: string): void => {
		handler.processMidiData(
			Buffer.from([0xf0, 0, 0, 0x1a, 0x50, 0x10, 1, 0, 0, 2, channelNo, ...Buffer.from(name), 0xf7]),
		)
	}

	it('requests and restores the name after switching channel 1 -> 2 -> 1', async () => {
		handler.mapFeedback('button', input(0))
		receiveName(0, 'Kick In')
		await nextTurn()
		expect(values.get(nameId(0))).toBe('Kick In')
		handler.mapFeedback('button', input(1))
		await nextTurn()
		expect(definitions.has(nameId(0))).toBe(false)
		handler.mapFeedback('button', input(0))
		expect(requestName.mock.calls).toEqual([
			['input', 0],
			['input', 1],
			['input', 0],
		])
		await nextTurn()
		expect(values.get(nameId(0))).toBe('IP 1')
		receiveName(0, 'Kick Renamed')
		await nextTurn()
		expect(values.get(nameId(0))).toBe('Kick Renamed')
	})

	it('requests the name again after the last subscription is removed and recreated', async () => {
		handler.mapFeedback('original', input(0))
		receiveName(0, 'Kick In')
		handler.removeFeedback('original')
		await nextTurn()
		expect(values.has(nameId(0))).toBe(false)
		handler.mapFeedback('replacement', input(0))
		expect(requestName).toHaveBeenCalledTimes(2)
		await nextTurn()
		expect(values.get(nameId(0))).toBe('IP 1')
		receiveName(0, 'Kick In')
		await nextTurn()
		expect(values.get(nameId(0))).toBe('Kick In')
	})

	it.each(['mute', 'fader'] as const)(
		'retains a shared name while another %s subscription remains',
		async (parameter) => {
			handler.mapFeedback('first', input(0))
			handler.mapFeedback('second', input(0, parameter))
			receiveName(0, 'Kick In')
			handler.mapFeedback('first', input(1))
			await nextTurn()
			expect(values.get(nameId(0))).toBe('Kick In')
			handler.mapFeedback('first', input(0))
			expect(requestName).toHaveBeenCalledTimes(2)
			await nextTurn()
			expect(values.get(nameId(0))).toBe('Kick In')
			handler.removeFeedback('first')
			await nextTurn()
			expect(values.get(nameId(0))).toBe('Kick In')
			handler.removeFeedback('second')
			await nextTurn()
			expect(definitions.has(nameId(0))).toBe(false)
		},
	)

	it('replaces old console names with channel labels until the new console replies', async () => {
		handler.mapFeedback('button', input(0))
		receiveName(0, 'Old Name')
		await nextTurn()
		expect(values.get(nameId(0))).toBe('Old Name')
		handler.resetConnection()
		expect(values.get(nameId(0))).toBe('IP 1')
		receiveName(0, 'New Name')
		expect(values.get(nameId(0))).toBe('New Name')
	})

	it('requests each subscribed channel name once when connection state is refreshed', async () => {
		handler.mapFeedback('button', input(0))
		handler.mapFeedback('fader', input(0, 'fader'))
		receiveName(0, 'Old Name')
		requestName.mockClear()
		handler.requestAllSubscribedValues()
		expect(requestName.mock.calls).toEqual([['input', 0]])
		receiveName(0, 'New Name')
		await nextTurn()
		expect(values.get(nameId(0))).toBe('New Name')
	})
})
