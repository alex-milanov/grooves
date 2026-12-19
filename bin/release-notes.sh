#!/usr/bin/env bash
# Print the CHANGELOG.md section for a version or v-tag.
#
# Usage:
#   ./bin/release-notes.sh 0.16.1
#   ./bin/release-notes.sh v0.16.1
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

VERSION="${1:-}"
VERSION="${VERSION#v}"

if [ -z "$VERSION" ]; then
  echo "Usage: $0 <version|v-tag>" >&2
  exit 1
fi

python3 - "$VERSION" <<'PY'
import re, sys
version = sys.argv[1]
text = open("CHANGELOG.md", encoding="utf-8").read()
match = re.search(
    rf"^## \[{re.escape(version)}\][^\n]*\n(.*?)(?=^## \[|\Z)",
    text,
    flags=re.M | re.S,
)
if not match or not match.group(1).strip():
    sys.exit(f"No CHANGELOG.md section for {version}")
print(match.group(1).strip())
PY
