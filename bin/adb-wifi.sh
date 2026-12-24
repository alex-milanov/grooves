#!/usr/bin/env bash
# Switch the phone to adb-over-WiFi so USB can go to an audio interface.
# Cap HMR still uses adb reverse → http://127.0.0.1:37853 (works on WiFi adb too).
#
# Usage:
#   ./bin/adb-wifi.sh                  # find phone on LAN, or USB once → tcpip
#   ./bin/adb-wifi.sh --reconnect IP    # already on WiFi (no USB)
#   ./bin/adb-wifi.sh --reverse         # re-apply Cap HMR reverse
#   ./bin/adb-wifi.sh --disconnect
#
# Prefer: ./bin/start.sh --android --wifi
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"
# shellcheck source=inc/common.sh
source "$SCRIPT_DIR/inc/common.sh"
# shellcheck source=inc/adb-wifi.sh
source "$SCRIPT_DIR/inc/adb-wifi.sh"

PARCEL_PORT="${PARCEL_PORT:-37853}"
DO_REVERSE=0
DO_DISCONNECT=0
RECONNECT_IP=

usage() {
  echo "Usage: $0 [--reconnect IP] [--reverse] [--port N] [--disconnect] [--help]"
  echo ""
  echo "  Looks on the LAN / wireless debugging first, then USB tcpip if needed."
  echo "  --reconnect IP   connect to IP:${ADB_TCP_PORT} or IP:port (skip tcpip)"
  echo "  --reverse        adb reverse tcp:${PARCEL_PORT} (Cap HMR → host Parcel)"
  echo "  --port N         Cap / reverse port (default ${PARCEL_PORT})"
  echo "  --disconnect     adb disconnect all WiFi targets"
  echo ""
  echo "  Usually: ./bin/start.sh --android --wifi"
  echo "  ADB_TCP_PORT=5555  ADB_WIFI_IP=<ip>"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --reconnect)
      if [ -z "${2:-}" ]; then
        echo "--reconnect requires an IP" >&2
        exit 1
      fi
      RECONNECT_IP="$2"
      shift 2
      ;;
    --reconnect=*)
      RECONNECT_IP="${1#*=}"
      shift
      ;;
    --reverse) DO_REVERSE=1; shift ;;
    --port)
      if [ -z "${2:-}" ] || ! [[ "${2}" =~ ^[0-9]+$ ]]; then
        echo "--port requires a numeric port" >&2
        exit 1
      fi
      PARCEL_PORT="$2"
      shift 2
      ;;
    --port=*)
      PARCEL_PORT="${1#*=}"
      if ! [[ "$PARCEL_PORT" =~ ^[0-9]+$ ]]; then
        echo "--port requires a numeric port" >&2
        exit 1
      fi
      shift
      ;;
    --disconnect) DO_DISCONNECT=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

require_adb

if [ "$DO_DISCONNECT" -eq 1 ]; then
  echo "adb disconnect..."
  adb disconnect || true
  adb devices -l
  exit 0
fi

ensure_adb_wifi "${RECONNECT_IP:-}"

echo ""
echo "Unplug USB if you need the port for an audio interface."
echo "Debug: Chrome → chrome://inspect/#devices"
echo "Or:    ./bin/start.sh --android --wifi"

if [ "$DO_REVERSE" -eq 1 ]; then
  echo "adb reverse tcp:${PARCEL_PORT} tcp:${PARCEL_PORT}..."
  if ! adb reverse "tcp:${PARCEL_PORT}" "tcp:${PARCEL_PORT}"; then
    echo "adb reverse failed — is the WiFi device authorized? (adb devices)" >&2
    exit 1
  fi
  adb reverse --list || true
fi

adb devices -l
