# Android Capacitor shell (BraX3) — HMR on/off

**Date:** 2026-12-05  
**Status:** Implemented (shell + Cap load-mode toggle)  
**Related:** [`brainstorming/ecosystem.md`](../brainstorming/ecosystem.md), [`brainstorming/hmr-reconnect.md`](../brainstorming/hmr-reconnect.md)  
**Siblings:** [`world-metronome`](../../world-metronome) (Cap **6** thin shell + KeepAwake `^7`), [`org/iblokz/ide`](../../../org/iblokz/ide) (Cap **5** — borrow `bin/start.sh --android`, cleartext, build/deploy, BraX3 notes; not Cap major)

---

## Goal

Add a **thin Capacitor 6 Android shell** so Grooves runs on device (BraX3 / iodé) as a WebView app, with two first-class launch modes:

1. **HMR on** — Parcel on the LAN + Cap live-reload (edit on PC → hot update on phone)
2. **HMR off** — packaged debug APK from `dist/` (sideload via adb; no live server)

App logic stays in the existing Parcel web app. The shell is bridge + permissions + KeepAwake — not a rewrite.

---

## Non-goals (this slice)

- iOS / Capacitor iOS
- Electron or desktop packaging
- ~~In-app / runtime HMR toggle~~ — **done** (Cap: header bolt / theme long-press / Settings → Session; navigates HMR URL ↔ `https://localhost/`)
- Touch / mobile layout redesign
- Web MIDI on Android
- Play Store / release signing
- Parcel HMR reconnect patch ([`hmr-reconnect.md`](../brainstorming/hmr-reconnect.md)) — separate
- Replacing GitHub Pages deploy (`--public-url /grooves/`)

---

## Sibling references

| Source | Take |
|--------|------|
| **world-metronome** | Cap **6**, `webDir: dist`, thin `BridgeActivity`, `@capacitor-community/keep-awake` `^7`, `INTERNET` only today (no cleartext / no live-reload scripts) |
| **iblokz/ide** | Cap **5.7** scripts: Parcel + `cap run --live-reload --host/--port`; `server.cleartext` + `ensure_android_cleartext`; `build:cap` / `build.sh --android` / `deploy.sh --android`; `CAP_DEV_HOST`; BraX3 notes ([`android-brax3-iode.md`](../../../org/iblokz/ide/brainstorming/android-brax3-iode.md)). No `--hmr` flag — off path is build+deploy only |

**Not copied from ide:** Electron, `--hmr-server` after deploy, Cap 5 pin, multi-platform flags beyond Android.

---

## Modes

| Mode | HMR | How | Phone loads |
|------|-----|-----|-------------|
| Dev | **on** | `./bin/start.sh --android` (implies `--hmr`; grooves flag, not in ide) | Cap live-reload → `http://127.0.0.1:37853` via `adb reverse` |
| Dev bundled | **off** | `./bin/start.sh --android --no-hmr` (grooves-only convenience) | Cap run against synced `dist/` (no `--live-reload`) |
| Ship | **off** | `./bin/build.sh --android && ./bin/deploy.sh --android` (same as ide) | Bundled assets in APK (`adb install -r`) |

```mermaid
flowchart LR
  subgraph hmrOn [HMR on]
    ParcelHttp["Parcel HTTP 0.0.0.0:37853"]
    CapLR["cap run --live-reload"]
    ParcelHttp --> CapLR
  end
  subgraph hmrOff [HMR off]
    BuildCap["parcel build --public-url ./"]
    CapSync["cap sync"]
    Apk["assembleDebug + adb install -r"]
    BuildCap --> CapSync --> Apk
  end
  Phone[BraX3 WebView]
  CapLR --> Phone
  Apk --> Phone
```

### Host / port / TLS

| Client | Command | Protocol | Port |
|--------|---------|----------|------|
| Desktop / LAN browser | `./bin/start.sh` (or `pnpm start`) | HTTPS | 37852 |
| Cap HMR | `./bin/start.sh --android` | HTTP via **adb reverse** → `127.0.0.1` | 37853 |
| Packaged Cap | build + deploy | `https://localhost/` | n/a |

- Cap HMR host: `127.0.0.1` + `adb reverse tcp:37853` (secure context for `getUserMedia`; avoid `localhost`→`::1`); override with `CAP_DEV_HOST=<lan-ip>` (no reverse; mic blocked on non-loopback HTTP)
- `start.sh` always runs both Parcels; `--android` also runs Cap live-reload → HTTP :37853
- Cap live-reload: `--host 127.0.0.1 --port 37853` (no `--https`); desktop Parcel: `--https --port 37852`

---

## Proposed config and scripts

### `capacitor.config.json`

```json
{
  "appId": "org.iblokz.grooves",
  "appName": "Grooves",
  "webDir": "dist",
  "server": { "cleartext": true }
}
```

No committed `server.url` — live-reload URL comes from `cap run --live-reload`.

### `package.json` scripts (additive)

| Script | Command |
|--------|---------|
| `init:android` | `./bin/init.sh --android` |
| `build:cap` | `parcel build --public-url ./` (Cap webDir; not `/grooves/`) |
| `start:android` | `./bin/start.sh --android` |
| `build:android` | `./bin/build.sh --android` |
| `deploy:android` | `./bin/deploy.sh --android` |

Keep `start` / `build` as today for web + GitHub Pages.

### `bin/` (slim vs ide)

| Script | Role |
|--------|------|
| `bin/init.sh --android` | `pnpm install`, JDK/SDK check, `cap add android` if missing, cleartext + `RECORD_AUDIO`, overlay `native/android/` (KeepInWebView + theme), Gradle JDK bump (like ide) |
| `bin/start.sh` | Parcel HTTPS :37852 + HTTP :37853; `--android` Cap live-reload via `adb reverse` → `127.0.0.1`; `--wifi [IP]` switches to WiFi adb first; `--hmr` / `--no-hmr`; `CAP_DEV_HOST` / `--port` |
| `bin/build.sh --android` | `build:cap` → `cap sync` → `assembleDebug` → `artifacts/android/` |
| `bin/deploy.sh --android` | `adb install -r` newest debug APK |
| `bin/adb-wifi.sh` | USB → `adb tcpip` + WiFi connect; optional `--reverse` for Cap HMR; frees USB for audio I/O |
| `bin/inc/common.sh` | `detect_lan_ip`, `patch_android` (cleartext, `RECORD_AUDIO`, `native/android/` overlay), `require_adb` (port from ide; drop Electron helpers) |

### Native / app wiring

| Piece | Plan |
|-------|------|
| Android project | `cap add` via `./bin/init.sh --android`; gitignore `/android` (ide-style); commit overlays in `native/android/` |
| Manifest | `INTERNET`, `usesCleartextTraffic="true"`, `RECORD_AUDIO` (loop mic) — patched on init |
| Shell overlay | `native/android/java` (`KeepInWebView`, `MainActivity`) + `res/values` (cutout theme) copied into Cap tree on init/build/start |
| KeepAwake | `@capacitor-community/keep-awake`; call from wake path when Cap is present; keep Screen Wake Lock for browser ([`src/app/services/wake-lock.js`](../src/app/services/wake-lock.js)) |
| Mic | Runtime permission before `getUserMedia` on Android WebView if needed |
| Icons / splash | Minimal Cap defaults or grooves logo later |

---

## Implementation steps (later slice)

1. Cap 6 deps + `capacitor.config.json`; `./bin/init.sh --android` (`cap add` + manifest/Gradle + `native/android/` overlay)
2. `build:cap` script; one successful `cap sync`
3. Manifest: cleartext + `RECORD_AUDIO`; verify `INTERNET`
4. Slim `start.sh` / `build.sh` / `deploy.sh` + `bin/inc/common.sh`
5. Wire KeepAwake behind Cap detection in wake-lock (or small Cap adapter)
6. Smoke on BraX3: HMR on + HMR off paths
7. Short README “Android” subsection

---

## Test plan (manual)

- [ ] `adb devices` shows BraX3 as `device` (authorized)
- [ ] **HMR on:** `./bin/start.sh --android` — UI loads; save a src file → phone updates without reinstall
- [ ] HMR WebSocket stays up after background briefly (or document Parcel stale-tab caveat)
- [ ] **HMR off:** build + deploy; app runs offline with no Parcel
- [ ] `--no-hmr` start opens bundled assets, no live-reload
- [ ] Loop record prompts mic; `RECORD_AUDIO` granted
- [ ] Playing session keeps screen awake (KeepAwake and/or Wake Lock)
- [ ] Default Cap HMR uses `127.0.0.1` + `adb reverse` (mic / secure context; kits load)
- [ ] `CAP_DEV_HOST=<lan-ip>` skips reverse (LAN HMR escape hatch)
- [ ] GitHub Pages `pnpm run build` (`/grooves/`) still works

---

## Open follow-ups (not this plan)

- Touch layout / larger hit targets
- `adb reverse` for browser-only USB HTTPS (Cap HMR reverse is in `start.sh --android`)
- Parcel HMR reconnect patch
- iOS shell
