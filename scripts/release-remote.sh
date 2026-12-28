#!/usr/bin/env bash
# Plays a release's long test steps on GitHub's runners (scripts/remote-balance.mjs exec), one run for
# each, and judges what came back. release.sh starts it for the commit it tests; ci-local.sh collects each step.
# Usage: scripts/release-remote.sh start <dir> <sha>
#          runs to the end of the GitHub runs (start it in the background), leaving their output in <dir>
#          and saying on its own output where each step is playing and how it ended
#        scripts/release-remote.sh collect <dir> <sha> <exits|balance|full>
#          waits for that result. 0 every shard of the step passed on <sha>; 1 a test failed; 75 GitHub
#          did not deliver (failed, too long, or a shard lost), so run the step here
#        scripts/release-remote.sh command <exits|balance|full>
#          prints the part's shard count, then the command each shard of it runs
# The runs are a release's in the line for GitHub's runners (scripts/remote-queue.mjs): they start at
# once, take runners as they come free, and no other run starts until they end.
# Env: HITL_RELEASE_START_WAIT seconds a step may wait for its first shard to play (default 1800),
# HITL_RELEASE_REMOTE_WAIT seconds it may take in all (default 5400), HITL_REMOTE_BALANCE the command in
# place of `node scripts/remote-balance.mjs` (tests). Time spent waiting for GitHub's API limit to reset
# counts against neither; HITL_RELEASE_REMOTE_BACKSTOP (default the wait plus two hours) is the most
# the whole command may take. HITL_RELEASE_POLL is how often start looks at its runs, in seconds.
set -uo pipefail
usage="usage: scripts/release-remote.sh start <dir> <sha> | collect <dir> <sha> <exits|balance|full>"
verb="${1:-}" dir="${2:-}" sha="${3:-}" part="${4:-}"
# `exits` is the era exit test, most of test:full's time: each shard plays a share of every start's seeds
# (ERA_EXITS_PART), and collect judges the counts together. The shard after its
# own plays the balance suite. `full` is every other whole-game file outside tests/tools, which needs this
# machine's browser and GPU: the pre-internet runway file in three parts by test name (the last takes
# every name the first two do not, so none is missed), the interruption check in two by start, and the rest
# together.
EXITS=7 SHARDS=14
runway=tests/sim/preinternet-runway.full.test.js
interruptions=tests/sim/interruptions.full.test.js
first_handoff='dot-com handoff, for balanced' second_handoff='dot-com handoff, for sensible'
limit="${HITL_RELEASE_REMOTE_WAIT:-5400}"
backstop="${HITL_RELEASE_REMOTE_BACKSTOP:-$((limit + 7200))}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PARTS="exits balance full"
# The shards of a part: sets first and end.
span() {
  case "$1" in
    exits) first=0 end=$EXITS ;;
    balance) first=$EXITS end=$((EXITS + 1)) ;;
    full) first=$((EXITS + 1)) end=$SHARDS ;;
    *) return 1 ;;
  esac
}

# Each shard says which commit it played and how it ended, so collect can tell a whole run from a part.
# `shard` is the step's number among all of them, whichever run it plays in.
shard_of() {
  echo "shard=\$(({shard}+$1))
  echo \"release-remote: shard \$shard at \$(git rev-parse HEAD)\"
  case \$shard in
    $EXITS) npx vitest run tests/sim/balance.test.js ;;
    $((EXITS + 1))) npx vitest run $runway -t '$first_handoff' ;;
    $((EXITS + 2))) npx vitest run $runway -t '$second_handoff' ;;
    $((EXITS + 3))) npx vitest run $runway -t '^(?!.*($first_handoff|$second_handoff))' ;;
    $((EXITS + 4))) npx vitest run .full.test.js --exclude 'tests/tools/**' --exclude tests/sim/era-exits.full.test.js --exclude $runway --exclude $interruptions ;;
    $((EXITS + 5))) INTERRUPTIONS_START=classic npx vitest run $interruptions ;;
    $((EXITS + 6))) INTERRUPTIONS_START=preinternet npx vitest run $interruptions ;;
    *) ERA_EXITS_PART=\$((shard+1))/$EXITS npx vitest run tests/sim/era-exits.full.test.js ;;
  esac
  rc=\$?; echo \"release-remote: shard \$shard exit \$rc\"; exit \$rc"
}

# A part's shard count and command, for a caller that runs them itself (scripts/tools/idle-tests.mjs).
if [ "$verb" = command ] && [ $# -eq 2 ] && span "$2"; then
  echo $((end - first))
  shard_of "$first"
  exit 0
fi

if [ "$verb" = start ] && [ $# -eq 3 ]; then
  read -r -a remote <<<"${HITL_REMOTE_BALANCE:-node $here/remote-balance.mjs}"
  declare -A run=() seen=()
  # A part scripts/tools/idle-tests.mjs has already passed on this very commit is not played again.
  idle="${HITL_IDLE_DIR:-$HOME/.cache/hitl-ci/idle-tests}/passed"
  # What other runs hold the runners now, and until when.
  [ -n "${HITL_REMOTE_BALANCE:-}" ] || node "$here/remote-queue.mjs" 2>/dev/null | sed 's/^/release: GitHub is also playing /'
  for p in $PARTS; do
    rm -f "$dir/$p.rc"
    span "$p"
    if [ -s "$idle/$sha.$p.out" ] && cp "$idle/$sha.$p.out" "$dir/$p.out"; then
      : >"$dir/$p.err"
      echo 0 >"$dir/$p.rc"
      echo "release: $p passed on GitHub for this commit while it was idle; not played again"
      continue
    fi
    # A run past the limit is interrupted, which cancels it on GitHub.
    timeout "$backstop" "${remote[@]}" exec --ref "$sha" --shards $((end - first)) --front --start-within "${HITL_RELEASE_START_WAIT:-1800}" --finish-within "$limit" -- bash -c "$(shard_of "$first")" >"$dir/$p.out" 2>"$dir/$p.err" &
    run[$p]=$! seen[$p]=0
  done
  # A run cancels itself on GitHub when interrupted, so each is waited for.
  trap 'kill "${run[@]}" 2>/dev/null' TERM INT HUP
  # The tool's own lines of a part's output since the last look.
  progress() {
    local lines
    lines="$(grep '^remote-balance: ' "$dir/$1.out" 2>/dev/null)" || return 0
    sed -n "$((seen[$1] + 1)),\$s/^remote-balance:/release: $1 on GitHub:/p" <<<"$lines"
    seen[$1]="$(wc -l <<<"$lines")"
  }
  while [ ${#run[@]} -gt 0 ]; do
    for p in "${!run[@]}"; do
      progress "$p"
      kill -0 "${run[$p]}" 2>/dev/null && continue
      wait "${run[$p]}"; rc=$?
      progress "$p"
      unset "run[$p]"
      echo "$rc" >"$dir/$p.rc"
      HITL_RELEASE_NOTES=0 bash "${BASH_SOURCE[0]}" collect "$dir" "$sha" "$p" | grep "^release-remote: $p " | sed 's/^release-remote:/release:/'
    done
    [ ${#run[@]} -eq 0 ] && break
    sleep "${HITL_RELEASE_POLL:-10}" &
    wait $!
  done
  exit 0
fi
[ "$verb" = collect ] && [ $# -eq 4 ] && span "$part" || { echo "$usage" >&2; exit 2; }

waited=0
while [ ! -s "$dir/$part.rc" ]; do
  # The starter always writes a result; one that was killed outright leaves none.
  [ "$waited" -lt $((backstop + 120)) ] || { echo "release-remote: no result for $part after ${waited}s"; exit 75; }
  sleep 5; waited=$((waited + 5))
done
rc="$(cat "$dir/$part.rc")"
cat "$dir/$part.out" "$dir/$part.err" 2>/dev/null
# Says why the step plays here, for its log and (from <dir>/notes) for the end of the release's output.
here_instead() {
  local why="release-remote: $part $1; running it here"
  echo "$why"
  [ "${HITL_RELEASE_NOTES:-1}" = 0 ] || echo "$why" >>"$dir/notes"
  exit 75
}
case "$rc" in
  124|130|137|143) here_instead "took too long on GitHub or was stopped" ;;
esac
# The output is printed only for a run GitHub finished, so a failed run with no shard lines is GitHub's.
if [ "$rc" != 0 ] && ! grep -q '^release-remote: shard ' "$dir/$part.out" 2>/dev/null; then
  here_instead "was not delivered by GitHub (exit $rc)"
fi
# A test that failed is red. A shard that never reported, played another commit or was killed judged
# nothing, so the step plays here unless another shard already failed it.
red=0 lost=""
for ((i = first; i < end; i++)); do
  code=""
  ! grep -qxF "release-remote: shard $i at $sha" "$dir/$part.out" || code="$(sed -n "s/^release-remote: shard $i exit \([0-9]*\)$/\1/p" "$dir/$part.out" | head -n 1)"
  if [ -z "$code" ] || [ "$code" -ge 124 ]; then lost="$lost $i"
  elif [ "$code" != 0 ]; then echo "release-remote: $part shard $i did not pass"; red=1; fi
done
[ $red = 0 ] || exit 1
[ -z "$lost" ] || here_instead "lost shard(s)$lost on GitHub"
if [ "$part" = exits ]; then
  # The limits of the commit that played, or this checkout's when it has no such file to give.
  judge="$dir/era-exits-judge.mjs"
  git -C "$here/.." show "$sha:tests/sim/era-exits-judge.mjs" >"$judge" 2>/dev/null || cp "$here/../tests/sim/era-exits-judge.mjs" "$judge"
  node "$judge" "$dir/$part.out"; rc=$?
  [ $rc -ne 1 ] || { echo "release-remote: $part did not pass"; exit 1; }
  [ $rc -eq 0 ] || here_instead "could not be judged from GitHub's counts"
fi
echo "release-remote: $part passed on GitHub in $((end - first)) shard(s)"
