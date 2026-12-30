#!/usr/bin/env bash
# Runs one heavy command (a balance or pair run, full tests, a capture, a render batch) through the
# machine's shared heavy-job queue: it waits its turn for one of HITL_HEAVY_SLOTS slots (default 2),
# then for the 1-minute load to drop under HITL_HEAVY_LOAD (default: 0.75 per core), holding the slot,
# for at most HITL_HEAVY_QUIET seconds (default 180) before it runs anyway. The command runs niced (10)
# under `timeout` and its exit code is the script's. It prints its limit, how long it waited, and ends
# with `heavy: exit <code> after <n>s`, so a background wrapper
# (scripts/tools/job.sh run <name> -- scripts/heavy.sh ...) wakes its owner once with the code.
# Turns go in the order asked, except that a review or release check goes ahead of every ordinary job
# still waiting. After HITL_HEAVY_STREAK (3) such jobs in a row, the oldest ordinary job goes next.
# A running job is never stopped.
# Usage: scripts/heavy.sh [--priority review|release] [--timeout <s>] [--wait-max <s>] -- <command...>
#        scripts/heavy.sh --status     who holds each slot, for how long, and who is waiting
#   --priority  take the next free slot; HITL_HEAVY_PRIORITY=review|release does the same
#   --timeout   seconds the command may run (default: job.sh's --timeout if it was given one, else 3600;
#               exit 124)
#   --wait-max  seconds to wait for a slot (default 7200; exit 75)
# Env: HITL_HEAVY_PRIORITY, HITL_HEAVY_SLOTS, HITL_HEAVY_STREAK, HITL_HEAVY_LOAD, HITL_HEAVY_QUIET,
#      HITL_HEAVY_POLL (seconds between looks, 5), HITL_HEAVY_DIR (default ~/.cache/hitl-ci/heavy).
set -uo pipefail
usage="usage: scripts/heavy.sh [--priority review|release] [--timeout <s>] [--wait-max <s>] -- <command...> | --status"
timeout_s=""; wait_max=7200; priority="${HITL_HEAVY_PRIORITY:-}"; status=0
while [ $# -gt 0 ]; do
  case "$1" in
    --timeout) timeout_s="${2:?}"; shift 2 ;;
    --wait-max) wait_max="${2:?}"; shift 2 ;;
    --priority) priority="${2:?}"; shift 2 ;;
    --status) status=1; shift ;;
    --) shift; break ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | grep '^#' | sed 's/^# \{0,1\}//'; exit 0 ;;
    --*) echo "heavy: unknown option $1" >&2; echo "$usage" >&2; exit 2 ;;
    *) break ;;
  esac
done
default_dir="$HOME/.cache/hitl-ci/heavy"
dir="${HITL_HEAVY_DIR:-$default_dir}"; mkdir -p "$dir/queue"
slots="${HITL_HEAVY_SLOTS:-2}"

# The heavy.sh processes using this queue, whichever checkout's script they run.
heavy_pids() {
  local p d args found=" " ppid
  for p in /proc/[0-9]*; do
    p="${p#/proc/}"
    { mapfile -d '' -t args <"/proc/$p/cmdline"; } 2>/dev/null || continue
    [[ "${args[0]:-}" == *bash && "${args[1]:-}" == *heavy.sh ]] || continue
    [[ " ${args[*]} " == *" --status "* ]] && continue
    d="$({ tr '\0' '\n' <"/proc/$p/environ"; } 2>/dev/null | sed -n 's/^HITL_HEAVY_DIR=//p')"
    [ "${d:-$default_dir}" -ef "$dir" ] || continue
    found+="$p "
  done
  # A subshell of one of them has the same command line: count the script once.
  for p in $found; do
    ppid="$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')"
    [[ "$found" == *" $ppid "* ]] || echo "$p"
  done
}
age() { local s="${1:-0}"; if [ "$s" -ge 3600 ]; then echo "$((s / 3600))h$((s % 3600 / 60))m"; elif [ "$s" -ge 60 ]; then echo "$((s / 60))m$((s % 60))s"; else echo "${s}s"; fi; }
# describe <pid>: the checkout it runs in and its command.
describe() {
  local args cmd="" i=2 cwd
  { mapfile -d '' -t args <"/proc/$1/cmdline"; } 2>/dev/null || return 0
  while [ $i -lt ${#args[@]} ]; do [ "${args[$i]}" = -- ] && { cmd="${args[*]:$((i + 1))}"; break; }; i=$((i + 1)); done
  [ -n "$cmd" ] || cmd="${args[*]:2}"
  cwd="$(readlink "/proc/$1/cwd" 2>/dev/null)"
  cmd="${cmd//$'\n'/ }"
  echo "pid $1 in ${cwd##*/}: ${cmd:0:100}"
}

if [ $status = 1 ]; then
  pids="$(heavy_pids)"; holders=" "; now=$(date +%s)
  for f in "$dir"/slot-*.lock; do
    [ -e "$f" ] || continue
    i="${f##*/slot-}"; i="${i%.lock}"
    if flock -n 6 6<"$f"; then echo "slot $i: free"; continue; fi
    holder=""
    for p in $pids; do [ "/proc/$p/fd/8" -ef "$f" ] && { holder="$p"; break; }; done
    if [ -z "$holder" ]; then echo "slot $i: held, by a process whose heavy.sh is gone"; continue; fi
    holders+="$holder "
    ipid=""; since=""; class=""
    [ -r "$dir/slot-$i.info" ] && read -r ipid since class <"$dir/slot-$i.info"
    if [ "$ipid" = "$holder" ]; then held="held $(age $((now - since)))"; else held="started $(age "$(ps -o etimes= -p "$holder" | tr -d ' ')") ago"; class=""; fi
    echo "slot $i: $held${class:+ [$class]}, $(describe "$holder")"
  done
  # Waiters in turn order, then the ones from a checkout whose script keeps no place in the queue.
  listed=" "; n=0
  for t in "$dir"/queue/priority.* "$dir"/queue/ordinary.*; do
    [ -e "$t" ] || continue
    flock -n 6 6<"$t" && continue
    p="${t##*.}"; class="${t##*/}"; class="${class%%.*}"
    echo "waiting $(age "$(ps -o etimes= -p "$p" | tr -d ' ')") [$class], $(describe "$p")"
    listed+="$p "; n=$((n + 1))
  done
  for p in $pids; do
    [[ "$holders$listed" == *" $p "* ]] && continue
    echo "waiting $(age "$(ps -o etimes= -p "$p" | tr -d ' ')") [no place in line: older heavy.sh], $(describe "$p")"
    n=$((n + 1))
  done
  [ $n -gt 0 ] || echo "nothing waiting"
  # The machine's games too, by lane, and GitHub's free places; a queue of its own (a test's) has none.
  pool="$(dirname "$0")/tools/game-pool.mjs"
  if [ -z "${HITL_HEAVY_DIR:-}" ] && [ -f "$pool" ]; then node "$pool" status; fi
  exit 0
fi

[ $# -gt 0 ] || { echo "$usage" >&2; exit 2; }
case "$priority" in
  "") class=ordinary ;;
  review|release) class=priority ;;
  *) echo "heavy: --priority is review or release, not $priority" >&2; exit 2 ;;
esac
# job.sh says what its own limit is and when it started (both cover the wait for a slot).
job_limit="${HITL_JOB_TIMEOUT:-}"; [[ "$job_limit" =~ ^[0-9]+$ ]] || job_limit=""
if [ -z "$timeout_s" ]; then
  if [ -n "$job_limit" ] && [ "${HITL_JOB_TIMEOUT_GIVEN:-0}" = 1 ]; then timeout_s="$job_limit"; else timeout_s=3600; fi
fi
echo "heavy: this command may run ${timeout_s}s (--timeout)${priority:+, $priority priority}"
warned=0
warn_job_limit() {
  [ $warned = 0 ] && [ -n "$job_limit" ] && [[ "$timeout_s" =~ ^[0-9]+$ ]] || return 0
  local left=$(( job_limit - ($(date +%s) - ${HITL_JOB_STARTED:-$(date +%s)}) ))
  [ "$left" -lt $(( timeout_s - 60 )) ] || return 0
  echo "heavy: warning: job.sh stops this job in ${left}s, before the command's ${timeout_s}s limit; give job.sh a longer --timeout (it counts the wait for a slot)"
  warned=1
}
warn_job_limit

poll="${HITL_HEAVY_POLL:-5}"; quiet_max="${HITL_HEAVY_QUIET:-180}"; streak_max="${HITL_HEAVY_STREAK:-3}"
cores="$(nproc 2>/dev/null || echo 4)"
# The load average covers the whole machine, however few of its cores this run may use.
ceiling="${HITL_HEAVY_LOAD:-$(( $(nproc --all 2>/dev/null || echo "$cores") * 3 / 4 ))}"
load1() { cut -d' ' -f1 /proc/loadavg 2>/dev/null | cut -d. -f1; }

# A waiter's place is a file in queue/ that it keeps locked, so a waiter that died is told apart and
# dropped. queue.lock makes reading the line and taking a slot one step.
mine=""
trap '[ -z "$mine" ] || rm -f "$mine"' EXIT
exec 9>"$dir/queue.lock"
flock 9
mine="$dir/queue/$class.$(date +%s%N).$$"
# A blocking lock: --status may be holding the new file for the instant it takes to look at it.
take_place() { exec 7>"$mine"; flock 7; }
take_place
flock -u 9

# Under queue.lock: sets head to the ticket whose turn it is, and ordinary_waiting.
read_line() {
  local t first_priority="" first_ordinary="" streak=0
  for t in "$dir"/queue/priority.* "$dir"/queue/ordinary.*; do
    [ -e "$t" ] || continue
    if [ "$t" != "$mine" ] && flock -n 6 6<"$t"; then rm -f "$t"; continue; fi
    case "${t##*/}" in
      priority.*) [ -n "$first_priority" ] || first_priority="$t" ;;
      *) [ -n "$first_ordinary" ] || first_ordinary="$t" ;;
    esac
  done
  [ -r "$dir/streak" ] && read -r streak <"$dir/streak"
  ordinary_waiting="$first_ordinary"
  head="$first_priority"
  if [ -z "$head" ] || { [ -n "$first_ordinary" ] && [ "${streak:-0}" -ge "$streak_max" ]; }; then head="$first_ordinary"; fi
}

t0=$(date +%s); said=0; got=""
while :; do
  # The queue's files can be removed under a waiter: reopen the lock, and take the same place again.
  mkdir -p "$dir/queue"
  exec 9>"$dir/queue.lock"
  flock 9
  [ -e "$mine" ] || { take_place; echo "heavy: its place in line was removed; took it again"; }
  read_line
  if [ "$head" = "$mine" ]; then
    for i in $(seq 1 "$slots"); do
      exec 8>"$dir/slot-$i.lock"
      if flock -n 8; then got="$i"; break; fi
      exec 8>&-
    done
  fi
  if [ -n "$got" ]; then
    rm -f "$mine"; mine=""
    # The count of priority jobs that have gone ahead of a waiting ordinary one.
    streak=0
    if [ $class = priority ]; then
      read_line
      if [ -n "$ordinary_waiting" ]; then [ -r "$dir/streak" ] && read -r streak <"$dir/streak"; streak=$(( ${streak:-0} + 1 )); fi
    fi
    echo "$streak" >"$dir/streak"
    echo "$$ $(date +%s) ${priority:-ordinary}" >"$dir/slot-$got.info"
    flock -u 9
    break
  fi
  flock -u 9
  [ $said = 1 ] || { echo "heavy: waiting for a heavy-job slot ($slots slots; scripts/heavy.sh --status shows the line)"; said=1; }
  [ $(( $(date +%s) - t0 )) -ge "$wait_max" ] && { echo "heavy: no slot after ${wait_max}s"; exit 75; }
  sleep "$poll" 7>&- 9>&-
done
exec 7>&- 9>&-
waited=$(( $(date +%s) - t0 ))
[ "$waited" -ge 1 ] && echo "heavy: got slot $got after ${waited}s"
q0=$(date +%s)
while [ "$(load1)" -ge "$ceiling" ] && [ $(( $(date +%s) - q0 )) -lt "$quiet_max" ]; do sleep "$poll"; done
held=$(( $(date +%s) - q0 ))
[ "$held" -ge 1 ] && echo "heavy: waited ${held}s for the load to drop under $ceiling (now $(load1))"
warn_job_limit
r0=$(date +%s)
bash "$(dirname "$0")/nice10.sh" timeout "$timeout_s" "$@"; rc=$?
echo "heavy: exit $rc after $(( $(date +%s) - r0 ))s"
exit $rc
