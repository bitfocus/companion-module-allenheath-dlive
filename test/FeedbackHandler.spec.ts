import { type DLiveParameterPath, FeedbackHandler, pathKey } from '../src/FeedbackHandler.js'
import type { ModuleInstance } from '../src/main.js'

const nextTurn = async () => new Promise<void>((resolve) => setImmediate(resolve))

const input1Mute: DLiveParameterPath = { channelType: 'input', channelNo: 0, parameter: 'mute' }
const input2Mute: DLiveParameterPath = { channelType: 'input', channelNo: 1, parameter: 'mute' }
const input1Fader: DLiveParameterPath = { channelType: 'input', channelNo: 0, parameter: 'fader' }
const input2Fader: DLiveParameterPath = { channelType: 'input', channelNo: 1, parameter: 'fader' }
const monoGroup1Mute: DLiveParameterPath = { channelType: 'mono_group', channelNo: 0, parameter: 'mute' }

describe('pathKey', () => {
	it('should generate the key for a parameter path', () => {
		expect(pathKey(input1Mute)).toBe('input:0:mute')
		expect(pathKey(monoGroup1Mute)).toBe('mono_group:0:mute')
	})
})

describe('FeedbackHandler', () => {
	let feedbackHandler: FeedbackHandler
	let mockModule: jest.Mocked<ModuleInstance>

	beforeEach(() => {
		mockModule = {
			log: jest.fn(),
			checkFeedbacksById: jest.fn(),
			setVariableValues: jest.fn(),
			setVariableDefinitions: jest.fn(),
			sendMidiToDlive: jest.fn(),
			requestChannelName: jest.fn(),
			requestMuteStatus: jest.fn(),
			requestFaderLevel: jest.fn(),
			baseMidiChannel: 0,
		} as unknown as jest.Mocked<ModuleInstance>

		feedbackHandler = new FeedbackHandler(mockModule)
	})

	describe('mapFeedback', () => {
		it('should subscribe to a parameter path', async () => {
			feedbackHandler.mapFeedback('feedback1', input1Mute)

			await nextTurn()
			// Should be called once with both parameter and channel name variables
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledTimes(1)
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledWith([
				{ variableId: 'dlive_input_1_mute', name: 'Input 1 Mute' },
				{ variableId: 'dlive_input_1_name', name: 'Input 1 Name' },
			])
		})

		it('publishes several subscriptions together, with definitions before immediate MIDI values', async () => {
			feedbackHandler.mapFeedback('first', input1Mute)
			feedbackHandler.mapFeedback('second', input1Fader)
			feedbackHandler.mapFeedback('third', input2Mute)
			feedbackHandler.processMidiData(Buffer.from([0x90, 0x00, 0x7f]))
			expect(mockModule.setVariableDefinitions).not.toHaveBeenCalled()
			expect(mockModule.setVariableValues).not.toHaveBeenCalled()
			await nextTurn()
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledTimes(1)
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledWith([
				{ variableId: 'dlive_input_1_mute', name: 'Input 1 Mute' },
				{ variableId: 'dlive_input_1_fader', name: 'Input 1 Fader' },
				{ variableId: 'dlive_input_2_mute', name: 'Input 2 Mute' },
				{ variableId: 'dlive_input_1_name', name: 'Input 1 Name' },
				{ variableId: 'dlive_input_2_name', name: 'Input 2 Name' },
			])
			expect(mockModule.setVariableValues).toHaveBeenCalledWith(expect.objectContaining({ dlive_input_1_mute: true }))
			expect(mockModule.setVariableDefinitions.mock.invocationCallOrder[0]).toBeLessThan(
				mockModule.setVariableValues.mock.invocationCallOrder[0],
			)
		})

		it('should not subscribe twice to the same path', () => {
			feedbackHandler.mapFeedback('feedback1', input1Mute)
			feedbackHandler.mapFeedback('feedback1', input1Mute)

			expect(mockModule.requestMuteStatus).toHaveBeenCalledTimes(1)
		})

		it('should track multiple subscriptions to the same path', async () => {
			feedbackHandler.mapFeedback('feedback1', input1Mute)
			feedbackHandler.mapFeedback('feedback2', input1Mute)

			await nextTurn()
			// Should only update variables once (for the first subscription)
			// Second subscription increments usage count but doesn't update variables
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledTimes(1)
		})

		it('should handle feedback path changes (re-subscription)', async () => {
			// Subscribe to input 0
			feedbackHandler.mapFeedback('feedback1', input1Mute)

			await nextTurn()
			// Clear mocks to track new calls
			jest.clearAllMocks()

			// Change to input 1 (should unsubscribe from input:0:mute and subscribe to input:1:mute)
			feedbackHandler.mapFeedback('feedback1', input2Mute)

			// Should have logged the change
			expect(mockModule.log).toHaveBeenCalledWith(
				'debug',
				'Feedback feedback1 changing from input:0:mute to input:1:mute',
			)

			// The unsubscribe and replacement are coalesced in one publication.
			await nextTurn()
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledTimes(1)
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledWith([
				{ variableId: 'dlive_input_2_mute', name: 'Input 2 Mute' },
				{ variableId: 'dlive_input_2_name', name: 'Input 2 Name' },
			])
		})
	})

	describe('removeFeedback', () => {
		it('should unsubscribe when all feedbacks are removed', async () => {
			feedbackHandler.mapFeedback('feedback1', input1Mute)
			await nextTurn()
			feedbackHandler.removeFeedback('feedback1', input1Mute)
			await nextTurn()

			// Existing definitions are removed in the next batch.
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledTimes(2)
			// Last call should have empty array
			expect(mockModule.setVariableDefinitions).toHaveBeenLastCalledWith([])
		})

		it('should keep subscription if other feedbacks still need it', async () => {
			feedbackHandler.mapFeedback('feedback1', input1Mute)
			feedbackHandler.mapFeedback('feedback2', input1Mute)
			feedbackHandler.removeFeedback('feedback1', input1Mute)

			await nextTurn()
			// Should still have both variables defined
			expect(mockModule.setVariableDefinitions).toHaveBeenLastCalledWith([
				{ variableId: 'dlive_input_1_mute', name: 'Input 1 Mute' },
				{ variableId: 'dlive_input_1_name', name: 'Input 1 Name' },
			])
		})
	})

	describe('getValue', () => {
		it('should return null for non-existent values', () => {
			const value = feedbackHandler.getValue(input1Mute)
			expect(value).toBeNull()
		})

		it('should return cached value after processing MIDI', () => {
			feedbackHandler.mapFeedback('feedback1', input1Mute)

			// Simulate receiving a mute on message (Note On with velocity >= 0x40)
			const midiData = Buffer.from([0x90, 0x00, 0x7f])
			feedbackHandler.processMidiData(midiData)

			const value = feedbackHandler.getValue(input1Mute)
			expect(value).toBe(true)
		})
	})

	describe('processMidiData', () => {
		beforeEach(async () => {
			feedbackHandler.mapFeedback('feedback1', input1Mute)
			await nextTurn()
		})

		it('should parse Note On message for mute status (muted)', async () => {
			const midiData = Buffer.from([0x90, 0x00, 0x7f]) // Note On, channel 1, note 0, velocity 127
			feedbackHandler.processMidiData(midiData)

			expect(mockModule.checkFeedbacksById).toHaveBeenCalledWith('feedback1')
			await nextTurn()
			expect(mockModule.setVariableValues).toHaveBeenCalledWith(
				expect.objectContaining({
					dlive_input_1_mute: true,
				}),
			)
		})

		it('should parse Note On message for mute status (unmuted)', async () => {
			const midiData = Buffer.from([0x90, 0x00, 0x3f]) // Note On, channel 1, note 0, velocity 63
			feedbackHandler.processMidiData(midiData)

			expect(mockModule.checkFeedbacksById).toHaveBeenCalledWith('feedback1')
			await nextTurn()
			expect(mockModule.setVariableValues).toHaveBeenCalledWith(
				expect.objectContaining({
					dlive_input_1_mute: false,
				}),
			)
		})

		it('should parse Control Change NRPN for fader level', async () => {
			feedbackHandler.mapFeedback('feedback2', input1Fader)

			// NRPN message for fader level (0x64 = 100 decimal = -3.6 dB)
			const midiData = Buffer.from([0xb0, 0x63, 0x00, 0x62, 0x17, 0x06, 0x64])
			feedbackHandler.processMidiData(midiData)

			expect(mockModule.checkFeedbacksById).toHaveBeenCalledWith('feedback2')
			await nextTurn()
			expect(mockModule.setVariableValues).toHaveBeenCalledWith(
				expect.objectContaining({
					dlive_input_1_fader: '-3.6',
				}),
			)
		})

		it('should ignore messages for unsubscribed parameters', async () => {
			await nextTurn()
			// Clear mocks from beforeEach setup (which sets default channel name)
			jest.clearAllMocks()

			// Process message for input channel 1 (we're only subscribed to channel 0)
			const midiData = Buffer.from([0x90, 0x01, 0x7f])
			feedbackHandler.processMidiData(midiData)

			await nextTurn()
			expect(mockModule.checkFeedbacksById).not.toHaveBeenCalled()
			expect(mockModule.setVariableValues).not.toHaveBeenCalled()
		})

		it('should not update if value has not changed', async () => {
			// First update
			const midiData1 = Buffer.from([0x90, 0x00, 0x7f])
			feedbackHandler.processMidiData(midiData1)

			await nextTurn()
			// Clear mocks
			jest.clearAllMocks()

			// Same value again
			const midiData2 = Buffer.from([0x90, 0x00, 0x7f])
			feedbackHandler.processMidiData(midiData2)

			await nextTurn()
			expect(mockModule.checkFeedbacksById).not.toHaveBeenCalled()
			expect(mockModule.setVariableValues).not.toHaveBeenCalled()
		})

		it('should handle different channel types based on MIDI channel offset', async () => {
			// Subscribe to mono group channel 0 (MIDI channel offset 1)
			feedbackHandler.mapFeedback('feedback_group', monoGroup1Mute)

			// Mono group is at MIDI channel 1 (base 0 + offset 1)
			const midiData = Buffer.from([0x91, 0x00, 0x7f])
			feedbackHandler.processMidiData(midiData)

			expect(mockModule.checkFeedbacksById).toHaveBeenCalledWith('feedback_group')
			await nextTurn()
			expect(mockModule.setVariableValues).toHaveBeenCalledWith(
				expect.objectContaining({
					dlive_mono_group_1_mute: true,
				}),
			)
		})
	})

	describe('ensureSubscription', () => {
		it('should create subscription if none exists', async () => {
			const path = input1Fader
			feedbackHandler.ensureSubscription(path)

			await nextTurn()
			// Should have created variable definitions (channel name + parameter)
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledTimes(1)
			expect(mockModule.setVariableDefinitions).toHaveBeenCalledWith([
				{ variableId: 'dlive_input_1_fader', name: 'Input 1 Fader' },
				{ variableId: 'dlive_input_1_name', name: 'Input 1 Name' },
			])
		})

		it('should not create duplicate subscription if already subscribed', async () => {
			const path = input1Fader

			// First subscription
			feedbackHandler.mapFeedback('feedback1', path)
			await nextTurn()
			jest.clearAllMocks()

			// Ensure subscription should not create another
			feedbackHandler.ensureSubscription(path)

			await nextTurn()
			// Should not have called setVariableDefinitions again
			expect(mockModule.setVariableDefinitions).not.toHaveBeenCalled()
		})
	})

	describe('clear', () => {
		it('should clear all subscriptions and cached values', () => {
			feedbackHandler.mapFeedback('feedback1', input1Mute)
			feedbackHandler.mapFeedback('feedback2', input2Fader)

			feedbackHandler.clear()

			expect(mockModule.setVariableDefinitions).toHaveBeenLastCalledWith([])
			expect(feedbackHandler.getValue(input1Mute)).toBeNull()
			expect(feedbackHandler.getValue(input2Fader)).toBeNull()
		})
	})

	describe('fader dB conversion', () => {
		it('should convert MIDI 0 to -inf', async () => {
			feedbackHandler.mapFeedback('feedback1', input1Fader)
			const midiData = Buffer.from([0xb0, 0x63, 0x00, 0x62, 0x17, 0x06, 0x00])
			feedbackHandler.processMidiData(midiData)

			await nextTurn()
			expect(mockModule.setVariableValues).toHaveBeenCalledWith(
				expect.objectContaining({
					dlive_input_1_fader: '-inf',
				}),
			)
		})

		it('should convert MIDI 127 to +10.0 dB', async () => {
			feedbackHandler.mapFeedback('feedback1', input1Fader)
			const midiData = Buffer.from([0xb0, 0x63, 0x00, 0x62, 0x17, 0x06, 0x7f])
			feedbackHandler.processMidiData(midiData)

			await nextTurn()
			expect(mockModule.setVariableValues).toHaveBeenCalledWith(
				expect.objectContaining({
					dlive_input_1_fader: '+10.0',
				}),
			)
		})

		it('should convert MIDI 107 (nominally 0 dB) correctly', async () => {
			feedbackHandler.mapFeedback('feedback1', input1Fader)
			const midiData = Buffer.from([0xb0, 0x63, 0x00, 0x62, 0x17, 0x06, 0x6b])
			feedbackHandler.processMidiData(midiData)

			// MIDI 107 calculates to -0.1 dB due to rounding in the conversion formula
			await nextTurn()
			expect(mockModule.setVariableValues).toHaveBeenCalledWith(
				expect.objectContaining({
					dlive_input_1_fader: '-0.1',
				}),
			)
		})
	})
})
