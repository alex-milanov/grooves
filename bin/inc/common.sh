#!/usr/bin/env bash
# Shared helpers for grooves bin/ scripts (Android Cap slim port from iblokz/ide).
# Source from a script that has set SCRIPT_DIR:
#   source "$SCRIPT_DIR/inc/common.sh"

is_darwin() {
  [ "$(uname -s)" = "Darwin" ]
}

is_linux() {
  [ "$(uname -s)" = "Linux" ]
}

hint_java_install() {
  echo "Install examples:" >&2
  echo "  Linux (Debian/Ubuntu):  sudo apt install openjdk-21-jdk" >&2
  echo "  macOS (Homebrew):  brew install openjdk@21" >&2
}

hint_adb_install() {
  echo "  Linux (Debian/Ubuntu):  sudo apt install adb" >&2
  echo "  Or use Android SDK platform-tools and put adb on PATH" >&2
}

hint_adb_plugdev() {
  echo "  Linux USB access (plugdev + udev):" >&2
  echo "    sudo usermod -aG plugdev \"\$USER\"   # then log out and back in" >&2
  echo "    sudo apt install android-sdk-platform-tools-common" >&2
  echo "    adb kill-server && adb devices" >&2
}

MIN_JAVA_MAJOR=17

java_major_version() {
  local bin="${1:-java}"
  local ver
  ver=$("$bin" -version 2>&1) || true
  if [[ "$ver" =~ version\ \"1\.([0-9]+) ]]; then
    echo "${BASH_REMATCH[1]}"
  elif [[ "$ver" =~ version\ \"([0-9]+) ]]; then
    echo "${BASH_REMATCH[1]}"
  else
    echo ""
  fi
}

is_java_home() {
  local home="${1:-}"
  [ -n "$home" ] && [ -x "${home}/bin/java" ] || return 1
  case "$home" in
    /usr|/usr/bin|/bin) return 1 ;;
  esac
  [ -f "${home}/release" ] || [ -d "${home}/lib" ] || return 1
  return 0
}

accept_java_home() {
  local home="${1:-}" major
  is_java_home "$home" || return 1
  major=$(java_major_version "${home}/bin/java")
  if [ -n "$major" ] && [ "$major" -ge "$MIN_JAVA_MAJOR" ]; then
    export JAVA_HOME="$home"
    export PATH="${JAVA_HOME}/bin:${PATH}"
    return 0
  fi
  return 1
}

ensure_java_home() {
  local major="" candidate home bin
  local -a candidates=()

  if [ -n "${JAVA_HOME:-}" ] && ! is_java_home "$JAVA_HOME"; then
    unset JAVA_HOME
  fi
  if [ -n "${JAVA_HOME:-}" ] && accept_java_home "$JAVA_HOME"; then
    return 0
  fi

  if [ -x /usr/libexec/java_home ]; then
    for candidate in \
      "$(/usr/libexec/java_home -v 21 2>/dev/null || true)" \
      "$(/usr/libexec/java_home -v 17 2>/dev/null || true)" \
      "$(/usr/libexec/java_home 2>/dev/null || true)"
    do
      if accept_java_home "$candidate"; then
        return 0
      fi
    done
  fi

  candidates=(
    /usr/lib/jvm/java-21-openjdk-amd64
    /usr/lib/jvm/java-21-openjdk
    /usr/lib/jvm/java-17-openjdk-amd64
    /usr/lib/jvm/java-17-openjdk
    /opt/homebrew/opt/openjdk@21
    /opt/homebrew/opt/openjdk@17
    "$HOME/.sdkman/candidates/java/current"
  )
  for candidate in "${candidates[@]}"; do
    if accept_java_home "$candidate"; then
      return 0
    fi
  done

  if command -v java &>/dev/null; then
    major=$(java_major_version java)
    if [ -n "$major" ] && [ "$major" -ge "$MIN_JAVA_MAJOR" ]; then
      bin="$(command -v java)"
      bin="$(readlink -f "$bin" 2>/dev/null || echo "$bin")"
      home="$(cd "$(dirname "$bin")/.." && pwd)"
      if accept_java_home "$home"; then
        return 0
      fi
      home=$(java -XshowSettings:properties -version 2>&1 | sed -n 's/^[[:space:]]*java\.home = //p' | head -n1)
      if accept_java_home "$home"; then
        return 0
      fi
      return 0
    fi
  fi
  return 1
}

has_java() {
  ensure_java_home
}

require_java() {
  local major found=""
  if ensure_java_home; then
    major=$(java_major_version java)
    echo "Using Java ${major} (JAVA_HOME=${JAVA_HOME:-})"
    return 0
  fi
  if command -v java &>/dev/null; then
    found=$(java_major_version java)
  fi
  if [ -n "$found" ]; then
    echo "Java ${found} found, but Android Gradle Plugin needs Java ${MIN_JAVA_MAJOR}+." >&2
  else
    echo "Java (JDK) not found. Android build requires Java ${MIN_JAVA_MAJOR}+." >&2
  fi
  hint_java_install
  exit 1
}

find_android_sdk() {
  if [ -n "${ANDROID_HOME:-}" ] && [ -d "$ANDROID_HOME" ]; then
    return 0
  fi
  if [ -n "${ANDROID_SDK_ROOT:-}" ] && [ -d "$ANDROID_SDK_ROOT" ]; then
    export ANDROID_HOME="$ANDROID_SDK_ROOT"
    return 0
  fi
  local candidate
  for candidate in \
    "$HOME/Android/Sdk" \
    "$HOME/Library/Android/sdk" \
    /usr/lib/android-sdk
  do
    if [ -d "$candidate" ]; then
      export ANDROID_HOME="$candidate"
      export ANDROID_SDK_ROOT="$candidate"
      return 0
    fi
  done
  return 1
}

android_sdk_bindir() {
  local name="$1"
  local candidate
  for candidate in \
    "${ANDROID_HOME}/cmdline-tools/latest/bin/${name}" \
    "${ANDROID_HOME}/cmdline-tools/bin/${name}" \
    "${ANDROID_HOME}/tools/bin/${name}" \
    "${ANDROID_HOME}/emulator/${name}" \
    "${ANDROID_HOME}/platform-tools/${name}"
  do
    if [ -x "$candidate" ]; then
      echo "$candidate"
      return 0
    fi
  done
  if command -v "$name" &>/dev/null; then
    command -v "$name"
    return 0
  fi
  return 1
}

ensure_android_sdk() {
  if find_android_sdk; then
    # cmdline-tools / emulator are often missing from PATH even when the SDK is installed.
    local bindir
    for bindir in \
      "${ANDROID_HOME}/cmdline-tools/latest/bin" \
      "${ANDROID_HOME}/cmdline-tools/bin" \
      "${ANDROID_HOME}/emulator" \
      "${ANDROID_HOME}/platform-tools"
    do
      if [ -d "$bindir" ]; then
        export PATH="${bindir}:${PATH}"
      fi
    done
    return 0
  fi
  echo "Android SDK not found. Set ANDROID_HOME or install Android Studio / cmdline-tools." >&2
  echo "  Typical path: ~/Android/Sdk" >&2
  exit 1
}

require_pnpm() {
  if ! command -v pnpm &>/dev/null; then
    echo "pnpm not found. Enable via: corepack enable && corepack prepare pnpm@latest --activate" >&2
    exit 1
  fi
}

require_adb() {
  ensure_android_sdk || true
  if ! command -v adb &>/dev/null; then
    echo "adb not found. Android deploy requires platform-tools." >&2
    hint_adb_install
    exit 1
  fi
  if is_linux && getent group plugdev &>/dev/null; then
    if ! id -nG 2>/dev/null | tr ' ' '\n' | grep -qx plugdev; then
      echo "User '$USER' is not in the plugdev group — adb cannot talk to USB devices." >&2
      hint_adb_plugdev
      exit 1
    fi
  fi
}

detect_lan_ip() {
  local ip="" iface=""

  if is_darwin; then
    for iface in en0 en1 en2 en3; do
      ip=$(ipconfig getifaddr "$iface" 2>/dev/null || true)
      if [ -n "$ip" ] && [[ "$ip" != 127.* ]]; then
        echo "$ip"
        return 0
      fi
    done
  fi

  if command -v ip &>/dev/null; then
    for iface in wlan0 wlp wlp0s wlp1s wlp2s eth0 enp ens eno; do
      ip=$(ip -4 -o addr show 2>/dev/null | awk -v re="^[^ ]+ +${iface}" '
        $0 ~ re {
          split($4, a, "/");
          print a[1];
          exit
        }')
      if [ -z "$ip" ]; then
        ip=$(ip -4 -o addr show 2>/dev/null | awk -v p="$iface" '
          $2 ~ ("^" p) {
            split($4, a, "/");
            print a[1];
            exit
          }')
      fi
      if [ -n "$ip" ] && [[ "$ip" != 127.* ]]; then
        echo "$ip"
        return 0
      fi
    done
    ip=$(ip -4 -o addr show scope global 2>/dev/null | awk '
      $2 ~ /^(lo|docker|br-|veth|tun|wg|tailscale|zt)/ { next }
      {
        split($4, a, "/");
        print a[1];
        exit
      }')
    if [ -n "$ip" ] && [[ "$ip" != 127.* ]]; then
      echo "$ip"
      return 0
    fi
  fi
  return 1
}

ensure_android_cleartext() {
  local manifest="android/app/src/main/AndroidManifest.xml"
  if [ ! -f "$manifest" ]; then
    return 0
  fi
  if grep -q 'android:usesCleartextTraffic=' "$manifest"; then
    return 0
  fi
  python3 - "$manifest" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path, encoding='utf-8').read()
new, n = re.subn(
    r'(<application\b)([^>]*)(>)',
    r'\1\2 android:usesCleartextTraffic="true"\3',
    text,
    count=1,
    flags=re.DOTALL,
)
if n:
    open(path, 'w', encoding='utf-8').write(new)
    print(f'Enabled android:usesCleartextTraffic on {path}')
else:
    print(f'Warning: could not patch {path} for cleartext', file=sys.stderr)
    sys.exit(1)
PY
}

# Cap BridgeWebChromeClient requires RECORD_AUDIO + MODIFY_AUDIO_SETTINGS
# before it will grant WebView AUDIO_CAPTURE (getUserMedia).
ensure_android_record_audio() {
  local manifest="android/app/src/main/AndroidManifest.xml"
  if [ ! -f "$manifest" ]; then
    return 0
  fi
  python3 - "$manifest" <<'PY'
import sys
path = sys.argv[1]
text = open(path, encoding='utf-8').read()
needed = [
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
]
added = []
for name in needed:
    if name in text:
        continue
    line = f'    <uses-permission android:name="{name}" />\n'
    if 'android.permission.INTERNET' in text:
        text = text.replace(
            '<uses-permission android:name="android.permission.INTERNET" />',
            '<uses-permission android:name="android.permission.INTERNET" />\n' + line.rstrip('\n'),
            1,
        )
    else:
        text = text.replace('</manifest>', line + '</manifest>', 1)
    added.append(name)
if added:
    open(path, 'w', encoding='utf-8').write(text)
    print(f'Added {", ".join(added)} to {path}')
PY
}

ANDROID_GRADLE_WRAPPER_TARGET=8.5
ANDROID_AGP_TARGET=8.2.2

ensure_android_gradle_distribution() {
  local props="android/gradle/wrapper/gradle-wrapper.properties"
  [ -f "$props" ] || return 0
  [ -f android/gradlew ] || return 0
  chmod +x android/gradlew 2>/dev/null || true

  local gradle_home="${GRADLE_USER_HOME:-$HOME/.gradle}"
  local zip
  zip="$(sed -n 's/^distributionUrl=.*\/\(gradle-[^[:space:]]*\.zip\)[[:space:]]*$/\1/p' "$props" | tr -d '\\' | head -1)"
  [ -n "$zip" ] || return 0
  local dist="${zip%.zip}"

  if compgen -G "${gradle_home}/wrapper/dists/${dist}/*/${zip}.ok" > /dev/null 2>&1; then
    return 0
  fi
  if compgen -G "${gradle_home}/wrapper/dists/${dist}/*/gradle-*/lib/gradle-launcher-*.jar" > /dev/null 2>&1; then
    return 0
  fi

  echo "Gradle ${dist}: downloading wrapper distribution (~200MiB, one-time)..."
  (cd android && ./gradlew --version)
}

ensure_android_gradle_for_jdk() {
  local props="android/gradle/wrapper/gradle-wrapper.properties"
  local root_gradle="android/build.gradle"
  if [ -f "$props" ]; then
    python3 - "$props" "$ANDROID_GRADLE_WRAPPER_TARGET" <<'PY'
import re, sys
path, target = sys.argv[1], sys.argv[2]
text = open(path, encoding='utf-8').read()
m = re.search(r'gradle-(\d+)\.(\d+)(?:\.(\d+))?-all\.zip', text)
if not m:
    sys.exit(0)
major, minor = int(m.group(1)), int(m.group(2))
changed = False
if not (major > 8 or (major == 8 and minor >= 5)):
    text = re.sub(
        r'gradle-\d+\.\d+(?:\.\d+)?-all\.zip',
        f'gradle-{target}-all.zip',
        text,
        count=1,
    )
    changed = True
    print(f'Bumped Android Gradle wrapper to {target}')
m_to = re.search(r'^networkTimeout=(\d+)\s*$', text, re.M)
if not m_to or int(m_to.group(1)) < 120000:
    if m_to:
        text = re.sub(r'^networkTimeout=\d+\s*$', 'networkTimeout=120000', text, count=1, flags=re.M)
    else:
        text = text.rstrip() + '\nnetworkTimeout=120000\n'
    changed = True
    print('Raised Gradle wrapper networkTimeout to 120000ms')
if changed:
    open(path, 'w', encoding='utf-8').write(text)
PY
  fi
  if [ -f "$root_gradle" ]; then
    python3 - "$root_gradle" "$ANDROID_AGP_TARGET" <<'PY'
import re, sys
path, target = sys.argv[1], sys.argv[2]
text = open(path, encoding='utf-8').read()
m = re.search(
    r"classpath\s+['\"]com\.android\.tools\.build:gradle:(\d+)\.(\d+)\.(\d+)['\"]",
    text,
)
if not m:
    sys.exit(0)
major, minor = int(m.group(1)), int(m.group(2))
if major > 8 or (major == 8 and minor >= 2):
    sys.exit(0)
new, n = re.subn(
    r"(classpath\s+['\"]com\.android\.tools\.build:gradle:)\d+\.\d+\.\d+(['\"])",
    rf"\g<1>{target}\2",
    text,
    count=1,
)
if n:
    open(path, 'w', encoding='utf-8').write(new)
    print(f'Bumped Android Gradle Plugin to {target}')
PY
  fi
  ensure_android_gradle_distribution
}

# Canonical Cap overlays live in native/android/ (committed); android/ is gitignored.
ensure_android_native_overlay() {
  local src="native/android"
  local java_dst="android/app/src/main/java"
  local res_dst="android/app/src/main/res"
  if [ ! -d android ] || [ ! -d "$src" ]; then
    return 0
  fi
  if [ -d "$src/java" ]; then
    mkdir -p "$java_dst"
    cp -a "$src/java/." "$java_dst/"
    echo "Synced $src/java → $java_dst"
  fi
  if [ -d "$src/res" ]; then
    mkdir -p "$res_dst"
    cp -a "$src/res/." "$res_dst/"
    echo "Synced $src/res → $res_dst"
  fi
}

patch_android_manifest() {
  ensure_android_cleartext
  ensure_android_record_audio
}

# Stamp package.json version into the gitignored Cap android/ tree.
# versionCode must rise on every release so phones accept upgrades.
ensure_android_version() {
  local gradle="android/app/build.gradle"
  if [ ! -f "$gradle" ]; then
    return 0
  fi
  python3 - "$gradle" <<'PY'
import json, re, sys
path = sys.argv[1]
version = json.load(open("package.json", encoding="utf-8"))["version"]
m = re.match(r"^(\d+)\.(\d+)\.(\d+)", version)
if not m:
    sys.exit(f"Invalid package.json version for Android: {version}")
major, minor, patch = (int(x) for x in m.groups())
if minor > 999 or patch > 999:
    sys.exit(f"Android versionCode scheme cannot encode {version}")
# 0.16.0 → 16000. Stays above legacy local Capacitor versionCode 7.
code = major * 1_000_000 + minor * 1_000 + patch
text = open(path, encoding="utf-8").read()
new, n_code = re.subn(r"versionCode\s+\d+", f"versionCode {code}", text, count=1)
new, n_name = re.subn(r'versionName\s+"[^"]*"', f'versionName "{version}"', new, count=1)
if n_code != 1 or n_name != 1:
    sys.exit(f"Could not patch versionCode/versionName in {path}")
if new != text:
    open(path, "w", encoding="utf-8").write(new)
    print(f"Android version {version} (versionCode {code})")
PY
}

# Sign debug + release with the committed sideload key so CI and local APKs upgrade each other.
ensure_android_signing() {
  local gradle="android/app/build.gradle"
  local props="native/android/sideload-keystore.properties"
  local store="native/android/grooves-sideload.jks"
  if [ ! -f "$gradle" ]; then
    return 0
  fi
  if [ ! -f "$props" ] || [ ! -f "$store" ]; then
    echo "Missing sideload signing files under native/android/" >&2
    exit 1
  fi
  python3 - "$gradle" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path, encoding="utf-8").read()
signing = '''
    signingConfigs {
        sideload {
            def props = new Properties()
            def propsFile = rootProject.file("../native/android/sideload-keystore.properties")
            if (!propsFile.exists()) {
                throw new GradleException("Missing native/android/sideload-keystore.properties")
            }
            propsFile.withInputStream { props.load(it) }
            storeFile rootProject.file("../native/android/" + props["storeFile"])
            storePassword props["storePassword"]
            keyAlias props["keyAlias"]
            keyPassword props["keyPassword"]
        }
    }
'''
if "signingConfigs" not in text:
    new, n = re.subn(r"(android\s*\{)", r"\1" + signing, text, count=1)
    if n != 1:
        sys.exit(f"Could not insert signingConfigs in {path}")
    text = new

def ensure_signing_line(src, build_type):
    pattern = rf"({build_type}\s*\{{)"
    m = re.search(pattern, src)
    if not m:
        # Insert a debug/release block before the closing of buildTypes if missing.
        bt = re.search(r"buildTypes\s*\{", src)
        if not bt:
            sys.exit(f"No buildTypes block in {path}")
        insert = f"\n        {build_type} {{\n            signingConfig signingConfigs.sideload\n        }}"
        # Place after "buildTypes {"
        idx = bt.end()
        return src[:idx] + insert + src[idx:]
    start = m.end()
    # Find matching close of this build type block.
    depth = 1
    i = start
    while i < len(src) and depth:
        if src[i] == "{":
            depth += 1
        elif src[i] == "}":
            depth -= 1
        i += 1
    block = src[m.start():i]
    if "signingConfig signingConfigs.sideload" in block:
        return src
    patched = block[:-1] + "            signingConfig signingConfigs.sideload\n        }"
    return src[:m.start()] + patched + src[i:]

text = ensure_signing_line(text, "debug")
text = ensure_signing_line(text, "release")
open(path, "w", encoding="utf-8").write(text)
print("Android signingConfig: sideload")
PY
}

# Manifest + KeepInWebView / theme overlays (idempotent; safe after cap add/sync).
patch_android() {
  patch_android_manifest
  ensure_android_native_overlay
  ensure_android_version
  ensure_android_signing
}
