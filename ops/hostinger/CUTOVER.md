# Cutover: DigitalOcean -> this box (api.chat.jawwid.com and admin.chat.jawwid.com)

Written 2026-12-07. Lives at `/srv/jawwid/CUTOVER.md` (copy in the repo: `ops/hostinger/CUTOVER.md`).
Everything runs **on the box as root** (`ssh root@179.67.235.110`, then `cd /srv/jawwid`) unless a step says *Mac* or *DNS panel*.

**Nothing in this file has been run.** What was tested on 2026-12-07: the staged Caddy blocks, `cutover-dump.sh --check`,
the refusal path of `cutover-certs.sh`, and the read-only default of `do-psql.sh`. What was *not* run: the full dump, the
restore/swap, the DigitalOcean freeze, the DNS change, the certificate switch. The restore and swap use the commands that
worked in phase 6 (README), put into `cutover-restore.sh`; **rehearse it once** (step 1.3) before the day.

## 0. Facts

| | |
|---|---|
| This box | `179.67.235.110` and `2a02:4780:7e:61dc::1` (ufw: 22, 80, 443 only; Docker publishes 80/443 on IPv4 and IPv6) |
| DNS today (read 2026-12-07) | `api.chat.jawwid.com` and `admin.chat.jawwid.com` are **CNAME** records to `jawwid-chat-production-9vhve.ondigitalocean.app.`, TTL 300. Zone nameservers: `ns1.dns-parking.com`, `ns2.dns-parking.com` (Hostinger DNS) |
| Staged on this box | Caddy serves both names with `tls internal` (no Let's Encrypt yet); `api` and `admin-web` containers are up; the **worker is stopped** |
| DigitalOcean | app id `30b7bae3-f7bb-4c34-b066-92e13f1b8853`; database cluster `...-0.i.db.ondigitalocean.com:25060`, database `jawwid_chat`, direct connection (not a pooler) |
| Tools on this box | `bin/do-psql.sh` (psql to DigitalOcean, **read-only by default**), `bin/cutover-dump.sh`, `bin/cutover-restore.sh`, `bin/cutover-certs.sh`, `bin/b2.sh`, `bin/counts.sql` |
| Backups | every 6 h to `/srv/jawwid/backups` and the bucket `jawwid-chat-backups/postgres/` |

Rough timings: freeze to DNS change 10 to 15 minutes; dump 10 to 20 s; restore plus checks about 1 minute; DNS 60 s (TTL lowered
beforehand); first Let's Encrypt certificates 30 to 90 s after DNS (browsers and apps see an untrusted certificate in that gap).

## 1. Before the day

1. **Lower the TTL** (DNS panel, at least 24 h before): set TTL `60` on the two CNAME records. Resolvers then hold the old answer for at most 60 s.
2. **Box checks:**
   ```
   docker compose --profile app ps -a            # api, admin-web, caddy, postgres, redis up; worker Exited
   df -h /; free -m
   systemctl list-timers jawwid-backup.timer --no-pager
   ./bin/b2.sh ls | tail -4                      # a recent postgres/jawwid_chat-*.dump.enc is in the bucket
   ./bin/cutover-dump.sh --check                 # prints:  jawwid_chat|<chat.account rows>   (read-only on DigitalOcean)
   curl -sk --resolve api.chat.jawwid.com:443:127.0.0.1 https://api.chat.jawwid.com/health/ready -o /dev/null -w '%{http_code}\n'   # 200
   curl -sk --resolve admin.chat.jawwid.com:443:127.0.0.1 https://admin.chat.jawwid.com/healthz  -o /dev/null -w '%{http_code}\n'   # 200
   ```
3. **Rehearse the restore** (touches only a scratch database, then drops it; the live api is not stopped):
   ```
   ./bin/cutover-restore.sh "$(ls -t /srv/jawwid/backups/remote-*.dump.enc /srv/jawwid/backups/final-*.dump.enc 2>/dev/null | head -1)" --rehearse
   ```
   Expect `pg_restore: ok`, equal row totals, and `rehearsal database dropped` (or "COUNTS DIFFER ... expected" if DigitalOcean took writes since that archive: fine for a rehearsal).
4. **Settle before the day** (not done here): replace the temporary APNs/FCM values in `.env` with the fresh keys; decide that the Stripe, LiveKit
   and any Core webhook endpoints in their dashboards use `api.chat.jawwid.com` and not the `ondigitalocean.app` hostname; and copy
   `BACKUP_ENCRYPTION_PASSPHRASE` somewhere off this box.
5. **Record the DigitalOcean spec** (Mac): `doctl apps spec get 30b7bae3-f7bb-4c34-b066-92e13f1b8853 > ~/do-spec-before-cutover.yaml`

## 2. Cutover

### 2.1 Freeze DigitalOcean (the write outage starts here)
1. In the DigitalOcean console stop the **worker first**, then the **api** (scale each to 0 where the console allows it, otherwise remove the
   component from the app spec; the saved spec from 1.5 puts it back). The worker must stop first and must be really stopped: it sends push and
   e-mail, so a still-running DigitalOcean worker next to the new one would send things twice.
2. Make the database refuse writes from anything that is still connected, and drop those sessions:
   ```
   DO_PSQL_WRITE=1 ./bin/do-psql.sh -c "ALTER ROLE doadmin SET default_transaction_read_only = on"
   DO_PSQL_WRITE=1 ./bin/do-psql.sh -qtA -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname='jawwid_chat' and usename='doadmin' and pid <> pg_backend_pid()"
   ```
   (The role setting is untested on this managed database. If `ALTER ROLE` is refused, step 1 plus the next check are the freeze.)
3. **Prove nothing writes any more** (all three must hold):
   ```
   ./bin/do-psql.sh -qtA -c "select count(*) from pg_stat_activity where datname='jawwid_chat' and usename='doadmin' and pid <> pg_backend_pid()"     # 0
   ./bin/do-psql.sh -qtA -c "select sum(n_tup_ins+n_tup_upd+n_tup_del) from pg_stat_user_tables"; sleep 30; ./bin/do-psql.sh -qtA -c "select sum(n_tup_ins+n_tup_upd+n_tup_del) from pg_stat_user_tables"   # the same number twice
   DO_PSQL_WRITE=1 ./bin/do-psql.sh -qtA -c "show default_transaction_read_only"     # on
   ```
   If the first count is not 0, something is still connected: find it (`select usename, application_name, client_addr, state from pg_stat_activity where datname='jawwid_chat'`) and stop it before going on.

### 2.2 (a) Final dump from DigitalOcean (read-only)
```
./bin/cutover-dump.sh
```
Prints `dump: /srv/jawwid/backups/final-do-<stamp>.dump.enc (... bytes, <n> TOC entries, sha256 ...)` and `copied to the bucket`. It refuses an
archive that is tiny or whose `pg_restore -l` lists under 1000 entries. Note the archive path as `$F`.

### 2.3 (b) Restore into this box (the api here is down for about a minute)
```
F=/srv/jawwid/backups/final-do-<stamp>.dump.enc
./bin/cutover-restore.sh "$F"
```
It restores into `jawwid_chat_import`, compares every `chat` table's row count with DigitalOcean, and **only if all are identical** stops the api,
renames `jawwid_chat` to `jawwid_chat_pre_cutover_<stamp>` and the import to `jawwid_chat`, sets the app role's `search_path`, starts the api
and waits until it is healthy. If the counts differ it aborts before touching anything (the live api keeps running on the old data). If the api is
not healthy afterwards it prints the exact rename-back command. It never starts the worker.

### 2.4 (c) Start the worker (only now, and only with DigitalOcean's worker stopped)
```
./bin/do-psql.sh -qtA -c "select count(*) from pg_stat_activity where datname='jawwid_chat' and usename='doadmin' and pid <> pg_backend_pid()"   # still 0
docker compose --profile app up -d --no-deps worker
sleep 20
docker logs --tail 25 jawwid-worker | grep -E '"level":"(error|fatal)"|worker started'      # one "Jawwid Chat worker started"; no fatal
docker inspect -f 'restarts={{.RestartCount}} status={{.State.Status}}' jawwid-worker         # restarts=0 status=running
```
(Redis on this box starts empty; DigitalOcean's queue contents and rate-limit counters are not carried over.)

### 2.5 DNS change (the point of no return is the first write accepted here)
In the DNS panel for `jawwid.com`, for **each** of `api.chat` and `admin.chat`:
1. **Delete** the CNAME record (`jawwid-chat-production-9vhve.ondigitalocean.app.`). A CNAME cannot coexist with A or AAAA records.
2. Add **A** `179.67.235.110`, TTL 60.
3. Add **AAAA** `2a02:4780:7e:61dc::1`, TTL 60. (Add both or neither, never only one: a half-moved name sends some clients to the old place.)

### 2.6 (d) Real certificates
Immediately after 2.5 (it refuses to run until both names resolve to this box, so it is safe to start it early and re-run it):
```
./bin/cutover-certs.sh
```
It removes the two `tls internal` lines (inode-preserving edit, see 3.), validates, reloads Caddy, and waits up to 3 minutes for Let's Encrypt
certificates on both names. Until they arrive clients see Caddy's internal certificate.

### 2.7 (e) Checks after DNS moved (from the Mac, no `--resolve`, no `-k`)
```
dig +short A api.chat.jawwid.com admin.chat.jawwid.com; dig +short AAAA api.chat.jawwid.com admin.chat.jawwid.com   # this box's addresses, no CNAME
curl -sS -i https://api.chat.jawwid.com/health/ready | head -12          # HTTP/2 200, via: 1.1 Caddy, environment production
curl -sS -i https://admin.chat.jawwid.com/healthz                        # HTTP/2 200 ok
curl -sS https://api.chat.jawwid.com/api/v1/auth/signup/legal            # {"required":[{"documentKey":"terms_family","version":"1.0",...}]}
curl -sS -o /dev/null -w '%{http_code}\n' https://admin.chat.jawwid.com/teacher/        # 200
echo | openssl s_client -connect api.chat.jawwid.com:443 -servername api.chat.jawwid.com 2>/dev/null | openssl x509 -noout -issuer -dates   # Let's Encrypt
echo | openssl s_client -connect admin.chat.jawwid.com:443 -servername admin.chat.jawwid.com 2>/dev/null | openssl x509 -noout -issuer -dates
```
On the box:
```
docker compose --profile app ps -a                        # api, admin-web, worker, caddy, postgres, redis all Up/healthy
docker logs --since 10m jawwid-worker | grep -E '"level":"(error|fatal)"' | head
docker logs --since 10m jawwid-api | grep -E '"level":"(error|fatal)"' | head
systemctl start jawwid-backup.service && ./bin/b2.sh ls | tail -2      # a fresh object holding post-cutover data
```
By hand: sign in to the Admin Web; sign in to the teacher portal (`/teacher/`); sign in on a phone; send a message and confirm the push arrives;
send a Stripe test webhook and confirm a 2xx in the Stripe dashboard; place a test call (LiveKit); check that a reset-code e-mail is delivered.
Do not decommission anything on DigitalOcean for at least 7 days.

## 3. Notes on the Caddyfile (`/srv/jawwid/Caddyfile`, same text as `ops/hostinger/Caddyfile`)

The only change for real certificates is deleting these two lines, and `cutover-certs.sh` does exactly that:
- line **32**: `<TAB>tls internal` in the `api.chat.jawwid.com` block
- line **50**: `<TAB>tls internal` in the `admin.chat.jawwid.com` block

Caddy bind-mounts this **single file**, so the edit must keep the inode: `sed '/^\ttls internal$/d' Caddyfile > /tmp/new && cat /tmp/new > Caddyfile`
and then `docker exec jawwid-caddy caddy reload --config /etc/caddy/Caddyfile`. `sed -i` creates a new inode that the container never sees.

## 4. Rollback

Decide first which of these you are in.

**R1. Before the DNS change (2.5) has been made.** DigitalOcean's data is untouched.
1. `DO_PSQL_WRITE=1 ./bin/do-psql.sh -c "ALTER ROLE doadmin RESET default_transaction_read_only"` and check it with `show default_transaction_read_only` (`off`).
2. Start the DigitalOcean **api**, then the **worker**, from the console (or `doctl apps update 30b7bae3-f7bb-4c34-b066-92e13f1b8853 --spec ~/do-spec-before-cutover.yaml`).
3. On this box: `docker compose --profile app stop worker`.
4. Confirm: `curl -sS https://api.chat.jawwid.com/health/ready` (still DigitalOcean) answers 200. The restored copy here is harmless.

**R2. After the DNS change, before any write was accepted here** (check: `./bin/do-psql.sh` is unaffected; here
`docker exec jawwid-postgres psql -U postgres -d jawwid_chat -qtA -c "select count(*) from chat.session"` equals the DigitalOcean value, and nobody has signed in):
1. DNS panel: for `api.chat` and `admin.chat` delete the A and AAAA records and re-create the CNAME to `jawwid-chat-production-9vhve.ondigitalocean.app.`, TTL 60.
2. On this box stop the worker first: `docker compose --profile app stop worker`.
3. Do R1 steps 1 and 2. Wait 60 to 120 s for DNS, then run the 2.7 checks against DigitalOcean.

**R3. After writes were accepted here** (people sent messages, signed in, paid): there is **no automatic way back**. DNS back to DigitalOcean discards what was
written here, because DigitalOcean's database is frozen at the dump. Before rolling back, keep what happened here:
`docker exec jawwid-postgres pg_dump -U postgres -Fc jawwid_chat > /srv/jawwid/backups/rollback-evidence-$(date -u +%Y%m%dT%H%M%SZ).dump`
(unencrypted: encrypt or delete it afterwards), then decide per table what to carry over by hand. Prefer fixing forward on this box.

Keep after a rollback or a success: DigitalOcean's app and database, and `jawwid_chat_pre_cutover_<stamp>` here, for at least 7 days.

## 5. Risks to keep in mind

1. **Certificate gap** (2.5 to 2.6): up to about 90 s of an untrusted certificate for the apps and browsers. Pick a quiet hour. It cannot be avoided without a DNS API token for a DNS-01 challenge.
2. **Two workers** would double-send push and e-mail. 2.1 and 2.4 exist to prevent it; do not skip the session checks.
3. **Redis state is not migrated** (queued jobs, rate-limit counters, a short cache of revoked tokens).
4. **Single server, no failover.** Restoring from the bucket onto a new machine has not been rehearsed, and the backup passphrase is still only on this box.
5. **No CI/CD to this box:** updates are by hand (`git pull`, `docker compose build`, `up -d`), with no rollback image or smoke test.
6. **The freeze relies on stopping DigitalOcean's components** and on an untested `ALTER ROLE` on a managed database; the 2.1 step 3 checks are what make it trustworthy.
7. **Let's Encrypt rate limits** apply to repeated failed attempts: do not run `cutover-certs.sh` before DNS is right (it refuses by itself).
8. **Build metadata** (`/health` version/commit, Sentry release) shows `unknown` until `GIT_COMMIT`, `BUILD_VERSION` and `BUILD_TIME` are set and the api is recreated.
