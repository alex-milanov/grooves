#!/usr/bin/env bash
# Build native artifacts into artifacts/.
#
# Usage:
#   ./bin/build.sh --android    # debug APK → artifacts/android/
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"
# shellcheck source=inc/common.sh
source "$SCRIPT_DIR/inc/common.sh"

DO_ANDROID=0

usage() {
  echo "Usage: $0 --android [--help]"
  echo ""
  echo "  --android   Web build (public-url ./) + Cap sync + debug APK → artifacts/android/"
}

for arg in "$@"; do
  case "$arg" in
    --android) DO_ANDROID=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; usage >&2; exit 1 ;;
  esac
done

if [ "$DO_ANDROID" -eq 0 ]; then
  usage >&2
  exit 1
fi

require_pnpm
mkdir -p artifacts/android

NAME=$(node -p "require('./package.json').name")
VERSION=$(node -p "require('./package.json').version")

if [ ! -f capacitor.config.json ] && [ ! -f capacitor.config.ts ]; then
  echo "Missing capacitor.config.json — run: ./bin/init.sh --android" >&2
  exit 1
fi
if [ ! -d android ]; then
  echo "Missing android/ — run: ./bin/init.sh --android" >&2
  exit 1
fi

require_java
ensure_android_sdk
echo "Using Android SDK at $ANDROID_HOME"

echo "Building web app for Cap (public-url ./)..."
pnpm run build:cap
pnpm exec cap sync android
patch_android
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
