#!/usr/bin/env bash
# Scaffold / verify native targets — does not build dist/ or packages.
#
# Usage:
#   ./bin/init.sh --android
#   ./bin/init.sh --avd
#   ./bin/init.sh --android --avd
#   ./bin/init.sh             # same as --android (Android-only project)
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
DO_AVD=0

usage() {
  echo "Usage: $0 [--android] [--avd] [--help]"
  echo ""
  echo "  --android   Capacitor: ensure deps, cap add android if missing, patch shell (JDK + Android SDK)"
  echo "  --avd       Install emulator packages and create/patch the ${GROOVES_AVD} AVD"
  echo ""
  echo "  (no flags)  Same as --android"
  echo ""
  echo "  Init does not build dist/ — use ./bin/build.sh --android or ./bin/start.sh --android"
}

if [ "$#" -eq 0 ]; then
  DO_ANDROID=1
else
  for arg in "$@"; do
    case "$arg" in
      --android) DO_ANDROID=1 ;;
      --avd) DO_AVD=1 ;;
      -h|--help) usage; exit 0 ;;
      *) echo "Unknown option: $arg" >&2; usage >&2; exit 1 ;;
    esac
  done
fi

if [ "$DO_ANDROID" -eq 1 ]; then
  require_pnpm
  echo "Installing dependencies..."
  pnpm install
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
  ensure_android_gradle_for_jdk
  echo "Android ready."
  echo "  Dev (HMR):  ./bin/start.sh --android"
  echo "  Packaged:   ./bin/build.sh --android && ./bin/deploy.sh --android"
fi

echo "init done."
