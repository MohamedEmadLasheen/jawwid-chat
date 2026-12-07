#!/usr/bin/env bash
# Switch api.chat.jawwid.com and admin.chat.jawwid.com from Caddy's internal CA to Let's Encrypt.
# Run it AFTER DNS points at this box. It refuses (and so never contacts Let's Encrypt) until both names resolve here.
set -euo pipefail
cd /srv/jawwid
python3 - <<'PY'
import json, subprocess, sys
IP4, IP6 = "179.67.235.110", "2a02:4780:7e:61dc::1"
def doh(name, rtype):
    r = subprocess.run(["curl", "-s", "-m", "10", "-H", "accept: application/dns-json", f"https://cloudflare-dns.com/dns-query?name={name}&type={rtype}"], capture_output=True, text=True)
    return [a["data"].rstrip(".") for a in json.loads(r.stdout).get("Answer", [])]
bad = False
for h in ("api.chat.jawwid.com", "admin.chat.jawwid.com"):
    a, aaaa, cn = doh(h, "A"), doh(h, "AAAA"), doh(h, "CNAME")
    ok = a == [IP4] and aaaa in ([], [IP6]) and not any("digitalocean" in c for c in cn)
    print(f"{h}: A={a} AAAA={aaaa} CNAME-to-DO={[c for c in cn if 'digitalocean' in c]} -> {'ok' if ok else 'NOT READY'}")
    bad |= not ok
sys.exit(1 if bad else 0)
PY
cp -p Caddyfile Caddyfile.before-real-certs
# Inode-preserving edit: Caddy bind-mounts this single file, so `sed -i` (new inode) would not be seen by the container.
sed '/^\ttls internal$/d' Caddyfile > /tmp/Caddyfile.real
docker run --rm -v /tmp/Caddyfile.real:/etc/caddy/Caddyfile:ro caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile >/dev/null
cat /tmp/Caddyfile.real > Caddyfile; rm -f /tmp/Caddyfile.real
docker exec jawwid-caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1
echo "caddy reloaded without 'tls internal'; waiting for Let's Encrypt certificates (up to 3 minutes)"
for i in $(seq 1 36); do
  n=0; for h in api.chat.jawwid.com admin.chat.jawwid.com; do
    echo | openssl s_client -connect 127.0.0.1:443 -servername "$h" 2>/dev/null | openssl x509 -noout -issuer 2>/dev/null | grep -q "Let's Encrypt" && n=$((n+1))
  done
  [ "$n" = 2 ] && { echo "both names now have a Let's Encrypt certificate"; exit 0; }
  sleep 5
done
echo "NOT OBTAINED within 3 minutes. Caddy keeps retrying; read: docker logs --since 5m jawwid-caddy | grep -i -E 'acme|error'" >&2; exit 1
