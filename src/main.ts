import {
	InstanceBase,
	InstanceStatus,
	runEntrypoint,
	SomeCompanionConfigField,
	TCPHelper,
} from '@companion-module/base'

import { UpdateActions } from './actions.js'
import { GetConfigFields } from './config.js'
import {
	CUE_LISTS_PER_BANK,
	DEFAULT_MIDI_TCP_PORT,
	EQ_PARAMETER_MIDI_VALUES_FOR_BANDS,
	EQ_TYPES,
	MIXRACK_MIDI_TCP_PORT,
	SCENES_PER_BANK,
	SOCKET_MIDI_NOTE_OFFSETS,
	SURFACE_MIDI_TCP_PORT,
	SYSEX_HEADER,
} from './constants.js'
import { FeedbackHandler } from './FeedbackHandler.js'
import { UpdateFeedbacks } from './feedbacks.js'
import { UpdatePresets } from './presets.js'
import { ProtocolState } from './ProtocolState.js'
import { UpgradeScripts } from './upgrades.js'
import {
	eqGainToMidiValue,
	eqWidthToMidiValue,
	getMidiOffsetsForChannelType,
	preampGainToMidiValue,
	stringToMidiBytes,
} from './utils/index.js'
import { parseDliveModuleConfig } from './validators/index.js'

export class ModuleInstance extends InstanceBase<DLiveModuleConfig> {
	config?: DLiveModuleConfig
	midiSocket?: TCPHelper
	feedbackHandler = new FeedbackHandler(this)
	readonly protocolState = new ProtocolState(this)

	get baseMidiChannel(): number {
		return this.config?.midiChannel ?? 0
	}

	constructor(internal: unknown) {
		super(internal)
	}

	async init(initialConfig: Record<string, unknown>): Promise<void> {
		this.log('info', `Initialising module from config: ${JSON.stringify(initialConfig)}`)
		this.applyConfig(initialConfig)
	}

	async configUpdated(updatedConfig: Record<string, unknown>): Promise<void> {
		this.log('info', `Updating module from config: ${JSON.stringify(updatedConfig)}`)
		this.applyConfig(updatedConfig)
	}

	private applyConfig(config: Record<string, unknown>): void {
		try {
			this.config = parseDliveModuleConfig(config)
		} catch (error) {
			this.config = undefined
			this.destroyMidiSocket()
			this.resetConnectionState()
			this.log('error', `Unable to parse config: ${JSON.stringify(error)}`)
			this.updateStatus(InstanceStatus.BadConfig)
			return
		}

		UpdateActions(this)
		UpdateFeedbacks(this)
		UpdatePresets(this)
		this.initialiseMidi()
	}

	async destroy(): Promise<void> {
		this.log('debug', `Destroying module`)

		// Clear feedback subscriptions
		this.feedbackHandler.clear()
		this.protocolState.reset()
		this.destroyMidiSocket()
	}

	/** Custom methods **/
	/**
	 * Initialises the MIDI TCP connection to the dLive console
	 * Destroys any existing connection before creating a new one
	 */
	/**
	 * Resolves the MIDI TCP port to connect to: the custom port if enabled,
	 * otherwise the standard unencrypted rendezvous port for the connection target
	 */
	get resolvedMidiPort(): number {
		if (!this.config) {
			return DEFAULT_MIDI_TCP_PORT
		}
		if (this.config.useCustomPort) {
			return this.config.midiPort
		}
		return this.config.target === 'surface' ? SURFACE_MIDI_TCP_PORT : MIXRACK_MIDI_TCP_PORT
	}

	initialiseMidi(): void {
		if (!this.config) {
			this.log('error', 'Unable to initialise MIDI, as no config object exists')
			return
		}
		this.destroyMidiSocket()
		this.resetConnectionState()

		const { host } = this.config
		const midiPort = this.resolvedMidiPort
		this.log('info', `Connecting to ${this.config.target} at ${host}:${midiPort}`)
		this.midiSocket = new TCPHelper(host, midiPort)
			.on('status_change', (status, message) => {
				this.updateStatus(status, message)
				if (status !== InstanceStatus.Ok) {
					this.resetConnectionState()
				}
			})
			.on('error', (err) => {
				this.log('error', 'MIDI error: ' + err.message)
			})
			.on('connect', () => {
				this.resetConnectionState()
				this.log('debug', `MIDI Connected to ${host}`)
				// Request current values for all subscribed parameters
				this.feedbackHandler.requestAllSubscribedValues()
				this.protocolState.refresh()
			})
			.on('data', (data) => {
				this.log('debug', `received MIDI data: ${data.toString('hex')}`)
				// Process incoming MIDI data for feedback
				this.feedbackHandler.processMidiData(data)
			})
	}

	private resetConnectionState(): void {
		this.feedbackHandler.resetConnection()
		this.protocolState.reset()
	}

	/**
	 * Sends a MIDI message to the dLive console via TCP
	 * @param midiMessage - Array of MIDI bytes to send
	 */
	async sendMidiToDlive(midiMessage: number[]): Promise<boolean> {
		const socket = this.midiSocket
		if (!socket) {
			this.log('error', 'no midi socket')
			return false
		}
		this.log('debug', `Sending MIDI: ${midiMessage}`)
		try {
			const sent = await socket.send(Buffer.from(midiMessage))
			if (!sent) this.log('debug', 'MIDI command skipped because the console is disconnected')
			return sent && socket === this.midiSocket
		} catch (error) {
			this.log('error', `Error sending MIDI: ${String(error)}`)
			return false
		}
	}

	/**
	 * Requests the current mute status from the console via SysEx Get command
	 * SysEx format: SysEx Header, 0N, 05, 09, CH, F7
	 * @param channelType - The type of channel
	 * @param channelNo - The channel number (0-based)
	 */
	requestMuteStatus(channelType: ChannelType, channelNo: number): void {
		const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
		void this.sendMidiToDlive([
			...SYSEX_HEADER,
			this.baseMidiChannel + midiChannelOffset,
			0x05,
			0x09,
			channelNo + midiNoteOffset,
			0xf7,
		])
		this.log('debug', `Requested mute status for ${channelType}:${channelNo}`)
	}

	/**
	 * Requests the current fader level from the console via SysEx Get command
	 * SysEx format: SysEx Header, 0N, 05, 0B, 17, CH, F7
	 * @param channelType - The type of channel
	 * @param channelNo - The channel number (0-based)
	 */
	requestFaderLevel(channelType: ChannelType, channelNo: number): void {
		const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
		void this.sendMidiToDlive([
			...SYSEX_HEADER,
			this.baseMidiChannel + midiChannelOffset,
			0x05,
			0x0b,
			0x17,
			channelNo + midiNoteOffset,
			0xf7,
		])
		this.log('debug', `Requested fader level for ${channelType}:${channelNo}`)
	}

	requestMainAssignment(channelType: ChannelType, channelNo: number): void {
		const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
		void this.sendMidiToDlive([
			...SYSEX_HEADER,
			this.baseMidiChannel + midiChannelOffset,
			0x05,
			0x0b,
			0x18,
			channelNo + midiNoteOffset,
			0xf7,
		])
	}

	/**
	 * Requests the channel name from the console via SysEx Get command
	 * SysEx format: SysEx Header, 0N, 01, CH, F7
	 * Console responds with: SysEx Header, 0N, 02, CH, Name, F7 (Name = Hex ASCII String)
	 * @param channelType - The type of channel
	 * @param channelNo - The channel number (0-based)
	 */
	requestChannelName(channelType: ChannelType, channelNo: number): void {
		const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
		void this.sendMidiToDlive([
			...SYSEX_HEADER,
			this.baseMidiChannel + midiChannelOffset,
			0x01,
			channelNo + midiNoteOffset,
			0xf7,
		])
		this.log('debug', `Requested channel name for ${channelType}:${channelNo}`)
	}

	/**
	 * Destroys the MIDI TCP socket connection and cleans up resources
	 */
	destroyMidiSocket(): void {
		this.midiSocket?.destroy()
		delete this.midiSocket
	}

	/**
	 * Processes a dLive command and sends the appropriate MIDI message(s)
	 * @param command - The command object containing the command type and parameters
	 */
	async processCommand({ command, params }: DLiveCommand): Promise<void> {
		this.log('debug', `Processing command: ${command} with params ${JSON.stringify(params)}`)

		try {
			switch (command) {
				case 'mute_on': {
					const { channelNo, channelType } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					await this.feedbackHandler.updateAfterSend({ channelType, channelNo, parameter: 'mute' }, true, async () =>
						this.sendMidiToDlive([
							0x90 + this.baseMidiChannel + midiChannelOffset,
							channelNo + midiNoteOffset,
							0x7f,
							channelNo + midiNoteOffset,
							0x00,
						]),
					)
					break
				}

				case 'mute_off': {
					const { channelNo, channelType } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					await this.feedbackHandler.updateAfterSend({ channelType, channelNo, parameter: 'mute' }, false, async () =>
						this.sendMidiToDlive([
							0x90 + this.baseMidiChannel + midiChannelOffset,
							channelNo + midiNoteOffset,
							0x3f,
							channelNo + midiNoteOffset,
							0x00,
						]),
					)
					break
				}

				case 'fader_level': {
					const { channelNo, channelType, level } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					await this.feedbackHandler.updateAfterSend({ channelType, channelNo, parameter: 'fader' }, level, async () =>
						this.sendMidiToDlive([
							0xb0 + this.baseMidiChannel + midiChannelOffset,
							0x63,
							channelNo + midiNoteOffset,
							0x62,
							0x17,
							0x06,
							level,
						]),
					)
					break
				}

				case 'channel_assignment_to_main_mix_on': {
					const { channelNo, channelType } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					await this.feedbackHandler.updateAfterSend(
						{ channelType, channelNo, parameter: 'main_assignment' },
						0x7f,
						async () =>
							this.sendMidiToDlive([
								0xb0 + this.baseMidiChannel + midiChannelOffset,
								0x63,
								channelNo + midiNoteOffset,
								0x62,
								0x18,
								0x06,
								0x7f,
							]),
					)
					break
				}

				case 'channel_assignment_to_main_mix_off': {
					const { channelNo, channelType } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					await this.feedbackHandler.updateAfterSend(
						{ channelType, channelNo, parameter: 'main_assignment' },
						0x3f,
						async () =>
							this.sendMidiToDlive([
								0xb0 + this.baseMidiChannel + midiChannelOffset,
								0x63,
								channelNo + midiNoteOffset,
								0x62,
								0x18,
								0x06,
								0x3f,
							]),
					)
					break
				}

				case 'aux_fx_matrix_send_level': {
					const { channelNo, channelType, destinationChannelNo, destinationChannelType, level } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					const { midiChannelOffset: destinationMidiChannelOffset, midiNoteOffset: destinationMidiNoteOffset } =
						getMidiOffsetsForChannelType(destinationChannelType)
					void this.sendMidiToDlive([
						...SYSEX_HEADER,
						this.baseMidiChannel + midiChannelOffset,
						0x0d,
						channelNo + midiNoteOffset,
						this.baseMidiChannel + destinationMidiChannelOffset,
						destinationChannelNo + destinationMidiNoteOffset,
						level,
						0xf7,
					])
					break
				}

				case 'input_to_group_aux_on': {
					const { channelNo, destinationChannelNo, destinationChannelType, shouldEnable } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType('input')
					const { midiChannelOffset: destinationMidiChannelOffset, midiNoteOffset: destinationMidiNoteOffset } =
						getMidiOffsetsForChannelType(destinationChannelType)
					void this.sendMidiToDlive([
						...SYSEX_HEADER,
						this.baseMidiChannel + midiChannelOffset,
						0x0e,
						channelNo + midiNoteOffset,
						this.baseMidiChannel + destinationMidiChannelOffset,
						destinationChannelNo + destinationMidiNoteOffset,
						shouldEnable ? 0x40 : 0x00,
						0xf7,
					])
					break
				}

				case 'dca_assignment_on': {
					const { channelNo, channelType, dcaNo } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					void this.sendMidiToDlive([
						0xb0 + this.baseMidiChannel + midiChannelOffset,
						0x63,
						channelNo + midiNoteOffset,
						0x62,
						0x40,
						0x06,
						dcaNo + 0x40,
					])
					break
				}

				case 'dca_assignment_off': {
					const { channelNo, channelType, dcaNo } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					void this.sendMidiToDlive([
						0xb0 + this.baseMidiChannel + midiChannelOffset,
						0x63,
						channelNo + midiNoteOffset,
						0x62,
						0x40,
						0x06,
						dcaNo,
					])
					break
				}

				case 'mute_group_assignment_on': {
					const { channelNo, channelType, muteGroupNo } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					void this.sendMidiToDlive([
						0xb0 + this.baseMidiChannel + midiChannelOffset,
						0x63,
						channelNo + midiNoteOffset,
						0x62,
						0x40,
						0x06,
						muteGroupNo + 0x58,
					])
					break
				}

				case 'mute_group_assignment_off': {
					const { channelNo, channelType, muteGroupNo } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					void this.sendMidiToDlive([
						0xb0 + this.baseMidiChannel + midiChannelOffset,
						0x63,
						channelNo + midiNoteOffset,
						0x62,
						0x40,
						0x06,
						muteGroupNo + 0x18,
					])
					break
				}

				case 'set_socket_preamp_gain': {
					const { socketNo, socketType, gain } = params
					const midiNoteOffset = SOCKET_MIDI_NOTE_OFFSETS[socketType]
					const gainMidiValue = preampGainToMidiValue(gain)
					void this.sendMidiToDlive([0xe0 + this.baseMidiChannel, socketNo + midiNoteOffset, gainMidiValue])
					break
				}

				case 'set_socket_preamp_pad': {
					const { socketNo, socketType, shouldEnable } = params
					const midiNoteOffset = SOCKET_MIDI_NOTE_OFFSETS[socketType]
					void this.sendMidiToDlive([
						...SYSEX_HEADER,
						this.baseMidiChannel,
						0x09,
						socketNo + midiNoteOffset,
						shouldEnable ? 0x40 : 0x00,
						0xf7,
					])
					break
				}

				case 'set_socket_preamp_48v': {
					const { socketNo, socketType, shouldEnable } = params
					const midiNoteOffset = SOCKET_MIDI_NOTE_OFFSETS[socketType]
					void this.sendMidiToDlive([
						...SYSEX_HEADER,
						this.baseMidiChannel,
						0x0c,
						socketNo + midiNoteOffset,
						shouldEnable ? 0x40 : 0x00,
						0xf7,
					])
					break
				}

				case 'set_channel_name': {
					const { channelNo, channelType, name } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					void this.sendMidiToDlive([
						...SYSEX_HEADER,
						this.baseMidiChannel + midiChannelOffset,
						0x03,
						channelNo + midiNoteOffset,
						...stringToMidiBytes(name),
						0xf7,
					])
					break
				}

				case 'set_channel_colour': {
					const { channelNo, channelType, colour } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)
					void this.sendMidiToDlive([
						...SYSEX_HEADER,
						this.baseMidiChannel + midiChannelOffset,
						0x06,
						channelNo + midiNoteOffset,
						colour,
						0xf7,
					])
					break
				}

				case 'scene_recall': {
					const { sceneNo } = params
					const sceneBankNo = Math.floor(sceneNo / SCENES_PER_BANK)
					const sceneNoInBank = sceneNo % SCENES_PER_BANK
					void this.sendMidiToDlive([
						0xb0 + this.baseMidiChannel,
						0x00,
						sceneBankNo,
						0xc0 + this.baseMidiChannel,
						sceneNoInBank,
					])
					break
				}

				case 'cue_list_recall': {
					const { recallId } = params
					const recallBankNo = Math.min(0x0f, Math.floor(recallId / CUE_LISTS_PER_BANK))
					const recallIdInBank = recallId % CUE_LISTS_PER_BANK
					void this.sendMidiToDlive([
						0xb0 + this.baseMidiChannel,
						0x00,
						recallBankNo,
						0xc0 + this.baseMidiChannel,
						recallIdInBank,
					])
					break
				}

				case 'go_next_previous':
				case 'action_midi_recall': {
					const { controlNumber, controlValue } = params
					void this.sendMidiToDlive([0xb0 + this.baseMidiChannel, controlNumber, controlValue])
					break
				}

				case 'parametric_eq': {
					const { channelNo, channelType, bandNo, frequency, type, gain, width } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType(channelType)

					const gainMidiValue = eqGainToMidiValue(gain)
					const widthMidiValue = eqWidthToMidiValue(width)
					const typeMidiValue = EQ_TYPES.indexOf(type)

					const parameterMidiValuesForBand = EQ_PARAMETER_MIDI_VALUES_FOR_BANDS[bandNo]

					const messages: number[][] = [
						[
							0xb0 + this.baseMidiChannel + midiChannelOffset,
							0x63,
							channelNo + midiNoteOffset,
							0x62,
							parameterMidiValuesForBand.type,
							0x06,
							typeMidiValue,
						],
						[
							0xb0 + this.baseMidiChannel + midiChannelOffset,
							0x63,
							channelNo + midiNoteOffset,
							0x62,
							parameterMidiValuesForBand.frequency,
							0x06,
							frequency,
						],
						[
							0xb0 + this.baseMidiChannel + midiChannelOffset,
							0x63,
							channelNo + midiNoteOffset,
							0x62,
							parameterMidiValuesForBand.width,
							0x06,
							widthMidiValue,
						],
						[
							0xb0 + this.baseMidiChannel + midiChannelOffset,
							0x63,
							channelNo + midiNoteOffset,
							0x62,
							parameterMidiValuesForBand.gain,
							0x06,
							gainMidiValue,
						],
					]
					messages.forEach((message) => {
						void this.sendMidiToDlive(message)
					})
					break
				}

				case 'hpf_frequency': {
					const { channelNo, frequency } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType('input')
					void this.sendMidiToDlive([
						0xb0 + this.baseMidiChannel + midiChannelOffset,
						0x63,
						channelNo + midiNoteOffset,
						0x62,
						0x30,
						0x06,
						frequency,
					])
					break
				}

				case 'set_hpf_on_off': {
					const { channelNo, shouldEnable } = params
					const { midiChannelOffset, midiNoteOffset } = getMidiOffsetsForChannelType('input')
					const revision = this.protocolState.connectionRevision
					const sent = await this.sendMidiToDlive([
						0xb0 + this.baseMidiChannel + midiChannelOffset,
						0x63,
						channelNo + midiNoteOffset,
						0x62,
						0x31,
						0x06,
						shouldEnable ? 0x40 : 0x00,
					])
					if (sent && revision === this.protocolState.connectionRevision) {
						this.protocolState.verifyHpf(channelNo, shouldEnable)
					} else if (!sent) {
						this.log('warn', `HPF command not sent for input ${channelNo + 1}`)
					}
					break
				}

				case 'set_ufx_global_key': {
					const { key } = params
					void this.sendMidiToDlive([0xb0 + this.baseMidiChannel, 0x0c, key])
					break
				}

				case 'set_ufx_global_scale': {
					const { scale } = params
					void this.sendMidiToDlive([0xb0 + this.baseMidiChannel, 0x0d, scale])
					break
				}

				case 'set_ufx_unit_parameter': {
					// UFX units are assigned an absolute MIDI channel M in the console settings,
					// independent of the base MIDI channel N (spec: "CC message to UFX MIDI channel M")
					const { midiChannel, controlNumber, value } = params
					void this.sendMidiToDlive([0xb0 + midiChannel, controlNumber, value])
					break
				}

				case 'midi_transport': {
					// Standard MIDI Machine Control message: F0 7F <deviceId> 06 <command> F7.
					// The dLive spec lists MMC transport but gives no dLive-specific format,
					// so the all-call device id (7F) is used
					const { transportCommand } = params
					void this.sendMidiToDlive([0xf0, 0x7f, 0x7f, 0x06, transportCommand, 0xf7])
					break
				}
			}
		} catch (error) {
			this.log('error', `Error sending command: ${JSON.stringify(error)}`)
		}
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return GetConfigFields()
	}
}

runEntrypoint(ModuleInstance, UpgradeScripts)
