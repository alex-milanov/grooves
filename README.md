# Grooves

A browser-based drum sequencer prototype built on the iBlokz stack (Snabbdom, RxJS, Web Audio).

**Live demo:** [alex-milanov.github.io/grooves](https://alex-milanov.github.io/grooves/)

## Features

- Step sequencer with configurable tracks, BPM, time signature, and resolution
- Optional drum pads under the sequencer, plus keyboard pad triggers (`7 8 9 0`, `U I O P`, …), Space for play/pause, and R for record arm
- Two-finger swipe left/right to switch workspaces
- Playback can continue with the phone screen locked; Android shows play, pause, and stop on the notification and lock screen
- Android Save can write to a chosen folder or share through Localsend, Telegram, and other apps
- Sample library panel for browsing kits and assigning samples to tracks
- Drop audio files from the desktop onto sequencer rows or loop slots (including the ghost add targets)
- Track settings panel with per-track volume, mute, and a themed WaveSurfer waveform preview
- Waveform playback cursor synced to sequencer hits
- Theme families (pixel, terminal, studio, crm) with light/dark modes

## Development

```bash
pnpm install
cp .env.example .env   # set FS_TOKEN for FreeSound Search (Parcel inlines it)
pnpm start
```

Open the URL Parcel prints (HTTPS on port **37852**). The dev server listens on all interfaces (`0.0.0.0`), so you can also open it from other devices on your LAN.

```bash
pnpm run build   # production build to dist/ (GitHub Pages /grooves/)
pnpm run check   # Biome lint + format
```

GitHub Pages and Android CI build with repo secret **`FS_TOKEN`** (same pattern as xAmplR). Add it under Settings → Secrets and variables → Actions if Search should work in those builds.

### Android (Capacitor)

Thin Cap 6 shell — see [`planning/2026-12-05-01-android-cap-shell.md`](planning/2026-12-05-01-android-cap-shell.md).

```bash
pnpm run generate:icons              # favicon, header mark, Android/iOS launcher + splash
./bin/init.sh --android              # once: deps + cap add + patch shell (native/android/)
./bin/init.sh --avd                  # once: API 30 AVD alcatel-6025d (720×1600, 3 GB, 4 cores)
./bin/start.sh --android             # HTTPS :37852 + HTTP :37853 + Cap live-reload
./bin/start.sh --android --emulator  # boot the AVD if needed, then Cap (no phone required)
./bin/start.sh --android --wifi      # same + adb over WiFi (unplug USB for audio I/O)
./bin/start.sh --android --no-hmr    # same Parcels; Cap uses bundled dist
./bin/build.sh --android && ./bin/deploy.sh --android   # packaged APK
./bin/tag-push.sh                        # after version bump: tag v* + push → CI APK release
```

With no USB/WiFi phone attached, `./bin/start.sh --android` creates/boots `alcatel-6025d` and pins `ANDROID_SERIAL` so Cap does not ask for a target. `--emulator` forces that AVD even if a phone is plugged in. The AVD uses the Android 11 Google APIs image (stock WebView 83).

`/android` is local (gitignored); custom Java/theme live in [`native/android/`](native/android/) and are applied by init/build/start. CI runs `./bin/init.sh --android` then `./bin/build.sh --android` ([`.github/workflows/native.yml`](.github/workflows/native.yml)); APK attaches on `v*` tags, and the matching `CHANGELOG.md` section becomes the GitHub release description. Builds stamp `versionName` from `package.json` and a rising `versionCode` (`major*1000000 + minor*1000 + patch`), and sign with [`native/android/grooves-sideload.jks`](native/android/grooves-sideload.jks) so later APKs can upgrade earlier ones. Installs signed with a machine debug key need one uninstall before the first sideload-signed build.

Cap HMR (`./bin/start.sh --android`) uses **`adb reverse`** so the WebView loads `http://127.0.0.1:37853` (secure context → mic; IPv4 literal avoids `localhost`→`::1` flaking against reverse). Set `CAP_DEV_HOST=<lan-ip>` only if you need LAN HMR instead (mic won’t work on plain `http://` LAN IPs).

**WiFi debug:** `./bin/start.sh --android --wifi` looks on the LAN for wireless debugging first, then falls back to USB tcpip. Unplug USB for an audio interface; reverse + Cap HMR still work. Optional `--wifi <phone-ip>` / `ADB_WIFI_IP=` if discovery misses it. Console: [chrome://inspect/#devices](chrome://inspect/#devices). Standalone: `./bin/adb-wifi.sh` / `--reverse` / `--reconnect <ip>`.

On device (Cap): **bolt** in the header (while on HMR) or **long-press the theme icon** toggles HMR ↔ packaged. Settings → Session stores the Parcel URL for switching back to HMR.

Loops mic uses `getUserMedia` by default. On Android, if that WebView capture returns packed/NaN USB samples, Grooves falls back to the in-tree `PcmCapture` plugin (`AudioRecord` PCM 16-bit). A native plugin change needs a rebuilt APK, not HMR alone.

### iOS (Capacitor)

Thin Cap 6 shell — constraints and later iPhone target: [`planning/2026-12-20-01-ios-cap-shell.md`](planning/2026-12-20-01-ios-cap-shell.md).

```bash
./bin/init.sh --ios              # once: deps + cap add ios + Info.plist + pod install
./bin/start.sh --ios             # HTTPS :37852 + HTTP :37853 + Cap Simulator live-reload
./bin/start.sh --ios --no-hmr    # same Parcels; Cap uses bundled dist
./bin/build.sh --ios && ./bin/deploy.sh --ios   # unsigned Simulator .app.zip
```

`/ios` is local (gitignored). Compile needs **Xcode 15+** (Cap 6). This Air is on Xcode 14.2, so init can add the tree here and Simulator/device builds wait for a newer host. USB install onto Artefact’s iPhone (iOS 27.2.1) is out of scope for this slice. iOS HMR toggle is not wired yet (Android `KeepInWebView` only). Loop-record mic uses `NSMicrophoneUsageDescription`.

## Stack

- [Parcel](https://parceljs.org/) — bundler
- [Snabbdom](https://github.com/snabbdom/snabbdom) + [iblokz-snabbdom-helpers](https://github.com/iblokz/iblokz-snabbdom-helpers) — UI
- [iblokz-state](https://github.com/iblokz/iblokz-state) + RxJS — state
- Web Audio API + [wavesurfer.js](https://wavesurfer.xyz/) — playback and waveform

See [docs/theming.md](docs/theming.md) and [docs/linting.md](docs/linting.md) for more.

**Vision & integration ideas:** [`brainstorming/`](brainstorming/)  
**Planning:** [`planning/`](planning/)

## License

This project is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — same as [Jam Station](https://github.com/alex-milanov/jam-station). See [LICENSE](LICENSE) for the full text.

## Samples & attribution

Drum samples in `src/assets/kits/basic-drum-kit.zip` and loop samples in `src/assets/loops/basic-loops.zip` are from [Freesound](https://freesound.org/). Both kits were exported from [xAmplR](https://github.com/alex-milanov/xAmplR). All of those sounds are **[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)** (public domain). Full credits with links are in [References.md](References.md).
