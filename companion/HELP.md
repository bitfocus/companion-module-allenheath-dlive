# Allen & Heath dLive Module for Companion

## Connecting to the dLive

The connection accepts the following parameters:

#### Connect To

Whether to connect to the MixRack or the Surface. Some functions are device specific in the dLive MIDI protocol:

- **MixRack only**: Recall Scene
- **Surface only**: Recall Cue, Go Next/Previous, Action MIDI Recall

Saved buttons keep their action when you change the connection target. If a target-specific action runs on the wrong device type, Companion logs a warning and sends no MIDI. Select a connection to the required target in the button's action settings.

The preset browser offers one recall template for each supported target. Scene recall defaults to Scene 1 and cue recall defaults to ID 0. To select a different scene or cue, edit the action and button text. Both actions offer the full range.

Saved connections upgraded from v1.0.1 use the previous standard port to infer the target. With a custom port, verify Connect To before using target-specific actions or feedbacks.

#### Target IP

The IP address of the dLive device. By default this is `192.168.1.70` for a MixRack and `192.168.1.71` for a surface.

#### Use Custom MIDI Port

When unchecked, the standard unencrypted MIDI TCP rendezvous port is used automatically: `51325` for a MixRack and `51328` for a surface. Check this to enter a custom port instead. The TLS/SSL encrypted ports (`51327`/`51329`) are not supported.

#### Main MIDI Channels

The MIDI channels used to control the console. By default this is `1 to 5` but can be changed in the console settings.

## Actions

This module provides control actions and explicit Get actions for the Allen & Heath dLive MIDI over TCP/IP protocol V2.0. The specification can be found [here](https://www.allen-heath.com/content/uploads/2024/06/dLive-MIDI-Over-TCP-Protocol-V2.0.pdf).

The following actions are supported:
|Action|Description|Parameters|
|---|---|---|
|Mute|Mute or unmute a channel|Channel Type, Channel Number, Mute|
|Mute Toggle|Toggle mute state of a channel **(requires console feedback)**|Channel Type, Channel Number|
|Fader Level|Set the fader level of a channel|Channel Type, Channel Number, Level|
|Fader Level Increment|Increment the fader level by a specific dB amount **(requires console feedback)**|Channel Type, Channel Number, Increment Amount|
|Fader Level Decrement|Decrement the fader level by a specific dB amount **(requires console feedback)**|Channel Type, Channel Number, Decrement Amount|
|Assign Channel to Main Mix|Assign a channel to the main mix|Channel Type, Channel Number, Assign|
|Set Send Level|Set the send level from a channel to an aux / fx send / matrix|Channel Type, Channel Number, Destination Channel Type, Destination Channel Number, Level|
|Assign Input to Group / Aux / Matrix|Assign or unassign an input to a group, aux or matrix|Input Channel, Destination Channel Type, Destination Channel Number, Assign|
|Assign Channel to DCA|Assign a channel to a DCA|Channel Type, Channel Number, DCA, Assign|
|Assign Channel to Mute Group|Assign a channel to a mute group|Channel Type, Channel Number, Mute Group, Assign|
|Set Socket Preamp Gain|Set the preamp gain of a MixRack or DX card socket|Socket Type, Socket Number, Gain|
|Set Socket Preamp Pad|Enable or disable the pad of a MixRack or DX card socket|Socket Type, Socket Number, Pad|
|Set Socket Preamp 48v|Enable or disable 48v of a MixRack or DX card socket|Socket Type, Socket Number, 48v|
|Set Channel Name|Set the name of a channel|Channel Type, Channel Number, Name|
|Set Channel Colour|Set the colour of a channel|Channel Type, Channel Number, Colour|
|Recall Scene (MixRack only)|Recall a scene|Scene Number|
|Recall Cue (Surface only)|Recall a cue from the cue list by recall ID|Recall ID|
|Go Next/Previous (Surface only)|Trigger the Go/Next/Previous action using the MIDI CC messages defined in the console settings|Control Number, Control Value|
|Action MIDI Recall (Surface only)|Trigger a surface Action (e.g. PAFL, Toggle Tuner) using the MIDI CC message set for it in the console Action MIDI Recall settings|Control Number, Control Value|
|Parametric EQ|Set the type, frequency, width and gain of a parametric EQ band|Channel Type, Channel Number, Band, Type, Frequency, Width, Gain|
|Set HPF Frequency|Set the high pass filter frequency of an input channel|Input Channel, Frequency|
|Toggle HPF|Switch an input high pass filter to the opposite state using a fresh console reply|Input Channel|
|Set HPF On/Off|Enable or disable the high pass filter of an input channel|Input Channel, HPF|
|Set UFX Global Key|Set the global key for all UFX units|Key|
|Set UFX Global Scale|Set the global scale for all UFX units|Scale|
|Set UFX Unit Parameter|Set a UFX parameter using the MIDI channel and control message defined in the console settings|MIDI Channel, Control Number, Control Value|
|MIDI Transport|Send a MIDI Machine Control (MMC) transport command (standard MMC message with the all-call device id; the dLive protocol lists MMC transport without a dLive-specific format)|Command|

### Important Note: Feedback-Dependent Actions

The **Mute Toggle**, **Fader Level Increment**, and **Fader Level Decrement** actions require knowledge of the current console state to work properly. These actions:

1. **Automatically subscribe** to the parameter when first used
2. **Request the current value** from the console via SysEx "Get" commands if not already cached
3. **Calculate the new value** based on the current state

**How It Works:**

- On **first press** after connection: The action requests the current value from the console and waits briefly (up to 1 second) for the reply, then performs the action.
- On **subsequent presses**: The action performs immediately using the cached value.
- If the console does not reply within the timeout (e.g. the connection is down), the action is skipped and a warning is logged.

**Alternative:** If you configure a feedback for the parameter (e.g., "Channel Muted" or "Fader Level"), the value will already be cached and the first press will work immediately.

## Button presets

When you change a preset's target, update the **action, feedback and button text** together. Companion copies these settings separately. For example, to move an assignment from Input 1 → Aux 1 to Input 8 → Aux 3, change both numbers in the action and the label. For a fader or mute button, also change the channel number in the variable references, such as `$(dLive:dlive_input_8_name)`.

- **Recall Scene** (MixRack) defaults to Scene 1. **Recall Cue** (Surface) defaults to recall ID 0. To recall a different scene or cue, edit the action and button text.
- **Assignments** includes separate assign and unassign buttons for Input 1 to the main mix, DCA 1, mute group 1, and the first mono or stereo group, aux or matrix. Matrix assignment behavior depends on the console and remains to be verified on hardware.
- **Fader Steps** adjusts the first channel of each fader-capable type by ±1 dB. When changing channels, update the action, feedback and button text together.
- **Filters** includes an HPF toggle for Input 1. The button turns green when the console reports that the filter is enabled. Each toggle requests its current state and skips the Set when the input does not reply within one second. Rapid presses on the same input wait for the preceding command and its readback. To retarget the button, change its action, feedback and text together.
- **Preamps** provides separate on and off buttons for MixRack socket 1 by default. Check the socket and connected equipment before using the 48V buttons.
- **UFX** includes all 12 global keys, both scales and a unit parameter template. Match the MIDI channel and CC settings to your unit before use.
- **MIDI** includes a custom message template and, on Surface connections, Action MIDI Recall. Edit the example bytes or CC number and value to match your setup before pressing the button.

### Choosing a control number for Action MIDI Recall

For new mappings, start with an unused **Control Number from 102 to 119**. MIDI 1.0 leaves this range undefined. Check the Surface's Action MIDI Recall table and the Go, Next and Previous mappings under **Utility → Control → MIDI** for conflicts. Avoid control numbers 120–127, which MIDI reserves for channel mode messages. The **Control Value** can be any number from 0 to 127.

On dLive firmware 2.11 or later, open **Surface → Control → Actions → MIDI Recall** and match the action's number and value in Companion. For example, control number **105** and value **127** send `B0 69 7F` when Main MIDI Channels is set to 1–5. Check that the first number in the Surface's MIDI Recall column matches the first channel of the range selected in Companion.

## Feedbacks

The module provides real-time feedback from the console, allowing button states to reflect the current console state. The console must be configured to send MIDI feedback for this to work.

The following feedbacks are supported:

| Feedback            | Description                                                                      | Parameters                                     |
| ------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------- |
| Channel Muted       | Indicates if a channel is muted (red background when active)                     | Channel Type, Channel Number                   |
| Fader Level         | Indicates if a fader meets a specified condition                                 | Channel Type, Channel Number, Condition, Level |
| Main Mix Assignment | Indicates if a channel is assigned to the main mix (blue background when active) | Channel Type, Channel Number                   |

### How Feedbacks Work

1. The module listens for incoming MIDI messages from the console
2. When a subscribed parameter changes, the module updates the feedback state
3. Button appearances change automatically based on the feedback state
4. Multiple feedbacks can subscribe to the same parameter efficiently

## Variables

To display a mixer value, add **Channel Muted**, **Fader Level** or **Main Mix Assignment** feedback for that channel. Each creates a parameter variable and a shared channel name. The additional readback feedbacks below do not create variables.

### Variable Naming Convention

For a connection labelled `dLive`, use `$(dLive:dlive_channelType_channelNo_parameter)`. Replace `dLive` with your connection label if it differs.

The channel numbers in variable names match the dLive console numbering (1-based).

Examples:

- `$(dLive:dlive_input_1_name)` - Name of input channel 1, available whenever a feedback subscribes to that channel
- `$(dLive:dlive_input_1_mute)` - Mute status of input channel 1 (true/false)
- `$(dLive:dlive_input_1_fader)` - Fader level of input channel 1 (displayed in dB, e.g., "+5.0", "-12.3", "-inf")
- `$(dLive:dlive_main_1_fader)` - Main mix 1 fader level (displayed in dB)
- `$(dLive:dlive_input_6_main_assignment)` - Main mix assignment status of input channel 6

### How to Use Variables

1. **Create a feedback** for the parameter you want to monitor (e.g., "Channel Muted" for input channel 1)
2. The module **automatically creates** a corresponding variable
3. Use the variable in button text, triggers, or other Companion features
4. The variable value **updates automatically** when the console state changes

Variables disappear when the last subscription ends. Mute Toggle and relative fader actions can also create subscriptions. On disconnect, the module clears parameter values and shows default channel labels until the console replies.

## Tips

- **Test Your Configuration**: Use Companion's module debug logging to verify MIDI communication
- **Console Setup**: Ensure the dLive console is configured to send MIDI feedback messages
- **Feedback Performance**: Multiple feedbacks for the same parameter share a single subscription for efficiency
- **Variable Updates**: Variables update in real-time as the console state changes

## Additional protocol actions and feedback

Explicit Get actions cover mute, fader, main assignment, channel name/colour, send levels, input group/aux assignment, socket gain/pad/48V, all PEQ band parameters, and HPF frequency/enable. Configure matching feedback to monitor the reply. Queryable feedback requests the current value automatically on subscription and reconnect.

New feedbacks cover routing pairs, individual DCA/mute-group membership, preamps, processing parameters, and bank-aware current scene/cue. Numeric comparisons explicitly use raw MIDI values. Existing feedback and variable IDs are retained; new readback feedbacks do not create additional variables.

Event-only feedback (assignments without Get, recalls, UFX, generic MIDI CC/note, MMC, and custom messages) is unknown until a matching message is received. Last Received means an observed message, not confirmation of execution or transport state. No undocumented Get commands are sent. Scene recall is MixRack-only and cue recall is Surface-only. Their feedbacks remain available when switching targets and report false on an incompatible target.

Send Custom MIDI Message accepts space-separated hexadecimal bytes including the status, for example B1 00 7F for a custom MIDI strip mapping. Exact-message feedback matches one framed, normalized channel voice or SysEx message rather than an entire NRPN sequence. System Common and realtime messages are not observed by feedback, and unsupported expected statuses are rejected; the custom Send action can still transmit them.

TLS/authentication remains unsupported. Hardware verification is required to establish which unsolicited messages a console transmits.

See the [protocol coverage matrix](https://github.com/bitfocus/companion-module-allenheath-dlive/blob/main/docs/protocol-support.md) for per-capability actions, feedback and interoperability limits.
