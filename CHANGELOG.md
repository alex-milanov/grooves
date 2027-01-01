# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.29.0] - 2027-01-01

### Added

- Time signature is one box with a fixed slash, in the sequencer and the app header. Digits split across the two fields, and the value updates after the pair settles

### Changed

- App header is 56px tall, and the BPM and time-signature fields are larger
- Loop record count-in clicks the time signature beat, so 7/8 gives seven eighth-note clicks. Off-beats are quieter than the downbeat

### Fixed

- Toggling a sequencer step while playing no longer schedules that row twice for the next cycle

## [0.28.0] - 2027-01-01

### Added

- Save → Bounce mixes drums and loops for a chosen number of measures and downloads WAV, OGG, or AIFF. The dialog shows the rendered length. Suggested length is at least 4 measures, or the longer of the sequencer pattern and the longest filled loop
- Inspector has a left/right balance slider next to volume for drum rows and loop slots. Center is the default, and the value is saved with the project

### Fixed

- HMR while playing keeps the session clock, loop phase, sample buffers, and audio graph, so drums and loops resume on the same grid
- Desktop HTTPS HMR follows the page host. Cap HTTP and desktop HTTPS write separate Parcel dist dirs, so the HTTP bundle cannot overwrite the HTTPS one with `ws://` HMR

## [0.27.1] - 2026-12-31

### Changed

- Loop slots wrap from viewport width: 4 per row, 3 at 767px and below, and 2 at 575px and below. Extra slots, including the ghost +, go on the next row

## [0.27.0] - 2026-12-31

### Added

- Dev mode turns on with the HMR server, `?dev=1`, or a stored flag, and stays available on a later static load of the same origin. `?dev=0` turns it off
- The right pane uses the same tabs as the left library pane. Inspector holds the existing row and slot settings. Debug appears in dev mode and shows session flags
- Loops Debug shows detected output latency and sliders for the record pad, plus the native capture pad on Android

### Changed

- Phone portrait splits sequencer steps onto two rows and fills loop slots two per row, up to three. Landscape keeps four or five loop slots on one row, and six or more wrap with at most five per row
- Wrapped sequencer steps keep their pill shape. The row label stays one step tall and sits in the middle, and the rows scale to the header width

### Fixed

- Rotating the phone refits the workspace
- Switching Inspector and Debug rebuilds the waveform when that tab comes back

## [0.26.0] - 2026-12-28

### Added

- Settings → MIDI lists every input with On/Off and a use picker: Generic, MPK mini MK4, or FS-1-WL. Known devices auto-assign on first detect, and a saved choice is kept by device name
- BOSS FS-1-WL loop map: Left tap next slot / hold new slot; Center tap play-rec-overdub / hold clear selected slot; Right tap stop selected slot / hold clear all. Hold is about 600 ms

### Changed

- MIDI inputs are no longer exclusive. Each enabled port stays live with its own map

## [0.25.0] - 2026-12-27

### Added

- App icon, favicon, Apple touch icon, and Android launcher use the G-play tile. Boot splash and Android splash screens use the shape-only mark on the same dark field. `pnpm run generate:icons` rebuilds those from `assets/icon/`; init and build run that step, and the resized Android PNGs stay out of git
- Header logo is the shape-only mark, tinted with the theme text color

### Changed

- FreeSound assigns use the sample title as the library name. The id stays in attribution, and a name clash gets `_2`, `_3`, and so on
- Landscape header has left padding and vertically centers the logo
- Save menu stacks above the workspace strip

## [0.24.0] - 2026-12-27

### Added

- Session playback can continue with the phone screen locked. The sequencer schedules from a timer clock, Android starts a media-playback foreground service, and iOS declares the audio background mode
- Android playback notification and lock screen show play, pause, and stop controls
- Android Save opens the system file picker and writes the project, MIDI, DAWproject, or multisample file to the folder you choose. Browser blob downloads never reached shared storage, so Load Recents had nothing to show
- After naming a file on Android, Save asks whether to save to files or share. Share opens the system chooser for Localsend, Telegram, Drive, and other apps

## [0.23.0] - 2026-12-27

### Added

- Two-finger swipe left/right switches workspaces in strip order: Drums, Loops, Mixer, Settings. The gesture stops at the ends and is ignored while a save or import dialog is open

### Changed

- Drum pad gap is `3em`

## [0.22.0] - 2026-12-27

### Added

- Drums workspace can show a pad bank under the sequencer. A header toggle reveals it; it starts hidden. Pad count follows the row count: up to 5 pads stay on one line, then the bank wraps at 4 columns so 6 pads are 4+2. Pads are rounded squares in a centered group at 60% of the sequencer width. A hit plays the row sample and, when record is armed and the grid is running, writes the current step
- Keyboard shortcuts: Space toggles session play/pause, R toggles drums record arm, and xAmplR pad keys (`7 8 9 0`, `U I O P`, `J K L ;`, `M , . /`) trigger the matching drum rows. Shortcuts are ignored while typing or when a save/import dialog is open

## [0.21.0] - 2026-12-26

### Added

- ZIP projects save as `grooves-project` 1.6 and include `attribution.md` with source, author, and license for each packed WAV when known. `project.yaml` still carries `format` and `version`; 1.5 archives still load
- Load accepts an xAmplR pad-kit zip (`metadata.json` + `samples/`). A modal asks whether to add it as a kit, map pads onto the sequencer, or fill the loop slots
- FreeSound search rows have an external-link icon that opens the sample page

### Changed

- Native YAML and ZIP downloads use `.grooves.yml` and `.grooves.zip`. Save menu items show those extensions and a short tooltip. MIDI, DAWproject, and Multisample also have tooltips. Load still accepts older `.yaml` / `.yml` / `.zip` files
- FreeSound license icons sit beside play/pause at the same row height, and the library pane is a bit wider
- `References.md` now records that `basic-drum-kit` and `basic-loops` were exported from xAmplR, and lists the Freesound CC0 credits for the bundled loops

## [0.20.1] - 2026-12-24

### Changed

- Loop capture is back on the 0.19 graph: gain node, then the 4096-frame ScriptProcessor, then a straight buffer copy. The 16-bit unpack/repair path is gone; Android still falls back to native PCM capture when WebView samples are packed/NaN, and the 100 ms / 120 ms record pads stay

## [0.20.0] - 2026-12-24

### Fixed

- Loop takes land on the grid. Recordings used to play back late; each take now skips monitor latency plus a path pad of 100 ms on `getUserMedia` or 120 ms on native capture
- Native loop takes keep recording until the delayed capture tail arrives, so the end of the take is no longer cut off
- Android Loops opens `getUserMedia` first and switches to native PCM capture only when WebView samples are packed/NaN or `getUserMedia` fails. Healthy devices stay on the regular mic path, and the input list can fill after the mic opens
- Android Loops unpacks USB headset samples that arrive as 16-bit PCM in a float buffer, so the meter and recordings read normal audio instead of silence and NaNs

### Added

- In-tree Android `PcmCapture` plugin: `AudioRecord` PCM 16-bit wrapped as a Web Audio `MediaStream` for Loops when WebView float capture is broken. A plugin change needs a rebuilt APK, not HMR alone

### Changed

- `./bin/start.sh --android --wifi` looks on the LAN for wireless debugging before asking for USB. The phone advertises a changing TLS port over mDNS, so a reboot or OS update no longer needs a cable or a typed IP every time

## [0.19.0] - 2026-12-21

### Changed

- The reverb bus is an 8-line feedback delay network in an AudioWorklet. **Sec** is the T60 in seconds, so the existing 0.1–8 knob covers rooms through halls, and **Decay** sets line damping. The 0.18 four-comb delay stayed cheap on the phone but rang short and metallic; the FDN keeps a fixed node cost as the tail grows, without rebuilding a multi-second convolver impulse

## [0.18.0] - 2026-12-21

### Fixed

- Live mixer updates now write only the audio nodes whose values actually changed. A volume, mute, send, cutoff, or FX tweak used to push every row and loop filter again through `iblokz-audio` `update()`, and those redundant `AudioParam` schedules stalled playback on the phone. Gain writes also skip a node when the stored float32 value already matches, including the usual `0.85` → `0.8500000238418579` readback
- Row and loop filters keep their own cutoff/resonance prefs and reschedule frequency or Q only for the parameter that moved. A fader ride no longer cancels and rewrites every VCF on the kit
- Reverb seconds/decay update the feedback-delay bus only when those prefs change. Delay time and feedback use the same skip-if-unchanged gain write
- The reverb bus is a short four-comb feedback delay instead of the previous convolver. Opening a row send no longer rebuilds a multi-second stereo impulse, which froze this phone as soon as reverb came up
- Clock-driven UI (playhead, rings, meter) paints at 1/4 of the current step instead of every animation frame. State edits still patch immediately, and the sequencer scheduler still ticks every RAF, so phone UI work drops without slowing note timing
- Input-monitor peak decay follows elapsed time, so the slower UI clock keeps the same meter release as the old per-frame readout
- Knob drags keep going when `setPointerCapture` throws because the pointer is already gone

### Added

- Capacitor 6 iOS shell: `./bin/init.sh --ios`, Simulator `build`/`deploy`, and `./bin/start.sh --ios`. `/ios` stays local; compile needs Xcode 15+. USB install onto the iOS 27 iPhone is a later slice ([planning/2026-12-20-01-ios-cap-shell.md](planning/2026-12-20-01-ios-cap-shell.md))
- Native CI builds an unsigned iOS Simulator zip and attaches it to `v*` GitHub Releases with the Android APK

### Changed

- Capacitor `appId` is `audio.grooves.app` for both the Android `applicationId` and the iOS bundle id, replacing the copied `org.iblokz.grooves`. That is a new install identity: the previous package can stay on the phone until it is uninstalled

## [0.17.1] - 2026-12-20

### Fixed

- Android starts in `MODE_NORMAL` and opens the mic only on the Loops workspace, so USB headset playback is not stolen by communication-mode routing

## [0.17.0] - 2026-12-19

### Added

- Native CI publishes the matching `CHANGELOG.md` section as the GitHub release description
- Drop audio files onto sequencer rows, loop slots, and the ghost add targets; files land in the session cache under an `imported` kit

## [0.16.1] - 2026-12-18

### Fixed

- Android APKs stamp `package.json` `versionName` / rising `versionCode` and sign with the shared sideload key so CI and local builds can upgrade in place

## [0.16.0] - 2026-12-18

### Added

- Chrome 83 / old WebView target: Parcel `--target default`, `scopeHoist` off, CSS packager keeps `max-width` queries
- Chrome 83 CSS fallbacks: solid selected-step fill when `color-mix()` is missing; flex-gap spacing via `css-compat`
- `./bin/init.sh --avd` and `./bin/start.sh --android --emulator`: create/boot the API 30 `alcatel-6025d` AVD and pin Cap to it when no phone is attached

### Changed

- Drum pattern/sample edits reschedule only the changed rows, throttled to 16ms
- Mixer/FX knobs write live node params (`syncMixerParams`) instead of rewiring the graph; throttled to 16ms
- Cap live-reload runs in the foreground so the device picker owns the TTY

### Fixed

- Old Android WebView (Chrome 83) can load Grooves: downleveled JS (`??=` / import maps) and media queries the packager no longer reprints as range syntax

## [0.15.1] - 2026-12-17

### Changed

- Step velocity fades fill only (rim stays solid); reverse+ratchet mask clipped to padding box

## [0.15.0] - 2026-12-17

### Added

- Drum step details: long-press opens a strip under the steps (vel, reverse, ratchet ×1–4, prob)
- Step cell union: off · `true` · velocity `0–1` · details object (`util/step-event`)
- Playback: velocity gain, ratchet slices, sample reverse, prob (every-Nth by cycle + random %)
- MIDI record writes velocity; MIDI/DAW export expands ratchet (reverse/prob stay project-only)

### Changed

- Step click: empty → on; plain on → off; details object → toggle strip; hold → open details
- Ratchet pad: even stripes with fixed gaps; reverse as 0→1 fade (mask with ratchet)

### Fixed

- WaveSurfer HMR: drop stale in-flight creates so instances do not pile up in the waveform container

## [0.14.0] - 2026-12-17

### Changed

- Row/slot select: chrome + interaction on the button; wrap is layout-only; delete overlays with higher z-index
- Shared `util/delay` for long-press arm on sequencer rows and loop slots (pending-timer click gate)

### Fixed

- Loops library slide-in killed when path/section changed in the same update as open (path FLIP set `transition: none`)
- Library open width: transition `min-width` with `max-width` so the pane slides instead of jumping
- HMR dispose: stop calling `vnode$.complete()` (piped Observable, not a Subject)

## [0.13.0] - 2026-12-13

### Added

- MediaDevices inventory silo (`state.devices`) with poll + Settings → Audio / loops input pickers
- Cap `MicPermission` plugin (`RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS`) before getUserMedia
- `./bin/start.sh --android --wifi` / `bin/adb-wifi.sh`: adb over WiFi so USB can go to an audio interface
- Cap HMR via `adb reverse` → `http://127.0.0.1:37853` (secure context for mic)
- Theme helpers: `.w-100`, `.btn-group` / `.active`; Settings Audio jam-style fieldsets
- Cap Settings → Audio: single Devices list (system routes, not separate I/O)

### Changed

- FreeSound / chat side pane stretch-to-main list scrolling; workspace refit on Settings tab change
- Cap load-mode: `http://` loopback counts as HMR (packaged stays `https://localhost`)
- Separate Parcel caches for desktop HTTPS vs Cap HTTP (avoids `wss://LAN:37853` HMR bleed)

### Fixed

- Cap HMR host uses `127.0.0.1` (not `localhost`/`::1`) with reverse; pin `ANDROID_SERIAL` / Cap `--target` when USB+WiFi both listed

## [0.12.0] - 2026-12-05

### Added

- Ghost “+” to add a sequencer row (shorter dashed label) or a loop slot (⅓-width dashed Slot label, max 8)
- Hold row/slot label ~450ms to reveal inset delete (ide / measures-strip); tap trash to remove (min 1)
- Theme `danger` / `danger-hover` tokens for delete affordances

### Fixed

- Clearing a loop slot also clears its kit/sample label

## [0.11.0] - 2026-12-05

### Added

- CI: pass `FS_TOKEN` secret into GitHub Pages and Android Parcel builds (xAmplR-style)

### Changed

- Workspace fill scale max 1.4 (was 1.2)
- Side pane open width 17em (was 14em)
- Settings → Recording: stacked input / meter / gain layout

## [0.10.0] - 2026-12-05

### Added

- Chat side pane: expandable composer (ide commit-box style) pinned to the bottom of workspace height

### Changed

- Empty row/slot library open jumps into the default kit folder (`basic_drum_kit` / `basic_loops`) instead of the section root

### Fixed

- Side-pane preview play/stop no longer selects or dblclick-assigns the sample/loop row

## [0.9.0] - 2026-12-05

### Added

- Side pane tabs: Library / Search (FreeSound) / Session / Chat — FreeSound search + preview + dblclick assign; Session browser over tracks + media
- Loop PCM capture (ScriptProcessor → `AudioBuffer`, MediaRecorder fallback) for faster post-stop arming
- Input level meter under source (loops header + Settings → Recording); default input gain +6 dB; input source in Recording settings
- FreeSound token via `.env` / Parcel (`FS_TOKEN`; `.env` gitignored, `.env.example` shipped)

### Fixed

- Drums rows beyond the initial routing size (and mismatched loop slot counts) silent — derive/heal routing from live tracks and rewire edges
- Sequencer double-pattern after stop → change BPM → play (and mid-play BPM remount stacking an old grid)
- Loop finish: defer pickup wrap; don’t race play on a stale buffer; treat same-arm auto-stop as a play transition

### Changed

- Default loop/insert VCF cutoff open (`1`, was `0.64`)
- Workspace fit: boot retries after first paint; scale max 1.2
- Parcel `--watch-ignore` comma-separated (`package.json` start + `bin/start.sh`)

## [0.8.0] - 2026-12-05

### Added

- Loop record pre-roll pickup: capture during count-in/pre-buffer and wrap early signal onto the end of the last cycle (multi-bar takes)

### Fixed

- BPM transport input: debounce commits so typing is not clamped mid-edit
- Library loop assign: quantize at source BPM and tempo-stretch into the session bar (no half-cycle silence pad)

### Changed

- Parcel serve ignores `package.json` / `pnpm-lock.yaml` watches so version bumps don’t full-reload the session (restart after real dep changes)

## [0.7.0] - 2026-12-05

### Added

- Capacitor 6 Android shell (BraX3 / iodé): `bin/init|start|build|deploy.sh`, Cap HMR on HTTP `:37853` beside desktop HTTPS `:37852`; `/android` gitignored (ide-style), shell patches from `native/android/` on init
- Cap load-mode toggle (HMR ↔ packaged): header bolt/cube, Settings → Session, `KeepInWebView` native plugin
- Loops input channels: mono / stereo (M/S) toggle on the loops transport
- GitHub Actions native workflow (ide-style): build debug APK on push/PR; attach to GitHub Release on `v*` tags
- `bin/tag-push.sh` for version tags

### Changed

- Mobile landscape header: safe-area / cutout handling, compact chrome, centered session transport
- Portrait: horizontal scroll for workspace strip previews

## [0.6.0] - 2026-11-09

### Added

- **MIDI controller input** (Settings → MIDI): Web MIDI + MPK mini IV scheme — drum pads, loop Bank B, session keys, CC knobs, sequencer record arm
- Native **grooves-project** save/load: YAML session document and `.grooves.zip` (`project.yaml` + `media/samples` + `media/loops`)
- **MIDI export** (Save → MIDI): Type-1 SMF of the drums pattern (tempo, meter, row MIDI notes)
- **DAWproject export** (Save → DAWproject): Bitwig-friendly `.dawproject` with Scene ClipSlots (drums Notes + loop Audio), effect Channels + post Sends
- **Multisample export** (Save → Multisample): Bitwig/PreSonus `.multisample` drum kit
- Save-name dialog and save-menu polish
- Audio unlock path for gesture-gated contexts

## [0.5.0] - 2026-11-04

### Added

- Settings workspace (recording / MIDI / audio / session panes)
- Frame UI clock and resolution-aware transport chrome
- Mobile viewport fit, fullscreen toggle, and screen wake lock (browser + Cap KeepAwake)

### Changed

- Workspace shell styles split; all strip previews shown
- Loop capture defaults to raw mic with clearer recorder settings

### Fixed

- Steady workspace scale during panel motion; clearer full loop slots

## [0.4.0] - 2026-10-30

### Added

- Multi-bar measures, shared sample library, and sequencer rows
- Media Session transport wiring

### Changed

- Nest drums under `tracks[]` (drop dual-home state)
- Store drum steps per measure; schedule one bar per cycle
- App-structure: `services/audio` silo and `state/transport`

### Fixed

- Keep drums locked to a running loop and refresh grid lookahead
- Align loop takes with monitor latency; harden mic errors (earlier in the window)

## [0.3.0] - 2026-06-24

### Added

- Initial loops integration (capture, slots, library samples)
- Global session transport and inter-track scheduling / sync
- Tempo-stretch loops and bar-aligned playback with beat pulse
- Workspaces strip and initial mixer
- Background-tab sequencer scheduling keep-alive

### Fixed

- Cold-start loops and drums on a shared transport downbeat
- Loop record quantize and post-take session sync
- Playback start / transport / schedule edge cases

## [0.2.0] - 2026-06-23

### Added

- Per-track FX chain and explicit `routing` state (`nodes` + `edges`)
- `mixer` service syncing routing and track params to the audio graph
- Themed knob component (Cutoff, Res, Rev, Dly) — radial interaction
- `getOutputLatency()` — UI playhead / waveform cursor offset by `baseLatency + outputLatency`
- Custom header dropdown controls; panel interaction improvements
- Track settings; time signature and resolution
- GitHub Pages deploy workflow

### Changed

- Audio graph: `track-in → VCF → fader → master` with post-fader sends to shared reverb/delay
- Firefox CSS and mobile workspace scale

## [0.1.0] - 2026-06-08

### Added

- Initial Parcel app: theming families, linting, site header / logo
- Basic drum sequencer UI, play button, bundled basic-drum-kit
- Sample library UI + service; library → sequencer sample selection
- Initial playback and playhead

### Notes

- Scaffolding and theme experiments from 2026-03 through 2026-05 preceded this cut

[Unreleased]: https://github.com/alex-milanov/grooves/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/alex-milanov/grooves/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/alex-milanov/grooves/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/alex-milanov/grooves/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/alex-milanov/grooves/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/alex-milanov/grooves/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/alex-milanov/grooves/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/alex-milanov/grooves/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/alex-milanov/grooves/releases/tag/v0.1.0
