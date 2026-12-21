#!/usr/bin/env bash
# Install built native artifacts.
#
# Usage:
#   ./bin/deploy.sh --android
#   ./bin/deploy.sh --ios
#   ./bin/deploy.sh --build --android
#   ./bin/deploy.sh --build --ios
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"
# shellcheck source=inc/common.sh
source "$SCRIPT_DIR/inc/common.sh"

DO_BUILD=0
DO_ANDROID=0
DO_IOS=0

usage() {
  echo "Usage: $0 [--build] [--android] [--ios] [--help]"
  echo ""
  echo "  --android   adb install -r latest artifacts/android/*.apk"
  echo "  --ios       Install Simulator .app from artifacts/ios zip (not a physical iPhone)"
  echo "  --build     Run ./bin/build.sh for the same target(s) first"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --build) DO_BUILD=1; shift ;;
    --android) DO_ANDROID=1; shift ;;
    --ios) DO_IOS=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

if [ "$DO_ANDROID" -eq 0 ] && [ "$DO_IOS" -eq 0 ]; then
  usage >&2
  exit 1
fi

require_pnpm

if [ "$DO_ANDROID" -eq 1 ]; then
  require_adb
  if [ "$DO_BUILD" -eq 1 ] || ! ls artifacts/android/*.apk &>/dev/null; then
    if [ "$DO_BUILD" -eq 0 ]; then
      echo "No APK in artifacts/android/ — building..."
    fi
    "$SCRIPT_DIR/build.sh" --android
  fi

  APK=$(ls -1t artifacts/android/*.apk 2>/dev/null | head -n1 || true)
  if [ -z "$APK" ]; then
    echo "No APK in artifacts/android/ after build." >&2
    exit 1
  fi

  DEVICES=$(adb devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1}')
  if [ -z "$DEVICES" ]; then
    echo "No authorized Android device (adb devices)." >&2
    exit 1
  fi

  echo "Installing $APK ..."
  adb install -r "$APK"
  echo "Android deployed."
fi

if [ "$DO_IOS" -eq 1 ]; then
  require_ios_build_tools
  if [ "$DO_BUILD" -eq 1 ] || ! ls artifacts/ios/*-ios-simulator.app.zip &>/dev/null; then
    if [ "$DO_BUILD" -eq 0 ]; then
      echo "No iOS Simulator zip in artifacts/ios/ — building..."
    fi
    "$SCRIPT_DIR/build.sh" --ios
  fi

  ZIP=$(ls -1t artifacts/ios/*-ios-simulator.app.zip 2>/dev/null | head -n1 || true)
  if [ -z "$ZIP" ]; then
    echo "No iOS Simulator zip in artifacts/ios/ after build." >&2
    exit 1
  fi

  TMP=$(mktemp -d "${TMPDIR:-/tmp}/grooves-ios-deploy.XXXXXX")
  trap 'rm -rf "$TMP"' EXIT
  unzip -q "$ZIP" -d "$TMP"
  APP_PATH=$(find "$TMP" -name '*.app' -type d | head -n1 || true)
  if [ -z "$APP_PATH" ]; then
    echo "No .app inside $ZIP" >&2
    exit 1
  fi

  BOOTED=$(xcrun simctl list devices | grep '(Booted)' | grep -Eo '[0-9A-Fa-f]{8}-([0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}' | head -n1 || true)
  if [ -z "$BOOTED" ]; then
    UDID=$(xcrun simctl list devices available | grep -E 'iPhone [0-9]' | grep -v generation | grep -v unavailable | grep -Eo '[0-9A-Fa-f]{8}-([0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}' | head -n1 || true)
    if [ -z "$UDID" ]; then
      UDID=$(xcrun simctl list devices available | grep -E 'iPhone' | grep -v unavailable | grep -Eo '[0-9A-Fa-f]{8}-([0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}' | head -n1 || true)
    fi
    if [ -z "$UDID" ]; then
      echo "No available iPhone simulator. Open Xcode → Window → Devices and Simulators." >&2
      exit 1
    fi
    echo "Booting simulator $UDID ..."
    xcrun simctl boot "$UDID" || true
    open -a Simulator
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      if xcrun simctl list devices | grep -q "$UDID.*(Booted)"; then
        break
      fi
      sleep 2
    done
    BOOTED="$UDID"
  fi
  echo "Installing $(basename "$APP_PATH") on simulator $BOOTED ..."
  xcrun simctl install "$BOOTED" "$APP_PATH"
  BUNDLE_ID=$(defaults read "$APP_PATH/Info" CFBundleIdentifier 2>/dev/null || cap_app_id)
  xcrun simctl launch "$BOOTED" "$BUNDLE_ID" || true
  echo "Launched $BUNDLE_ID on Simulator (physical iPhone install is a later slice)."
fi

echo "Deployed."
