#!/usr/bin/env bash
# WiFi adb helpers — sourced by bin/adb-wifi.sh and bin/start.sh (--wifi).
# Requires: bin/inc/common.sh already sourced; require_adb available.
#
# Env:
#   ADB_TCP_PORT   phone listen port (default 5555)
#   ADB_WIFI_IP    optional phone LAN IP (skip auto-detect / use for reconnect)

ADB_TCP_PORT="${ADB_TCP_PORT:-5555}"

# Optional serial (-s). Prefer reading IP over USB *before* `adb tcpip` — after
# tcpip the USB shell often drops and these commands fail.
adb_wifi_device_ip() {
  local serial="${1:-}"
  local -a adb_s=()
  local ip="" out=""
  if [ -n "$serial" ]; then
    adb_s=(-s "$serial")
  fi

  # ip route: "default via … dev wlan0 src 192.168.x.x"
  out=$(adb "${adb_s[@]}" shell "ip route get 1.1.1.1 2>/dev/null" 2>/dev/null | tr -d '\r' || true)
  ip=$(echo "$out" | awk '{for (i=1;i<=NF;i++) if ($i=="src") {print $(i+1); exit}}')

  if [ -z "$ip" ]; then
    out=$(adb "${adb_s[@]}" shell "ip -o -4 addr show scope global 2>/dev/null" 2>/dev/null | tr -d '\r' || true)
    # Prefer wlan* / wifi* / ap* lines
    ip=$(echo "$out" | awk '/wlan|wifi|wlan0|ap0/ {print $4; exit}' | cut -d/ -f1)
    if [ -z "$ip" ]; then
      ip=$(echo "$out" | awk '{print $4; exit}' | cut -d/ -f1)
    fi
  fi

  if [ -z "$ip" ]; then
    ip=$(adb "${adb_s[@]}" shell getprop dhcp.wlan0.ipaddress 2>/dev/null | tr -d '\r' || true)
  fi
  if [ -z "$ip" ]; then
    # dumpsys wifi (noisy; last resort)
    ip=$(
      adb "${adb_s[@]}" shell dumpsys wifi 2>/dev/null \
        | tr -d '\r' \
        | awk -F= '/mIpAddress|ip_address|LinkAddresses/ {gsub(/[^0-9.]/, " ", $2); for (i=1;i<=NF;i++) if ($i ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/) {print $i; exit}}' \
        | head -n1 || true
    )
  fi

  if [ -n "$ip" ] && [[ "$ip" != 127.* ]]; then
    echo "$ip"
  fi
}

adb_wifi_pick_serial() {
  local usb tcp
  usb=$(adb devices 2>/dev/null | awk 'NR>1 && $2=="device" && $1 !~ /:/{print $1; exit}')
  if [ -n "$usb" ]; then
    echo "$usb"
    return 0
  fi
  tcp=$(adb devices 2>/dev/null | awk 'NR>1 && $2=="device" && $1 ~ /:/{print $1; exit}')
  if [ -n "$tcp" ]; then
    echo "$tcp"
    return 0
  fi
  return 1
}

# Pin all later `adb` / Cap CLI calls when USB + WiFi both show as `device`.
adb_wifi_set_serial() {
  local serial="$1"
  export ANDROID_SERIAL="$serial"
  echo "ANDROID_SERIAL=${ANDROID_SERIAL} (USB+WiFi both listed until you unplug)"
}

adb_wifi_connect() {
  local ip="$1"
  local target="${ip}:${ADB_TCP_PORT}"
  local out
  echo "adb connect ${target}..."
  out=$(adb connect "$target" 2>&1) || true
  echo "$out"
  if ! echo "$out" | grep -qiE 'connected|already'; then
    echo "Connect failed. Same WiFi as the laptop? Phone still in tcpip mode?" >&2
    return 1
  fi
  sleep 0.5
  if ! adb devices | awk -v t="$target" 'NR>1 && $1==t && $2=="device" {found=1} END{exit !found}'; then
    echo "Device ${target} not in 'device' state:" >&2
    adb devices -l >&2
    return 1
  fi
  adb_wifi_set_serial "$target"
  echo "WiFi adb ready: ${target}"
}

# Switch / ensure adb-over-WiFi. Optional arg: phone LAN IP (reconnect without USB).
# After success, USB can be unplugged for an audio interface; reverse still works.
# Sets ANDROID_SERIAL to ip:port so reverse/cap don't hit "more than one device".
ensure_adb_wifi() {
  local reconnect_ip="${1:-${ADB_WIFI_IP:-}}"
  local serial ip

  require_adb

  if [ -n "$reconnect_ip" ]; then
    adb_wifi_connect "$reconnect_ip" || return 1
    return 0
  fi

  if ! serial=$(adb_wifi_pick_serial); then
    echo "No authorized Android device for WiFi adb (adb devices)." >&2
    echo "  Plug USB once, or: ADB_WIFI_IP=<ip> / --wifi <ip>" >&2
    return 1
  fi

  echo "Using device: ${serial}"
  if [[ "$serial" == *:* ]]; then
    echo "Already on WiFi serial ${serial} — skipping tcpip."
    ip="${serial%%:*}"
    adb_wifi_connect "$ip" || return 1
    return 0
  fi

  # Read WiFi IP while USB shell is still solid, then flip to tcpip.
  ip="$(adb_wifi_device_ip "$serial")"
  if [ -z "$ip" ]; then
    echo "Could not read phone WiFi IP over USB. Pass it: --wifi <ip> or ADB_WIFI_IP=<ip>" >&2
    echo "  (Settings → About / WiFi details, or: adb shell ip -o -4 addr)" >&2
    return 1
  fi
  echo "Phone WiFi IP: ${ip}"

  echo "adb -s ${serial} tcpip ${ADB_TCP_PORT}..."
  adb -s "$serial" tcpip "$ADB_TCP_PORT"
  sleep 1

  adb_wifi_connect "$ip" || return 1
}
