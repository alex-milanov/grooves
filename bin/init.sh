#!/usr/bin/env bash
# Scaffold / verify native targets — does not build dist/ or packages.
#
# Usage:
#   ./bin/init.sh --android
#   ./bin/init.sh --ios
#   ./bin/init.sh --avd
#   ./bin/init.sh --android --avd
#   ./bin/init.sh             # same as --android (default native target)
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"
# shellcheck source=inc/common.sh
source "$SCRIPT_DIR/inc/common.sh"
# shellcheck source=inc/avd.sh
source "$SCRIPT_DIR/inc/avd.sh"

DO_ANDROID=0
DO_IOS=0
DO_AVD=0

usage() {
  echo "Usage: $0 [--android] [--ios] [--avd] [--help]"
  echo ""
  echo "  --android   Capacitor: ensure deps, cap add android if missing, patch shell (JDK + Android SDK)"
  echo "  --ios       Capacitor: ensure deps, cap add ios if missing, patch Info.plist, pod install (Darwin + Xcode)"
  echo "  --avd       Install emulator packages and create/patch the ${GROOVES_AVD} AVD"
  echo ""
  echo "  (no flags)  Same as --android"
  echo ""
  echo "  Init does not build dist/ — use ./bin/build.sh --android|--ios or ./bin/start.sh --android|--ios"
}

if [ "$#" -eq 0 ]; then
  DO_ANDROID=1
else
  for arg in "$@"; do
    case "$arg" in
      --android) DO_ANDROID=1 ;;
      --ios) DO_IOS=1 ;;
      --avd) DO_AVD=1 ;;
      -h|--help) usage; exit 0 ;;
      *) echo "Unknown option: $arg" >&2; usage >&2; exit 1 ;;
    esac
  done
fi

if [ "$DO_ANDROID" -eq 1 ] || [ "$DO_IOS" -eq 1 ]; then
  require_pnpm
  echo "Installing dependencies..."
  pnpm install
  echo "Generating icons..."
  pnpm run generate:icons
fi

if [ "$DO_AVD" -eq 1 ]; then
  echo "Preparing AVD ${GROOVES_AVD}..."
  ensure_grooves_avd
  echo "AVD ready."
  echo "  Start:  ./bin/start.sh --android --emulator"
fi

if [ "$DO_ANDROID" -eq 1 ]; then
  if [ ! -f capacitor.config.json ] && [ ! -f capacitor.config.ts ]; then
    echo "Missing capacitor.config.json" >&2
    exit 1
  fi
  require_java
  ensure_android_sdk
  echo "Using Android SDK at $ANDROID_HOME"
  if [ ! -d android ]; then
    # Cap add needs webDir to exist
    if [ ! -d dist ] || [ ! -f dist/index.html ]; then
      echo "No dist/ yet — running one-time build:cap for Cap webDir..."
      pnpm run build:cap
    fi
    echo "Adding Android platform (cap add)..."
    pnpm exec cap add android
  else
    echo "Android platform already present (android/)."
  fi
  patch_android
  pnpm run generate:icons
  ensure_android_gradle_for_jdk
  echo "Android ready."
  echo "  Dev (HMR):  ./bin/start.sh --android"
  echo "  Packaged:   ./bin/build.sh --android && ./bin/deploy.sh --android"
fi

if [ "$DO_IOS" -eq 1 ]; then
  if [ ! -f capacitor.config.json ] && [ ! -f capacitor.config.ts ]; then
    echo "Missing capacitor.config.json" >&2
    exit 1
  fi
  require_ios_init_tools
  if ! has_xcode_for_capacitor_ios; then
    echo "Note: Capacitor 6 iOS compile needs Xcode ${CAP_IOS_MIN_XCODE_MAJOR}+; this host has $(xcodebuild -version 2>/dev/null | head -n1)."
    echo "      Init can still add ios/; Simulator/device builds need a newer Xcode."
  fi
  if [ ! -d ios ]; then
    if [ ! -d dist ] || [ ! -f dist/index.html ]; then
      echo "No dist/ yet — running one-time build:cap for Cap webDir..."
      pnpm run build:cap
    fi
    echo "Adding iOS platform (cap add)..."
    pnpm exec cap add ios
  else
    echo "iOS platform already present (ios/)."
  fi
  patch_ios
  pnpm run generate:icons
  pod_install_ios
  echo "iOS ready."
  echo "  Dev (HMR):  ./bin/start.sh --ios"
  echo "  Packaged:   ./bin/build.sh --ios && ./bin/deploy.sh --ios"
  echo "  Device USB onto iOS 27 is a later slice — planning/2026-12-20-01-ios-cap-shell.md"
fi

echo "init done."
