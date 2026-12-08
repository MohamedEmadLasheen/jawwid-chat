#!/usr/bin/env bash
# Pull-based deploy: this box ends up running the commit that the production branch points at. See DEPLOY.md.
#
#   deploy.sh                 timer mode: if origin/$DEPLOY_REF is a new, allowed commit, deploy it; otherwise do nothing
#   deploy.sh status          what runs, what the branch says, the skip list, the last history lines
#   deploy.sh --dry-run       decide and print; change nothing
#   deploy.sh --sha <sha>     deploy that exact commit (it must be on main), whatever the branch says
#   deploy.sh --rollback      go back to the previous release (images are kept; no migration is undone)
#   deploy.sh --adopt <sha>   one-time: record the commit that is running now, so it can be rolled back to
#   deploy.sh --build-only [--sha <sha>]   build the images for a commit and stop: nothing running is touched
#   options: --reuse-portal (copy the teacher portal from the running admin-web instead of rebuilding it with Flutter),
#            --force (deploy even if the commit is on the skip list or equals the current one)
#
# Order of a deploy:  fetch -> gates -> build both images as :<sha> -> backup (local + bucket) -> migrate -> retag :local and recreate
#                     -> smoke test + the live commit must equal the target.  A failure BEFORE the retag leaves the running stack untouched;
#                     a failure after it puts the previous images back.  The failed commit goes on the skip list (no retry loop).
# Nothing here needs a secret beyond what is already on the box: the read-only deploy key and .env.
#
# Deleting: every recursive delete goes through rm_tree, which refuses an empty variable, "..", and any path that is not strictly
# inside $RELEASES. Every other rm uses ${var:?} so an empty variable is an error, never a path.
set -Eeuo pipefail

ROOT=/srv/jawwid; REPO="$ROOT/app"; STATE="$ROOT/deploy"; RELEASES="$ROOT/releases"
cd "$ROOT"
[ -f "$ROOT/deploy.env" ] && . "$ROOT/deploy.env"
DEPLOY_REF="${DEPLOY_REF:-production}"          # the branch whose head is "production"
KEEP_RELEASES="${KEEP_RELEASES:-3}"
SMOKE_API_URL="${SMOKE_API_URL:-https://api.chat.jawwid.com}"
SMOKE_WEB_URL="${SMOKE_WEB_URL:-https://admin.chat.jawwid.com}"
MIN_FREE_GB="${MIN_FREE_GB:-8}"
API_IMG=jawwid-api; WEB_IMG=jawwid-admin-web
COMPOSE=(docker compose --profile app)
export GIT_SSH_COMMAND="ssh -i /root/.ssh/jawwid_deploy -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new"
mkdir -p "${STATE:?}/logs" "${RELEASES:?}"

cmd=timer; sha=""; dry=0; reuse_portal=0; build_only=0; force=0
while [ $# -gt 0 ]; do
  case "$1" in
    status) cmd=status ;;
    --dry-run) dry=1 ;;
    --sha) sha="${2:?--sha needs a commit}"; shift ;;
    --rollback) cmd=rollback ;;
    --adopt) cmd=adopt; sha="${2:?--adopt needs a commit}"; shift ;;
    --build-only) build_only=1 ;;
    --reuse-portal) reuse_portal=1 ;;
    --force) force=1 ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1 (see --help)" >&2; exit 64 ;;
  esac; shift
done

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }
history() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" >> "${STATE:?}/history.log"; }
notify() { [ -z "${NOTIFY_CMD:-}" ] || bash -c "$NOTIFY_CMD" notify "$1" >/dev/null 2>&1 || true; }
rd() { if [ -s "${STATE:?}/$1" ]; then tr -d '[:space:]' < "$STATE/$1"; fi; }
on_skip() { [ -f "${STATE:?}/skip" ] && grep -qx "$1" "$STATE/skip"; }

rm_tree() {   # the ONLY recursive delete: the path must be strictly inside $RELEASES
  local p="${1:?rm_tree: no path}" base="${RELEASES:?rm_tree: RELEASES is empty}"
  case "$p" in
    *..*) echo "rm_tree: refusing '$p' (contains ..)" >&2; return 1 ;;
    "$base"/?*) ;;
    *) echo "rm_tree: refusing '$p': not strictly inside $base" >&2; return 1 ;;
  esac
  rm -rf -- "${p:?}"
}
is_sha() { [[ "${1:-}" =~ ^[0-9a-f]{40}$ ]]; }

fetch() {
  if [ "$(git -C "$REPO" rev-parse --is-shallow-repository)" = true ]; then git -C "$REPO" fetch --quiet --unshallow origin main; fi
  git -C "$REPO" fetch --quiet --prune origin "+refs/heads/main:refs/remotes/origin/main"
  have_ref=1
  if [ "$DEPLOY_REF" != main ]; then
    local rc=0; git -C "$REPO" ls-remote --exit-code --heads origin "$DEPLOY_REF" >/dev/null 2>&1 || rc=$?
    if [ "$rc" = 2 ]; then have_ref=0
    elif [ "$rc" != 0 ]; then log "cannot reach GitHub (ls-remote exit $rc)"; exit 1
    else git -C "$REPO" fetch --quiet origin "+refs/heads/$DEPLOY_REF:refs/remotes/origin/$DEPLOY_REF"; fi
  fi
}
gate() {   # a full sha, known here, and on main (main requires a reviewed pull request and passing checks)
  is_sha "$1" || { log "'$1' is not a full 40-character commit sha"; return 1; }
  git -C "$REPO" cat-file -e "$1^{commit}" 2>/dev/null || { log "commit $1 is unknown to this checkout"; return 1; }
  git -C "$REPO" merge-base --is-ancestor "$1" refs/remotes/origin/main || { log "commit $1 is not on main: production deploys reviewed commits only"; return 1; }
}
healthy() { [ "$(docker inspect -f '{{.State.Health.Status}}' "jawwid-$1" 2>/dev/null)" = healthy ]; }
wait_healthy() { local _; for _ in $(seq 1 60); do if healthy api && healthy admin-web; then return 0; fi; sleep 3; done; return 1; }
box_ok() {
  docker info >/dev/null 2>&1 || { log "docker is not running"; return 1; }
  if ! { healthy postgres && healthy redis; }; then log "postgres or redis is not healthy: not deploying into a broken stack"; return 1; fi
  local free; free=$(df -BG --output=avail "$ROOT" | tail -1 | tr -dc 0-9)
  [ "$free" -ge "$MIN_FREE_GB" ] || { log "only ${free} GB free (need $MIN_FREE_GB)"; return 1; }
}
write_release_env() {
  printf 'GIT_COMMIT=%s\nBUILD_VERSION=%s\nBUILD_TIME=%s\n' "$1" "${1:0:12}" "$(date -u +%FT%TZ)" > "${ROOT:?}/release.env.tmp"
  mv "${ROOT:?}/release.env.tmp" "${ROOT:?}/release.env"
}
running_services() {   # api is always included; the worker and admin-web only if they are running now (a stopped worker stays stopped)
  local s out="api "
  for s in worker admin-web; do if [ "$(docker inspect -f '{{.State.Running}}' "jawwid-$s" 2>/dev/null)" = true ]; then out+="$s "; fi; done
  printf '%s' "$out"
}

build() {   # images for a commit as :<sha>; the running stack and the :local tags are not touched
  local s=$1 rel="$RELEASES/$1"
  is_sha "$s" || return 1
  if [ ! -d "$rel" ]; then git -C "$REPO" worktree prune; git -C "$REPO" worktree add --quiet --detach "$rel" "$s"; fi
  [ "$(git -C "$rel" rev-parse HEAD)" = "$s" ] || { log "release dir $rel is not at $s"; return 1; }
  local portal="$rel/apps/admin-web/teacher-web"
  if [ "$reuse_portal" = 1 ]; then
    log "teacher portal: copied from the running admin-web (--reuse-portal)"
    rm_tree "$portal"; mkdir -p "$portal"
    docker cp jawwid-admin-web:/usr/share/nginx/html/teacher/. "$portal/"
  else
    log "teacher portal: Flutter web build (about 2 minutes)"
    REPO_DIR="$rel" "$ROOT/tools/build-teacher-web.sh" "${SMOKE_API_URL}/api/v1" >/dev/null
  fi
  log "building $API_IMG:$s and $WEB_IMG:$s"
  JAWWID_REPO_DIR="$rel" JAWWID_API_IMAGE="$API_IMG:$s" JAWWID_ADMIN_IMAGE="$WEB_IMG:$s" ADMIN_WEB_GIT_COMMIT="$s" "${COMPOSE[@]}" build api admin-web >/dev/null
  docker image inspect "$API_IMG:$s" "$WEB_IMG:$s" >/dev/null
}
switch_to() {   # point :local at <sha>, write the build identity, recreate what is running; remember what ran before
  local s=$1 svcs
  docker tag "$API_IMG:local" "$API_IMG:rollback" 2>/dev/null || true
  docker tag "$WEB_IMG:local" "$WEB_IMG:rollback" 2>/dev/null || true
  if [ -f "$ROOT/release.env" ]; then cp -p "$ROOT/release.env" "$ROOT/release.env.prev"; else rm -f -- "${ROOT:?}/release.env.prev"; fi
  docker tag "$API_IMG:$s" "$API_IMG:local"; docker tag "$WEB_IMG:$s" "$WEB_IMG:local"
  write_release_env "$s"
  svcs="$(running_services)"; log "recreating: $svcs"
  "${COMPOSE[@]}" up -d --no-deps $svcs >/dev/null
  wait_healthy
}
restore_previous() {
  log "putting the previous images back"
  docker tag "$API_IMG:rollback" "$API_IMG:local"; docker tag "$WEB_IMG:rollback" "$WEB_IMG:local"
  if [ -f "$ROOT/release.env.prev" ]; then mv "$ROOT/release.env.prev" "$ROOT/release.env"; else rm -f -- "${ROOT:?}/release.env"; fi
  "${COMPOSE[@]}" up -d --no-deps $(running_services) >/dev/null
  if wait_healthy; then log "previous release is healthy again"; else log "PREVIOUS RELEASE IS NOT HEALTHY EITHER: look at docker compose ps and the logs"; fi
}
smoke() {
  local s=$1 rel="$RELEASES/$1" live
  ( cd "$rel" && bash scripts/infra/smoke.sh "$SMOKE_API_URL" --web "$SMOKE_WEB_URL" ) || { log "smoke test failed"; return 1; }
  live="$(curl -sS -m 15 "$SMOKE_API_URL/health" | python3 -c 'import sys,json;print(json.load(sys.stdin)["build"]["commit"])')"
  [ "$live" = "$s" ] || { log "the live api reports commit '${live}', expected $s"; return 1; }
  log "the live api reports commit $s"
}
cleanup() {
  local keep d s
  keep="$(printf '%s\n%s\n' "$(rd current)" "$(rd previous)"; find "$RELEASES" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %f\n' | sort -rn | head -n "$KEEP_RELEASES" | cut -d' ' -f2)"
  for d in "$RELEASES"/*/; do
    [ -d "$d" ] || continue
    s="$(basename "$d")"
    is_sha "$s" || continue                       # only directories named like a commit are ever candidates
    if grep -qx "$s" <<<"$keep"; then continue; fi
    git -C "$REPO" worktree remove --force "$RELEASES/$s" 2>/dev/null || rm_tree "$RELEASES/$s"
    docker rmi "$API_IMG:$s" "$WEB_IMG:$s" >/dev/null 2>&1 || true
  done
  git -C "$REPO" worktree prune; docker image prune -f >/dev/null 2>&1 || true
  docker builder prune -f --filter until=168h >/dev/null 2>&1 || true
  find "${STATE:?}/logs" -type f -mtime +30 -delete 2>/dev/null || true
}
status() {
  fetch 2>/dev/null || true
  echo "deploy ref        : origin/$DEPLOY_REF ($(if [ "${have_ref:-0}" = 1 ]; then git -C "$REPO" rev-parse "refs/remotes/origin/$DEPLOY_REF" 2>/dev/null; else echo 'branch does not exist yet'; fi))"
  echo "main              : $(git -C "$REPO" rev-parse refs/remotes/origin/main)"
  echo "current / previous: $(rd current | cut -c1-12) / $(rd previous | cut -c1-12)"
  echo "skip list         : $(if [ -f "$STATE/skip" ]; then cut -c1-12 "$STATE/skip" | tr '\n' ' '; fi)"
  echo "live api reports  : $(curl -sS -m 10 "$SMOKE_API_URL/health" 2>/dev/null | python3 -c 'import sys,json;b=json.load(sys.stdin)["build"];print(b["commit"][:12],b["version"])' 2>/dev/null || echo unreachable)"
  echo "timer             : $(systemctl is-active jawwid-deploy.timer 2>/dev/null || true) (enabled: $(systemctl is-enabled jawwid-deploy.timer 2>/dev/null || true))"
  if [ -f "$STATE/last-failure" ]; then echo "last failure      : $(cat "$STATE/last-failure")"; fi
  echo "history (last 8):"; tail -n 8 "$STATE/history.log" 2>/dev/null | sed 's/^/  /' || true
}

# ------------------------------------------------------------------ commands
if [ "$cmd" = status ]; then status; exit 0; fi

exec 9> "${STATE:?}/.lock"
flock -n 9 || { log "another deploy is running; nothing to do"; exit 0; }
PHASE=init; target=""   # init = arguments and gates: a failure here records nothing
on_err() {
  local rc=$? line=$1; trap - ERR
  log "FAILED in phase '$PHASE' (exit $rc, line $line)"
  # A dry run, a build-only run, and a refusal before anything started (bad arguments, a commit that fails the gates) change no state:
  # nothing is skip-listed, no failure is recorded. Only a commit that passed the gates and then failed in a real phase is.
  if [ "$dry" = 1 ] || [ "$build_only" = 1 ] || [ "$PHASE" = init ]; then exit "$rc"; fi
  case "$PHASE" in switch|smoke) restore_previous ;; esac
  if [ -n "$target" ] && [ "$cmd" != rollback ]; then printf '%s\n' "$target" >> "${STATE:?}/skip"; fi
  printf '%s phase=%s sha=%s\n' "$(date -u +%FT%TZ)" "$PHASE" "${target:-?}" > "${STATE:?}/last-failure"
  history "FAILED ${cmd} ${target:-?} phase=$PHASE"
  notify "jawwid deploy FAILED in phase $PHASE for ${target:-?} on $(hostname)"
  exit "$rc"
}
trap 'on_err $LINENO' ERR

case "$cmd" in
adopt)
  fetch; gate "$sha"
  docker image inspect "$API_IMG:local" "$WEB_IMG:local" >/dev/null
  docker tag "$API_IMG:local" "$API_IMG:$sha"; docker tag "$WEB_IMG:local" "$WEB_IMG:$sha"
  printf '%s\n' "$sha" > "$STATE/current"; : > "$STATE/previous"; history "adopt $sha"
  log "recorded $sha as the running release; its images are kept as :$sha for rollback"; exit 0 ;;

rollback)
  target="$(rd previous)"; from="$(rd current)"
  [ -n "$target" ] || { log "no previous release is recorded (only one release has been deployed since adopt)"; exit 1; }
  box_ok; fetch
  exec > >(tee -a "$STATE/logs/$(date -u +%Y%m%dT%H%M%SZ)-rollback.log") 2>&1
  log "rolling back $from -> $target"
  if ! docker image inspect "$API_IMG:$target" "$WEB_IMG:$target" >/dev/null 2>&1; then PHASE=build; reuse_portal=1; build "$target"; fi
  PHASE=switch; switch_to "$target"
  PHASE=smoke; smoke "$target"
  printf '%s\n' "$target" > "$STATE/current"; printf '%s\n' "$from" > "$STATE/previous"; printf '%s\n' "$from" >> "$STATE/skip"
  history "rollback $from -> $target ok"; notify "jawwid rolled back to $target on $(hostname)"; log "rollback done; $from is on the skip list"; exit 0 ;;
esac

# timer mode, --sha, --build-only
fetch
if [ -n "$sha" ]; then target="$sha"
else
  if [ "$have_ref" != 1 ]; then log "no '$DEPLOY_REF' branch on origin: nothing to deploy"; exit 0; fi
  target="$(git -C "$REPO" rev-parse "refs/remotes/origin/$DEPLOY_REF")"
fi
current="$(rd current)"
if [ "$build_only" = 0 ]; then
  [ -n "$current" ] || { log "no current release recorded. Run once:  deploy.sh --adopt <full sha of what runs now>"; exit 1; }
  if [ "$target" = "$current" ] && [ "$force" = 0 ]; then if [ "$dry" = 1 ]; then log "origin/$DEPLOY_REF = $target = what runs: nothing to do"; fi; exit 0; fi
  if on_skip "$target" && [ "$force" = 0 ]; then log "$target is on the skip list (it failed or was rolled back); move $DEPLOY_REF to another commit, or use --force"; exit 1; fi
fi
gate "$target"
source_label="origin/$DEPLOY_REF"; if [ -n "$sha" ]; then source_label="--sha"; fi
log "target $target ($source_label), running ${current:-none}: $(git -C "$REPO" rev-list --count "${current:-$target}..$target" 2>/dev/null || echo '?') commit(s) ahead, $(git -C "$REPO" rev-list --count "$target..${current:-$target}" 2>/dev/null || echo '?') behind"
if [ "$dry" = 1 ]; then
  log "dry run: the gates passed; a real run would build, back up, migrate, switch and smoke-test"
  exit 0
fi
exec > >(tee -a "$STATE/logs/$(date -u +%Y%m%dT%H%M%SZ)-${target:0:12}.log") 2>&1
start=$(date +%s)
PHASE=preflight; box_ok   # from here on a failure is recorded
PHASE=build; build "$target"
if [ "$build_only" = 1 ]; then log "build only: images $API_IMG:$target and $WEB_IMG:$target exist; nothing running was touched"; exit 0; fi
PHASE=backup; log "backup before migrating"; "$ROOT/bin/backup.sh"
PHASE=migrate; "$ROOT/bin/deploy-migrate.sh" "$RELEASES/$target"
PHASE=switch; switch_to "$target"
PHASE=smoke; smoke "$target"
PHASE=finish
printf '%s\n' "$current" > "$STATE/previous"; printf '%s\n' "$target" > "$STATE/current"
if [ -f "$STATE/skip" ]; then grep -vx "$target" "$STATE/skip" > "$STATE/skip.tmp" || true; mv "$STATE/skip.tmp" "$STATE/skip"; fi
rm -f -- "${STATE:?}/last-failure" "${ROOT:?}/release.env.prev"
history "deploy $target ok prev=${current:-none} secs=$(( $(date +%s) - start ))"
notify "jawwid deployed ${target:0:12} on $(hostname)"
cleanup
log "deployed $target in $(( $(date +%s) - start )) s"
