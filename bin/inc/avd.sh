# Local AVD helpers for old-device / emulator runs.
# Source after bin/inc/common.sh. Used by init.sh --avd and start.sh --android.
#
# Env:
#   GROOVES_AVD          AVD name (default alcatel-6025d)
#   GROOVES_AVD_IMAGE    sdkmanager system image
#   GROOVES_AVD_MEMORY   emulator -memory MB (default 3072)
#   GROOVES_AVD_CORES    emulator -cores (default 4)

GROOVES_AVD="${GROOVES_AVD:-alcatel-6025d}"
GROOVES_AVD_MEMORY="${GROOVES_AVD_MEMORY:-3072}"
GROOVES_AVD_CORES="${GROOVES_AVD_CORES:-4}"
GROOVES_AVD_BOOT_TIMEOUT="${GROOVES_AVD_BOOT_TIMEOUT:-240}"

avd_host_abi() {
  case "$(uname -m)" in
    aarch64|arm64) echo "arm64-v8a" ;;
    *) echo "x86_64" ;;
  esac
}

avd_default_image() {
  if [ -n "${GROOVES_AVD_IMAGE:-}" ]; then
    echo "$GROOVES_AVD_IMAGE"
    return 0
  fi
  # API 30 Google APIs keeps the stock WebView (83) — the old-device target.
  echo "system-images;android-30;google_apis;$(avd_host_abi)"
}

avd_image_dir() {
  local image="$1"
  local api tag abi
  api="${image#system-images;}"
  abi="${api##*;}"
  api="${api%%;*}"
  tag="${image#system-images;${api};}"
  tag="${tag%%;*}"
  echo "${ANDROID_HOME}/system-images/${api}/${tag}/${abi}"
}

avd_home() {
  echo "${ANDROID_AVD_HOME:-$HOME/.android/avd}"
}

avd_config_ini() {
  echo "$(avd_home)/${GROOVES_AVD}.avd/config.ini"
}

require_avd_tools() {
  ensure_android_sdk
  local missing=0 tool
  for tool in sdkmanager avdmanager emulator adb; do
    if ! android_sdk_bindir "$tool" >/dev/null; then
      echo "${tool} not found under ${ANDROID_HOME}." >&2
      missing=1
    fi
  done
  if [ "$missing" -ne 0 ]; then
    echo "Install Android SDK cmdline-tools, emulator, and platform-tools." >&2
    exit 1
  fi
}

sdkmanager_bin() { android_sdk_bindir sdkmanager; }
avdmanager_bin() { android_sdk_bindir avdmanager; }
emulator_bin() { android_sdk_bindir emulator; }

accept_android_licenses() {
  local sdkmanager
  sdkmanager="$(sdkmanager_bin)"
  echo "Accepting Android SDK licenses if needed..."
  yes | "$sdkmanager" --licenses >/dev/null || true
}

ensure_avd_packages() {
  require_avd_tools
  local sdkmanager image image_dir
  sdkmanager="$(sdkmanager_bin)"
  image="$(avd_default_image)"
  image_dir="$(avd_image_dir "$image")"

  accept_android_licenses

  local -a pkgs=()
  if [ ! -x "${ANDROID_HOME}/platform-tools/adb" ]; then
    pkgs+=("platform-tools")
  fi
  if [ ! -x "${ANDROID_HOME}/emulator/emulator" ]; then
    pkgs+=("emulator")
  fi
  if [ ! -d "$image_dir" ] || [ ! -f "${image_dir}/system.img" ]; then
    pkgs+=("$image")
  fi
  if [ "${#pkgs[@]}" -eq 0 ]; then
    echo "AVD packages already installed (${image})."
    return 0
  fi
  echo "Installing SDK packages: ${pkgs[*]}"
  "$sdkmanager" "${pkgs[@]}"
}

avd_exists() {
  local avdmanager
  avdmanager="$(avdmanager_bin)"
  "$avdmanager" list avd 2>/dev/null | awk -F': ' '/^[[:space:]]*Name:/{print $2}' | grep -qx "$GROOVES_AVD"
}

patch_avd_config() {
  local config
  config="$(avd_config_ini)"
  if [ ! -f "$config" ]; then
    echo "Missing AVD config: ${config}" >&2
    return 1
  fi
  python3 - "$config" <<'PY'
import sys
path = sys.argv[1]
wanted = {
    "hw.lcd.width": "720",
    "hw.lcd.height": "1600",
    "hw.lcd.density": "320",
    "hw.lcd.depth": "32",
    "hw.ramSize": "3072",
    "hw.cpu.ncore": "4",
    "vm.heapSize": "256",
    "disk.dataPartition.size": "6G",
    "hw.gpu.enabled": "yes",
    "hw.gpu.mode": "auto",
}
lines = open(path, encoding="utf-8").read().splitlines()
seen = set()
out = []
changed = False
for line in lines:
    if "=" not in line or line.lstrip().startswith("#"):
        out.append(line)
        continue
    key, _, value = line.partition("=")
    if key in wanted:
        seen.add(key)
        new = f"{key}={wanted[key]}"
        if line != new:
            changed = True
        out.append(new)
    else:
        out.append(line)
for key, value in wanted.items():
    if key not in seen:
        out.append(f"{key}={value}")
        changed = True
if changed:
    open(path, "w", encoding="utf-8").write("\n".join(out) + "\n")
    print(f"Patched {path} for 720x1600 / 3 GB / 4 cores")
else:
    print(f"AVD config already matches 6025D profile ({path})")
PY
}

create_avd_if_missing() {
  local avdmanager image
  avdmanager="$(avdmanager_bin)"
  image="$(avd_default_image)"
  if avd_exists; then
    echo "AVD ${GROOVES_AVD} already exists."
    return 0
  fi
  echo "Creating AVD ${GROOVES_AVD} (${image})..."
  # "no" skips the interactive custom hardware profile prompt.
  echo no | "$avdmanager" create avd -n "$GROOVES_AVD" -k "$image"
}

ensure_grooves_avd() {
  ensure_avd_packages
  create_avd_if_missing
  patch_avd_config
}

running_emulator_serial_for_avd() {
  local serial name
  while read -r serial _; do
    case "$serial" in
      emulator-*)
        name=$(adb -s "$serial" emu avd name 2>/dev/null | tr -d '\r' | head -n1 || true)
        if [ "$name" = "$GROOVES_AVD" ]; then
          echo "$serial"
          return 0
        fi
        ;;
    esac
  done < <(adb devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1}')
  return 1
}

emulator_process_running() {
  pgrep -af "qemu-system.*-avd ${GROOVES_AVD}|emulator.*-avd ${GROOVES_AVD}" >/dev/null 2>&1
}

wait_for_emulator_serial() {
  local deadline=$((SECONDS + GROOVES_AVD_BOOT_TIMEOUT))
  local serial=""
  echo "Waiting for ${GROOVES_AVD} to appear in adb..." >&2
  while (( SECONDS < deadline )); do
    serial="$(running_emulator_serial_for_avd || true)"
    if [ -n "$serial" ]; then
      echo "$serial"
      return 0
    fi
    sleep 1
  done
  echo "Timed out waiting for AVD ${GROOVES_AVD} in adb devices." >&2
  adb devices -l >&2 || true
  return 1
}

wait_for_emulator_boot() {
  local serial="$1"
  local deadline=$((SECONDS + GROOVES_AVD_BOOT_TIMEOUT))
  local booted=""
  echo "Waiting for ${serial} boot_completed..." >&2
  adb -s "$serial" wait-for-device
  while (( SECONDS < deadline )); do
    booted=$(adb -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
    if [ "$booted" = "1" ]; then
      echo "${serial} is booted." >&2
      return 0
    fi
    sleep 1
  done
  echo "Timed out waiting for ${serial} to finish booting." >&2
  return 1
}

start_grooves_avd() {
  require_avd_tools
  require_adb
  mkdir -p .tmp
  local serial log emulator
  serial="$(running_emulator_serial_for_avd || true)"
  if [ -n "$serial" ]; then
    echo "AVD ${GROOVES_AVD} already running (${serial})." >&2
    wait_for_emulator_boot "$serial" >&2
    echo "$serial"
    return 0
  fi
  if emulator_process_running; then
    echo "AVD ${GROOVES_AVD} process is starting; waiting for adb..." >&2
  else
    if [ ! -e /dev/kvm ]; then
      echo "Warning: /dev/kvm is missing — emulator will be slow or fail to start." >&2
    fi
    emulator="$(emulator_bin)"
    log=".tmp/avd-${GROOVES_AVD}.log"
    echo "Starting AVD ${GROOVES_AVD} (log ${log})..." >&2
    # Leave the emulator running after start.sh exits; it is a longer-lived VM.
    nohup "$emulator" -avd "$GROOVES_AVD" \
      -memory "$GROOVES_AVD_MEMORY" \
      -cores "$GROOVES_AVD_CORES" \
      >"$log" 2>&1 &
    disown || true
  fi
  serial="$(wait_for_emulator_serial)"
  wait_for_emulator_boot "$serial" >&2
  echo "$serial"
}

# Ensure the AVD exists, boot it if needed, and pin ANDROID_SERIAL.
ensure_grooves_emulator() {
  local serial
  ensure_grooves_avd
  serial="$(start_grooves_avd)"
  export ANDROID_SERIAL="$serial"
  echo "ANDROID_SERIAL=${ANDROID_SERIAL}"
}
