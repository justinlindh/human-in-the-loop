#!/usr/bin/env bash
# Cases for scripts/lib/quiet.sh (the quiet window) and the waits that honour it, in a private lock
# directory. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
pids=()
cleanup() { for p in ${pids[@]+"${pids[@]}"}; do kill "$p" 2>/dev/null; done; rm -rf "$tmp"; }
trap cleanup EXIT
export HITL_LOCK_DIR="$tmp/locks" HITL_TIMINGS="$tmp/timings.jsonl" QUIET_POLL=0.2 QUIET_LOAD=100000 HITL_CI_SLOTS=2
export CI_WORKTREE_ROOT="$tmp/ci"
mkdir -p "$HITL_LOCK_DIR" "$CI_WORKTREE_ROOT/main-guard"
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
Q="$HERE/lib/quiet.sh"

# No case depends on how fast the machine is: each waits for the thing it needs (60 s at most), and
# order is read from marks rather than from elapsed time.
until_true() { local _; for _ in $(seq 1 600); do eval "$1" && return 0; sleep 0.1; done; return 1; }
locked() { ! flock -n "$1" true; }
# A window's command: says it is held, keeps the window until <go> exists, then marks it as over.
hold() { echo "touch '$tmp/$1'; for _ in \$(seq 1 1200); do [ -e '$tmp/$2' ] && break; sleep 0.1; done"; }
# Writes whether the window's command had finished, for a waiter that just got through.
order() { echo "if [ -e '$tmp/$1' ]; then echo after; else echo before; fi >'$tmp/$2'"; }

# A window runs its command with the holder marked, logs its timings and cleans up.
out="$(bash "$Q" run --minutes 1 -- bash -c 'echo "holder=$HITL_QUIET_HOLDER"' 2>&1)"; rc=$?
[ $rc -eq 0 ] || fail "a window should run its command (rc $rc: $out)"
grep -qE '^holder=[0-9]+$' <<<"$out" || fail "the command should see HITL_QUIET_HOLDER (got: $out)"
grep -q 'waited [0-9]*s for the machine to drain' <<<"$out" || fail "the window should say how long it waited (got: $out)"
grep -q '"kind":"quiet".*"wait_s":[0-9]*.*"held_s":[0-9]*' "$HITL_TIMINGS" || fail "the window should log kind=quiet with wait_s and held_s"
[ -e "$HITL_LOCK_DIR/quiet.request" ] && fail "the request should be gone after the window"
[ "$(bash "$Q" status)" = none ] || fail "status should say none after the window"

# The command's own exit status comes back.
bash "$Q" run -- false 2>/dev/null; rc=$?
[ $rc -eq 1 ] || fail "a failing command's status should come back (rc $rc)"

# A third window within 24 hours is refused with exit 3.
out="$(bash "$Q" run -- true 2>&1)"; rc=$?
[ $rc -eq 3 ] && grep -q 'refused' <<<"$out" || fail "a third window in a day should be refused with exit 3 (rc $rc: $out)"
: >"$HITL_LOCK_DIR/quiet.history"

# No window while a release or main guard run holds the guard lock; one again once it is free.
flock -o "$CI_WORKTREE_ROOT/main-guard/guard.lock" sleep 30 & pids+=($!)
until_true "locked '$CI_WORKTREE_ROOT/main-guard/guard.lock'" || fail "the guard lock was never taken"
out="$(bash "$Q" run -- true 2>&1)"; rc=$?
[ $rc -eq 3 ] && grep -q 'release or main guard run' <<<"$out" || fail "a window during a release should be refused with exit 3 (rc $rc: $out)"
kill "${pids[-1]}" 2>/dev/null; wait "${pids[-1]}" 2>/dev/null
out="$(bash "$Q" run -- true 2>&1)"; rc=$?
[ $rc -eq 0 ] || fail "a window should open once the guard lock is free (rc $rc: $out)"
: >"$HITL_LOCK_DIR/quiet.history"

# The window waits for running CI to drain, and gives up with exit 4 and the reason.
# flock -o keeps the lock in flock itself, so killing it frees the slot.
flock -o "$HITL_LOCK_DIR/ci-run-1.lock" sleep 30 & pids+=($!)
until_true "locked '$HITL_LOCK_DIR/ci-run-1.lock'" || fail "the CI slot lock was never taken"
out="$(QUIET_DRAIN_WAIT=1 bash "$Q" run -- true 2>&1)"; rc=$?
[ $rc -eq 4 ] && grep -q '1 CI run(s) going' <<<"$out" || fail "an undrained machine should give exit 4 with the reason (rc $rc: $out)"
kill "${pids[-1]}" 2>/dev/null; wait "${pids[-1]}" 2>/dev/null
: >"$HITL_LOCK_DIR/quiet.history"

# While a window is held, a CI slot and a software render wait for it; the window's own run doesn't.
bash "$Q" run --minutes 5 -- bash -c "$(hold held go); source '$Q'; quiet_wait inner && touch '$tmp/inner-ok'; touch '$tmp/over'" 2>/dev/null & pids+=($!)
until_true "[ -e '$tmp/held' ]" || fail "the window never opened"
st="$(bash "$Q" status)"; h="$(cut -d' ' -f1 "$HITL_LOCK_DIR/quiet.request")"
[ "$st" = "quiet window held by PID $h" ] || fail "status should name the holder once (got: $st)"
( source "$HERE/lib/ci-capacity.sh"; ci_slot_take 5 2>"$tmp/slot.err" && eval "$(order over slot)" ) &
slot_pid=$!
until_true "[ -e '$tmp/slot' ] || grep -q 'waiting for the quiet window' '$tmp/slot.err' 2>/dev/null"
[ -e "$tmp/slot" ] && fail "a CI slot should wait while the window is held"
touch "$tmp/go"
wait "$slot_pid"
[ "$(cat "$tmp/slot" 2>/dev/null)" = after ] || fail "the CI slot should be taken once the window ends (got: $(cat "$tmp/slot" 2>/dev/null))"
[ -e "$tmp/inner-ok" ] || fail "the window's own command should pass quiet_wait"
wait "${pids[-1]}" 2>/dev/null

# A window whose holder died no longer holds anything back.
echo "999999 $(date +%s) 20" >"$HITL_LOCK_DIR/quiet.request"
( source "$Q"; quiet_wait test ) 2>/dev/null & w=$!
until_true "! kill -0 $w 2>/dev/null" || { fail "a dead holder's window should not hold anything back"; kill "$w"; }
[ -e "$HITL_LOCK_DIR/quiet.request" ] || fail "a dead holder's request is left for the next window to overwrite"

# with-render-lock --software waits for a window too.
: >"$HITL_LOCK_DIR/quiet.history"
bash "$Q" run --minutes 5 -- bash -c "$(hold held2 go2); touch '$tmp/over2'" 2>/dev/null & pids+=($!)
until_true "[ -e '$tmp/held2' ]" || fail "the window never opened"
RENDER_LOCK_WAIT=120 bash "$HERE/with-render-lock.sh" --software bash -c "$(order over2 render)" 2>"$tmp/render.err" & render_pid=$!
until_true "[ -e '$tmp/render' ] || grep -q 'waiting for the quiet window' '$tmp/render.err' 2>/dev/null"
touch "$tmp/go2"
wait "$render_pid"
[ "$(cat "$tmp/render" 2>/dev/null)" = after ] || fail "a software render should wait for the window (got: $(cat "$tmp/render" 2>/dev/null))"
wait "${pids[-1]}" 2>/dev/null

# A stop signal stops the command and releases the window at once, not when the command would end.
: >"$HITL_LOCK_DIR/quiet.history"
bash "$Q" run --minutes 1 -- bash -c "echo \$\$ >'$tmp/child'; exec sleep 30" 2>/dev/null & q=$!
until_true "[ -s '$tmp/child' ]" || fail "the window's command never started"
t0=$SECONDS
kill -TERM "$q"; wait "$q"; rc=$?
[ $((SECONDS - t0)) -lt 25 ] || fail "a stopped window should not wait for its command to end"
[ $rc -eq 143 ] || fail "a stopped window should exit 143 (rc $rc)"
kill -0 "$(cat "$tmp/child")" 2>/dev/null && fail "a stopped window should stop its command"
[ "$(bash "$Q" status)" = none ] || fail "a stopped window should be released"
[ -e "$HITL_LOCK_DIR/quiet.request" ] && fail "a stopped window should remove its request"

# A slot taken just as a window is asked for goes back until the window ends: the taker's first
# wait comes before the window exists, and only the check after the take can catch it.
: >"$HITL_LOCK_DIR/quiet.history"
bash "$Q" run --minutes 5 -- bash -c "$(hold held3 go3); touch '$tmp/over3'" 2>/dev/null & pids+=($!)
until_true "[ -e '$tmp/held3' ]" || fail "the window never opened"
( source "$HERE/lib/ci-capacity.sh"
  eval "real_$(declare -f quiet_wait)"
  quiet_wait() { if [ -z "${first:-}" ]; then first=1; return 0; fi; real_quiet_wait "$@"; }
  ci_slot_take 5 2>"$tmp/race.err" && eval "$(order over3 race)" ) & race_pid=$!
until_true "[ -e '$tmp/race' ] || grep -q 'waiting for the quiet window' '$tmp/race.err' 2>/dev/null"
touch "$tmp/go3"
wait "$race_pid"
[ "$(cat "$tmp/race" 2>/dev/null)" = after ] || fail "a slot taken during a window's request should wait for the window (got: $(cat "$tmp/race" 2>/dev/null))"
wait "${pids[-1]}" 2>/dev/null

[ $fails -eq 0 ] && echo "quiet: all cases pass" || echo "quiet: $fails failing"
[ $fails -eq 0 ]
