#!/usr/bin/env bash
# Proves a backup is readable: decrypts one archive and lists its table of contents.
# Usage: restore-check.sh /srv/jawwid/backups/jawwid_chat-<stamp>.dump.enc
set -euo pipefail
set -a; . /srv/jawwid/.env; set +a
f="${1:?usage: restore-check.sh <archive>}"
BACKUP_PASS="$BACKUP_ENCRYPTION_PASSPHRASE" openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASS < "$f" \
  | docker exec -i jawwid-postgres pg_restore -l | head -5
