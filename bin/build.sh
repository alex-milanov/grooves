#!/usr/bin/env bash
# Build native artifacts into artifacts/.
#
# Usage:
#   ./bin/build.sh --android    # debug APK → artifacts/android/
#   ./bin/build.sh --ios        # Simulator .app.zip → artifacts/ios/
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"
# shellcheck source=inc/common.sh
source "$SCRIPT_DIR/inc/common.sh"

DO_ANDROID=0
DO_IOS=0

usage() {
  echo "Usage: $0 [--android] [--ios] [--help]"
  echo ""
  echo "  --android   Web build (public-url ./) + Cap sync + debug APK → artifacts/android/"
  echo "  --ios       Web build + Cap sync + unsigned Simulator .app.zip → artifacts/ios/"
}

for arg in "$@"; do
  case "$arg" in
    --android) DO_ANDROID=1 ;;
    --ios) DO_IOS=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; usage >&2; exit 1 ;;
  esac
done

if [ "$DO_ANDROID" -eq 0 ] && [ "$DO_IOS" -eq 0 ]; then
  usage >&2
  exit 1
fi

require_pnpm

NAME=$(node -p "require('./package.json').name")
VERSION=$(node -p "require('./package.json').version")

if [ ! -f capacitor.config.json ] && [ ! -f capacitor.config.ts ]; then
  echo "Missing capacitor.config.json — run: ./bin/init.sh --android or --ios" >&2
  exit 1
fi

echo "Building web app for Cap (public-url ./)..."
pnpm run build:cap

if [ "$DO_ANDROID" -eq 1 ]; then
  mkdir -p artifacts/android
  if [ ! -d android ]; then
    echo "Missing android/ — run: ./bin/init.sh --android" >&2
    exit 1
  fi
  require_java
  ensure_android_sdk
  echo "Using Android SDK at $ANDROID_HOME"
  pnpm exec cap sync android
  patch_android
  echo "Generating icons..."
  pnpm run generate:icons
  ensure_android_gradle_for_jdk

  echo "Assembling debug APK..."
  (cd android && ./gradlew assembleDebug)

  APK_SRC=$(ls -1t android/app/build/outputs/apk/debug/*.apk 2>/dev/null | head -n1 || true)
  if [ -z "$APK_SRC" ]; then
    echo "No debug APK produced under android/app/build/outputs/apk/debug/" >&2
    exit 1
  fi
  APK_OUT="artifacts/android/${NAME}-${VERSION}-android-debug.apk"
  cp -f "$APK_SRC" "$APK_OUT"
  echo "Wrote $APK_OUT"
  ls -la "$APK_OUT"
fi

if [ "$DO_IOS" -eq 1 ]; then
  mkdir -p artifacts/ios
  require_ios_build_tools
  if [ ! -d ios ]; then
    echo "Missing ios/ — run: ./bin/init.sh --ios" >&2
    exit 1
  fi
  pnpm exec cap sync ios
  patch_ios
  echo "Generating icons..."
  pnpm run generate:icons
  pod_install_ios
  XC_ENTRY=$(ios_xcode_entry) || {
    echo "No ios/App Xcode project or workspace found after cap sync" >&2
    exit 1
  }
  DERIVED="ios/build"
  rm -rf "$DERIVED"
  echo "Building iOS Simulator app (unsigned)..."
  # shellcheck disable=SC2086
  xcodebuild build \
    $XC_ENTRY \
    -scheme App \
    -configuration Debug \
    -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$DERIVED" \
    CODE_SIGNING_ALLOWED=NO
  APP_PATH=$(find "$DERIVED/Build/Products" -name 'App.app' -type d | head -n1 || true)
  if [ -z "$APP_PATH" ]; then
    echo "Could not find App.app under $DERIVED/Build/Products" >&2
    exit 1
  fi
  ZIP_OUT="artifacts/ios/${NAME}-${VERSION}-ios-simulator.app.zip"
  rm -f "$ZIP_OUT"
  (
    cd "$(dirname "$APP_PATH")"
    zip -qr "$PROJECT_ROOT/$ZIP_OUT" "$(basename "$APP_PATH")"
  )
  echo "Wrote $ZIP_OUT"
  ls -la "$ZIP_OUT"
fi
