#!/usr/bin/env bash
# CALLDIAG -- TEMPORARY. Build, install and capture the call-path diagnostics on a connected iPhone (development build).
#
#   scripts/mobile/ios-call-diag.sh install          build (Profile) + install over the existing app
#   scripts/mobile/ios-call-diag.sh capture [secs]   launch with CALL_DIAG=1, stream the device console for [secs] (default 150),
#                                                    then print every [CALLDIAG] line. Place ONE call while it runs.
#
# Needs the phone unlocked and connected by USB. DEVICE=<udid|name> overrides the first connected device. The production API
# URL is the one the project already uses; override with JAWWID_API_BASE_URL. TO REMOVE: delete this file with the CALLDIAG lines.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BUNDLE=com.jawwid.jawwidChat
API="${JAWWID_API_BASE_URL:-https://api.chat.jawwid.com/api/v1}"
OUT="/tmp/calldiag-$(date +%H%M%S).log"

device() {
  if [ -n "${DEVICE:-}" ]; then echo "$DEVICE"; return; fi
  local json; json="$(mktemp)"
  xcrun devicectl list devices --json-output "$json" >/dev/null 2>&1
  python3 -I - "$json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))["result"]["devices"]
ok = [x for x in d if x.get("connectionProperties", {}).get("pairingState") == "paired"]
if not ok:
    sys.exit("no paired iPhone is connected")
print(ok[0]["identifier"])
PY
}

case "${1:-}" in
  install)
    cd "$ROOT"
    flutter build ios --profile \
      --dart-define=JAWWID_API_BASE_URL="$API" \
      --dart-define=CALL_DIAG_BUILD="$(git rev-parse --short=9 HEAD)"
    D="$(device)"
    # Kill every running instance first: an install over a running app can leave the old process alive.
    xcrun devicectl device info processes --device "$D" 2>/dev/null | awk '/Runner.app\/Runner/ {print $1}' |
      while read -r pid; do xcrun devicectl device process terminate --device "$D" --pid "$pid" --kill >/dev/null 2>&1 || true; done
    xcrun devicectl device install app --device "$D" build/ios/iphoneos/Runner.app
    echo "installed build $(git rev-parse --short=9 HEAD) on $D"
    ;;
  capture)
    D="$(device)"
    SECS="${2:-150}"
    xcrun devicectl device info processes --device "$D" 2>/dev/null | awk '/Runner.app\/Runner/ {print $1}' |
      while read -r pid; do xcrun devicectl device process terminate --device "$D" --pid "$pid" --kill >/dev/null 2>&1 || true; done
    echo ">>> Capturing for ${SECS}s. Keep the phone UNLOCKED with the app in front, then place ONE call now."
    xcrun devicectl device process launch --device "$D" --terminate-existing --console \
      -e '{"CALL_DIAG":"1"}' "$BUNDLE" >"$OUT" 2>&1 &
    pid=$!
    sleep "$SECS" || true
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    cp "$OUT" /tmp/calldiag-latest.log
    echo ">>> Full capture: /tmp/calldiag-latest.log"
    echo ">>> ---- CALLDIAG lines ----"
    grep -a "CALLDIAG" "$OUT" || echo "(no CALLDIAG line: the app did not start with CALL_DIAG=1, or no call reached it)"
    ;;
  *)
    echo "usage: $0 install | capture [seconds]" >&2
    exit 2
    ;;
esac
