#!/usr/bin/env bash
# Cases for scripts/remote-queue.mjs with a stand-in for GitHub: the file $tmp/running holds how many
# balance runs are unfinished. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
export HITL_REMOTE_QUEUE="$tmp/queue" HITL_REMOTE_QUEUE_POLL=50

cat >"$tmp/take.mjs" <<JS
// take <name>: waits for a turn, notes it, starts a "run" and gives the place up.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { takeTurn } from '$HERE/remote-queue.mjs';
const running = () => Number(readFileSync('$tmp/running', 'utf8'));
const done = await takeTurn(running);
appendFileSync('$tmp/order', process.argv[2] + '\n');
writeFileSync('$tmp/running', '1');
done();
JS
take() { node "$tmp/take.mjs" "$1" >"$tmp/$1.log" 2>&1 & }
until_grep() { for _ in $(seq 100); do grep -q -- "$1" "$2" 2>/dev/null && return 0; sleep 0.05; done; return 1; }
order() { paste -sd' ' "$tmp/order"; }
places() { ls "$HITL_REMOTE_QUEUE" | wc -l; }

echo 1 >"$tmp/running"; : >"$tmp/order"
take a; a=$!; until_grep 'next, after 1 run' "$tmp/a.log" || fail "the first in line waits for the run on GitHub: $(cat "$tmp/a.log")"
take b; b=$!; until_grep '2nd in line' "$tmp/b.log" || fail "the second is told its place: $(cat "$tmp/b.log")"
take c; c=$!; until_grep '3rd in line' "$tmp/c.log" || fail "the third is told its place: $(cat "$tmp/c.log")"
[ ! -s "$tmp/order" ] || fail "nobody starts while a run is going: $(order)"
echo 0 >"$tmp/running"; wait "$a"; until_grep 'next, after 1 run' "$tmp/b.log" || fail "the second moves up and waits for the first's run"
[ "$(order)" = a ] || fail "one at a time: $(order)"
# An interrupted wait gives up its place, and the one behind moves up.
kill -INT "$b" 2>/dev/null; kill -TERM "$b" 2>/dev/null; wait "$b" 2>/dev/null
until_grep 'next, after 1 run' "$tmp/c.log" || fail "the one behind an interrupted wait moves up: $(cat "$tmp/c.log")"
echo 0 >"$tmp/running"; wait "$c"
[ "$(order)" = "a c" ] && [ "$(places)" = 0 ] || fail "first come first served, and no place left behind: $(order), $(places) left"

# A place whose process has gone, or whose pid now belongs to another, does not hold the line.
echo 0 >"$tmp/running"; : >"$tmp/order"; : >"$HITL_REMOTE_QUEUE/000000000000001-999999999-1"; : >"$HITL_REMOTE_QUEUE/000000000000002-$$-1"
take d; wait $!
[ "$(order)" = d ] && [ "$(places)" = 0 ] || fail "dead places are cleared: $(order), $(places) left"

# A release's run goes ahead of everyone waiting, after the run that is playing, and gives up its place
# when its time to start has passed.
cat >"$tmp/front.mjs" <<JS
import { readFileSync, appendFileSync } from 'node:fs';
import { takeTurn } from '$HERE/remote-queue.mjs';
const running = () => Number(readFileSync('$tmp/running', 'utf8'));
const done = await takeTurn(running, { front: true, deadline: Date.now() + Number(process.argv[2]) });
appendFileSync('$tmp/order', (done ? 'release' : 'gave-up') + '\n');
done?.();
JS
echo 1 >"$tmp/running"; : >"$tmp/order"
take e; e=$!; until_grep 'next, after 1 run' "$tmp/e.log"
node "$tmp/front.mjs" 30000 >"$tmp/f.log" 2>&1 & f=$!
until_grep 'next, after 1 run' "$tmp/f.log" && until_grep '2nd in line' "$tmp/e.log" || fail "a front place goes ahead of the waiting: $(cat "$tmp/f.log" "$tmp/e.log")"
[ ! -s "$tmp/order" ] || fail "a front place still waits for the run that is playing: $(order)"
echo 0 >"$tmp/running"; wait "$f"; echo 0 >"$tmp/running"; wait "$e"
[ "$(order)" = "release e" ] || fail "the release starts first: $(order)"
echo 1 >"$tmp/running"; : >"$tmp/order"; node "$tmp/front.mjs" 200 >"$tmp/g.log" 2>&1
[ "$(order)" = gave-up ] && [ "$(places)" = 0 ] || fail "past its deadline the place is given up: $(order), $(places) left"

grep -q 'max-parallel: 14' "$HERE/../.github/workflows/balance.yml" || fail "the workflow plays at most 14 shards at once"
[ $fails -eq 0 ] && echo "remote-queue: all cases pass"
exit $fails
