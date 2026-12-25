#!/usr/bin/env bash
# Cases for scripts/remote-queue.mjs with a stand-in for GitHub: the file $tmp/running holds how many
# shards unfinished balance runs hold. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'kill $(jobs -p) 2>/dev/null; rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
export HITL_REMOTE_QUEUE="$tmp/queue" HITL_REMOTE_QUEUE_POLL=50

cat >"$tmp/take.mjs" <<JS
// take <name> <shards> [front] [ms to give up]: waits for a turn, notes it, starts a "run" and gives the place up.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { takeTurn } from '$HERE/remote-queue.mjs';
const [name, shards, front, wait] = process.argv.slice(2);
const used = () => Number(readFileSync('$tmp/running', 'utf8'));
const done = await takeTurn(used, Number(shards), { front: front === 'front', deadline: wait ? Date.now() + Number(wait) : Infinity });
appendFileSync('$tmp/order', (done ? name : 'gave-up') + '\n');
if (done) { writeFileSync('$tmp/running', String(used() + Math.min(Number(shards), 14))); done(); }
JS
take() { timeout 30 node "$tmp/take.mjs" "$@" >"$tmp/$1.log" 2>&1 & }
until_grep() { for _ in $(seq 100); do grep -q -- "$1" "$2" 2>/dev/null && return 0; sleep 0.05; done; return 1; }
order() { paste -sd' ' "$tmp/order"; }
places() { ls "$HITL_REMOTE_QUEUE" | wc -l; }
running() { echo "$1" >"$tmp/running"; }
reset() { running "$1"; : >"$tmp/order"; }

# Runs that fit side by side all start; one that does not waits.
reset 0; take a 7; wait $!; take b 7; wait $!
take c 1; c=$!; until_grep 'wants 1 of 14 shards, 0 free' "$tmp/c.log" || fail "a full house makes the next wait: $(cat "$tmp/c.log")"
[ "$(order)" = "a b" ] || fail "side by side up to 14: $(order)"
running 13; wait "$c"; [ "$(order)" = "a b c" ] || fail "it starts when shards free up: $(order)"

# First come, first served; a small run passes a big one that does not fit, and never one that does.
reset 8; take d 10; d=$!; until_grep 'wants 10' "$tmp/d.log"
take e 2; wait $!; [ "$(order)" = e ] || fail "a small run passes a big one that does not fit: $(order)"
take f 8; f=$!; until_grep '2nd in line' "$tmp/f.log" || fail "the second is told its place: $(cat "$tmp/f.log")"
running 0; wait "$d"; until_grep '4 free' "$tmp/f.log" || fail "the big one goes first: $(cat "$tmp/f.log")"
[ "$(order)" = "e d" ] || fail "order: $(order)"
running 0; wait "$f"

# A run that has waited long enough is no longer passed.
export HITL_REMOTE_QUEUE_PASS=1000
reset 8; take g 10; g=$!; until_grep 'wants 10' "$tmp/g.log"; sleep 1.2
take h 2; h=$!; until_grep 'held for a run ahead' "$tmp/h.log" || fail "nothing passes a run that has waited long: $(cat "$tmp/h.log")"
[ ! -s "$tmp/order" ] || fail "it was passed anyway: $(order)"
running 4; wait "$g"; running 0; wait "$h"; [ "$(order)" = "g h" ] || fail "the held one follows: $(order)"
unset HITL_REMOTE_QUEUE_PASS

# A release starts at once, however full the runners are, and nothing else starts until its place is
# given up.
cat >"$tmp/release.mjs" <<JS
import { existsSync } from 'node:fs';
import { takeTurn } from '$HERE/remote-queue.mjs';
const done = await takeTurn(() => { throw new Error('a release does not look first'); }, 12, { front: true });
console.log('playing', done.shards);
while (!existsSync('$tmp/release-over')) await new Promise((r) => setTimeout(r, 50));
done();
JS
reset 14; take i 1; i=$!; until_grep '1st in line' "$tmp/i.log"
timeout 30 node "$tmp/release.mjs" >"$tmp/release.log" 2>&1 & j=$!
until_grep 'playing 12' "$tmp/release.log" || fail "a release starts at once: $(cat "$tmp/release.log")"
running 0; until_grep 'held while a release plays' "$tmp/i.log" || fail "nothing starts while a release plays, free shards or not: $(cat "$tmp/i.log")"
sleep 0.3; [ ! -s "$tmp/order" ] || fail "it was passed anyway: $(order)"
: >"$tmp/release-over"; wait "$j"; wait "$i"; [ "$(order)" = i ] && [ "$(places)" = 0 ] || fail "the held one follows: $(order), $(places) left"

# When a playing run expects to end, and the note other processes read it from.
said="$(node --input-type=module -e "
  const { expectedEnd, playing, nowPlaying } = await import('$HERE/remote-queue.mjs');
  const job = (status, from, to) => ({ name: 'play (0)', status, startedAt: new Date(from).toISOString(), completedAt: to && new Date(to).toISOString() });
  const min = 60000, at = 100 * min;
  console.log(expectedEnd([job('queued', 0)], at), (expectedEnd([job('completed', 80 * min, 90 * min), job('in_progress', 95 * min), job('queued', 0)], at) - at) / min);
  playing('7', 3, null); console.log(nowPlaying().map((r) => r.run + ':' + r.shards).join());
")"
[ "$said" = $'null 15\n7:3' ] || fail "the expected end of a run: $said"
[ "$(node "$HERE/remote-queue.mjs")" = "" ] && [ "$(places)" = 0 ] || fail "a run whose process has gone is no longer playing: $(places) left"

# A shard still in setup minutes after its job started is hung; one playing far past the rest is slow.
said="$(node --input-type=module -e "
  const { hungShards, slowShards } = await import('$HERE/remote-queue.mjs');
  const min = 60000, at = 100 * min, iso = (t) => new Date(t).toISOString();
  const step = (name, status) => ({ name, status });
  const job = (n, ago, steps, more = {}) => ({ name: 'play (' + n + ')', status: 'in_progress', startedAt: iso(at - ago * min), steps, ...more });
  const setup = [step('Run actions/checkout@v7', 'in_progress'), step('play', 'pending')];
  const hung = hungShards([
    job(0, 7, setup), job(1, 5, setup), job(2, 40, [step('play', 'in_progress')]),
    job(3, 40, [step('Run node scripts/remote-balance.mjs ci shard \"\$SHARD\"', 'completed')]),
    job(4, 40, []), job(5, 40, setup, { status: 'queued' }), { ...job(6, 40, setup), name: 'join' },
  ], at).map((j) => j.name);
  const done = (n, mins) => job(n, 60, [], { status: 'completed', conclusion: 'success', completedAt: iso(at - (60 - mins) * min) });
  console.log(hung.join(), JSON.stringify(slowShards([done(0, 10), done(1, 20), job(2, 36, []), job(3, 34, [])], at)), slowShards([job(2, 90, [])], at).length);
")"
[ "$said" = 'play (0) [{"name":"play (2)","mins":36,"longest":20}] 0' ] || fail "hung and slow shards: $said"

# A run holds only the shards it has still to finish.
said="$(node --input-type=module -e "
  const { shardsHeld } = await import('$HERE/remote-queue.mjs');
  const play = (...s) => s.map((status, i) => ({ name: 'play (' + i + ')', status }));
  const plan = { name: 'plan', status: 'completed' };
  const held = async (title, jobs, status = 'in_progress') => shardsHeld(async (a) => {
    if (a[1] === 'list') return JSON.stringify([{ databaseId: 1, status, displayTitle: title }]);
    if (!jobs) throw new Error('HTTP 502');
    return JSON.stringify({ jobs });
  });
  console.log([
    await held('balance n3-a', [plan, ...play('completed', 'in_progress', 'queued')]),
    await held('balance n3-a', [plan, ...play('completed', 'completed', 'completed'), { name: 'join', status: 'in_progress' }]),
    await held('balance n3-a', [plan], 'queued'),
    await held('balance n8-a', [plan, ...play('completed', 'completed')]),
    await held('balance n14-a', [plan, ...play(...Array(6).fill('completed'), ...Array(14).fill('queued'))]),
    await held('balance n3-a', null),
    await held('balance', [plan]),
    await held('balance n3-a', [], 'completed'),
  ].join(' '));
")"
[ "$said" = "2 0 3 6 14 3 14 0" ] || fail "the shards a run still holds: $said"

# Past its deadline a place is given up; an interrupted wait gives up its place too.
reset 14; take k 7 '' 200; wait $!
[ "$(order)" = gave-up ] && [ "$(places)" = 0 ] || fail "past its deadline the place is given up: $(order), $(places) left"
take l 7; l=$!; until_grep 'wants 7' "$tmp/l.log"; kill -TERM "$l"; wait "$l" 2>/dev/null
reset 0; take m 14; wait $!; [ "$(order)" = m ] && [ "$(places)" = 0 ] || fail "an interrupted wait holds nothing: $(order), $(places) left"

# A dead process's place, or one whose pid now belongs to another, does not hold the line; more than 14
# shards takes 14.
reset 0; : >"$HITL_REMOTE_QUEUE/000000000000001-999999999-1"; : >"$HITL_REMOTE_QUEUE/000000000000002-$$-1"
take n 20; wait $!; [ "$(order)" = n ] && [ "$(places)" = 0 ] && [ "$(cat "$tmp/running")" = 14 ] || fail "dead places are cleared: $(order), $(places) left"
# A place that does not say what it wants counts as wanting every shard.
sleep 30 & s=$!
: >"$HITL_REMOTE_QUEUE/000000000000003-$s-$(awk '{print $22}' "/proc/$s/stat")"
reset 1; export HITL_REMOTE_QUEUE_PASS=0; take o 1; o=$!; until_grep 'held for a run ahead' "$tmp/o.log" || fail "a silent place wants them all: $(cat "$tmp/o.log")"
kill "$s"; wait "$s" 2>/dev/null; wait "$o"

# A call that hits GitHub's API limit waits for the reset and runs again, and the wait is taken off the
# clock the deadlines read. Any other failure comes straight back.
said="$(node --input-type=module -e "
  const { throughLimit, now } = await import('$HERE/remote-queue.mjs');
  const t = Date.now(), c = now(); let calls = 0;
  const got = await throughLimit(() => { if (++calls < 3) throw Object.assign(new Error('Command failed'), { stderr: 'HTTP 403: API rate limit exceeded' }); return 'ran'; }, () => Date.now() + 300, () => {});
  const other = await throughLimit(() => { throw new Error('HTTP 404'); }, () => 0).catch((e) => e.message);
  console.log(got, calls, Date.now() - t >= 600, now() - c < 300, other);
")"
[ "$said" = "ran 3 true true HTTP 404" ] || fail "the API limit is waited out: $said"

# With a floor under what it asks, a run takes the free shards; below the floor it waits.
cat >"$tmp/least.mjs" <<JS
import { readFileSync } from 'node:fs';
import { takeTurn } from '$HERE/remote-queue.mjs';
const [need, min] = process.argv.slice(2).map(Number);
const leave = await takeTurn(() => Number(readFileSync('$tmp/running', 'utf8')), need, { min });
console.log('got', leave.shards);
JS
running 8; said="$(timeout 30 node "$tmp/least.mjs" 12 6)"
[[ "$said" == *"6 of 14 shards free, so this run takes 6 instead of 12"*"got 6"* ]] || fail "it takes what is free: $said"
running 9; timeout 30 node "$tmp/least.mjs" 12 6 >"$tmp/least.log" & p=$!
until_grep 'not started yet, waiting for a turn: 1st in line, wants 12 of 14 shards, 5 free' "$tmp/least.log" || fail "under its floor it waits: $(cat "$tmp/least.log")"
running 0; wait "$p"; grep -q 'got 12' "$tmp/least.log" || fail "with room it takes all it asked: $(cat "$tmp/least.log")"

grep -q 'max-parallel: 14' "$HERE/../.github/workflows/balance.yml" || fail "the workflow plays at most 14 shards at once"
[ $fails -eq 0 ] && echo "remote-queue: all cases pass"
exit $fails
