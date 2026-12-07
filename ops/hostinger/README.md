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
4. TLS proxy and DNS when you decide to move traffic.
