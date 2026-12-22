#!/usr/bin/env bash
# Keeps the published feature media current: on each new origin/main commit it asks
# `npm run feature-media -- --stale` which ids' inputs changed since their last published render,
# re-renders just those (`--only <ids> --publish`, which takes the GPU render lock and publishes to the
# feature-media branch under the same names), and reports a failure the way the main guard does: an open
# issue labelled feature-media-red, commented on while it stays red and closed when a run passes.
# Run by hitl-feature-media.timer. It works in its own clone, so nobody's checkout is touched.
#
# It gives way to other GPU work. Each id is rendered on its own, so the render lock is free between ids
# and a job waiting for a slot takes it there. It does not start, and stops before its next id, while the
# release suite runs or while a hold is set; what is left over is picked up by a later run.
# Usage: scripts/feature-media-auto.sh [--force]   (--force runs for the current main even if already done)
#        scripts/feature-media-auto.sh --hold <until> "<reason>"   hold renders until then (`date -d` text)
#        scripts/feature-media-auto.sh --unhold | --status
# Env: FM_AUTO_STATE (default ~/.cache/hitl-ci/feature-media-auto), FM_AUTO_ORIGIN (the repo to clone,
#      default this checkout's origin), FM_AUTO_TIMEOUT (seconds for all the renders, their waits for GPU
#      slots included, default 5400; what is left then waits for a later run), FM_AUTO_ID_TIMEOUT (the
#      most one id may take, default 2400), FM_AUTO_YIELD (seconds left free between ids, default 3),
#      FM_AUTO_GUARD_LOCK (the lock the release suite holds), GH (a stand-in for tests).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/lib/tmpdir.sh"
STATE="${FM_AUTO_STATE:-$HOME/.cache/hitl-ci/feature-media-auto}"
GUARD="${FM_AUTO_GUARD_LOCK:-${CI_WORKTREE_ROOT:-$HOME/.cache/hitl-ci}/main-guard/guard.lock}"
GH="${GH:-gh}"
usage='usage: scripts/feature-media-auto.sh [--force] | --hold <until> "<reason>" | --unhold | --status'
mkdir -p "$STATE"
HOLD="$STATE/hold"   # line 1: when it ends, in epoch seconds; line 2: why

# Prints why no render may start now; nothing when one may.
blocked() {
  local end why
  if [ -f "$HOLD" ]; then
    { read -r end; read -r why; } <"$HOLD"
    if [ "$end" -gt "$(date +%s)" ] 2>/dev/null; then echo "held until $(date -d "@$end" '+%F %H:%M'): $why"; return; fi
  fi
  # The release suite holds the main guard's lock. /proc/locks is read so that the lock is never taken
  # here, which would turn the guard away.
  if [ -e "$GUARD" ] && grep -q "FLOCK .*:$(stat -c %i "$GUARD") " /proc/locks; then echo "the release suite is running"; fi
}

force=0
case "${1:-}" in
  '') ;;
  --force) force=1 ;;
  --hold)
    [ $# -eq 3 ] && [ -n "$3" ] || { echo "$usage" >&2; exit 2; }
    end="$(date -d "$2" +%s 2>/dev/null)" && [ "$end" -gt "$(date +%s)" ] \
      || { echo "feature-media-auto: not a time in the future: $2" >&2; exit 2; }
    printf '%s\n%s\n' "$end" "${3//$'\n'/ }" >"$HOLD"
    echo "feature-media-auto: $(blocked)"; exit 0 ;;
  --unhold) rm -f "$HOLD"; echo "feature-media-auto: no hold"; exit 0 ;;
  --status) why="$(blocked)"; echo "feature-media-auto: ${why:-free to render}"; exit 0 ;;
  *) echo "$usage" >&2; exit 2 ;;
esac
why="$(blocked)"; [ -z "$why" ] || { echo "feature-media-auto: not starting: $why"; exit 0; }
exec 7>"$STATE/lock"
flock -n 7 || { echo "feature-media-auto: another run is going"; exit 0; }

origin="${FM_AUTO_ORIGIN:-$(git -C "$HERE/.." remote get-url origin)}"
clone="$STATE/clone"
[ -d "$clone/.git" ] || git clone -q "$origin" "$clone" || { echo "feature-media-auto: clone failed" >&2; exit 1; }
git -C "$clone" fetch -q origin main || { echo "feature-media-auto: fetch failed" >&2; exit 1; }
sha="$(git -C "$clone" rev-parse origin/main)"; short="${sha:0:7}"
if [ "$force" = 0 ] && [ "$(cat "$STATE/last" 2>/dev/null)" = "$sha" ]; then echo "feature-media-auto: $short already handled"; exit 0; fi
# Publishing resets its worktree, which must belong to the repository it runs from: this clone's own,
# not the shared default one made from another checkout.
export FEATURE_MEDIA_WORKTREE="$STATE/publish"
git -C "$clone" checkout -q --detach "$sha" || exit 1
log="$STATE/$short.log"
say() { echo "[feature-media-auto $(date +%H:%M:%S)] $*" | tee -a "$log"; }
: >"$log"
cd "$clone" || exit 1
{ npm ls --depth=0 >/dev/null 2>&1 || npm ci --no-audit --no-fund; } >>"$log" 2>&1

own_issues() { "$GH" issue list --state open --label feature-media-red --json number --jq '.[].number' 2>/dev/null; }
report_red() { # <what>
  local body issue; body="$STATE/$short.issue.md"
  { echo "<!-- feature-media-auto -->"; echo "Feature media refresh failed at $short: $1"; echo; echo '```'; tail -n 30 "$log"; echo '```'; } >"$body"
  "$GH" label create feature-media-red --color b60205 --description "the post-merge feature media refresh fails" >/dev/null 2>&1
  issue="$(own_issues | head -n 1)"
  if [ -n "$issue" ]; then "$GH" issue comment "$issue" --body-file "$body" >/dev/null && say "commented on #$issue"
  else "$GH" issue create --title "feature media refresh failed at $short" --label feature-media-red --body-file "$body" >/dev/null && say "opened a feature-media-red issue"; fi
}
report_green() {
  local n
  for n in $(own_issues); do "$GH" issue close "$n" --comment "Green again at $short: the feature media refresh passes." >/dev/null && say "closed #$n"; done
}

# A main without the --stale option yet (it lands in its own PR): nothing to ask, nothing to report, and
# the commit is not recorded, so the next pass looks again.
if ! grep -q -- '--stale' scripts/feature-media/render.mjs 2>/dev/null; then say "feature-media --stale is not on $short yet; skipping"; exit 0; fi
stale="$(npm run -s feature-media -- --stale 2>>"$log")"; rc=$?
if [ $rc -ne 0 ]; then say "--stale failed (exit $rc)"; report_red "--stale exited $rc"; echo "$sha" >"$STATE/last"; exit 1; fi
ids="$(grep -E '^[A-Za-z0-9_.-]+$' <<<"$stale" | paste -sd, -)"
if [ -z "$ids" ]; then say "nothing stale at $short"; report_green; echo "$sha" >"$STATE/last"; exit 0; fi
say "re-rendering: $ids"
# The browser build the installed Playwright asks for, which a package bump changes. It runs on every
# render, not only after npm ci, so a failed download is retried; with the build present it does nothing.
timeout 600 npx --no-install playwright install chromium >>"$log" 2>&1 || say "playwright install chromium failed"
t0=$(date +%s); deadline=$(( t0 + ${FM_AUTO_TIMEOUT:-5400} ))
IFS=, read -ra list <<<"$ids"
# Ids that ran out their own cap go last, in the order they hung, so they can't keep the others waiting.
SLOW="$STATE/slow"; touch "$SLOW"
first=(); last=()
for id in "${list[@]}"; do grep -qxF -- "$id" "$SLOW" || first+=("$id"); done
while read -r id; do [[ ",$ids," != *",$id,"* ]] || last+=("$id"); done <"$SLOW"
list=("${first[@]}" "${last[@]}")
forget_slow() { grep -vxF -- "$1" "$SLOW" >"$SLOW.new"; mv "$SLOW.new" "$SLOW"; }
failed=(); why=""; done_n=0
for id in "${list[@]}"; do
  # The pause is what lets a job already waiting for a slot take the one the last id gave back.
  [ "$done_n" -eq 0 ] || sleep "${FM_AUTO_YIELD:-3}"
  why="$(blocked)"; [ -z "$why" ] || break
  left=$(( deadline - $(date +%s) ))
  if [ "$left" -le 0 ]; then why="out of time for this pass"; break; fi
  # The id's limit is its own cap, or what is left of the pass when that is less.
  pass_cut=1; [ "$left" -lt "${FM_AUTO_ID_TIMEOUT:-2400}" ] || { pass_cut=0; left="${FM_AUTO_ID_TIMEOUT:-2400}"; }
  timeout "$left" nice -n 10 npm run -s feature-media -- --only "$id" --publish >>"$log" 2>&1; rc=$?
  # Cut off by the pass's end is no failure of the id: it waits for a later run like those not reached.
  if [ $rc -eq 124 ] && [ $pass_cut -eq 1 ]; then why="out of time for this pass"; break; fi
  [ $rc -eq 0 ] || { say "$id exit $rc"; failed+=("$id (exit $rc)"); }
  forget_slow "$id"; [ $rc -ne 124 ] || echo "$id" >>"$SLOW"
  done_n=$(( done_n + 1 ))
done
say "$done_n of ${#list[@]} rendered in $(( $(date +%s) - t0 )) s"
# A pass that stops early runs again on the same commit, so the same failures are reported once for it.
if [ ${#failed[@]} -gt 0 ] && { [ -z "$why" ] || [ "$(cat "$STATE/$short.reported" 2>/dev/null)" != "${failed[*]}" ]; }; then
  report_red "re-render failed: ${failed[*]}"; echo "${failed[*]}" >"$STATE/$short.reported"
fi
# Stopped early: the commit is not recorded, so a later run renders what is still stale.
if [ -n "$why" ]; then say "stopped, $why; the rest waits for a later run"; [ ${#failed[@]} -eq 0 ]; exit; fi
echo "$sha" >"$STATE/last"
[ ${#failed[@]} -eq 0 ] || exit 1
report_green
