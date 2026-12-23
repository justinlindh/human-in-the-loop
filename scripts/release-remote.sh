#!/usr/bin/env bash
# Plays a release's long test steps on GitHub's runners (scripts/remote-balance.mjs exec), as one run,
# and judges what came back. release.sh starts it for the commit it tests; ci-local.sh collects each step.
# Usage: scripts/release-remote.sh start <dir> <sha>
#          runs to the end of the GitHub run (start it in the background), leaving its output in <dir>
#        scripts/release-remote.sh collect <dir> <sha> <exits|balance|full>
#          waits for that result. 0 every shard of the step passed on <sha>; 1 a test failed; 75 GitHub
#          did not deliver (failed, too long, or a shard lost), so run the step here
# The run goes to the front of the line for GitHub's runners (scripts/remote-queue.mjs).
# Env: HITL_RELEASE_START_WAIT seconds it may wait to start playing (default 600),
# HITL_RELEASE_REMOTE_WAIT seconds it may take in all (default 2400), HITL_REMOTE_BALANCE the command in
# place of `node scripts/remote-balance.mjs` (tests). Time spent waiting for GitHub's API limit to reset
# counts against neither; HITL_RELEASE_REMOTE_BACKSTOP (default the wait plus two hours) is the most
# the whole command may take.
set -uo pipefail
usage="usage: scripts/release-remote.sh start <dir> <sha> | collect <dir> <sha> <exits|balance|full>"
verb="${1:-}" dir="${2:-}" sha="${3:-}" part="${4:-}"
# `exits` is the era exit test, most of test:full's time, split by ERA_EXITS_SHARD. The shard after its
# own plays the balance suite. `full` is every other whole-game file outside tests/tools, which needs this
# machine's browser and GPU: the pre-internet runway file in three parts by test name (the last takes
# every name the first two do not, so none is missed), and the rest together.
EXITS=7 SHARDS=12
runway=tests/sim/preinternet-runway.full.test.js
first_handoff='for balanced, costs' second_handoff='for sensible, is absorbed'
limit="${HITL_RELEASE_REMOTE_WAIT:-2400}"
backstop="${HITL_RELEASE_REMOTE_BACKSTOP:-$((limit + 7200))}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ "$verb" = start ] && [ $# -eq 3 ]; then
  # Each shard says which commit it played and how it ended, so collect can tell a whole run from a part.
  shard="echo \"release-remote: shard {shard} at \$(git rev-parse HEAD)\"
    case {shard} in
      $EXITS) npx vitest run tests/sim/balance.test.js ;;
      $((EXITS + 1))) npx vitest run $runway -t '$first_handoff' ;;
      $((EXITS + 2))) npx vitest run $runway -t '$second_handoff' ;;
      $((EXITS + 3))) npx vitest run $runway -t '^(?!.*($first_handoff|$second_handoff))' ;;
      $((EXITS + 4))) npx vitest run .full.test.js --exclude 'tests/tools/**' --exclude tests/sim/era-exits.full.test.js --exclude $runway ;;
      *) ERA_EXITS_SHARD=\$(({shard}+1))/$EXITS npx vitest run tests/sim/era-exits.full.test.js ;;
    esac
    rc=\$?; echo \"release-remote: shard {shard} exit \$rc\"; exit \$rc"
  read -r -a remote <<<"${HITL_REMOTE_BALANCE:-node $here/remote-balance.mjs}"
  rm -f "$dir/rc"
  # A run past the limit is interrupted, which cancels it on GitHub.
  timeout "$backstop" "${remote[@]}" exec --ref "$sha" --shards "$SHARDS" --front --start-within "${HITL_RELEASE_START_WAIT:-600}" --finish-within "$limit" -- bash -c "$shard" >"$dir/out" 2>"$dir/err" &
  run=$!
  trap 'kill "$run" 2>/dev/null' TERM INT HUP
  wait "$run"; rc=$?
  # A trapped signal ends the first wait while the run is still cancelling itself.
  kill -0 "$run" 2>/dev/null && { wait "$run"; rc=$?; }
  echo "$rc" >"$dir/rc"
  exit 0
fi
[ "$verb" = collect ] && [ $# -eq 4 ] || { echo "$usage" >&2; exit 2; }
case "$part" in
  exits) first=0 end=$EXITS ;;
  balance) first=$EXITS end=$((EXITS + 1)) ;;
  full) first=$((EXITS + 1)) end=$SHARDS ;;
  *) echo "$usage" >&2; exit 2 ;;
esac

waited=0
while [ ! -s "$dir/rc" ]; do
  # The starter always writes a result; one that was killed outright leaves none.
  [ "$waited" -lt $((backstop + 120)) ] || { echo "release-remote: no result for $part after ${waited}s"; exit 75; }
  sleep 5; waited=$((waited + 5))
done
rc="$(cat "$dir/rc")"
cat "$dir/out" "$dir/err" 2>/dev/null
# Says why the step plays here, for its log and (from <dir>/notes) for the release's own output.
here_instead() { echo "release-remote: $part $1; running it here" | tee -a "$dir/notes"; exit 75; }
case "$rc" in
  124|130|137|143) here_instead "took too long on GitHub or was stopped" ;;
esac
# The output is printed only for a run GitHub finished, so a failed run with no shard lines is GitHub's.
if [ "$rc" != 0 ] && ! grep -q '^release-remote: shard ' "$dir/out" 2>/dev/null; then
  here_instead "was not delivered by GitHub (exit $rc)"
fi
# A test that failed is red. A shard that never reported, played another commit or was killed judged
# nothing, so the step plays here unless another shard already failed it.
red=0 lost=""
for ((i = first; i < end; i++)); do
  code=""
  ! grep -qxF "release-remote: shard $i at $sha" "$dir/out" || code="$(sed -n "s/^release-remote: shard $i exit \([0-9]*\)$/\1/p" "$dir/out" | head -n 1)"
  if [ -z "$code" ] || [ "$code" -ge 124 ]; then lost="$lost $i"
  elif [ "$code" != 0 ]; then echo "release-remote: $part shard $i did not pass"; red=1; fi
done
[ $red = 0 ] || exit 1
[ -z "$lost" ] || here_instead "lost shard(s)$lost on GitHub"
echo "release-remote: $part passed on GitHub in $((end - first)) shard(s)"
