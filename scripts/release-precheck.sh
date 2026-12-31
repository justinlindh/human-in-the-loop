#!/usr/bin/env bash
# The checks to run by hand on a commit before cutting a release of it, in a checkout of their own:
# smoke, feature-media --check, toolkit --check, watched-media.test.sh, the trailer beats and the
# draw-count budget (perf-budget) at once, then the parts of the release's render-checks step under its 1200 s limit. Prints one line per part, and warns when a
# render part takes more than half of that limit. It tags, publishes, deploys and posts nothing.
# Usage: scripts/release-precheck.sh [<sha>]   (default: origin/main, fetched)
# Exit 0 every part passed, 1 a part failed, 2 nothing could be judged, 128+signal when interrupted.
# Each part's output stays in ~/.cache/hitl-ci/precheck/<sha>/ (HITL_PRECHECK_DIR/<sha>/).
set -uo pipefail
usage="usage: scripts/release-precheck.sh [<sha>]"
case "${1:-}" in
  -h|--help) sed -n '2,/^set -uo/p' "$0" | grep '^#' | sed 's/^# \{0,1\}//'; exit 0 ;;
  -*) echo "$usage" >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "$usage" >&2; exit 2; }
die() { echo "release-precheck: $*" >&2; exit 2; }
self="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(git rev-parse --show-toplevel 2>/dev/null)" || die "run it inside the repository"
rev="${1:-}"
if [ -z "$rev" ]; then
  git -C "$repo" fetch -q origin main || die "could not fetch origin/main; name a commit to check"
  rev=origin/main
fi
sha="$(git -C "$repo" rev-parse --verify -q "$rev^{commit}")" || die "no commit $rev here"
limit=1200

logs="${HITL_PRECHECK_DIR:-$HOME/.cache/hitl-ci/precheck}/$sha"
mkdir -p "$logs" "$HOME/.cache/hitl-ci/tmp" || die "cannot write $logs"
exec 9>"$logs/.lock"
flock -n 9 || die "another pre-check of ${sha:0:8} is running"
rm -f "$logs"/*.log "$logs"/*.rc

work="$(mktemp -d "$HOME/.cache/hitl-ci/tmp/precheck.XXXXXX")" || die "no temporary directory"
tree="$work/tree"
pid=""
cleanup() {
  cd "$repo" || cd /
  git -C "$repo" worktree remove --force "$tree" >/dev/null 2>&1
  rm -rf "$work"
}
stop() { # <signal number>
  trap '' TERM INT HUP
  [ -z "$pid" ] || { kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; }
  echo "release-precheck: stopped; nothing was judged" >&2
  exit $((128 + $1))
}
trap cleanup EXIT
trap 'stop 15' TERM
trap 'stop 2' INT
trap 'stop 1' HUP
# Runs in the background so a signal stops it at once.
run() { "$@" 9>&- & pid=$!; wait "$pid"; local rc=$?; pid=""; return $rc; }

echo "release-precheck: ${sha:0:8}, logs in $logs"
run git -C "$repo" worktree add -q --detach "$tree" "$sha" || die "could not check out ${sha:0:8}"
cd "$tree" || die "could not enter the checkout"
run bash scripts/node-modules.sh "$tree" >"$logs/setup.log" 2>&1 || die "no packages for the checkout: $logs/setup.log"

# A run-parallel part that keeps its output in its own log and leaves "<exit> <seconds>" beside it.
part() { # <name> <command>
  printf '%s=%s >%q 2>&1; r=$?; echo "$r $SECONDS" >%q; exit $r' "$1" "$2" "$logs/$1.log" "$logs/$1.rc"
}
failed=0
report() { # <name> <warn over seconds, 0 for never>
  local r="" s="" note=""
  read -r r s 2>/dev/null <"$logs/$1.rc"
  if [ -z "$r" ]; then failed=1; printf '%-14s FAIL  did not finish (%s)\n' "$1" "$logs/$1.log"; return; fi
  [ "$2" = 0 ] || [ "$s" -le "$2" ] || note="  WARNING: over half of the step's $limit s limit"
  if [ "$r" = 0 ]; then printf '%-14s pass  %ss%s\n' "$1" "$s" "$note"
  else failed=1; printf '%-14s FAIL  %ss, exit %s (%s)%s\n' "$1" "$s" "$r" "$logs/$1.log" "$note"; fi
}


# The draw-count budget as the release runs it: the perf_budget function of the commit's own
# ci-local.sh, which takes a GPU slot itself and counts draws, so work beside it doesn't change them.
budget="$(sed -n '/^perf_budget() {/,/^}/p' scripts/ci-local.sh 2>/dev/null)"
{
  if [ -n "$budget" ]; then
    # The wait for a GPU slot ends (exit 75) while the group below still has time to report it.
    wait="${RENDER_LOCK_WAIT:-600}"; [ "$wait" -le 600 ] || wait=600
    printf 'SELF=%q LOGS=%q\nexport HITL_GL=gpu RENDER_LOCK_WAIT=%q\n%s\nperf_budget\n' "$tree/scripts" "$logs" "$wait" "$budget"
  else
    echo 'echo "no perf_budget function in scripts/ci-local.sh"; exit 1'
  fi
} >"$work/perf-budget.sh"

# The trailer and landing beats, as the release's beats step judges them: a setup that throws fails.
cat >"$work/beats.sh" <<'BEATS'
[ -f tests/sim/trailer-beats/replay.mjs ] || { echo "skipped: no tests/sim/trailer-beats/replay.mjs in this commit"; exit 0; }
json="$(node tests/sim/trailer-beats/replay.mjs --json)" || exit 1
node -e 'const r = JSON.parse(require("fs").readFileSync(0, "utf8")); const bad = Object.entries(r).filter(([, m]) => m.error); for (const [id, m] of bad) console.log("beat " + id + ": " + m.error); process.exit(bad.length ? 1 : 0)' <<<"$json"
BEATS

names=(smoke feature-media toolkit watched-media beats perf-budget)
run timeout 900 nice -n 5 bash scripts/lib/run-parallel.sh \
  "$(part smoke 'npm run -s smoke')" \
  "$(part feature-media 'npm run -s feature-media -- --check')" \
  "$(part toolkit 'node scripts/toolkit.mjs --check')" \
  "$(part watched-media 'bash scripts/watched-media.test.sh')" \
  "$(part beats "bash $(printf %q "$work/beats.sh")")" \
  "$(part perf-budget "bash $(printf %q "$work/perf-budget.sh")")" >"$logs/run.log" 2>&1
unrun=0
if read -r r _ 2>/dev/null <"$logs/perf-budget.rc" && [ "$r" = 75 ]; then unrun=1; fi
for n in "${names[@]}"; do [ $unrun = 1 ] && [ "$n" = perf-budget ] || report "$n" 0; done
# A part that failed outweighs one that could not run.
if [ $unrun = 1 ]; then
  echo "release-precheck: no GPU slot came free, so perf-budget and the render parts were not run ($logs/perf-budget.log)" >&2
  [ $failed = 0 ] || exit 1
  exit 2
fi
# Which beats broke and which scenes are over budget, without opening the logs.
grep '^beat ' "$logs/beats.log" 2>/dev/null | sed 's/^/  /'
grep '^FAIL ' "$logs/perf-budget.log" 2>/dev/null | sed 's/^/  /'

# The release leaves the sweep out of this step: its guard runs a strict one of its own.
list="$tree/scripts/tools/render-parts.sh"
[ -f "$list" ] || list="$self/tools/render-parts.sh"
CI_SKIP_SWEEP=1 source "$list"
declare -a parts wrapped=() names=()
eval "parts=($render_parts)"
for p in "${parts[@]}"; do names+=("${p%%=*}"); wrapped+=("$(part "${p%%=*}" "${p#*=}")"); done
# The parts open several browsers each, so they need far more of the card than the lock's default floor.
# On less they run one at a time.
HITL_GL=gpu HITL_GPU_MIN_MB="${HITL_GPU_MIN_MB:-3000}" HITL_GPU_SERIAL_MB="${HITL_GPU_SERIAL_MB:-${render_serial_mb:-}}" run nice -n 5 bash scripts/with-render-lock.sh --gpu --timeout $limit \
  bash scripts/lib/run-parallel.sh "${wrapped[@]}" >"$logs/render.log" 2>&1
rc=$?
if [ $rc = 75 ]; then
  echo "release-precheck: no GPU slot came free, so the render parts were not run ($logs/render.log)" >&2
  [ $failed = 0 ] || exit 1
  exit 2
fi
for n in "${names[@]}"; do report "$n" $((limit / 2)); done
if [ $rc = 124 ] || [ $rc = 137 ]; then failed=1; echo "render-checks  FAIL  ran past the step's $limit s limit"
elif [ $rc != 0 ] && [ $failed = 0 ]; then failed=1; echo "render-checks  FAIL  exit $rc ($logs/render.log)"; fi
exit $failed
