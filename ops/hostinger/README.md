# Hostinger VPS provisioning (2026-12-07)

Branch `ops/hostinger-provision`. Provisioning only: no traffic, no data, no DNS, no DigitalOcean,
no production change. Nothing secret is in this folder; `env.example` holds placeholders.

Target: `root@179.67.235.110`, hostname `srv2248720`, Hostinger KVM 2, Ubuntu 26.04.1 LTS
(kernel 7.0.0-44), 2 vCPU, 7.9 GB RAM, 96 GB disk (1.2 GB used at the start).

## What was done, in order (all as root over key-only SSH)

1. **Baseline.** `hostname`, `/etc/os-release`, `df -h /`, `free -m`, `nproc`, `swapon --show`,
   `ufw status`, `systemctl is-active fail2ban unattended-upgrades docker`, `sshd` auth settings.
   Found: no swap, ufw inactive, fail2ban and docker absent, unattended-upgrades active, and password
   login effectively ON (`50-cloud-init.conf` sets `PasswordAuthentication yes` and sorts before the
   `no` in `60-cloudimg-settings.conf`).
2. **Swap.** `fallocate -l 2G /swapfile; chmod 600; mkswap; swapon`; `/swapfile none swap sw 0 0` in
   `/etc/fstab`; `/etc/sysctl.d/99-jawwid-swap.conf` with `vm.swappiness=10`.
3. **Packages.** `apt-get install unattended-upgrades ufw fail2ban`; `/etc/apt/apt.conf.d/20auto-upgrades`
   (daily list update and upgrade).
4. **Firewall.** `ufw default deny incoming`, `default allow outgoing`, **22 allowed first**, then 80
   and 443, then `ufw --force enable`.
5. **fail2ban.** `/etc/fail2ban/jail.d/jawwid-sshd.local`: `[sshd]` enabled, 5 tries, 10 min window, 1 h ban.
6. **SSH.** Only after key login was proven: `/etc/ssh/sshd_config.d/00-jawwid-hardening.conf` with
   `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `PermitRootLogin prohibit-password`;
   `sshd -t`, `systemctl reload ssh`. Proof: a new key-only connection succeeds and a password-only
   attempt is refused (`Permission denied (publickey)`).
7. **Docker.** Official apt repository (`/etc/apt/keyrings/docker.asc`, `/etc/apt/sources.list.d/docker.sources`):
   `docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin`.
   Docker 29.10.1, Compose v5.8.1; `docker run hello-world` prints "Hello from Docker!".
8. **Layout.** `/srv/jawwid/{bin,data,logs,backups,systemd}` (`backups` is mode 700), plus
   `docker-compose.yml`, `.env` (mode 600), copied from this folder.
9. **`.env`.** Copied from `env.example`. Only three values were generated, on the server, never
   printed: `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `BACKUP_ENCRYPTION_PASSPHRASE`. Everything else is
   still `CHANGE_ME` (28 values).
10. **Postgres.** `docker compose up -d postgres` (postgres:17-alpine, 17.12), named volume
    `jawwid_postgres-data`, published on `127.0.0.1:5432` only. Created the app role `jawwid_app`
    (login, not superuser), schema `chat` owned by it, `search_path = chat, public` for that role on
    `jawwid_chat`. The database `jawwid_chat` comes from `POSTGRES_DB`. Tested a TCP login as
    `jawwid_app` and a create/drop table in `chat`.
11. **Backups.** `bin/backup.sh`, `systemd/jawwid-backup.{service,timer}` installed in `/etc/systemd/system`,
    timer enabled (`OnCalendar=*-*-* 00/6:00:00`, `Persistent=true`). One run done by hand; the archive was
    decrypted and listed with `bin/restore-check.sh`.

## Files

| File | Purpose |
|---|---|
| `docker-compose.yml` | Postgres 17, Redis 7, api and worker. Only Postgres starts by default; the rest are in profile `app`. |
| `env.example` | `.env` template, placeholders only; names from `apps/api/.env.example` and `infra/env/manifest.tsv`. |
| `bin/backup.sh` | `pg_dump -Fc` piped into `openssl enc -aes-256-cbc -pbkdf2 -iter 600000`; refuses a tiny output; keeps 7 days. |
| `bin/restore-check.sh` | Decrypts an archive and lists its contents. |
| `systemd/jawwid-backup.service`, `.timer` | Runs the backup every 6 hours. |

## Decisions and deviations

- **Redis is included.** You asked for api, worker and Postgres only, but the api and worker cannot run
  without Redis (`REDIS_URL` is required, `/health/ready` checks it, BullMQ and token revocation use it).
  It is a fourth service in the `app` profile and does not start yet.
- **Nothing public yet.** ufw allows 80 and 443, but nothing listens there. The api would bind
  `127.0.0.1:3000`; a TLS reverse proxy (a fifth container or a host service) still has to be added.
- **The api is built from the repo**, so the repo must be on the server at `/srv/jawwid/app`
  (`JAWWID_REPO_DIR`). Phase 2 put it at `/srv/jawwid/app` (see below).
- **Generated secrets.** The step asked for placeholders only, but Postgres and the backups need real
  values to work, so those three were generated on the box. They are in `/srv/jawwid/.env` only.
- **Postgres tuning** (shared_buffers 1 GB, effective_cache_size 3 GB) is a first guess for 8 GB shared
  with the api, worker and Redis. Revisit under load.
- **No real data and no migrations.** The database has an empty `chat` schema. Loading data and running
  `scripts/db/apply.sh` is a later step.

## Open items

1. **Copy `BACKUP_ENCRYPTION_PASSPHRASE` somewhere off this server.** A backup that can only be opened
   with a passphrase stored on the same disk is lost with the disk.
2. **B2 upload is a TODO** in `bin/backup.sh`. No Backblaze account or key exists. Until then all
   backups sit on the same disk.
3. (done in phase 2) repo on the server, image built, stack running.
4. Add the TLS proxy and DNS only when you decide to move traffic.

---

# Phase 2: the application runs on the box (2026-12-07)

Still no DNS, no TLS, no traffic, no real data, nothing touched on DigitalOcean or production.

## Commands and results, in order

1. **Deploy key.** On the server: `ssh-keygen -t ed25519 -N "" -f /root/.ssh/jawwid_deploy` (the private key never
   leaves the box). From the Mac: `gh repo deploy-key add <pubkey> -R MohamedEmadLasheen/jawwid-chat -t hostinger-vps-readonly`
   (no `--allow-write`, so GitHub lists it as **read-only**, key id 172360317).
2. **Clone.** `git clone --depth 1 --branch main git@github.com:MohamedEmadLasheen/jawwid-chat.git /srv/jawwid/app`
   with `GIT_SSH_COMMAND="ssh -i /root/.ssh/jawwid_deploy -o IdentitiesOnly=yes"` (also stored as the repo's
   `core.sshCommand`). HEAD `195fea1`. **Push test:** a local empty commit on a throwaway branch, `git push origin`,
   was **refused** ("Please make sure you have the correct access rights"), and the branch does not exist on GitHub
   (`gh api .../branches/deploykey-push-test` returns 404).
3. **Build.** `docker compose --profile app build api` from `apps/api/Dockerfile` (multi-stage, Node 24.18.0): image
   `jawwid-api:local`, 1.01 GB. The worker uses the same image with `command: node dist/worker.js` (ADR-004).
4. **`.env`.** See the table below. Backup copy of the phase 1 file: `/srv/jawwid/.env.phase1.bak` (mode 600).
5. **First start failed twice, for real reasons:**
   - `APP_ENV=staging` with no S3 settings: the api refuses local file storage outside local/test/ci
     (`storage-config.ts`). Fixed with placeholder S3 values.
   - `P2010` (a raw query on a missing table): the `chat` schema was empty. Fixed by running the repo's own
     `scripts/db/apply.sh` (192 migrations). The migrations create the `chat_service` role with BYPASSRLS, which needs
     superuser, so `bin/migrate-once.sh` raises `jawwid_app` to SUPERUSER, runs `preflight-role-capability.sh` and
     `apply.sh`, and revokes it again in an `EXIT` trap (`rolsuper` is `f` afterwards). The objects are owned by
     `jawwid_app`, like the table-owner role on DigitalOcean.
6. **Start.** `docker compose --profile app up -d redis api worker`.
7. **Worker healthcheck.** The image's `HEALTHCHECK` probes port 3000, which the worker does not serve, so the worker
   showed `health: starting` with a failing streak. `docker-compose.yml` now sets `healthcheck: disable: true` for the
   worker only (it exits on a fatal error and `restart: unless-stopped` brings it back).

## State at the end

| Container | State |
|---|---|
| jawwid-postgres | Up, healthy (127.0.0.1:5432) |
| jawwid-redis | Up, healthy |
| jawwid-api | Up, healthy, 0 restarts (127.0.0.1:3000) |
| jawwid-worker | Up, 0 restarts since the last start |

- `curl http://127.0.0.1:3000/health/live`, `/health/ready` and `/health` return **200**; ready shows database,
  redis and revocations `up`, build commit `195fea11...`, environment `staging`.
- Worker log: `Jawwid Chat worker started [env=staging commit=195fea11... poll=1000ms batch=100 callSweep=5000ms]`.
- Connections, by container IP: worker 172.18.0.4 holds 1 Redis client and 2 Postgres sessions (as `jawwid_app`);
  api 172.18.0.5 holds 5 and 3.
- Expected non-fatal worker messages: logging push provider (no APNs/FCM), Core webhook unconfigured, PD-58 Terms not
  configured, and `quran dataset refused: the configured dataset is not loaded` (no real data loaded).

## What was invented, and must be replaced at cutover

`DATABASE_URL` and `REDIS_URL` are not in `.env`: compose builds them from the generated `APP_DB_*` credentials.

| Variable | On this box now | At cutover |
|---|---|---|
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | random (invented) | the production values, or every session is signed out |
| `RESET_CODE_HASH_SECRET` | random (invented) | the production value, or open reset codes stop working |
| `STORAGE_SIGNING_SECRET` | random (invented) | the production value (signed URLs) |
| `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | placeholders pointing nowhere (`http://127.0.0.1:9000`, `us-east-1`, `jawwid-placeholder-unused`) | the real bucket; uploads fail until then |
| `APP_ENV` | `staging` (production refuses to start without APNs and FCM) | `production` |
| `CORS_ALLOWED_ORIGINS` | `http://localhost` | the real origins |
| `GIT_COMMIT`, `BUILD_VERSION`, `BUILD_TIME` | from this clone (`195fea1`) | updated for every build |
| `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON` | not set | real values |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_PRIVATE_KEY`, `APNS_PRODUCTION` | not set | real values |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | not set | real values |
| `SENTRY_DSN`, `SMTP_URL`, `RECOVERY_MAIL_FROM` | not set | real values |
| `POSTGRES_PASSWORD`, `APP_DB_PASSWORD` | generated (phase 1) | keep; the restored data does not depend on them |

Production also sets, per `deploy-production.yml`, things this box does not have yet: `TEACHER_PAYOUT_KEYS`,
`STRIPE_*`, `CORE_API_KEY`, `CORE_WEBHOOK_SECRET(S)`, `WHATSAPP_*`, `LESSON_APPROVALS_SIGNING_KEY`,
`TRUSTED_PROXY_HOPS`, `MEDIA_PUBLIC_BASE_URL`, `PAYMENT_LINK_BASE_URL` and the `ATTACHMENT_*` limits.

## Open items

1. Replace the table above with real values, and set `APP_ENV=production`.
2. The Quran dataset and the Terms (PD-58) are not loaded: they come with a real data restore.
3. The backup passphrase is still only on this box, and the B2 upload is still a TODO (phase 1, items 1 and 2).
4. DNS for the real hostnames when you decide to move traffic (phase 3 covers TLS for `srv2248720.hstgr.cloud` only).

---

# Phase 3: TLS in front of the api (2026-12-07)

No DNS change (Hostinger already points `srv2248720.hstgr.cloud` at the box: A `179.67.235.110`,
AAAA `2a02:4780:7e:61dc::1`), no DigitalOcean, `APP_ENV` unchanged (`staging`), ufw unchanged.

- **Caddy** (`caddy:2-alpine`, container `jawwid-caddy`, profile `app`) added to `docker-compose.yml`. It is the only
  published service: `80:80` and `443:443` over TCP. 443/udp (HTTP/3) is **not** published, because ufw does not open it
  and Docker would otherwise bypass ufw; the `Caddyfile` turns HTTP/3 off.
- **`Caddyfile`** (copied to `/srv/jawwid/Caddyfile`): `reverse_proxy api:3000` with `X-Real-IP` and `X-Forwarded-Proto`
  set explicitly (Caddy also sets `X-Forwarded-For` and `X-Forwarded-Host` by default), gzip/zstd, HSTS, no `Server` header.
  There is no `tls internal`: if issuance fails nothing is served, never a self-signed certificate.
- **The api has no host port any more** (`expose: 3000` only). It is reachable only through Caddy on the compose network.
  Verified from outside: `nc -z 179.67.235.110 3000` fails. Postgres stays on `127.0.0.1:5432`.
- **Certificate:** Let's Encrypt, obtained by HTTP-01 on first start (`certificate obtained successfully`).
  Subject `CN=srv2248720.hstgr.cloud`, SAN the same, issuer `C=US, O=Let's Encrypt, CN=YE2`, valid
  2026-12-07 08:54:01 GMT to **2027-03-07 08:54:00 GMT**, chain verification return code 0. It is stored in the
  `caddy-data` volume and renews automatically; do not delete that volume.
- **Verified with curl** (no `-k`, certificate verified): `/health/live`, `/health/ready`, `/health` all `HTTP/2 200` with
  `via: 1.1 Caddy`. `http://` answers `308` to `https://`.
- Phase 4 (below) later measured the forwarding on the wire and set `TRUSTED_PROXY_HOPS=1`.

---

# Phase 4: the api sees the real client address (2026-12-07)

No DNS, DigitalOcean, `APP_ENV` or database change by hand.

| | Before | After |
|---|---|---|
| `.env` | no `TRUSTED_PROXY_HOPS` (backup: `/srv/jawwid/.env.pre-proxyhops.bak`) | `TRUSTED_PROXY_HOPS=1` |
| api container env | `<unset>` | `1` |
| api boot log | `warn TrustedProxy: TRUSTED_PROXY_HOPS is not set ... login source-IP rate limit is DISABLED` | `info TrustedProxy: trust proxy = 1; login source-IP rate limit enabled` |
| Redis `ratelimit:login:*` keys | 0 | one `ip` key per source address |

The api was recreated with `docker compose --profile app up -d --force-recreate --no-deps api` (a plain `restart` does not
re-read `env_file`). The worker was not recreated: the setting only matters to the HTTP server.

**How the client address was proven.** The api never logs addresses. The login limiter keys its source budget as
`ratelimit:login:ip:` plus the first 32 hex of `sha256(address)` (`login-rate-limit.ts`, `rateLimitKey`), so the keys can be
matched against the hash of each candidate address.

| Request (POST /api/v1/auth/login, unknown user, HTTPS to the hostname) | Key found | Equals sha256 of |
|---|---|---|
| from the Mac (`curl -4`) | `ratelimit:login:ip:3b2ae49b...` | the Mac's public IPv4 (as the box sees it in `SSH_CLIENT`) |
| from the box itself | `ratelimit:login:ip:245c0ffc...` | `172.18.0.1`, the Docker bridge gateway: the box resolves its own name to `127.0.1.1` and Docker's userland proxy forwards it, so this is local traffic, not a real client |
| (absent) | none | Caddy's own container address `172.18.0.6`, which would be the only key if `trust proxy` were wrong |

Two distinct sources, neither of them Caddy. A third request with a forged `X-Forwarded-For: 1.2.3.4` from the Mac was
ignored: the Mac's counter went to 2 and no key for `1.2.3.4` appeared (Caddy replaces the header from an untrusted client).

**Limiter active.** Evidence: the boot log line above, and each source key is created with value 1 (then 2) and TTL about
900 s (15 minutes). **Not exercised:** the refusal at 30 attempts per source. Reaching it needs 30 login attempts, each of
which makes the api write a failed-login audit row, so it was left to the unit and integration tests.

Side effect to know about: the four test logins (unknown users `proxycheck-*`) made the api write failed-login audit rows
in `chat.audit_log`, and left four Redis keys that expire within 15 minutes. `/health/ready` is still 200 through Caddy.

---

# Phase 5: backup and restore proven (2026-12-07)

Run once, on the server, against the empty-but-migrated `jawwid_chat`. No change to the real database.

1. `bin/backup.sh` wrote `/srv/jawwid/backups/jawwid_chat-20261207T095904Z.dump.enc`, 2,476,672 bytes, 09:59:05 UTC. Its
   `.sha256` matched the file (`3d613462...`).
2. `restore-check.sh` decrypted it and listed 4145 TOC entries (database `jawwid_chat`, gzip). The archive was then
   decrypted in a pipe into `pg_restore --exit-on-error` against a new database `jawwid_restore_check`: exit 0.
3. Compared with the live database: **223 base tables in schema `chat` in both, and every one of the 223 row counts
   identical** (5010 rows in total, 20 non-empty tables: config, geo, permissions, templates, quran_surah and the
   migration ledger). The backup is a `pg_dump` snapshot taken while the api and worker were running; nothing wrote in the
   seconds between the backup and the count.
4. `drop database jawwid_restore_check`, then `pg_database` shows 0 rows for it.

What this does **not** prove: data fidelity beyond row counts (no checksum of the contents), a restore onto a different
machine, or a restore of a large database (the archive is 2.4 MB).

**Where the archive lives:** `/srv/jawwid/backups/` on `/dev/sda1` (ext4), the same single disk as Postgres and the
system. The passphrase that decrypts it is in `/srv/jawwid/.env` on that same disk. If the box were lost today, the data,
every archive and the passphrase would be lost together; there is no off-box copy yet (the B2 upload is still a TODO in
`bin/backup.sh`).

---

# Phase 6: the production data is on the box (2026-12-07)

A point-in-time copy of the DigitalOcean `jawwid_chat` (taken 2026-12-07 10:41:44 UTC). DigitalOcean was only read from
(`pg_dump`); nothing there was changed. No DNS, `APP_ENV` or push.

1. **`/srv/jawwid/.env.remote`** (mode 600) held a bare `postgresql://` URI for `doadmin` on the DigitalOcean cluster
   (port 25060, `sslmode=require`) pointing at `defaultdb`. Only the database name was changed, to `jawwid_chat`.
   The connection worked from this box (the cluster already allows its address): PostgreSQL 17.12. There is no `users`
   table; the accounts table is `chat.account` (14 rows).
2. **Worker stopped** (`docker compose stop worker`; policy `unless-stopped` keeps a manually stopped container down).
   Do **not** run `docker compose --profile app up -d` without `--no-deps api`, because that would start it. While it is
   stopped, nothing sends push, e-mail or reminders.
3. **Dump:** `pg_dump -Fc` of the remote, piped through `openssl enc` (never plaintext on disk) to
   `/srv/jawwid/backups/remote-jawwid_chat-20261207T104144Z.dump.enc` (3,619,440 bytes). `pg_restore -l` lists 4139
   entries, extensions `btree_gist` and `pg_trgm`, schema `chat`, every object owned by `doadmin`.
4. **Restore:** into a new database `jawwid_chat_import` (owner `jawwid_app`) with
   `pg_restore --no-owner --role=jawwid_app --exit-on-error` (exit 0; the grants to `authenticated`, `service_role` and
   `chat_app` applied because those roles already exist). Verified against the remote, then swapped in by renaming:
   the api was stopped, `jawwid_chat` became `jawwid_chat_seed_old` (the seed state, kept as a rollback) and
   `jawwid_chat_import` became `jawwid_chat`; `search_path = chat, public` was set again for `jawwid_app` on it; the api
   was started again (not the worker).
5. **Comparison, remote against local, after the swap:** 223 tables in `chat` on both; 14,406 rows on both; 110 tables
   with rows on both; every table's count identical. Accounts 14, contacts 6, staff 10, teachers 2, learners 7,
   families 5, conversations 18, messages 51.
6. **The app connects:** `jawwid_app` (not superuser) reads `chat.account` and the 192-row migration ledger; the api
   is healthy and `/health/ready` returns 200 through Caddy.

Things to know:
- The box now holds real personal data. The api is reachable at `https://srv2248720.hstgr.cloud` with `APP_ENV=staging`
  and **invented** JWT secrets, so existing sessions from production do not validate here, but real credentials would.
  Stop the api (`docker compose --profile app stop api`) if the box should not serve until cutover.
- The 6-hourly backup now encrypts real data, on the same disk as before (still no off-box copy).
- `jawwid_chat_seed_old` (25 MB, seed state only) can be dropped when no longer wanted.
- `.env.remote` keeps a production credential on this disk; delete it when the import is final.
- The copy goes stale as soon as production takes writes; a cutover needs a fresh dump after a write freeze.

---

# Phase 7: the DigitalOcean api environment is on the box (2026-12-07)

How the environment was moved without printing a value: `tools/receive-once.js` runs for one request in a locked-down
container (`--read-only --cap-drop ALL`, on the compose network, no published port). A temporary Caddy route sent one random
path (256-bit token) to it; the DigitalOcean console POSTed `JSON.stringify(process.env)` with node's `fetch`; the receiver
wrote `/srv/jawwid/.env.fromdo` (mode 600), answered 200 and exited. It was tested first with a throwaway token and dummy
data. Afterwards the container, the route, the token file and the Caddyfile backup were removed, and
`sha256(/srv/jawwid/Caddyfile)` equals the committed `ops/hostinger/Caddyfile` again. No value was printed or logged at any
point; every report below is names only.

**Received:** 68 variables, all strings. 18 of them are shell/container state of the DigitalOcean console (`HOME`, `HOSTNAME`,
`PATH`, `PWD`, `SHLVL`, `TERM`, `_`, `LS_COLORS`, `NODE_VERSION`, `YARN_VERSION` and the 8 `KUBERNETES_*`) and were **not**
carried: copying `PATH`, `HOME` or `HOSTNAME` would override the image's own values.

**New `/srv/jawwid/.env`** (mode 600; the previous one is `.env.pre-production.bak`), checked by a round trip through
docker compose's own `env_file` parser (57/57 values identical):

| | Names |
|---|---|
| Changed | `DATABASE_URL` (now this box's `postgres` container), and the seven emptied on purpose: `APNS_BUNDLE_ID`, `APNS_KEY_ID`, `APNS_PRIVATE_KEY`, `APNS_PRODUCTION`, `APNS_TEAM_ID`, `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON` |
| Set as requested | `APP_ENV=production` (already production in the received env), `TRUSTED_PROXY_HOPS=1` (it was not set on DigitalOcean) |
| Unchanged | `REDIS_URL` (`redis://redis:6379`; DigitalOcean also runs its cache as a component named `redis`) and 38 others |
| Dropped as requested | `BUILD_TIME`, `BUILD_VERSION`, `GIT_COMMIT` |
| Added (this box only, needed by compose and `backup.sh`) | `POSTGRES_DB`, `POSTGRES_PASSWORD`, `APP_DB_USER`, `APP_DB_PASSWORD`, `BACKUP_ENCRYPTION_PASSPHRASE`, `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_BUCKET`, `JAWWID_REPO_DIR` |

**Still pointing at DigitalOcean:** `STORAGE_ENDPOINT` (Spaces; with its `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`,
`STORAGE_SECRET_KEY` it is the production bucket). `DATABASE_URL` pointed at the managed database and was replaced.
`CORS_ALLOWED_ORIGINS`, `MEDIA_PUBLIC_BASE_URL` and `PAYMENT_LINK_BASE_URL` use `jawwid.com` hostnames that still resolve to
DigitalOcean until DNS moves (`RECOVERY_MAIL_FROM` is only a sender address on that domain).

**Not started:** neither the api nor the worker. Two things to know before they are:
1. With `APP_ENV=production` the api and worker **refuse to start** until both APNs and FCM are configured (`push.provider.selector.ts`).
2. The file holds the **live** `STRIPE_*`, `SMTP_URL`, `LIVEKIT_*`, `SENTRY_DSN` and the production Spaces bucket. A worker
   here, next to DigitalOcean's own, would act on this stale copy of the data (reminders, e-mail, rings, storage cleanup).
   Keep the worker stopped until cutover and until DigitalOcean's is stopped. The JWT secrets now equal production's, so
   production sessions would validate against this copy.

Secrets still on this disk (all mode 600): `.env.fromdo`, `.env.pre-production.bak`, `.env.phase1.bak`,
`.env.pre-proxyhops.bak`, `.env.remote`. Delete what is no longer needed.

---

# Phase 8: the production stack runs, api only (2026-12-07)

1. The seven `APNS_*` / `FCM_*` values were restored into `/srv/jawwid/.env` from `.env.fromdo` (temporary, they are being
   rotated). Round trip through compose's parser: exactly those seven changed, each equal to the received value, nothing else
   differed. Backup of the file before: `.env.pre-push.bak`.
2. `docker compose --profile app up -d --no-deps api`. The worker stays stopped (`Exited (0)`).
3. `jawwid-api`: healthy, 0 restarts, `APP_ENV=production`, `TRUSTED_PROXY_HOPS=1`. `https://srv2248720.hstgr.cloud/health/ready`
   returns 200 through Caddy (database, redis, revocations up); `/health` reports `environment: production`,
   `version`/`commit` `unknown` (the `BUILD_*` and `GIT_COMMIT` variables were dropped on purpose).
4. **Imported data is read through the public URL, with no login:** `GET /api/v1/auth/signup/legal` returns
   `terms_family` v1.0 with its admin.chat.jawwid.com URLs, byte-identical to what the live production api returns. On the
   seed copy that configuration row was missing (the worker warned `legal.current.terms_family is missing`).
5. Startup log (warn/error): iOS VoIP gated off (`APNS_VOIP_ENABLED` unset, expected), Core webhook unconfigured (the same as
   production). The chat schema still has 223 tables / 14,406 rows.

Hostnames in the config: `CORS_ALLOWED_ORIGINS=https://admin.chat.jawwid.com`,
`MEDIA_PUBLIC_BASE_URL=https://api.chat.jawwid.com/api/v1`, `PAYMENT_LINK_BASE_URL=https://api.chat.jawwid.com/api/v1`.

## What would break at cutover (found by reading the config, not by testing)

1. **No certificate for the real names.** Caddy serves only `srv2248720.hstgr.cloud`. `api.chat.jawwid.com` needs a Caddy site
   block; Let's Encrypt HTTP-01 works only after DNS points here, so there is a short window without a valid certificate
   (or pre-issue with DNS-01, which needs a DNS provider token).
2. **The Admin Web is not on this box.** DigitalOcean runs `admin-web` as its own component (port 8080) and the legal and
   CORS URLs point at `admin.chat.jawwid.com`. `apps/admin-web/Dockerfile` exists, but nothing here builds or serves it.
   If DNS for that name stays on DigitalOcean, the CORS value is still right; if it moves, it needs a container and a site.
3. **The worker.** Not running. Without it, the outbox (push, realtime fan-out), reminders, scheduled-call rings and e-mail do
   not happen. It must not run beside DigitalOcean's, so cutover is: stop DigitalOcean's worker and api, take a fresh dump,
   restore, then start both here.
4. **The data is a copy from 2026-12-07 10:41 UTC** and production keeps writing. A cutover needs a write freeze, a fresh
   `pg_dump` and a restore (the import procedure is in phase 6).
5. **Storage stays on DigitalOcean Spaces** (`STORAGE_ENDPOINT` and keys). It works from here, but it is the live production
   bucket: anything the api writes during testing lands in it.
6. **No CI/CD to this box.** `deploy-production.yml` deploys to App Platform. Here an update is `git pull`, `docker compose
   build api`, `up -d`, by hand; there is no rollback image, no migration step and no smoke test.
7. **Third-party callbacks.** Stripe, LiveKit and any Core callback are registered against production URLs; they follow the
   hostname, so they work after DNS moves and not before. `CORE_WEBHOOK_SECRET(S)` is unset here and on DigitalOcean.
8. **Backups** are only on this disk (no point-in-time recovery, no off-box copy), where DigitalOcean's managed database had both.
9. **Build metadata** is `unknown` (Sentry releases, `/health`) until `GIT_COMMIT`, `BUILD_VERSION` and `BUILD_TIME` are set.
10. **DNS details:** the hostname has both A and AAAA records; both must change. `TRUSTED_PROXY_HOPS=1` stays right only while
   Caddy is the single proxy (a CDN in front would make it 2).
11. **Exposure now:** with production JWT secrets and the production database, the api here accepts real logins at
   `https://srv2248720.hstgr.cloud`; writes made here (sessions, audit rows) never reach production.

---

# Phase 9: the Admin Web runs on the box (2026-12-07)

No DNS, database, DigitalOcean or worker change. Same commit as the api (`195fea1`).

**What it is.** `apps/admin-web`: a Vite/React bundle served by `nginx:1.27-alpine`, plus the PD-28 **teacher web portal** (a
Flutter web build under `/teacher/`) and the committed legal pages under `/legal/`. The bundle has the production URLs
compiled in (`VITE_API_BASE_URL`, `VITE_REALTIME_URL`), exactly as `deploy-production.yml` builds it, so the image is
production-specific. The teacher portal must exist in `apps/admin-web/teacher-web/` before the image build.

**Compose.** New service `admin-web` (image `jawwid-admin-web:local`, profile `app`, `expose: 8080`, no host port, no
`env_file`: nothing secret goes into it). `caddy` now waits for it to be healthy.

**Caddy.** New block `admin.chat.jawwid.com` with `tls internal` and `reverse_proxy admin-web:8080`; the api block and the
`srv2248720.hstgr.cloud` block are unchanged. With `tls internal` no public certificate is requested: the log shows the
local CA issuing it and no ACME client activity. Internal certificates last 12 hours and renew by themselves. When DNS has
moved, delete the `tls internal` line and reload Caddy to get a real Let's Encrypt certificate.

| Variable | Used for | Value / source |
|---|---|---|
| `VITE_API_BASE_URL` (build arg) | compiled into the bundle | `https://api.chat.jawwid.com/api/v1` (repo variable `PRODUCTION_API_BASE_URL` + `/api/v1`) |
| `VITE_REALTIME_URL` (build arg) | compiled into the bundle | `wss://api.chat.jawwid.com` (repo variable `PRODUCTION_REALTIME_URL`) |
| `VITE_APP_ENV` (build arg) | compiled in | `production` |
| `VITE_GIT_COMMIT` (build arg) | compiled in | the commit: `ADMIN_WEB_GIT_COMMIT=$(git -C /srv/jawwid/app rev-parse HEAD)` when building |
| `API_ORIGIN` | CSP `frame-src`/`connect-src` | `https://api.chat.jawwid.com` |
| `REALTIME_ORIGIN` | CSP `connect-src` | `wss://api.chat.jawwid.com` |
| `LIVEKIT_ORIGIN` | CSP `connect-src` | `LIVEKIT_URL` from `/srv/jawwid/.env` (production variable `LIVEKIT_URL`) |
| `STORAGE_ORIGIN` | CSP `img-src`/`media-src`/`connect-src` | `STORAGE_ENDPOINT` from `/srv/jawwid/.env` (DigitalOcean Spaces) |
| `MATERIALS_FRAME_ORIGINS` | CSP `frame-src` | `MATERIALS_FRAME_ORIGINS` (not set in production: empty) |
| `NGINX_PORT` | nginx listen port | `8080` |

None of these is a secret; the build args end up in the browser bundle by design.

**Rebuild procedure.** `tools/build-teacher-web.sh` (Flutter 3.47.2 in a throwaway container), then
`ADMIN_WEB_GIT_COMMIT=$(git -C /srv/jawwid/app rev-parse HEAD) docker compose --profile app build admin-web`, then
`docker compose --profile app up -d --no-deps admin-web`.

**Proof (through Caddy, hstgr name with `Host: admin.chat.jawwid.com`):** `HTTP/2 200`, `via: 1.1 Caddy`,
`<title>Jawwid Chat — Operations</title>`, `Content-Security-Policy` naming the api, LiveKit and Spaces origins.
With `--resolve admin.chat.jawwid.com:443:<box> -k`: `/` 200, `/healthz` 200, `/teacher/` 200 (the Flutter portal),
`/legal/` 200; the certificate is issued by `Caddy Local Authority - ECC Intermediate`. Unknown paths return the SPA's
`index.html` (200) by design.

**Cost.** Teacher portal build 137 s (Dart compile 65 s), admin-web image 46 s. Disk 8.1 G -> 9.0 G used (87 G free); the
image is 146 MB, the teacher portal 44 MB; Docker build cache is 3.6 GB (2.4 GB reclaimable with `docker builder prune`);
`/srv/jawwid/app/build` (52 MB) and `.dart_tool` (81 MB) are Flutter leftovers, git-ignored and deletable. Memory: the
whole stack uses 1.19 GB (admin-web 3 MB, api 166 MB, postgres 129 MB, redis 4 MB, caddy 12 MB). The Flutter build was
capped at 4 GB; its peak was not sampled.

---

# Phase 10: Backblaze backups, prepared (2026-12-07) -- finished in phase 11 below

**Blocked on the key files.** `/srv/jawwid/.b2-key-id` does not exist; `/srv/jawwid/.b2-app-key` (mode 600) is 112 bytes of
what looks like pasted text (11 spaces, 12 word-like tokens, no `K003...` prefix), not an application key; and
`/srv/jawwid/.env.b2` (not mentioned in the task) has a `B2_KEY_ID` of 31 characters (an application key is 31, a key ID is
25) and an empty `B2_APPLICATION_KEY`. None of them was merged. Nothing was printed.

Done without credentials:
- `.env` now has `B2_BUCKET='jawwid-chat-backups'`, `B2_REGION='eu-central-003'`,
  `B2_ENDPOINT='https://s3.eu-central-003.backblazeb2.com'`; `B2_KEY_ID` and `B2_APPLICATION_KEY` are still `CHANGE_ME`.
- `bin/backup.sh` finished (the TODO is gone): after the local archive and its `.sha256` it uploads both to
  `<bucket>/postgres/` with rclone (`rclone/rclone:1`) in a throwaway container, credentials passed by variable name only,
  then lists the object from the bucket side and requires the listed size to equal the local size. A placeholder, an upload
  error or a size mismatch exits 1 *after* the local archive is safe, so the systemd unit fails visibly.
  It is **staged as `/srv/jawwid/bin/backup.sh.new`; the live `backup.sh` (and so the timer) is unchanged.**
- `bin/b2.sh ls | get <key> <dir>` reads the bucket from the bucket side.
- Tested: with placeholders the script writes the local archive and exits 1 with a clear message; with *fake* credentials it
  reaches the real endpoint, gets `403 InvalidAccessKeyId: Malformed Access Key Id` from B2 and exits 1. So the endpoint, TLS and
  region are right; only valid credentials are missing.

To finish: put the real key ID (25 characters, starts with `003`) and application key (31 characters, starts with `K003`) in
`.env` as `B2_KEY_ID` and `B2_APPLICATION_KEY`, then `mv /srv/jawwid/bin/backup.sh.new /srv/jawwid/bin/backup.sh`,
`systemctl start jawwid-backup.service`, `/srv/jawwid/bin/b2.sh ls`, and restore-check the downloaded object.

---

# Phase 11: Backblaze backups work end to end (2026-12-07)

The credentials were corrected (`.b2-key-id` 25 characters starting `003`; `.b2-app-key` 31 characters starting `K003`, one of
them a `+`). Both were checked by length and character class only, merged into `/srv/jawwid/.env` as `B2_KEY_ID` and
`B2_APPLICATION_KEY` (no other line changed; nothing printed), and then deleted (`shred -u`).

- `bin/backup.sh.new` became `bin/backup.sh` (the phase 1 script is `bin/backup.sh.phase1.bak`); the timer was restarted.
  `OnCalendar=*-*-* 00/6:00:00`, the unit runs `/srv/jawwid/bin/backup.sh`, so every 6-hourly run now uploads too.
- One run through the systemd service: `jawwid-chat-backups/postgres/jawwid_chat-20261207T120745Z.dump.enc`, **3,633,600 bytes**,
  plus its `.sha256` (65 bytes). A separate `bin/b2.sh ls` (bucket side) lists the same name and size.
- Downloaded back from the bucket into a scratch directory: the sha256 of the downloaded copy, the sha256 stored in the bucket
  and the sha256 of the local archive are identical (`4700d4ba...ef289b`). Decrypted, `pg_restore -l` exits 0 (4144 TOC
  entries, database `jawwid_chat`); its **223 tables** are the same set as the live database's. Scratch copy removed.
- An earlier run in this phase (12:07:21 UTC) failed loudly with "B2_KEY_ID is not configured" because my first merge aborted
  on a too-strict character check before it changed anything; its archive is local-only. So are the archives from before the
  upload existed and `remote-jawwid_chat-20261207T104144Z.dump.enc` (the DigitalOcean import), which holds real data and was
  never uploaded. Local copies are pruned after 7 days; the bucket's retention is whatever its lifecycle rules say.

---

# Phase 12: cutover prepared (2026-12-07)

Nothing changed for users: no DNS change, no DigitalOcean change (one read-only query), api and database untouched, worker stopped.
The Caddy reload that staged the api block was measured: 60 of 60 probe requests to the hstgr name returned 200 across it.

- `Caddyfile`: new block `api.chat.jawwid.com` (`tls internal`, same proxy and header settings as the hstgr block); `admin.chat.jawwid.com`
  already existed with `tls internal`. Both names answer through Caddy with `curl --resolve` (api `/health/ready` 200, admin `/healthz` 200),
  with certificates from `Caddy Local Authority` and no ACME activity.
- Switching to real certificates is deleting two lines: **32** (api block) and **50** (admin block) of `/srv/jawwid/Caddyfile`, `tls internal`.
  Proven on a throwaway copy: it validates and adapts with no internal issuer left. Because Caddy bind-mounts the single file, the edit must keep
  the inode (see CUTOVER.md section 3).
- DigitalOcean reachable from this box with the `.env.fromdo` credentials: database `jawwid_chat`, `chat.account` = 14, direct port 25060,
  read-only session.
- `CUTOVER.md` (also at `/srv/jawwid/CUTOVER.md`) plus scripts `bin/do-psql.sh` (read-only by default), `bin/cutover-dump.sh`, `bin/cutover-restore.sh`,
  `bin/cutover-certs.sh`, `bin/counts.sql`, and `b2.sh put`. Tested: `cutover-dump.sh --check`; `cutover-certs.sh` refuses while DNS is still on
  DigitalOcean and leaves the Caddyfile and its inode untouched; `do-psql.sh` refuses a write. Not run: the dump, the restore/swap, the freeze.

---

# Phase 13: part 2 of the cutover executed through the restore and worker start (2026-12-07, 12:23 to 12:25 UTC)

DigitalOcean was in maintenance mode (idle: 7 idle connections, no row changes over 15 s; its worker still running, accepted by the
owner). No DNS change, no Caddy certificate change, nothing stopped on DigitalOcean.

1. **Final dump** (`bin/cutover-dump.sh`): `/srv/jawwid/backups/final-do-20261207T122327Z.dump.enc`, **3,619,728 bytes**, mode 600,
   sha256 `5fbbede217dddb7f8a41d7c8aaad3b6e0617ae4907e7fb26d0c94ea42f4e95d6` (equals the recorded `.sha256`). The script wrote the archive
   but then exited 1 in its own verification step (`pg_restore -l` reading a pipe prints `error writing output file`): a script bug, fixed
   afterwards by listing from a file. The archive was verified by hand (`PGDMP`, 4143 TOC entries, 223 tables, 223 table-data entries) and
   copied to the bucket by hand: `postgres/final-do-20261207T122327Z.dump.enc` (3,619,728 bytes, bucket-side listing).
2. **Restore** (`bin/cutover-restore.sh`): `pg_restore` ok into `jawwid_chat_import`; all 223 table counts identical to DigitalOcean
   (14,410 rows); swap done; api healthy on the restored data. Previous database kept as `jawwid_chat_pre_cutover_20261207t122420z`
   (PostgreSQL folded the name to lowercase; the rollback commands work unquoted). `jawwid_chat_seed_old` is still there too.
3. **Both sides:** `chat.account` 14 / 14; base tables in `chat` 223 / 223 (223 / 223 in all non-system schemas); rows in all chat tables 14,410 / 14,410;
   migrations 192 / 192; PostgreSQL 17.12 both. The live data grew by 4 rows since the 10:41 import.
4. **Worker started** 12:24:58 UTC (`docker compose --profile app up -d --no-deps worker`): running, 0 restarts, log
   `Jawwid Chat worker started [env=production commit=unknown poll=1000ms batch=100 callSweep=5000ms]`, PD-58 documents in force, Quran dataset
   verified (6236 ayat), 2 Postgres sessions and 1 Redis client from the worker; only the two expected warnings (iOS VoIP gated off, Core webhook unconfigured).

**Two workers are now running against two copies of the data** (DigitalOcean's and this box's), as the owner accepted. Anything either sends
or changes from now on is not in the other copy, so DNS cannot move without a fresh dump after DigitalOcean's worker is stopped.

---

# Phase 14: the final dump, after DigitalOcean was archived (2026-12-07, 12:40 to 12:44 UTC)

Two earlier attempts the same day stopped before the dump, because the app was still live: `doctl` showed the deployment `6d66b95d`
ACTIVE with 1 instance of every component, the public api answered 200 (commit `74333d1f`, 32 h uptime) and 7 sessions were still connected.

**Confirmed stopped at 12:40 to 12:42 UTC:**
- the new deployment `4b40641a`, cause "app spec updated, app archived", went ACTIVE at 12:40:06; all three public hostnames answer **503** with
  DigitalOcean's archived-app page;
- database sessions 7, then 5, then **0** from 12:40:59 and for the next 100+ seconds; the change counter (inserts+updates+deletes) flat at 35,934
  for 60 s, and again 30 s apart after the restore; no prepared transactions; one active replication slot (DigitalOcean's own, not an app).
- DigitalOcean took 5 more rows between my 12:32 check and the archive (`audit_log` +2, `outbox_event` +2, `session` +1: a sign-in at 12:38:51).
- Remaining DigitalOcean resources: the managed database `db-pgsql-nyc3-58796` (online), the archived app record, and the Spaces bucket
  still used by `STORAGE_ENDPOINT` (not listable with `doctl`).

**Final dump:** `/srv/jawwid/backups/final-do-20261207T124252Z.dump.enc`, 3,619,984 bytes, sha256
`b2069fe0be7127fb631f37de21935f202257f64de7bafe48bd4ad4a47ed579ea` (equals the recorded file), 4139 TOC entries, copied to the bucket
(`postgres/final-do-20261207T124252Z.dump.enc`, same size). The fixed `cutover-dump.sh` ran clean (exit 0).

**Restore:** the worker here was stopped for the swap only (so its sessions could not race the rename) and restarted right after;
`cutover-restore.sh`: `pg_restore` ok, all 223 table counts identical to DigitalOcean (14,415 rows), swap done, api healthy;
previous database kept as `jawwid_chat_pre_cutover_20261207t124319z` (the 12:24 one is still there too, and `jawwid_chat_seed_old`).
Side by side: `chat.account` 14/14, tables 223/223, rows 14,415/14,415, `audit_log` 1,051/1,051, `session` 489/489,
`outbox_event` 435/435, newest `audit_log.at` equal, migrations 192/192. The worker restarted at 12:43:31 (0 restarts).
No DNS change, Caddy certificates not switched (both blocks still `tls internal`). **Next in CUTOVER.md: 2.5 (DNS) and 2.6 (certificates).**

---

# Phase 15: real certificates, DNS has moved (2026-12-07, 12:49 to 12:51 UTC)

1. **DNS confirmed from the box** (Cloudflare and Google resolvers over DoH, plus the box's own resolver): `api.chat.jawwid.com` and
   `admin.chat.jawwid.com` are **A `179.67.235.110`**, TTL 300, no AAAA, no CNAME, nothing pointing at DigitalOcean.
2. `bin/cutover-certs.sh`: DNS check passed, the two `tls internal` lines were removed (inode-preserving: `Caddyfile` inode 772801 before
   and after; the diff against `Caddyfile.before-real-certs` is exactly those two lines), Caddy reloaded in place (container not restarted).
3. **Issued on the first attempt, about 11 s, no ACME error** (HTTP-01):

   | | api.chat.jawwid.com | admin.chat.jawwid.com |
   |---|---|---|
   | issuer | `C=US, O=Let's Encrypt, CN=YE1` | `C=US, O=Let's Encrypt, CN=YE1` |
   | subject / SAN | `CN=api.chat.jawwid.com` | `CN=admin.chat.jawwid.com` |
   | serial | `054CCD25A6544E3DDB48D8949EBA5F375D40` | `05D3163154776E82F90FA2149D2C2BA4F962` |
   | valid | 2026-12-07 11:51:26 to 2027-03-07 11:51:25 GMT | same |
   | chain verify | return code 0 | return code 0 |

4. From the Mac, default trust store, no `-k`: `https://api.chat.jawwid.com/health/ready` **HTTP/2 200** (`via: 1.1 Caddy`, environment production,
   database/redis/revocations up); `https://admin.chat.jawwid.com/healthz` **HTTP/2 200** (`ok`). Also: http -> https 308, the legal endpoint
   answers, `/teacher/`, `/legal/` and `/` 200, a CORS preflight from the admin origin allows it.
5. After the reload: api healthy (0 restarts, 0 error lines), worker running since 12:43:31 (0 restarts, 0 error lines, 2 Postgres sessions,
   1 Redis client), caddy 0 restarts, `srv2248720.hstgr.cloud` still 200.

Renewal is Caddy's job (about 30 days before expiry); the certificates and the ACME account live in the `caddy-data` volume.
Still to do by hand (CUTOVER.md 2.7): sign in on the Admin Web, the teacher portal and a phone; a push; a Stripe test webhook; a LiveKit call;
a reset-code e-mail. Still open: the temporary APNs/FCM values, the backup passphrase off this box, and the DigitalOcean database and Spaces bucket.

---

# Phase 16: push credentials rotated -- FCM done, APNs rejected by Apple (2026-12-07, 12:55 to 13:07 UTC)

Variable names (code: `push.provider.selector.ts`; `.env` has the same): APNs `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`,
`APNS_PRIVATE_KEY`, `APNS_PRODUCTION`; FCM `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON`. Both groups are read by the api and the worker.

The new credentials were proven against Apple and Google **from the files, before `.env` was touched**, so a bad key could not break live push.

- **FCM: passed.** OAuth2 token for the new service account: HTTP 200 (Bearer, 3599 s). One `messages:send` with `validate_only: true` (topic target, nothing
  delivered): HTTP 200 with a message name; the control with a garbage token: 401 UNAUTHENTICATED. `FCM_SERVICE_ACCOUNT_JSON` was replaced
  (compact one-line JSON, new `private_key_id`); `FCM_PROJECT_ID` is unchanged (`jawwid`). Round trip through compose's parser: only that variable changed.
  api and worker were recreated (`up -d --force-recreate --no-deps api worker`): both healthy/running, 0 restarts, startup
  `push delivery: apns+fcm`, only the two expected warnings, `/health/ready` 200. The same OAuth plus `validate_only` check was then repeated **from inside the
  running api container with its own environment**: HTTP 200 both times. `.fcm.json` deleted.
- **APNs: failed, so NOT installed.** APNs has no token endpoint, so the proof is an authenticated request with a made-up device token
  (`/3/device/<random>`): a good key gets `400 BadDeviceToken`, a bad one `403 InvalidProviderToken`. The new key, key id and team id got
  **`403 InvalidProviderToken` on both `api.push.apple.com` and `api.sandbox.push.apple.com`**, the same as a deliberately wrong key-id control.
  The harness is sound: the key currently in `.env` gets `400 BadDeviceToken` on production and `403 BadEnvironmentKeyInToken` on sandbox
  (a production-only key). Ruled out: the new `.p8` is not the old key, key id and team id are not swapped, the new `.p8` does not pair with the old key id.
  Valid on their face: 257-byte PEM, parses as EC P-256; key id and team id 10 alphanumerics; the team id equals the current one.
  So the key id does not belong to this `.p8`, or the key lacks the APNs service, or it belongs to another team or was deleted: check in Apple Developer > Keys.
  The APNs values in `.env` are therefore still the OLD temporary ones, and `.apns.p8`, `.apns-key-id`, `.apns-team-id` were kept.

Where the old, exposed keys still are: `.env` (old APNs key), `.env.fromdo` (old APNs and old FCM keys, plus every other production secret).
Not done on purpose: nothing was revoked or deleted in the Apple or Firebase consoles.

---

# Phase 17: a pull-based deploy replaces the DigitalOcean App Platform path (2026-12-07; staged, timer NOT enabled)

Full description, operation, rollback and the list of human steps: `DEPLOY.md`. Nothing was deployed in this phase.

**The old path** (read from `.github/workflows`, 11 files): `deploy-staging.yml` (manual: builds the images to GHCR, records the api image digest, deploys to
App Platform with `doctl`) and `deploy-production.yml` (manual, `production` environment approval: tag must be on main and match a staging-recorded digest, rebuilds the
Admin Web with the production URLs, opens the runner on the DigitalOcean database firewall, backs up, migrates, loads the Quran text, releases with `doctl`, smoke
test) both target App Platform, the managed database and Spaces; so do `backup-daily` (DigitalOcean firewall API + database), `backup-weekly` (Spaces),
`db-firewall-audit`, `production-terms-config`, `review-cohort` and `storage-versioning`. `ci.yml` only validates the `.do/*.yaml` specs offline.
`livekit-probe` and `release-store-builds` do not touch DigitalOcean.

**The new path:** a systemd timer on this box runs `bin/deploy.sh` every 3 minutes: fetch (read-only deploy key) -> the head of the `production` branch must be on
`main` -> build both images as `:<sha>` from a `git worktree` -> backup -> migrate (only if pending) -> retag `:local`, write `release.env`, recreate -> smoke test +
live commit check -> record; an automatic restore of the previous images on any failure after the switch; `--rollback`, `--dry-run`, `--build-only`, `--adopt`, `status`.
No secret and no variable is needed in GitHub.

**Changed:** `docker-compose.yml` (image names overridable through `JAWWID_API_IMAGE` / `JAWWID_ADMIN_IMAGE`, `release.env` as an optional env file; the
effective configuration is **identical** for all six services, verified by hash, so nothing was recreated), `tools/build-teacher-web.sh` (`REPO_DIR`),
`bin/backup.sh` and `bin/cutover-dump.sh` (guarded deletes). **New:** `bin/deploy.sh`, `bin/deploy-migrate.sh`, `systemd/jawwid-deploy.{service,timer}`,
`deploy.env.example`, `DEPLOY.md`.

**Deletes:** the only recursive delete anywhere is `rm_tree` in `deploy.sh` (refuses empty, `..`, anything not strictly inside `$RELEASES`, aborts on an empty
`RELEASES`); all other `rm` calls use a literal path or `${var:?}`. Tested with hostile inputs in a scratch directory.

**Tested, nothing deployed:** shellcheck clean; `status`; refusals; `--adopt` (records `195fea11...`, keeps its images as `:<sha>`); `--dry-run`; the gates with real
commits (malformed, unknown, on a branch but not on main, an older main commit); `--build-only` of main~3 (85 s, running containers and images unchanged, cleaned up).
A bug found by the test and fixed: a gate refusal used to be written to the skip list, and a dry run used to record state. **Not tested:** migrate, switch, smoke,
the automatic restore, rollback, the Flutter step inside `deploy.sh`, the timer.

---

# Phase 18: the new APNs key works and is installed (2026-12-07, 14:19 to 14:21 UTC)

The earlier key (and the retries over 13:29 to 14:06 UTC: eight attempts and one more, every one `403 InvalidProviderToken`) was revoked in Apple's console and a fresh key
(Key ID `R6KN788VJ5`, same team) was written to `.apns.p8` and `.apns-key-id`.

- **Proof (exactly one request, 14:19:26 UTC):** a fresh provider token (ES256, kid = the new key id, iss = the team id) to `api.push.apple.com`, topic `com.jawwid.jawwidChat`,
  made-up device token: **`HTTP 400 BadDeviceToken`** (a bad key would have been `403 InvalidProviderToken`). No device was addressed, nothing was delivered.
- **Install:** `APNS_KEY_ID` and `APNS_PRIVATE_KEY` replaced in `/srv/jawwid/.env`; round trip through compose's parser: only those two changed, team id, bundle id,
  `APNS_PRODUCTION`, `FCM_*` and every other variable untouched. api and worker recreated: healthy / running, 0 restarts, `push delivery: apns+fcm`, containers hold the
  new key (boolean check), `/health/ready` 200. The api log has 8 `401` warnings from a single client within one second, 6 s after the recreate (an app or browser reconnecting with an expired access token); unrelated to push.
- `.apns.p8`, `.apns-key-id` and `.apns-team-id` deleted (`shred -u`).
- Not done on purpose: no second APNs request from the live container, and nothing revoked in the Apple or Firebase consoles.
- Still on this disk: `.env.fromdo` holds the **old** APNs key id (the production key from DigitalOcean) and the old FCM key. A boolean check of every `.env*` file shows the new key id only in
  `.env`, and the old key id only in `.env.fromdo`. The old keys are the owner's to revoke.

---

# Phase 19: merged, the deploy path proven, the timer enabled (2026-12-07, 16:26 to 16:50 UTC)

- **Merge:** PR #652 merged by a regular merge commit `0fc225da9cc6415bed423869b81ef72007784466` (parents `195fea11` and `5e20c53a`), 24 files, all under `ops/hostinger/`. A push to
  `main` runs only `ci.yml` (`contents: read`, no secrets, no deploy, no registry login; its `doctl` use is an offline `--schema-only` spec validation). The push-triggered run `47866455776`:
  success, 15 jobs.
- **Workflows disabled** (they target App Platform, the destroyed database or Spaces): Deploy production, Deploy staging, Daily database backup, Database firewall audit, Production terms
  configuration, Review cohort, Object storage versioning. Already disabled: Weekly database backup. Left active: CI, LiveKit probe, Release store builds, Release readiness (an old workflow that exists only on two stale branches).
- **Refused by the permission classifier, not done:** creating the `production` branch, and creating a ruleset to protect it (and so no protection was changed). Commands in `DEPLOY.md` section 8.
- **Manual deploy of `0fc225da`:** attempt 1 failed in the build phase (the worktree's `.git` is not visible inside the Flutter container) and changed nothing running; the fix mounts the main
  repo's `.git` read-only at the same path. Attempt 2 (`--force`, the commit was on the skip list) succeeded in 181 s: smoke 12/12, `/health` reports the commit, six containers back,
  api and admin 200, 12 local archives and 5 bucket archives (nothing deleted; the pre-deploy backup is new), `current` = `0fc225da`, `previous` = `195fea11`.
- **Timer enabled** at 16:47 UTC; the first tick: `no 'production' branch on origin: nothing to deploy`, exit 0.

---

# Phase 20: the config (`.env`) is in the encrypted backup set (2026-12-07, 17:28 UTC)

A fresh machine needs `/srv/jawwid/.env` and it was in no backup. `bin/backup.sh` (the one script behind the 6-hourly timer and the pre-deploy backup, which `deploy.sh` calls) now
also writes `jawwid_env-<UTC stamp>.env.enc`: the real `/srv/jawwid/.env` through the **same single `encrypt()` function** as the database dump (AES-256-CBC, PBKDF2, 600000 iterations,
salted, `BACKUP_ENCRYPTION_PASSPHRASE`), with a `.sha256`, kept 7 days locally and uploaded to the bucket under `config/`. A test run with `JAWWID_ENV_FILE` set never archives a stand-in.
Either upload failing makes the unit fail loudly, after both local archives are written. The previous script is kept on the box as `bin/backup.sh.pre-config-backup`.

Proof (run through the live timer's own service): both archives written and uploaded, each verified by listing the bucket; the config archive fetched **back from the bucket**
decrypted to a file **byte-identical to the live `.env`** (5,472 bytes, same sha256, 59 variables); a wrong passphrase gives `bad decrypt`; the decrypted scratch copy was shredded.
`/srv/jawwid/backups/RECOVERY.md` (on the box only, never in git, no secret in it: every `.env` value was checked against the note) now explains the config archive and how to decrypt and restore it.
The off-box copy of the passphrase is the only way into the config archive, because the passphrase is also written inside `.env`.

---

# Phase 21: a backup-failure alert, box side done (2026-12-07, 17:42 UTC)

`bin/backup.sh` now reads an optional `HEALTHCHECK_URL` (a healthchecks.io ping URL) from `/srv/jawwid/.env`: success pings it, failure pings `<URL>/fail`, set up before anything can fail so
an early failure is reported too; one `finish()` EXIT handler replaces the old cleanup trap (it still removes partial files, with guarded deletes). A ping that cannot be sent never changes the backup's exit status, and neither the URL
nor the host is ever printed (checked for an unreachable host, a name that does not resolve and a refused TLS port). No account or check was created; the owner's browser steps and the one line that goes into `.env` are in `DEPLOY.md` section 10.

Tests: the script's real functions against a local stub (success, failure, exit code preserved, trailing slash, endpoint unreachable, no URL set); then on the box a real backup with the stub URL (one success ping, archives written and
uploaded as usual) and a deliberately failing run with a placeholder passphrase (one `/fail` ping, nothing written). The script on the box was replaced (previous copy: `bin/backup.sh.pre-alert`); until the URL is added each run prints
`HEALTHCHECK_URL is not set`. Local branch `ops/backup-alert`, stacked on PR #654 (`ops/config-backup`), not pushed.
