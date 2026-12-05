#!/usr/bin/env bash
# Install built Android artifacts via adb.
#
# Usage:
#   ./bin/deploy.sh --android
#   ./bin/deploy.sh --build --android
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"
# shellcheck source=inc/common.sh
source "$SCRIPT_DIR/inc/common.sh"

DO_BUILD=0
DO_ANDROID=0

usage() {
  echo "Usage: $0 [--build] --android [--help]"
  echo ""
  echo "  --android   adb install -r latest artifacts/android/*.apk"
  echo "  --build     Run ./bin/build.sh --android first"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --build) DO_BUILD=1; shift ;;
    --android) DO_ANDROID=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

if [ "$DO_ANDROID" -eq 0 ]; then
  usage >&2
  exit 1
fi

require_pnpm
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
echo "Deployed."
