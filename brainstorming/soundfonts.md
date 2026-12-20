# GM SoundFonts & instrument playback

**Date:** 2026-12-20  
**Status:** Brainstorming — not implemented  
**Related:** [`track-model.md`](track-model.md) (`instrument` tracks), [`project-formats.md`](project-formats.md) (MIDI / MusicXML / DAWproject), [`ecosystem.md`](ecosystem.md) (`webaudiofont-proto`)

Pitched / GM playback is a later slice, after drum `sample-seq` and loops. This note records the engine, shipping, license, and export constraints from the 2026-12 SoundFont discussion.

---

## What GM is

**General MIDI** is a portable identity: bank, program (0–127), channel, note, velocity. A `.mid` or MusicXML file can name “Acoustic Grand Piano, program 0” without carrying the samples.

A **SoundFont** (`.sf2` / compressed `.sf3`) is one local rendering of that identity. MuseScore, Bitwig, and Grooves can each play the same program with a different bank. Export should carry GM identity. The SoundFont stays a playback asset.

MusicXML `midi-program` is **1–128**. MIDI programs are **0–127**. Adapters must convert.

---

## Playback engines

| Engine | Role | Fit for Grooves |
|--------|------|-----------------|
| **[SpessaSynth](https://github.com/spessasus/spessasynth_lib)** (`spessasynth_lib`) | Apache-2.0 SF2 / SF3 / DLS synth; AudioWorklet or Worker; loads a local `ArrayBuffer` | Preferred if Grooves ships or loads real banks |
| **[WebAudioFont](https://github.com/surikov/webaudiofont)** | GPL-3 browser GM preset player; converted JS presets; no arbitrary SF2 load | Lighter only if a few presets are enough; catalog path is GitHub Pages |

Grooves already loads kits from bundled local assets (`assets/kits/basic-drum-kit.zip` via same-origin `fetch()`). Packaged Cap / Android and old-device use **cannot assume constant internet**. A SoundFont engine has to work the same way: the sounds ship with the app, and playback does not depend on a CDN.

WebAudioFont’s usual demo path fetches the player and per-instrument JS from GitHub Pages. Offline, those files would have to be vendored into the app/APK, and the user still could not open an arbitrary local `.sf2`.

SpessaSynth loads a local SF2/SF3 `ArrayBuffer`. `fetch()` of a same-origin packaged file works offline. A user can also pick a SoundFont from disk with no network.

Chrome 83 / WebView 83 has AudioWorklet (since Chrome 66). SpessaSynth’s `WorkletSynthesizer` is the real-time path. Chromium has a known first-play crackle with SF3 on that path; `WorkerSynthesizer` is the documented bypass. Old-device packaging can ship a small uncompressed SF2 when the bank is already ~1 MB, and use SF3 once the bank is large.

---

## Ship per device target

Same GM map on every target. Each build ships the local bank that target can afford. A project made on the old phone still opens on desktop; only the rendered timbre can be richer there.

This matches how [iblokz IDE](../../../org/iblokz/ide) already splits one project into separate artifacts (`./bin/build.sh --android`, AppImage, DMG, `--macos-legacy`). Grooves today copies one shared `src/assets` tree into both the GitHub Pages build and the Cap APK. Drum kit + loop zips are already about 5.6 MB, so a factory SoundFont should be chosen per target.

| Target | Factory bank | Why |
|--------|--------------|-----|
| Old Android / WebView 83 | [HL1MGM](https://musical-artifacts.com/artifacts/1670) | Full 128 GM + drums, ~1 MB SF2, CC0. Small enough that uncompressed SF2 is reasonable. |
| Default Android APK | [HL4MGM](https://musical-artifacts.com/artifacts/1680) | Same GM map, ~4 MB SF2, CC0. |
| Web / later desktop | [ChaosBank](https://rkhive.com/banks.html) or [Masterpiece](https://www.polyphone.io/en/soundfonts/instrument-sets/56-masterpiece) as SF3 | Still CC0 / public domain, larger sample set. JNS-GM 2 and Unison sit in the same family if a fuller bank is needed. |

Build-time assets step, like IDE `bin/assets.sh`: keep source banks once, convert or copy the variant each target needs, then let `build.sh --android` / the Pages build / a later desktop package copy only that variant into `dist/assets`. The app fetches `assets/soundfonts/<target>.sf2` or `.sf3` from the package itself.

RAM matters as much as download size. A full HQ SF2 is too heavy for the 3 GB Alcatel 6025D path. That bank stays optional and local on larger devices.

---

## License: CC0 factory sounds

People should be able to use Grooves output in their music productions **without limitations**. Factory samples follow the same rule already used for drums: **[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)**, documented in [`References.md`](../References.md).

The app can stay **AGPL-3.0**. That license covers the software, not the user’s song.

Factory playback:

- Ship banks with a clear CC0 or public-domain dedication. HL1MGM, HL4MGM, and 2MGM are explicitly CC0. rKhive’s archive legal page is CC0; Polyphone lists JNS-GM 2 and Masterpiece as public domain.
- Convert SF2 → SF3 as a format change of a CC0 bank. CC0 allows that modification and redistribution.
- Keep TimGM out of the factory set (GPLv2). Keep CC-BY banks out if the goal is no credit and no conditions on the user’s music.
- FluidR3 is MIT: recordings can be used without restriction, but the bank is not CC0 and shipping it requires the MIT notice. Second-tier only if CC0 quality is not enough.
- GeneralUser GS allows commercial music use; the author cannot fully vouch for every contained sample. Weaker than the CC0 bar Grooves already uses for drums.
- WebAudioFont is a poor factory fit: GPL-3 player, converted presets of mixed origin.

A user-opened local SF2 can still play offline. That file stays on the device. The license of audio rendered from it is the user’s responsibility. Factory tracks should record a factory bank id plus GM program, so reopen and export do not depend on a custom font being present. If a session used a custom bank, the native ZIP should embed that bank the same way it already embeds session media.

If Grooves later bounces audio, that bounce must come from CC0 factory samples (or from user media the user already owns).

---

## Export & DAWs

MIDI / MusicXML / DAWproject can carry GM program + notes. They do not deliver the SoundFont file.

| Target | What travels | What the other app does |
|--------|--------------|-------------------------|
| **MIDI** | Program Change + notes (today’s export is drums-only, no Program Change) | Hardware / DAW uses its own GM or mapped kit |
| **MusicXML** | `midi-program` 1–128 + notes | MuseScore honors GM / MusicXML reasonably with its own bank |
| **DAWproject** | Notes clip + optional embedded audio | Bitwig loads SF2 as Sampler multisamples; it does not auto-play a GM bank. DAWproject has no portable SoundFont device. |
| **`.multisample`** | Drum WAV zones (already exported) | Bitwig Sampler; not a GM bank |
| **VST** | Separate product | Out of scope for a packaged web/Cap groovebox |

MuseScore and Bitwig already have their own sounds. Grooves export should stay GM-identity + notes/audio, not “download this font.”

Native YAML save can store `{ bank, program, fontId }` for instrument tracks. YAML-only reopen works when the factory bank is present in that build. ZIP save embeds custom / user banks when needed.

---

## Project / state sketch (later)

When `instrument` tracks land ([`track-model.md`](track-model.md)):

```yaml
- id: trk-bass
  type: instrument
  name: Bass
  source: soundfont
  inst:
    bank: factory          # factory | user
    fontId: hl4mgm         # factory id; user fonts live in the ZIP
    program: 33            # MIDI 0–127 Finger Bass
    channel: 1
```

Playback resolves `fontId` to the bank this build shipped. Export writes GM program + notes. The receiving app chooses its own SoundFont.

---

## Open questions

- First slice: GM preview / one instrument track, or full 16-channel MIDI file play?
- Old-device default: ship HL1MGM as SF2, and use SF3 only on larger targets?
- Worker vs Worklet synthesizer on WebView 83 — needs a device check.
- Factory bank ids in native YAML: stable names (`hl1mgm`) vs a generic `factory` that maps per target?
- User font picker: Cap filesystem / SAF, browser File, or both?
- Should a bounced WAV export wait until factory banks are CC0-documented in `References.md`?

---

## Suggested order

1. Keep this note as the constraint list (offline, per-target ship, CC0, GM identity on export).
2. When `instrument` tracks are planned, pick SpessaSynth + one CC0 factory bank for the current target.
3. Extend MIDI export with Program Change for pitched parts; MusicXML later, with 1–128 program mapping.
4. Per-target asset split when more than one bank is actually shipped.
5. User SoundFont load + ZIP embed after factory playback works offline.
