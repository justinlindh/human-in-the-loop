#!/usr/bin/env bash
# Plays a release's long test steps on GitHub's runners (scripts/remote-balance.mjs exec), as one run,
# and judges what came back. release.sh starts it for the commit it tests; ci-local.sh collects each step.
# Usage: scripts/release-remote.sh start <dir> <sha>
#          runs to the end of the GitHub run (start it in the background), leaving its output in <dir>
#        scripts/release-remote.sh collect <dir> <sha> <exits|balance>
#          waits for that result. 0 every shard of the step passed on <sha>; 1 a test failed, or a shard
#          is missing or played another commit; 75 GitHub did not deliver (failed, or too long), so run
#          the step here
# The run goes to the front of the line for GitHub's runners (scripts/remote-queue.mjs).
# Env: HITL_RELEASE_START_WAIT seconds it may wait to start playing (default 600),
# HITL_RELEASE_REMOTE_WAIT seconds it may take in all (default 2400), HITL_REMOTE_BALANCE the command in
# place of `node scripts/remote-balance.mjs` (tests).
set -uo pipefail
usage="usage: scripts/release-remote.sh start <dir> <sha> | collect <dir> <sha> <exits|balance>"
verb="${1:-}" dir="${2:-}" sha="${3:-}" part="${4:-}"
# `exits` is the era exit test, most of test:full's time, split by ERA_EXITS_SHARD. The shard after its
# own plays the balance suite. The other whole-game files run here.
EXITS=7 SHARDS=8
limit="${HITL_RELEASE_REMOTE_WAIT:-2400}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ "$verb" = start ] && [ $# -eq 3 ]; then
  # Each shard says which commit it played and how it ended, so collect can tell a whole run from a part.
  shard="echo \"release-remote: shard {shard} at \$(git rev-parse HEAD)\"
    if [ {shard} -lt $EXITS ]; then ERA_EXITS_SHARD=\$(({shard}+1))/$EXITS npx vitest run tests/sim/era-exits.full.test.js
    else npx vitest run tests/sim/balance.test.js; fi
    rc=\$?; echo \"release-remote: shard {shard} exit \$rc\"; exit \$rc"
  read -r -a remote <<<"${HITL_REMOTE_BALANCE:-node $here/remote-balance.mjs}"
  rm -f "$dir/rc"
  # A run past the limit is interrupted, which cancels it on GitHub.
  timeout "$limit" "${remote[@]}" exec --ref "$sha" --shards "$SHARDS" --front --start-within "${HITL_RELEASE_START_WAIT:-600}" -- bash -c "$shard" >"$dir/out" 2>"$dir/err" &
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
  balance) first=$EXITS end=$SHARDS ;;
  *) echo "$usage" >&2; exit 2 ;;
esac

waited=0
while [ ! -s "$dir/rc" ]; do
  # The starter always writes a result; one that was killed outright leaves none.
  [ "$waited" -lt $((limit + 120)) ] || { echo "release-remote: no result for $part after ${waited}s"; exit 75; }
  sleep 5; waited=$((waited + 5))
done
rc="$(cat "$dir/rc")"
cat "$dir/out" "$dir/err" 2>/dev/null
case "$rc" in
  124|130|137|143) echo "release-remote: $part took too long on GitHub or was stopped"; exit 75 ;;
esac
# The output is printed only for a run GitHub finished, so a failed run with no shard lines is GitHub's.
if [ "$rc" != 0 ] && ! grep -q '^release-remote: shard ' "$dir/out" 2>/dev/null; then
  echo "release-remote: GitHub did not deliver $part (exit $rc)"; exit 75
fi
bad=0
for ((i = first; i < end; i++)); do
  grep -qxF "release-remote: shard $i at $sha" "$dir/out" || { echo "release-remote: $part shard $i is missing or played another commit"; bad=1; continue; }
  grep -qxF "release-remote: shard $i exit 0" "$dir/out" || { echo "release-remote: $part shard $i did not pass"; bad=1; }
done
[ $bad = 0 ] || exit 1
echo "release-remote: $part passed on GitHub in $((end - first)) shard(s)"
