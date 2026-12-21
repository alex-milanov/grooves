# iOS Capacitor shell — constraints + Cap 6 bootstrap

**Date:** 2026-12-20  
**Status:** Constraints recorded; Cap 6 Simulator bootstrap landed (this Air can `init --ios`; compile needs Xcode 15+)  
**Related:** [`2026-12-05-01-android-cap-shell.md`](2026-12-05-01-android-cap-shell.md)  
**Siblings:** [`org/iblokz/ide`](../../../org/iblokz/ide) (Cap **5** `--ios` Simulator zip; borrow init/build/deploy shape, not Cap major or CocoaPods-for-device)

---

## Goal (this slice)

Add a **thin Capacitor 6 iOS shell** on the current Grooves stack (`@capacitor/*` `^6`, KeepAwake `^5`), with the same split as Android:

1. **HMR on** — Parcel HTTP + Cap live-reload  
2. **HMR off** — packaged web assets in the native app  

This slice targets **Simulator** first. USB install onto the attached iPhone is a later slice.

App logic stays in the Parcel web app. The shell is bridge + mic usage string + KeepAwake.

---

## Device we will target later

Observed 2026-12-20 on the development Air, USB attached:

| Field | Value |
|-------|--------|
| Name | Artefact’s iPhone |
| iOS | **27.2.1** |
| UDID | `00008130-0004051A22FA001C` |
| USB | Apple `05ac:12a8` (iPhone 5 and later PID) |

That phone is the eventual deploy target (same role as BraX3 on Android). This bootstrap does **not** install onto it.

---

## Constraints (as of 2026-12-20)

### This laptop cannot build or USB-install for that iPhone

| Item | This Air | Needed for iOS 27.2.1 device install |
|------|----------|--------------------------------------|
| CPU | Intel `x86_64` | Apple silicon (Xcode 27 is Apple silicon only) |
| macOS | Monterey **12.7.6** | Tahoe **26.6+** |
| Xcode | **14.2** (iOS SDK 16.2; device support through iOS 16.2) | **Xcode 27.2+** (iOS 27.2 SDK) |
| Signing | 0 codesigning identities; no Apple ID team in Xcode | Development cert + team for `audio.grooves.app` |
| Node | **22.22.0** | Node **24+** if/when Capacitor moves to **9** |

Xcode 14.2 can list the phone. It cannot compile or install a development build onto iOS 27.2.1.

Capacitor **6** itself wants **Xcode 15+**. This Air cannot compile a Cap 6 iOS app at all (Simulator or device). Local `./bin/init.sh --ios` can still add the gitignored `ios/` tree; `xcodebuild` on this Mac is expected to fail until the host moves.

### GitHub CI

- `macos-latest` (Dec 2026) is macOS 26 / **Xcode 26.6** — usable for a Cap 6 Simulator compile, not the iOS 27 device SDK.  
- iOS 27 device/SDK builds need the **`xcode-27`** runner, with Xcode **27.2** selected for this phone.  
- A GitHub-hosted runner has **no USB** to the laptop’s iPhone.  
- ide’s unsigned Simulator `.app.zip` does **not** run on a physical iPhone.  
- A CI IPA still needs a signature whose profile lists this UDID.  
- **TestFlight** can deliver a CI build to the phone without USB, and needs a paid Apple Developer Program membership.  
- This Air cannot sideload a CI IPA onto iOS 27.2.1 (Xcode 14.2; current Apple Configurator wants macOS 15.7+).

### Capacitor generation

| Stack | Role now | Role for iOS 27.2.1 later |
|-------|----------|---------------------------|
| Grooves today | Cap **6**, KeepAwake **5**, Node 22 | Stay on Cap 6 for this bootstrap |
| Cap 6 | Min Xcode 15, iOS 13 | Unsupported (ext. support ended 2026-01-20); not the Xcode 27 line |
| Cap **9** (GA 2026-11-30) | — | Min Xcode **27**, iOS **16**, Node **24**; KeepAwake **9**; SPM default |

Android stays Cap 6 in this slice. A Cap 9 bump is a separate migration (Android `minSdk` 26, `cap run --url`, SwiftUI iOS entry).

### Phone-side (when device install is in scope)

- Trust This Computer  
- Developer Mode (iOS 16+)  
- Trust the developer certificate after the first signed install  
- Free Personal Team is enough for USB sideload (7-day expiry); TestFlight/App Store need the paid program  

### App / shell gaps vs Android (still open after bootstrap)

- iPhone HMR cannot use `adb reverse`. Simulator can load `http://127.0.0.1:<port>`. A physical device needs the Mac LAN IP; plain `http://LAN` is not a secure context, so loop-record mic stays blocked (same as Android `CAP_DEV_HOST`).  
- First useful **device** smoke should be packaged / HMR off (`capacitor://localhost` is a secure context).  
- Android `MicPermission` / `KeepInWebView` plugins are Java-only. iOS mic uses `NSMicrophoneUsageDescription` + WKWebView `getUserMedia`. HMR ↔ packaged toggle stays Android-only until an iOS plugin exists.  
- Settings audio copy that talks about Android routes must not run on iOS.

---

## Non-goals (this slice)

- USB install / `devicectl` onto Artefact’s iPhone  
- Capacitor 9 / Xcode 27 / Node 24 upgrade  
- TestFlight, App Store, paid signing in CI  
- iOS KeepInWebView / in-app HMR toggle  
- Touch layout redesign  

---

## Bootstrap shape (Cap 6, ide-like)

| Script | Role |
|--------|------|
| `./bin/init.sh --ios` | Darwin + Xcode + CocoaPods; `cap add ios` if missing; Info.plist mic + local-network keys; `pod install` |
| `./bin/start.sh --ios` | Parcel + `cap run ios` live-reload (Simulator; host `127.0.0.1`) |
| `./bin/build.sh --ios` | `build:cap` + `cap sync ios` + unsigned Simulator `.app.zip` → `artifacts/ios/` |
| `./bin/deploy.sh --ios` | Install that zip on a booted Simulator |

`/ios` is gitignored, same as `/android`. Cap 6 iOS still uses CocoaPods (`pod install`).

Compile/deploy of the Simulator app needs a Mac with **Xcode 15+**. Device install onto iOS 27.2.1 needs the later host + signing slice above.

---

## Later: that iPhone

1. Apple silicon Mac, Tahoe 26.6+, Xcode 27.2, Node 24 if Cap 9.  
2. Decide Cap 6-on-Xcode-27 (unsupported) vs Cap 9 migration.  
3. Register UDID, development signing, Developer Mode.  
4. Packaged Debug install over USB (`cap run ios --target <udid>` or equivalent).  
5. Optional CI: `xcode-27` + signed IPA and/or TestFlight.  
6. Device HMR over LAN / HTTPS; iOS load-mode toggle if wanted.
