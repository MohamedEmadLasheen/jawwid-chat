# Deploying to this box (replaces the DigitalOcean App Platform path)

Written 2026-12-07. Lives at `/srv/jawwid/DEPLOY.md` (copy in the repo: `ops/hostinger/DEPLOY.md`).
Scripts: `bin/deploy.sh`, `bin/deploy-migrate.sh`, `tools/build-teacher-web.sh`, units `systemd/jawwid-deploy.{service,timer}`,
optional settings `deploy.env`. All of it is staged on the box and **the timer is NOT enabled**: nothing deploys until you enable it.

## 1. The idea

The box **pulls**. A systemd timer runs `bin/deploy.sh` every 3 minutes. It reads the head of the **`production` branch** on GitHub (read-only, with the
deploy key that is already on the box) and, if it is a new commit that is on `main`, it builds that commit here and switches to it. GitHub never
connects to the box, so the box needs no inbound access beyond 22/80/443, and GitHub needs **no secret and no variable** for this.

**To deploy:** move `production` to a commit on `main` (section 4). **To roll back:** `bin/deploy.sh --rollback` (section 5).

## 2. What a deploy does, in order

| # | Phase | What | If it fails |
|---|---|---|---|
| 1 | fetch + gates | `git fetch` main and `production`; the target must be a full sha, known, and **an ancestor of `origin/main`** (main requires a reviewed pull request, code-owner review and 7 passing checks, with no bypass); it must not be the current commit nor on the skip list | nothing happens, nothing is recorded |
| 2 | preflight | docker up, Postgres and Redis healthy, at least 8 GB free | nothing was touched |
| 3 | build | a `git worktree` of the commit in `/srv/jawwid/releases/<sha>`; the teacher portal (Flutter web, ~2 min); `docker compose build api admin-web` as `jawwid-api:<sha>` and `jawwid-admin-web:<sha>` (the production URLs are compiled in, as before) | the running stack is untouched; the commit goes on the skip list |
| 4 | backup | `bin/backup.sh`: the encrypted database dump **and the encrypted `/srv/jawwid/.env`** (same script, same encryption function), each local and in the bucket (`postgres/`, `config/`); an upload failure aborts | untouched; skip list |
| 5 | migrate | `bin/deploy-migrate.sh`: only if migrations are pending, the app role is made SUPERUSER for the run and always reverted; `apply.sh`, then the pinned Quran loader | the running api is still the old one (migrations are forward-only, the old code keeps working: CUTOVER.md); skip list |
| 6 | switch | retag `:local` to the new images, write `release.env` (`GIT_COMMIT`, `BUILD_VERSION`, `BUILD_TIME`), recreate `api` and `admin-web` (and `worker` **only if it is running**: a stopped worker stays stopped), wait healthy | the previous images and `release.env` are put back automatically |
| 7 | smoke | `scripts/infra/smoke.sh` of that commit against the public URLs (health, headers, CORS, Admin Web and teacher portal) **and** `/health` must report the target commit | previous images put back automatically; skip list |
| 8 | record | `deploy/current`, `deploy/previous`, `deploy/history.log`; old releases, images, build cache (older than 7 days) and logs pruned | |

A failure after step 6 restores the previous release by itself and exits non-zero (the unit shows as failed). A commit that failed is never retried by the timer
(no build loop): move `production` to another commit, or `deploy.sh --force`.

Downtime: the api and admin web are recreated in step 6, a few seconds. The build in step 3 competes for CPU with the live stack for about 1.5 minutes
(about 4 minutes with the portal build); that is the price of having no registry and no secret.

## 3. Why this design

- **Pull, not push.** A push deploy needs a GitHub-to-box credential (an SSH key or a token in GitHub) and an open door. The box already has a read-only deploy key.
- **`production` branch, not `main`.** Every deploy applies migrations to the live database; the old workflow was deliberately manual ("someone decides, recorded against a
  specific commit"). Moving the `production` branch is that decision, visible in GitHub. Want every merge to deploy? Put `DEPLOY_REF=main` in `/srv/jawwid/deploy.env`.
- **Build on the box.** No registry, no pull credential, no dependence on the staging workflow (which has never run: its environment has no credentials). Cost: the CPU
  spike above and no prebuilt, reusable image.
- **Reuse, not rewrite:** the same Dockerfiles, `scripts/db/apply.sh`, `load-quran.sh`, `scripts/infra/smoke.sh`, and the box's existing `backup.sh`.
- **Smallest state:** four files in `/srv/jawwid/deploy/` (`current`, `previous`, `skip`, `history.log`), plus `release.env` and one worktree per kept release.

## 4. Everyday use (on the box, as root)

```
/srv/jawwid/bin/deploy.sh status                 # branch head, main, current/previous, skip list, what the live api reports, timer, last failure
/srv/jawwid/bin/deploy.sh --dry-run              # decide and print only; changes nothing, not even the skip list
/srv/jawwid/bin/deploy.sh                        # what the timer runs
/srv/jawwid/bin/deploy.sh --sha <40-hex>         # deploy exactly that commit (must be on main)
/srv/jawwid/bin/deploy.sh --build-only --sha <40-hex> [--reuse-portal]   # build the images only; nothing running is touched
journalctl -u jawwid-deploy.service -n 50 --no-pager; ls /srv/jawwid/deploy/logs     # what happened
```

**Deploy a commit (from anywhere with push rights):**
```
git fetch origin main && git push origin <full-sha-on-main>:refs/heads/production
```
The box sees it within about 3 minutes, builds (about 4 to 6 minutes in all), and the history line appears in `deploy.sh status`.

## 5. Rollback

- **Fast (previous release, no rebuild):** `/srv/jawwid/bin/deploy.sh --rollback`. It retags the kept `:<previous-sha>` images, restores that release's build identity,
  recreates the services, runs the smoke test, makes it `current`, and puts the bad commit on the skip list so the timer does not redeploy it. If the images are gone it
  rebuilds from the commit (`--reuse-portal`). **Then also move `production` back** to the commit that now runs, or the branch still names the bad one
  (harmless: it stays on the skip list, but `status` and the failing unit will keep saying so): `git push --force origin <good-sha>:refs/heads/production`.
- **To any older commit on main:** `deploy.sh --sha <sha>`, or move `production` to it.
- **Database:** nothing is undone. Migrations are forward-only and the previous code keeps working against them; for the rare destructive migration use the pre-deploy
  backup (the dump written in step 4, in `/srv/jawwid/backups` and the bucket) and `bin/cutover-restore.sh`.
- **If the new release is not healthy and the automatic restore fails too:** `docker compose --profile app ps`, `docker logs jawwid-api`, then
  `deploy.sh --rollback`, and as a last resort `docker tag jawwid-api:<sha> jawwid-api:local` (and `jawwid-admin-web`) followed by `docker compose --profile app up -d --no-deps api admin-web`.

## 6. Safeguards in the scripts

- Only commits on `main` deploy; the box fetches with a **read-only** deploy key; no secret is added to the box.
- One deploy at a time (`flock`); a deploy never starts on a broken stack or a full disk.
- **Deletes are guarded.** The only recursive delete is `rm_tree`, which refuses an empty argument, `..`, and any path that is not strictly inside `$RELEASES`
  (tested: empty, `/`, the dir itself, a same-prefix sibling, `..` escapes, `$HOME`, an unset or empty `RELEASES` all refused or aborted; the one valid call worked).
  Release directories are only candidates if their name is a 40-hex sha. Every other `rm` uses `${var:?}` or a literal path.
- A dry run, a build-only run and a refusal at the gates record nothing (no skip list entry, no failure marker).
- `NOTIFY_CMD` (optional, in `deploy.env`) is called on success, failure and rollback; untested.

## 7. State of this box today (2026-12-07, 16:50 UTC)

- **The timer is enabled** (`jawwid-deploy.timer`, every 3 minutes). Its first tick found no `production` branch and did nothing.
- **A real deploy was run by hand and proved the path:** `deploy.sh --sha 0fc225da...` (main after PR #652): preflight, backup (local + bucket), migrate (none pending),
  Flutter portal build, both images, switch, smoke test 12/12, live `/health` reporting the commit; 181 s. All six containers came back (api, admin-web, Postgres,
  Redis healthy; worker and Caddy running with 0 restarts; Caddy untouched), api and admin 200. State: `current` = that commit, `previous` = `195fea11`, rollback images kept.
- **The first attempt failed in the build phase, before the switch, and left the running stack untouched** (container ids, images, backups identical): the Flutter container
  could not resolve the worktree's `.git` file. Fixed in `tools/build-teacher-web.sh` (the main repo's `.git` is mounted read-only at the same path); that fix is on the box and in
  a local commit that still has to reach `main` by pull request (section 8). The retry needed `--force` only because the failed attempt had put the commit on the skip list.
- **Tested earlier, no deploy:** `status`, refusals, `--dry-run`, `--build-only`, `--adopt`, the `rm_tree` guard.
- **Still never run:** a deploy with pending migrations, the automatic restore after a failed switch or smoke test, `--rollback`, and a deploy started by the timer itself.
  The first deploy that is not a no-op will be the timer's first real one.

## 8. What a human still has to do

**Done:** PR #652 merged (`0fc225da`, CI green); the seven workflows that targeted DigitalOcean disabled (Deploy production, Deploy staging, Daily database backup, Database firewall
audit, Production terms configuration, Review cohort, Object storage versioning; Weekly database backup was already disabled; CI, LiveKit probe, Release store builds and the old Release
readiness are left alone); the timer is enabled.

**Still open (these were refused by the permission classifier, so they need you):**
1. Create the `production` branch at the commit that runs now (a no-op for the box):
   `git push origin 0fc225da9cc6415bed423869b81ef72007784466:refs/heads/production`
2. Protect it (Settings, Rules, Rulesets: a branch ruleset on `production`): block deletion, block force pushes, restrict updates to repository admins (bypass: the Repository admin role).
   Until then **whoever can push to the repository can move it**, and the box deploys whatever it points at if that commit is on `main`. With the timer enabled, creating the branch at any other
   `main` commit starts a deploy within 3 minutes.
3. Get the portal-build fix into `main`: `ops/hostinger/tools/build-teacher-web.sh` and the `DEPLOY.md` / `README.md` updates (local branch `ops/fix-portal-build-worktree`); the box already has the fix.
4. Later, if you want: delete the secrets and variables that only the old path used (`DIGITALOCEAN_*`, `GHCR_PULL_CREDENTIALS`, the production `DATABASE_URL`, `BACKUP_*`, `DATABASE_CLUSTER_ID`, ...).

**GitHub repository secrets or variables the new design needs: none.**

## 9. Limits

- One server, no failover: a bad deploy that also breaks the automatic restore means an outage until you act.
- Building on the production host spikes CPU and memory for a minute or two.
- The tooling lives in `/srv/jawwid` (copied from `ops/hostinger`), not in the release it deploys, so it is not versioned by a deploy.
- Review accounts (`review-cohort`), the one-off terms SQL and Spaces versioning were workflows that ran against the DigitalOcean database/bucket; they have no replacement here yet.

## 10. Backup failure alert (healthchecks.io, free plan)

`bin/backup.sh` (the 6-hourly timer and the pre-deploy backup) reads an optional `HEALTHCHECK_URL` from `/srv/jawwid/.env`. A run that ends well pings that URL; a run that fails for
any reason (including an early one such as a bad passphrase or an upload error) pings `<URL>/fail`. healthchecks.io e-mails you when a ping reports a failure **and** when an expected ping
never arrives (the box is down, the timer stopped): the second case is the one a script cannot report by itself. A ping that cannot be sent never fails the backup, and the URL is never printed.
Without a URL the run prints `HEALTHCHECK_URL is not set` and nothing alerts.

**What the owner does (nothing here needs a card):**
1. Open https://healthchecks.io, click **Sign Up**, enter your e-mail address and confirm the sign-in link they send. Use the free **Hobby** plan.
2. In the project (the default one is fine) click **Add Check**. Name: `Jawwid backup (6-hourly)`.
3. Schedule: **Simple**, Period **6 hours**, Grace Time **1 hour**. (The timer runs at 00, 06, 12 and 18 UTC, plus a random delay of up to 2 minutes; the backup takes seconds.)
4. Make sure the **Email** integration for your address is switched on for this check (the check's page, section Integrations; the e-mail integration exists by default).
5. On the check's page copy the **Ping URL**: `https://hc-ping.com/<uuid>`.
6. On the box, as root, add the URL to the one config file (no restart, no reload: `backup.sh` reads `.env` on every run). Typing it with `read` keeps it out of the shell history:
   ```
   read -r U; printf "\nHEALTHCHECK_URL='%s'\n" "$U" >> /srv/jawwid/.env; unset U
   ```
   Keep `/srv/jawwid/.env` at mode 600. Treat the URL as a mild secret: anyone who has it can send a fake "success". It is picked up by the next encrypted config archive automatically.
7. Prove it: `systemctl start jawwid-backup.service` and watch the check turn green (**Up**) within seconds. To see an alert e-mail: `. /srv/jawwid/.env; curl -fsS -m 10 "$HEALTHCHECK_URL/fail"` (the check goes **Down** and you are e-mailed), then
   `systemctl start jawwid-backup.service` again to recover it (a second e-mail says it is up).

**What alerts and when:** a failed backup, immediately (the `/fail` ping); no backup at all, about 7 hours after the last good one (period 6 h + grace 1 h). Tested on 2026-12-07 on the box with a local stand-in
for the service: a normal backup sent one success ping, a failing one sent one `/fail` ping and wrote nothing; with the endpoint unreachable the backup still exits with its own status. The real service has not been exercised
(the check does not exist yet).

## Logs (PD-63)

The api and worker log to **journald** on the host (`logging.driver: journald` in `docker-compose.yml`), not to a file inside the container. A deploy recreates the container; with the old `json-file` driver that deleted the history, so an investigation could only look back to the last deploy. Now it can look back 30 days.

One-time, on the box, as root (idempotent; changes only journald's own drop-in and creates `/var/log/journal`):

```
bash ops/hostinger/bin/enable-persistent-logs.sh --check     # what is in place
bash ops/hostinger/bin/enable-persistent-logs.sh             # make journald persistent: 2G cap, 30 days
```

Read them, across deploys:

```
journalctl CONTAINER_NAME=jawwid-worker --since "2 days ago" --no-pager | grep -E 'fcm:|apns:'
journalctl CONTAINER_NAME=jawwid-api    --since "1 hour ago"  --no-pager | grep -E '"level":"(error|fatal)"'
docker logs jawwid-worker                                    # still works: the journald driver supports it
```

The first deploy after this change recreates the api and worker (the logging driver changed); logs before that are in the old containers only. Push attempts per device and the phones' ring reports are also in the database (`chat.push_attempt`, `chat.call_ring_report`), which is the better first place to look.

