#!/usr/bin/env bash
# WiFi adb helpers — sourced by bin/adb-wifi.sh and bin/start.sh (--wifi).
# Requires: bin/inc/common.sh already sourced; require_adb available.
#
# Env:
#   ADB_TCP_PORT   phone listen port for classic tcpip (default 5555)
#   ADB_WIFI_IP    optional phone LAN IP or IP:port (skip auto-detect / use for reconnect)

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

adb_wifi_pick_tcp_serial() {
  adb devices 2>/dev/null | awk 'NR>1 && $2=="device" && $1 ~ /:/{print $1; exit}'
}

# Wireless debugging advertises a changing TLS port over mDNS, so --wifi can
# reconnect with no USB and no remembered IP.
adb_wifi_mdns_targets() {
  local line name svc addr
  adb mdns services 2>/dev/null | tr -d '\r' | while IFS= read -r line; do
    name=$(echo "$line" | awk '{print $1}')
    svc=$(echo "$line" | awk '{print $2}')
    addr=$(echo "$line" | awk '{print $3}')
    [[ "$addr" == *:* ]] || continue
    case "$svc" in
      _adb-tls-connect._tcp|_adb._tcp)
        printf '%s\t%s\n' "$name" "$addr"
        ;;
    esac
  done
}

adb_wifi_pick_mdns_target() {
  local targets brax
  targets=$(adb_wifi_mdns_targets)
  [ -n "$targets" ] || return 1
  brax=$(echo "$targets" | awk 'BEGIN{IGNORECASE=1} $1 ~ /brax/ {print $2; exit}')
  if [ -n "$brax" ]; then
    echo "$brax"
    return 0
  fi
  echo "$targets" | awk 'NR==1 {print $2; exit}'
}

# Pin all later `adb` / Cap CLI calls when USB + WiFi both show as `device`.
adb_wifi_set_serial() {
  local serial="$1"
  local usb
  export ANDROID_SERIAL="$serial"
  usb=$(adb devices 2>/dev/null | awk 'NR>1 && $2=="device" && $1 !~ /:/{print $1; exit}')
  if [ -n "$usb" ]; then
    echo "ANDROID_SERIAL=${ANDROID_SERIAL} (USB+WiFi both listed until you unplug)"
  else
    echo "ANDROID_SERIAL=${ANDROID_SERIAL}"
  fi
}

adb_wifi_connect() {
  local ip_or_target="$1"
  local target out
  if [[ "$ip_or_target" == *:* ]]; then
    target="$ip_or_target"
  else
    target="${ip_or_target}:${ADB_TCP_PORT}"
  fi
  echo "adb connect ${target}..."
  out=$(adb connect "$target" 2>&1) || true
  echo "$out"
  if ! echo "$out" | grep -qiE 'connected|already'; then
    echo "Connect failed. Same WiFi as the laptop? Wireless debugging or tcpip still on?" >&2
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
  local serial ip target

  require_adb

  if [ -n "$reconnect_ip" ]; then
    adb_wifi_connect "$reconnect_ip" || return 1
    return 0
  fi

  serial=$(adb_wifi_pick_tcp_serial || true)
  if [ -n "$serial" ]; then
    echo "Already on WiFi serial ${serial} — skipping discovery."
    adb_wifi_connect "$serial" || return 1
    return 0
  fi

  echo "Looking for the phone on the LAN..."
  if target=$(adb_wifi_pick_mdns_target); then
    echo "Found wireless debugging at ${target}"
    adb_wifi_connect "$target" || return 1
    return 0
  fi

  if ! serial=$(adb_wifi_pick_serial); then
    echo "No phone found on the LAN, and no USB device for WiFi adb." >&2
    echo "  Turn on Wireless debugging, or plug USB once." >&2
    echo "  Optional: ADB_WIFI_IP=<ip> / --wifi <ip>" >&2
    return 1
  fi

  echo "Using USB device: ${serial}"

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
