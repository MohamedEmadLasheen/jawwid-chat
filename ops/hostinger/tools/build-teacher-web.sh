#!/usr/bin/env bash
# Builds the PD-28 teacher web portal (Flutter web) into /srv/jawwid/app/apps/admin-web/teacher-web/ inside a throwaway
# container, the way deploy-production.yml does it (Flutter 3.47.2). Run on the box before building the admin-web image.
# Usage: tools/build-teacher-web.sh [api base url ending in /api/v1]   (default: https://api.chat.jawwid.com/api/v1)
set -euo pipefail
API="${1:-https://api.chat.jawwid.com/api/v1}"
docker run --rm --memory 4g --memory-swap 5g --cpus 2 \
  -v /srv/jawwid/app:/work -w /work -e HOME=/root -e CI=true -e FLUTTER_SUPPRESS_ANALYTICS=true \
  ubuntu:24.04 bash -c '
    set -euo pipefail
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq >/dev/null && apt-get install -y -qq git curl unzip xz-utils zip ca-certificates libglu1-mesa >/dev/null
    git config --global --add safe.directory "*"
    git clone --quiet --depth 1 --branch 3.47.2 https://github.com/flutter/flutter.git /opt/flutter
    FLUTTER=/opt/flutter/bin/flutter scripts/mobile/build-teacher-web.sh "$0"
  ' "$API"
