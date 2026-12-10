#!/usr/bin/env bash
# PD-64: make the api and worker logs survive a deploy AND a reboot. Run ONCE, on the box, as root. Idempotent.
#
# The compose file sends the api and worker logs to journald (logging driver `journald`, tag jawwid-api / jawwid-worker), which
# keeps them across container recreations. This makes journald itself keep them on disk rather than in /run (lost at reboot),
# with a size cap and a 30-day horizon. It changes only journald's own drop-in file and creates /var/log/journal.
#
#   bash ops/hostinger/bin/enable-persistent-logs.sh            # apply
#   bash ops/hostinger/bin/enable-persistent-logs.sh --check    # only report; changes nothing
#
# Read the logs afterwards (across deploys):
#   journalctl CONTAINER_NAME=jawwid-worker --since "2 days ago" --no-pager | grep -E 'fcm:|apns:'
set -euo pipefail

DROPIN=/etc/systemd/journald.conf.d/jawwid.conf
WANT=$'[Journal]\nStorage=persistent\nSystemMaxUse=2G\nMaxRetentionSec=30day\n'

report() {
  echo "journal directory : $([ -d /var/log/journal ] && echo present || echo MISSING)"
  echo "drop-in           : $([ -f "$DROPIN" ] && echo present || echo MISSING) ($DROPIN)"
  echo "storage in effect : $(journalctl --header 2>/dev/null | head -0; systemd-analyze cat-config systemd/journald.conf 2>/dev/null | grep -E '^Storage=' | tail -1 || echo unknown)"
  echo "disk used         : $(journalctl --disk-usage 2>/dev/null || echo unknown)"
  echo "oldest api/worker : $(journalctl -t jawwid-worker --no-pager -n 1 --reverse -o short-iso 2>/dev/null | head -1 | cut -c1-25 || echo none)"
}

if [ "${1:-}" = "--check" ]; then report; exit 0; fi
[ "$(id -u)" = 0 ] || { echo "run as root on the box" >&2; exit 1; }

mkdir -p /var/log/journal /etc/systemd/journald.conf.d
if [ ! -f "$DROPIN" ] || [ "$(cat "$DROPIN")" != "${WANT%$'\n'}" ]; then
  printf '%s' "$WANT" > "$DROPIN"
  echo "wrote $DROPIN"
fi
systemd-tmpfiles --create --prefix /var/log/journal 2>/dev/null || true
systemctl restart systemd-journald
journalctl --flush 2>/dev/null || true
report
