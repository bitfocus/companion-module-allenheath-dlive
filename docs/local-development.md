# Local development and testing

Use Node 22 (matching Companion's node22 runtime) and the pinned Yarn 4.10.3:

```sh
nvm use
corepack enable
yarn install --immutable
yarn check
```

If Yarn is unavailable, use the pinned CLI:

```sh
npm exec --yes --package=@yarnpkg/cli-dist@4.10.3 -- yarn install --immutable
npm exec --yes --package=@yarnpkg/cli-dist@4.10.3 -- yarn check
```

`yarn check` builds the module, type-checks the test suite, runs Jest once and lints. Use `yarn test` for a single test run or `yarn test:watch` for watch mode.

## Companion development setup

Enable Developer Modules in the Companion launcher's advanced settings. Set the Developer Module Path to the parent directory containing this checkout, then add the dev version of Allen & Heath dLive in Companion. Use a separate test connection/page. Run `yarn dev` while editing for automatic build updates.

See [Bitfocus's developer-folder instructions](https://companion.free/for-developers/module-development/local-modules/) for launcher configuration.

## Local TCP fixture

```sh
yarn simulate
```

This builds the module and listens on `127.0.0.1:51325`. Connect Companion using MixRack, that address and default port, with MIDI channels 1 to 5. Try mute/fader changes and feedback, main assignment, and channel names. Restart the fixture to exercise cache clearing and feedback refresh.

The fixture stores parameter values, replies to implemented Get messages, echoes changes, fragments replies and repeats NRPN status bytes. It does not emulate DSP, physical I/O, console limits, MMC execution or TLS/authentication. Event echoes are useful for exercising the parser but do not prove that a console transmits those events.

Port and base-channel overrides allow running alongside Director:

```sh
DLIVE_SIM_PORT=51330 DLIVE_SIM_MIDI_CHANNEL=6 yarn simulate
```

Use the same custom port and MIDI-channel base in Companion. Stop any other server using the chosen port.

`yarn test:simulator` starts a fixture on an available localhost port, tests set/query/readback through real sockets and closes it. Both endpoints share the decoder; independent byte-vector unit tests remain necessary. This smoke test verifies socket integration, not protocol conformance.

## Director and console acceptance

Director in offline mode can provide an Allen & Heath endpoint for interactive testing. Match its MIDI Send/Receive settings and channel range. Use the correct MixRack/Surface target and configured port. Check changes sent by Companion in Director, then change values in Director and check Companion feedback. Keep Director offline while testing to avoid controlling a connected physical system.

### Automated Director acceptance

With Director running offline, both standard local MIDI listeners enabled, and MIDI channels 1–5 configured, run:

```sh
yarn test:director
```

This opt-in test suite runs the module's real action and feedback callbacks with its TCP helper against `127.0.0.1:51325` (MixRack) and `127.0.0.1:51328` (Surface). It checks all 13 documented Get families, all 16 parametric EQ parameters, existing mute/fader/assignment feedback, custom MIDI Get, target gating and reconnect behavior. It runs independently of the Companion UI and the regular unit tests.

On a disposable **offline** show, also run the reversible Set and Toggle tests:

```sh
DLIVE_DIRECTOR_WRITE_TESTS=1 yarn test:director
```

The reversible write tests use Input 128, the first mono group/aux/matrix, and MixRack socket 1. They read the original state, make a change, query Director to confirm it, and restore and verify the original readback. They also exercise MIDI note, CC and MMC event relay between both Director endpoints. The suite changes live editor state temporarily, so use a scratch show disconnected from physical hardware. To select a different base channel or test input, supply `DLIVE_DIRECTOR_MIDI_CHANNEL` (1–12) or `DLIVE_DIRECTOR_TEST_INPUT` (1–128). Set `DLIVE_DIRECTOR_PROBE_CHANNEL` to an unused MIDI channel outside the five mixer channels and any configured UFX or external mappings (default 16, or 1 if the mixer uses 12–16).

Additional checks depend on the disposable show's configured state:

| Environment variable                       | Fixture and check                                                                                                                                                                                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DLIVE_DIRECTOR_EVENT_BASELINE=1`          | Establishes and returns to Input 128 unassigned from DCA 24 and Mute Group 8, global UFX key C and scale Major. Confirms received membership and UFX events.                                                                                                                                  |
| `DLIVE_DIRECTOR_SURFACE_CC=119`            | Choose an unused Surface CC. Verifies Go/Next/Previous and Action MIDI Recall message relay and CC feedback. Actual action execution requires configured mappings.                                                                                                                            |
| `DLIVE_DIRECTOR_SCENES=50,51`              | Choose two stored scene numbers. Recalls the second, checks MixRack scene feedback on an independent Director connection, then recalls the first.                                                                                                                                             |
| `DLIVE_DIRECTOR_CUES=128,129`              | Choose two assigned recall IDs in the active cue list. Recalls the second, checks Surface cue feedback on an independent Director connection, then recalls the first.                                                                                                                         |
| `DLIVE_DIRECTOR_UNUSED_RECALL_IDS=255,256` | Choose two unassigned cue IDs whose corresponding scene slots (IDs plus one) are empty. Checks the bank/program bytes and characterizes any recall events returned by Director.                                                                                                               |
| `DLIVE_DIRECTOR_RECALL_MARKER`             | Optional JSON object or array of objects with `query`, `options` and `values` for mixer parameters that differ between the two stored memories. The test establishes the first state, recalls the second, then restores the first. It checks fresh readback and recall feedback at each step. |

To reproduce the **Companion Recall** test, create a disposable offline show with a **Recall State Test** cue list. Store two scenes with these Input 128 values and assign the corresponding recall IDs:

| Scene                  | Surface Recall ID | Fader (MIDI value) | Mute |
| ---------------------- | ----------------- | ------------------ | ---- |
| 3 — Recall A - Muted   | 127               | 80                 | On   |
| 4 — Recall B - Unmuted | 128               | 100                | Off  |

Recall the show in Director 2.12 and select its `Recall State Test` cue list. The first scene and cue are the restoration baseline. The module expects zero-based input numbers in action options. Run both scene and cue recalls with state verification:

```sh
DLIVE_DIRECTOR_WRITE_TESTS=1 \
DLIVE_DIRECTOR_SCENES=3,4 DLIVE_DIRECTOR_CUES=127,128 \
DLIVE_DIRECTOR_RECALL_MARKER='[{"query":"faderValue","options":{"channelType":"input","input":127},"values":[80,100]},{"query":"muteStatus","options":{"channelType":"input","input":127},"values":[true,false]}]' \
yarn test:director -t 'recalls both'
```

For event-only functions, a received MIDI message establishes message delivery and feedback interpretation. Director 2.12 can emit bank/program events even for empty scenes or unassigned cue IDs, so a matching recall feedback alone cannot establish that a stored memory was applied. Likewise, DCA membership, UFX sound, external MIDI transport and Surface action execution require corresponding state measurements.

Director 2.12 was observed to report HPF frequency, PEQ frequency and preamp gain MIDI values one lower than certain values sent (for example, HPF 100 → 99, PEQ frequency 72 → 71, preamp gain 35 → 34). The tests record these observations and compensate when restoring the original readback. Director also sends zero-velocity note releases after mute status messages. Matrix send level offers query/readback, but Director did not reply to matrix assignment queries in the tested show. Neither observation establishes hardware behavior.

Verify high channel numbers, non-default MIDI bases, scene/cue bank boundaries and reconnect. Physical I/O, audio/DSP behavior and firmware differences require console testing. A successful simulator test alone cannot establish interoperability.
