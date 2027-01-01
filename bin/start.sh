#!/usr/bin/env bash
# Parcel hosts + optional Cap Android / iOS client.
#
# Usage:
#   ./bin/start.sh                         # HTTPS :37852 (desktop) + HTTP :37853
#   ./bin/start.sh --android               # + Cap live-reload via adb reverse → http://127.0.0.1:37853
#   ./bin/start.sh --android --emulator    # boot the local AVD if needed, then Cap
#   ./bin/start.sh --android --wifi        # find the phone on the LAN, then Cap over WiFi adb
#   ./bin/start.sh --android --no-hmr      # Cap against bundled dist (HMR off)
#   ./bin/start.sh --ios                   # + Cap iOS Simulator live-reload → http://127.0.0.1:37853
#   ./bin/start.sh --ios --no-hmr          # Cap iOS Simulator against bundled dist
#
# Env:
#   PARCEL_HTTPS_PORT  desktop HTTPS (default 37852)
#   PARCEL_PORT        Cap HTTP live-reload (default 37853; --port overrides)
#   CAP_DEV_HOST       Cap live-reload host (default: 127.0.0.1 + adb reverse; set LAN IP to skip reverse)
#   ADB_WIFI_IP        optional phone LAN IP or IP:port if discovery misses it
#   ADB_TCP_PORT       phone adb tcp port for classic USB→tcpip (default 5555)
#   GROOVES_AVD        emulator AVD name (default alcatel-6025d)
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"
# shellcheck source=inc/common.sh
source "$SCRIPT_DIR/inc/common.sh"
# shellcheck source=inc/adb-wifi.sh
source "$SCRIPT_DIR/inc/adb-wifi.sh"
# shellcheck source=inc/avd.sh
source "$SCRIPT_DIR/inc/avd.sh"

DO_ANDROID=0
DO_IOS=0
DO_HMR=1
DO_WIFI=0
DO_EMULATOR=0
WIFI_IP=
AVD_NAME=
PARCEL_HTTPS_PORT="${PARCEL_HTTPS_PORT:-37852}"
PARCEL_PORT="${PARCEL_PORT:-37853}"
PARCEL_HTTP_PID=
PARCEL_HTTPS_PID=
PARCEL_WATCH_PID=
ADB_REVERSE_PORT=
CLEANING=0

usage() {
  echo "Usage: $0 [--android] [--ios] [--emulator] [--avd NAME] [--wifi [IP]] [--hmr|--no-hmr] [--port N] [--help]"
  echo ""
  echo "  Starts Parcel HTTPS :${PARCEL_HTTPS_PORT} (desktop) and HTTP :${PARCEL_PORT} (Cap)."
  echo ""
  echo "  --android       Cap sync + run (default: live-reload / HMR on → HTTP port)"
  echo "  --ios           Cap sync + run iOS Simulator (live-reload → HTTP port)"
  echo "  --emulator      Boot AVD ${GROOVES_AVD} if needed (implies --android)"
  echo "  --avd NAME      Use this AVD (implies --emulator)"
  echo "  --wifi [IP]     find phone on LAN / wireless debugging (implies --android)"
  echo "  --hmr           Cap live-reload (default with --android / --ios)"
  echo "  --no-hmr        Cap run against synced dist/ (no --live-reload)"
  echo "  --port N        Cap HTTP / HMR port (default: ${PARCEL_PORT})"
  echo ""
  echo "  Cap HMR defaults to http://127.0.0.1:${PARCEL_PORT} via adb reverse"
  echo "  (secure context for getUserMedia; 127.0.0.1 avoids ::1 vs reverse)."
  echo "  Set CAP_DEV_HOST=<lan-ip> to use LAN instead."
  echo "  --wifi: look on the LAN first, then reverse (unplug USB for an audio interface)."
}

while [ $# -gt 0 ]; do
  case "$1" in
    --android) DO_ANDROID=1; shift ;;
    --ios) DO_IOS=1; shift ;;
    --emulator) DO_EMULATOR=1; DO_ANDROID=1; shift ;;
    --avd)
      if [ -z "${2:-}" ] || [[ "${2}" == -* ]]; then
        echo "--avd requires an AVD name" >&2
        exit 1
      fi
      AVD_NAME="$2"
      DO_EMULATOR=1
      DO_ANDROID=1
      shift 2
      ;;
    --avd=*)
      AVD_NAME="${1#*=}"
      if [ -z "$AVD_NAME" ]; then
        echo "--avd requires an AVD name" >&2
        exit 1
      fi
      DO_EMULATOR=1
      DO_ANDROID=1
      shift
      ;;
    --wifi)
      DO_WIFI=1
      DO_ANDROID=1
      if [ -n "${2:-}" ] && [[ "${2}" != -* ]]; then
        WIFI_IP="$2"
        shift 2
      else
        shift
      fi
      ;;
    --wifi=*)
      DO_WIFI=1
      DO_ANDROID=1
      WIFI_IP="${1#*=}"
      shift
      ;;
    --hmr) DO_HMR=1; shift ;;
    --no-hmr) DO_HMR=0; shift ;;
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
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

for port in "$PARCEL_PORT" "$PARCEL_HTTPS_PORT"; do
  if [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    echo "Invalid port: ${port}" >&2
    exit 1
  fi
done
if [ "$PARCEL_PORT" -eq "$PARCEL_HTTPS_PORT" ]; then
  echo "Cap HTTP port and desktop HTTPS port must differ (got ${PARCEL_PORT})." >&2
  exit 1
fi
if [ "$DO_ANDROID" -eq 1 ] && [ "$DO_IOS" -eq 1 ]; then
  echo "Run one Cap client at a time: --android or --ios." >&2
  exit 1
fi

require_pnpm

wait_for_url() {
  local url="$1"
  local pid="${2:-}"
  local deadline=$((SECONDS + 45))
  echo "Waiting for ${url} ..."
  while (( SECONDS < deadline )); do
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
      wait "$pid" 2>/dev/null || true
      echo "Parcel exited before becoming ready (pid ${pid})" >&2
      return 2
    fi
    if command -v curl &>/dev/null; then
      if curl -skf -o /dev/null "$url"; then
        return 0
      fi
    else
      local host port
      host="${url#*://}"
      host="${host%%/*}"
      port="${host##*:}"
      host="${host%%:*}"
      if (echo >/dev/tcp/"$host"/"$port") 2>/dev/null; then
        return 0
      fi
    fi
    sleep 0.25
  done
  echo "Timed out waiting for ${url}" >&2
  return 1
}

stop_pid() {
  local pid="${1:-}"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
}

stop_children() {
  local pid
  stop_pid "${PARCEL_WATCH_PID:-}"
  PARCEL_WATCH_PID=
  # Foreground Cap is a child of this script; Parcel watcher only signals us.
  for pid in $(pgrep -P "$$" 2>/dev/null || true); do
    case "$pid" in
      "${PARCEL_HTTPS_PID:-}"|"${PARCEL_HTTP_PID:-}") continue ;;
    esac
    stop_pid "$pid"
  done
}

stop_parcels() {
  local pid
  for pid in "${PARCEL_HTTP_PID:-}" "${PARCEL_HTTPS_PID:-}"; do
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  PARCEL_HTTP_PID=
  PARCEL_HTTPS_PID=
  pkill -f "parcel serve --target default --host 0.0.0.0 --port ${PARCEL_PORT}" 2>/dev/null || true
  pkill -f "parcel serve --target default --host 0.0.0.0 --port ${PARCEL_HTTPS_PORT}" 2>/dev/null || true
  # Older sessions started without --target default.
  pkill -f "parcel serve --host 0.0.0.0 --port ${PARCEL_PORT}" 2>/dev/null || true
  pkill -f "parcel serve --host 0.0.0.0 --port ${PARCEL_HTTPS_PORT}" 2>/dev/null || true
}

# Prefer ANDROID_SERIAL (set by --wifi) when USB + WiFi both appear.
adb_dev() {
  if [ -n "${ANDROID_SERIAL:-}" ]; then
    adb -s "$ANDROID_SERIAL" "$@"
  else
    adb "$@"
  fi
}

clear_adb_reverse() {
  if [ -n "${ADB_REVERSE_PORT:-}" ] && command -v adb &>/dev/null; then
    adb_dev reverse --remove "tcp:${ADB_REVERSE_PORT}" 2>/dev/null || true
    ADB_REVERSE_PORT=
  fi
}

# Device/emulator → host Parcel (http://localhost:PORT is a secure context; LAN IP is not).
ensure_adb_reverse() {
  local port="$1"
  require_adb
  echo "adb reverse tcp:${port} tcp:${port} (Cap → host Parcel)..."
  if [ -n "${ANDROID_SERIAL:-}" ]; then
    echo "  (device ${ANDROID_SERIAL})"
  fi
  if ! adb_dev reverse "tcp:${port}" "tcp:${port}"; then
    echo "adb reverse failed — is a device/emulator authorized? (adb devices)" >&2
    adb devices -l >&2 || true
    exit 1
  fi
  ADB_REVERSE_PORT="$port"
}

cleanup() {
  if [ "$CLEANING" -eq 1 ]; then
    return 0
  fi
  CLEANING=1
  trap - EXIT INT TERM
  stop_children
  stop_parcels
  clear_adb_reverse
}
trap cleanup EXIT INT TERM

# Cap live-reload blocks on this terminal; stop the session if Parcel dies first.
watch_parcels() {
  (
    while kill -0 "$PARCEL_HTTPS_PID" 2>/dev/null && kill -0 "$PARCEL_HTTP_PID" 2>/dev/null; do
      sleep 0.4
    done
    echo "Parcel exited — stopping." >&2
    kill -TERM "$$" 2>/dev/null || true
  ) &
  PARCEL_WATCH_PID=$!
}

start_parcel() {
  # args: scheme(http|https) port hmr_host → sets PARCEL_HTTP_PID or PARCEL_HTTPS_PID
  local scheme="$1"
  local port="$2"
  local hmr_host="$3"
  local pid_var="$4"
  # Separate caches and dist dirs. A shared dist lets the Cap HTTP build overwrite
  # the HTTPS bundle with HMR_SECURE=false, so https://localhost opens ws:// and dies.
  local cache_dir=".parcel-cache-${scheme}"
  local dist_dir=".parcel-dist-${scheme}"
  # Ignore package.json / lockfile so version bumps don't full-reload the session.
  # Parcel takes one comma-separated --watch-ignore value (space-separated becomes entries!).
  # Restart Parcel after real dep/script changes.
  local -a args=(
    serve --target default --host 0.0.0.0 --port "$port"
    --hmr-port "$port"
    --cache-dir "$cache_dir"
    --dist-dir "$dist_dir"
    --watch-ignore package.json,pnpm-lock.yaml
  )
  # Empty hmr_host: Parcel runtime uses location.hostname, so localhost stays on localhost.
  if [ -n "$hmr_host" ]; then
    args+=(--hmr-host "$hmr_host")
  fi
  if [ "$scheme" = https ]; then
    args+=(--https)
  fi
  pnpm exec parcel "${args[@]}" &
  printf -v "$pid_var" '%s' "$!"
}

# Desktop HTTPS HMR host. Empty means the page hostname (localhost / 127.0.0.1 / LAN).
# Pinning the LAN IP makes https://localhost open wss://LAN, which fails: Parcel's
# HTTPS cert is only issued for localhost, 127.0.0.1, and 0.0.0.0.
resolve_desktop_hmr_host() {
  if [ -n "${CAP_DEV_HOST:-}" ]; then
    echo "$CAP_DEV_HOST"
    return 0
  fi
}

# Cap WebView live-reload host. Prefer 127.0.0.1 + adb reverse (secure context / mic).
# Use IPv4 literal — WebView "localhost" can hit ::1 while adb reverse is IPv4-only.
# Must match Cap HTTP Parcel --hmr-host (never the desktop LAN hmr-host): a secure
# context page + HMR_HOST=LAN makes Parcel use wss://LAN:37853 → SSL error on HTTP.
resolve_cap_lr_host() {
  if [ -n "${CAP_DEV_HOST:-}" ]; then
    echo "$CAP_DEV_HOST"
    return 0
  fi
  echo "127.0.0.1"
}

prep_cap_android() {
  if [ ! -f capacitor.config.json ] && [ ! -f capacitor.config.ts ]; then
    echo "Missing capacitor.config.json — run: ./bin/init.sh --android" >&2
    exit 1
  fi
  if [ ! -d dist ] || [ ! -f dist/index.html ]; then
    echo "No dist/ yet — running one-time build:cap for Cap webDir..."
    pnpm run build:cap
  fi
  if [ ! -d android ]; then
    echo "Missing android/ — run: ./bin/init.sh --android" >&2
    exit 1
  fi
  pnpm exec cap sync android
  patch_android
  echo "Generating icons..."
  pnpm run generate:icons
  ensure_android_gradle_for_jdk
}

launch_cap_android() {
  # Drop sticky "prefer static" so this launch follows Cap live-reload / bundled mode.
  adb_dev shell "run-as $(cap_app_id) rm -f shared_prefs/grooves.loadmode.xml" 2>/dev/null || true

  local -a cap_args=(run android)
  # USB + WiFi both listed → Cap prompts interactively; pin WiFi (or explicit) serial.
  if [ -n "${ANDROID_SERIAL:-}" ]; then
    cap_args+=(--target "$ANDROID_SERIAL")
  fi

  if [ "$DO_HMR" -eq 1 ]; then
    if [ -z "${CAP_DEV_HOST:-}" ]; then
      ensure_adb_reverse "$PARCEL_PORT"
    else
      echo "CAP_DEV_HOST=${CAP_LR_HOST} — skipping adb reverse (LAN HMR; mic needs https or 127.0.0.1)."
    fi
    echo "Starting android (Cap live-reload → http://${CAP_LR_HOST}:${PARCEL_PORT})..."
    # Foreground so the device picker / Ctrl+C own the TTY. Parcel stays in the background.
    pnpm exec cap "${cap_args[@]}" \
      --live-reload \
      --host "$CAP_LR_HOST" \
      --port "$PARCEL_PORT"
  else
    echo "Starting android (Cap bundled dist, HMR off)..."
    pnpm exec cap "${cap_args[@]}"
  fi
}

if [ "$DO_ANDROID" -eq 1 ]; then
  require_java
  ensure_android_sdk
  require_adb
  if [ -n "$AVD_NAME" ]; then
    GROOVES_AVD="$AVD_NAME"
  fi
  DEVICES=$(adb devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1}')
  USB_OR_WIFI_DEVICES=$(echo "$DEVICES" | awk 'NF && $1 !~ /^emulator-/ {print}')
  if [ "$DO_WIFI" -eq 1 ] && [ "$DO_EMULATOR" -eq 1 ]; then
    echo "--wifi and --emulator cannot be used together." >&2
    exit 1
  fi
  if [ "$DO_WIFI" -eq 0 ] && [ -z "${ANDROID_SERIAL:-}" ] && { [ "$DO_EMULATOR" -eq 1 ] || [ -z "$USB_OR_WIFI_DEVICES" ]; }; then
    if [ "$DO_EMULATOR" -eq 1 ]; then
      echo "Using AVD ${GROOVES_AVD}."
    else
      echo "No USB/WiFi device — using AVD ${GROOVES_AVD}."
    fi
    ensure_grooves_emulator
    DEVICES=$(adb devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1}')
  fi
  if [ -z "$DEVICES" ] && [ "$DO_WIFI" -eq 0 ]; then
    echo "No Android device or emulator found." >&2
    echo "  Device:    enable USB debugging and check: adb devices" >&2
    echo "  Emulator:  $0 --android --emulator" >&2
    echo "  Or WiFi:   $0 --android --wifi [<phone-ip>]" >&2
    echo "Packaged APK (no live-reload):" >&2
    echo "  ./bin/build.sh --android && ./bin/deploy.sh --android" >&2
    exit 1
  fi
  if [ "$DO_WIFI" -eq 1 ]; then
    echo "Switching to adb over WiFi..."
    if ! ensure_adb_wifi "${WIFI_IP:-}"; then
      exit 1
    fi
    echo "WiFi adb up — you can unplug USB for an audio interface."
    echo "Debug console: Chrome → chrome://inspect/#devices"
    DEVICES=$(adb devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1}')
    if [ -z "$DEVICES" ]; then
      echo "No device after WiFi switch (adb devices)." >&2
      exit 1
    fi
  fi
  prep_cap_android
fi

prep_cap_ios() {
  if [ ! -f capacitor.config.json ] && [ ! -f capacitor.config.ts ]; then
    echo "Missing capacitor.config.json — run: ./bin/init.sh --ios" >&2
    exit 1
  fi
  if [ ! -d dist ] || [ ! -f dist/index.html ]; then
    echo "No dist/ yet — running one-time build:cap for Cap webDir..."
    pnpm run build:cap
  fi
  if [ ! -d ios ]; then
    echo "Missing ios/ — run: ./bin/init.sh --ios" >&2
    exit 1
  fi
  pnpm exec cap sync ios
  patch_ios
  echo "Generating icons..."
  pnpm run generate:icons
  pod_install_ios
}

launch_cap_ios() {
  local -a cap_args=(run ios)
  if [ "$DO_HMR" -eq 1 ]; then
    echo "Starting ios Simulator (Cap live-reload → http://${CAP_LR_HOST}:${PARCEL_PORT})..."
    pnpm exec cap "${cap_args[@]}" \
      --live-reload \
      --host "$CAP_LR_HOST" \
      --port "$PARCEL_PORT"
  else
    echo "Starting ios Simulator (Cap bundled dist, HMR off)..."
    pnpm exec cap "${cap_args[@]}"
  fi
}

if [ "$DO_IOS" -eq 1 ]; then
  require_ios_build_tools
  prep_cap_ios
fi

DESKTOP_HMR_HOST="$(resolve_desktop_hmr_host || true)"

CAP_LR_HOST=127.0.0.1
CAP_HTTP_HMR_HOST=127.0.0.1
if { [ "$DO_ANDROID" -eq 1 ] || [ "$DO_IOS" -eq 1 ]; } && [ "$DO_HMR" -eq 1 ]; then
  CAP_LR_HOST="$(resolve_cap_lr_host)"
  CAP_HTTP_HMR_HOST="$CAP_LR_HOST"
fi

echo "Starting Parcel:"
echo "  Desktop HTTPS  https://127.0.0.1:${PARCEL_HTTPS_PORT} (hmr-host ${DESKTOP_HMR_HOST:-page host})"
echo "  Cap HTTP       http://127.0.0.1:${PARCEL_PORT} (hmr-host ${CAP_HTTP_HMR_HOST})"
if { [ "$DO_ANDROID" -eq 1 ] || [ "$DO_IOS" -eq 1 ]; } && [ "$DO_HMR" -eq 1 ]; then
  echo "  Cap WebView    http://${CAP_LR_HOST}:${PARCEL_PORT}/"
fi

stop_parcels
start_parcel https "$PARCEL_HTTPS_PORT" "$DESKTOP_HMR_HOST" PARCEL_HTTPS_PID
start_parcel http "$PARCEL_PORT" "$CAP_HTTP_HMR_HOST" PARCEL_HTTP_PID

if ! wait_for_url "https://127.0.0.1:${PARCEL_HTTPS_PORT}/" "$PARCEL_HTTPS_PID"; then
  exit 1
fi
if ! wait_for_url "http://127.0.0.1:${PARCEL_PORT}/" "$PARCEL_HTTP_PID"; then
  exit 1
fi

echo "Parcel ready (https pid ${PARCEL_HTTPS_PID}, http pid ${PARCEL_HTTP_PID}). Ctrl+C stops all."

if [ "$DO_ANDROID" -eq 1 ] || [ "$DO_IOS" -eq 1 ]; then
  watch_parcels
  set +e
  if [ "$DO_ANDROID" -eq 1 ]; then
    launch_cap_android
  else
    launch_cap_ios
  fi
  cap_status=$?
  set -e
  stop_pid "${PARCEL_WATCH_PID:-}"
  PARCEL_WATCH_PID=
  if [ "$DO_HMR" -eq 1 ]; then
    # Live-reload Cap stays up until Ctrl+C (or deploy failure).
    exit "$cap_status"
  fi
  if [ "$cap_status" -ne 0 ]; then
    exit "$cap_status"
  fi
  echo "Cap launched. Parcel still serving. Ctrl+C stops all."
fi

wait "$PARCEL_HTTPS_PID" "$PARCEL_HTTP_PID"
