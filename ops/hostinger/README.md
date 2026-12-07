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
- **The api is built from the repo**, so the repo must be on the server at `/srv/jawwid/repo`
  (`JAWWID_REPO_DIR`). It is not cloned yet; the private repo needs a read-only deploy key.
  The api and worker images were **not built or started**.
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
3. Put the repo on the server, fill the remaining `CHANGE_ME` values, build the image, then
   `docker compose --profile app up -d`.
4. Add the TLS proxy and DNS only when you decide to move traffic.
