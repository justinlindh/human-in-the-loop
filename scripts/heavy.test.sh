#!/usr/bin/env bash
# Cases for scripts/heavy.sh. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
export HITL_HEAVY_DIR="$tmp/heavy" HITL_HEAVY_POLL=1 HITL_HEAVY_SLOTS=1 HITL_HEAVY_LOAD=100000
h() { bash "$HERE/heavy.sh" "$@"; }
# Nothing here is judged by how long it took: a case waits for what it needs (the limit of a minute only ends
# a broken run) and reads the order things happened in from marks the jobs leave.
until_true() { for _ in $(seq 600); do "$@" && return; sleep 0.1; done; fail "waited a minute for: $*"; }
# hold: a job that keeps a slot until "$tmp/go" appears, started and holding when this returns.
hold() {
  rm -f "$tmp/go" "$tmp/on"
  h -- bash -c ": holder; touch '$tmp/on'; for _ in \$(seq 600); do [ -e '$tmp/go' ] && exit; sleep 0.2; done" >/dev/null 2>&1 & holder=$!
  until_true test -e "$tmp/on"
}

out="$(h -- bash -c 'exit 3')"; rc=$?
[ $rc -eq 3 ] && grep -q 'heavy: exit 3 after' <<<"$out" || fail "the command's exit code passes through: $rc $out"
out="$(h --timeout 1 -- sleep 5)"; rc=$?
[ $rc -eq 124 ] || fail "a command past its limit exits 124: $rc"
h 2>/dev/null; [ $? -eq 2 ] || fail "no command exits 2"
# The command is `nice` itself, not a shell: a process manager that renices shells by name can move a
# bash child after it starts.
out="$(h -- nice 2>&1)"; n="$(grep -E '^-?[0-9]+$' <<<"$out" | head -n 1)"
[ "${n:-0}" -ge 10 ] 2>/dev/null || fail "the command runs at nice 10 or more: got [${n:-}] from: $out"

# One slot: a second job waits for the first, and a third gives up at --wait-max.
hold
h -- bash -c "[ -e '$tmp/go' ] && echo after || echo before" >"$tmp/second" 2>&1 & second=$!
until_true grep -qs 'waiting for a heavy-job slot' "$tmp/second"
sleep 1.2; touch "$tmp/go"
wait "$second"; rc=$?; wait "$holder"
[ $rc -eq 0 ] && grep -qx after "$tmp/second" && grep -q 'heavy: got slot 1 after' "$tmp/second" || fail "a second job waits for the slot: rc $rc $(cat "$tmp/second")"
hold
out="$(h --wait-max 1 -- true)"; rc=$?
[ $rc -eq 75 ] && grep -q 'no slot after 1s' <<<"$out" || fail "waiting past --wait-max exits 75: $rc $out"
touch "$tmp/go"; wait "$holder"

# Two slots run side by side: each job ends only once it has seen the other running.
export HITL_HEAVY_SLOTS=2
meet() { h -- bash -c "touch '$tmp/in-$1'; for _ in \$(seq 600); do [ -e '$tmp/in-$2' ] && exit 0; sleep 0.1; done; exit 1" >/dev/null 2>&1; }
meet a b & a=$!; meet b a & b=$!
wait "$a"; rca=$?; wait "$b"; rcb=$?
[ $rca -eq 0 ] && [ $rcb -eq 0 ] || fail "two slots run two jobs at once: $rca $rcb"

# A load above the ceiling holds the slot for at most HITL_HEAVY_QUIET, then the command runs anyway.
s=$(date +%s); out="$(HITL_HEAVY_LOAD=0 HITL_HEAVY_QUIET=2 h -- true)"; rc=$?; held=$(( $(date +%s) - s ))
[ $rc -eq 0 ] && [ "$held" -ge 2 ] && grep -q 'for the load to drop' <<<"$out" || fail "a busy machine holds the job, then it runs: rc $rc after ${held}s: $out"

# The limit is said at the start, and job.sh's given limit is taken on.
unset HITL_JOB_TIMEOUT HITL_JOB_TIMEOUT_GIVEN HITL_JOB_STARTED HITL_HEAVY_PRIORITY
out="$(h -- true)"; grep -q 'may run 3600s' <<<"$out" || fail "the limit is printed: $out"
J="$HERE/tools/job.sh"; export HITL_JOBS_DIR="$tmp/jobs"
out="$(bash "$J" run long --timeout 14000 -- bash "$HERE/heavy.sh" -- true)"; grep -q 'may run 14000s' <<<"$out" && ! grep -q warning <<<"$out" || fail "job.sh --timeout is passed on: $out"
out="$(bash "$J" run plain -- bash "$HERE/heavy.sh" -- true)"; grep -q 'may run 3600s' <<<"$out" && ! grep -q warning <<<"$out" || fail "job.sh's default passes nothing on: $out"
out="$(bash "$J" run short -- bash "$HERE/heavy.sh" --timeout 14000 -- true)"; grep -q 'warning: job.sh stops this job' <<<"$out" || fail "a longer limit than job.sh's is warned about: $out"

# Turns, with one slot. Each job appends its name when it runs.
export HITL_HEAVY_SLOTS=1
log="$tmp/order"
# queue <name> [heavy.sh options]: starts a job and returns once it has its place in line.
pids=()
queue() {
  local name="$1"; shift
  bash "$HERE/heavy.sh" "$@" -- bash -c "echo $name >>'$log'; sleep 0.3" >"$tmp/$name.out" 2>&1 & pids+=($!)
  for _ in $(seq 600); do [ -n "$(find "$HITL_HEAVY_DIR/queue" -name "*.${pids[-1]}")" ] && return; sleep 0.1; done
  fail "$name never joined the line"
}
hold
queue a; queue b; queue rev --priority review; queue rel --priority release
out="$(h --status)"
grep -Eq '^slot 1: held [0-9]+s \[ordinary\], pid [0-9]+ in [^:]+: .*: holder' <<<"$out" || fail "status names the holder: $out"
[ "$(grep -o '^waiting [0-9]*s \[[a-z]*\]' <<<"$out" | grep -o '\[.*' | tr '\n' ' ')" = "[priority] [priority] [ordinary] [ordinary] " ] || fail "status lists waiters in turn order: $out"
touch "$tmp/go"; wait "$holder" "${pids[@]}"
[ "$(tr '\n' ' ' <"$log")" = "rev rel a b " ] || fail "review and release go first, then the order asked: $(cat "$log")"
out="$(h --status)"; grep -q '^slot 1: free' <<<"$out" && grep -q 'nothing waiting' <<<"$out" || fail "status of an idle queue: $out"

# An ordinary job gets a turn after two priority ones in a row.
: >"$log"; pids=()
hold
export HITL_HEAVY_STREAK=2
queue a; queue r1 --priority review; queue r2 --priority review; queue r3 --priority review
touch "$tmp/go"; wait "$holder" "${pids[@]}"
[ "$(tr '\n' ' ' <"$log")" = "r1 r2 a r3 " ] || fail "an ordinary job still gets a turn: $(cat "$log")"
unset HITL_HEAVY_STREAK

# A waiter that was killed loses its place; one that gave up leaves none behind.
: >"$log"; pids=()
hold
queue dead; kill -9 "${pids[0]}"; wait "${pids[0]}" 2>/dev/null; queue next
touch "$tmp/go"; wait "$holder" "${pids[1]}"
[ "$(cat "$log")" = next ] || fail "a killed waiter doesn't block the line: $(cat "$log")"
[ -z "$(find "$HITL_HEAVY_DIR/queue" -type f)" ] || fail "no tickets are left behind"

# The environment marks a job as well as the flag, and a bad value or option is refused.
out="$(HITL_HEAVY_PRIORITY=release h -- true)"; grep -q 'release priority' <<<"$out" || fail "HITL_HEAVY_PRIORITY: $out"
h --priority urgent -- true 2>/dev/null; [ $? -eq 2 ] || fail "an unknown priority exits 2"
h --prio review -- true 2>/dev/null; [ $? -eq 2 ] || fail "an unknown option exits 2"

# A job holding a slot through an older script (the lock and nothing else) is respected.
rm -f "$tmp/go" "$tmp/on"
( exec 8>"$HITL_HEAVY_DIR/slot-1.lock"; flock 8; touch "$tmp/on"; for _ in $(seq 600); do [ -e "$tmp/go" ] && exit; sleep 0.1; done ) & old=$!
until_true test -e "$tmp/on"
h --priority review -- bash -c "[ -e '$tmp/go' ] && echo after || echo before" >"$tmp/newer" 2>&1 & newer=$!
until_true grep -qs 'waiting for a heavy-job slot' "$tmp/newer"
touch "$tmp/go"; wait "$newer" "$old"
grep -qx after "$tmp/newer" || fail "an older script's lock is honored: $(cat "$tmp/newer")"

# A waiter whose place is removed takes it again, in the same turn, and runs.
retaken() { for _ in $(seq 150); do grep -q 'took it again' "$tmp/$1.out" && return; sleep 0.2; done; }
: >"$log"; pids=()
hold
queue a; queue b
rm "$HITL_HEAVY_DIR"/queue/*."${pids[0]}"
retaken a; touch "$tmp/go"
wait "$holder" "${pids[@]}"
[ "$(tr '\n' ' ' <"$log")" = "a b " ] && grep -q 'took it again' "$tmp/a.out" || fail "a waiter survives losing its place file: $(cat "$log" "$tmp/a.out")"

# The same with the whole queue folder gone. That takes the slot lock with it, so the waiter may run
# while the holder still does.
: >"$log"; pids=()
hold
queue a --wait-max 30
rm -rf "$HITL_HEAVY_DIR"
wait "${pids[0]}"; rc=$?
touch "$tmp/go"; wait "$holder"
[ $rc -eq 0 ] && [ "$(cat "$log")" = a ] && grep -q 'took it again' "$tmp/a.out" || fail "a waiter survives losing the queue folder: rc $rc $(cat "$log" "$tmp/a.out")"

[ $fails -eq 0 ] && echo "heavy: all cases pass"
exit $fails
