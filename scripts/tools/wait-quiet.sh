#!/usr/bin/env bash
# Waits for the machine to have cores to spare, then exits 0 or runs the command. Use this instead of a
# hand-written loop on the load average: load also counts processes waiting on disk, so it can stay high
# with cores idle. This reads busy cores from /proc/stat (iowait counts as idle).
#   scripts/tools/wait-quiet.sh [--max <s>] [-- <command> [args...]]
#       For work whose result does not depend on speed (sweeps, seeded runs, stepped captures, tests):
#       waits at most 10 minutes (--max, HITL_WAIT_MAX), then goes ahead anyway.
#   scripts/tools/wait-quiet.sh --timing [-- <command> [args...]]
#       For frame-time and other timing measurements only: a time taken under load is wrong, so after the
#       same 10 minutes (--max or HITL_WAIT_MAX to queue longer) it runs nothing and exits 75. While the
#       command runs it holds a shared lock on timing.lock in HITL_LOCK_DIR (~/.cache/hitl-ci).
# Quiet means fewer than HITL_WAIT_BUSY cores busy (default: three quarters of them), counting only the
# cores this run may use: a free core it cannot run on is no help to it. It says on stderr how long it
# waited. With a command, the exit status is the command's. Bad usage exits 2.
# A look that reads nothing, or counters that did not move, says nothing about the load: it looks again, as
# on a busy machine. Only where the stat file cannot be read at all does it run without waiting.
# Env: HITL_WAIT_POLL (seconds between looks, 15), HITL_WAIT_SAMPLE (seconds each look measures, 2),
# HITL_WAIT_SAY (seconds between --timing notices, 600), HITL_WAIT_STAT and HITL_WAIT_STATUS
# (files read for /proc/stat and /proc/self/status).
set -uo pipefail

usage() { echo "usage: scripts/tools/wait-quiet.sh [--timing] [--max <s>] [-- <command> [args...]]" >&2; exit 2; }
timing=0; max="${HITL_WAIT_MAX:-600}"
while [ $# -gt 0 ]; do
  case "$1" in
    --timing) timing=1; shift ;;
    --max) [ $# -ge 2 ] || usage; max="$2"; shift 2 ;;
    -h|--help) sed -n '2,/^set -uo/p' "$0" | grep '^#' | sed 's/^# \{0,1\}//'; exit 0 ;;
    --) shift; break ;;
    *) usage ;;
  esac
done
[[ "$max" =~ ^[0-9]+$ ]] || usage

stat="${HITL_WAIT_STAT:-/proc/stat}"
sample="${HITL_WAIT_SAMPLE:-2}"; poll="${HITL_WAIT_POLL:-15}"; say="${HITL_WAIT_SAY:-600}"
status="${HITL_WAIT_STATUS:-/proc/self/status}"
# "<total> <idle + iowait> <cores>" of the cores this run may use; nothing when the file does not read as
# /proc/stat. Where the list names every core in the file, or none, the file's totals are used.
ticks() {
  awk -v list="$(awk '/^Cpus_allowed_list:/ { print $2 }' "$status" 2>/dev/null)" '
    BEGIN { k = split(list, r, ","); for (i = 1; i <= k; i++) { if (split(r[i], e, "-") < 2) e[2] = e[1]; for (c = e[1] + 0; c <= e[2] + 0; c++) may[c] = 1 } }
    $1 == "cpu" { for (i = 2; i <= 9; i++) t += $i; q = $5 + $6 }
    $1 ~ /^cpu[0-9]+$/ { n++; if ((substr($1, 4) + 0) in may) { m++; for (i = 2; i <= 9; i++) mt += $i; mq += $5 + $6 } }
    END { if (m && m < n) { t = mt; q = mq; n = m } if (t && n) printf "%.0f %.0f %d\n", t, q, n }' "$stat" 2>/dev/null
}
# Sets busy and cores; fails when they cannot be measured.
look() {
  local a b t0 q0 t1 q1 _
  a="$(ticks)"; [ -n "$a" ] || return 1
  sleep "$sample"
  b="$(ticks)"; [ -n "$b" ] || return 1
  read -r t0 q0 _ <<<"$a"; read -r t1 q1 cores <<<"$b"
  [ "$t1" -gt "$t0" ] || return 1
  busy=$(( ((t1 - t0 - (q1 - q0)) * cores + (t1 - t0) / 2) / (t1 - t0) ))
}

t0=$SECONDS; said=0; next=$say
while :; do
  if look; then
    limit="${HITL_WAIT_BUSY:-$(( (cores * 3 + 3) / 4 ))}"
    [ "$busy" -ge "$limit" ] || break
    now="$busy of $cores cores busy"; still="still $now"; goal="waiting for under $limit"
  elif [ -r "$stat" ]; then
    now="no reading of the busy cores"; still="$now"; goal="looking again"
  else
    break
  fi
  waited=$((SECONDS - t0))
  if [ "$waited" -ge "$max" ]; then
    if [ "$timing" = 1 ]; then
      echo "wait-quiet: $still after ${waited}s, so the timing run did not start. Run it when the machine is quiet, or set --max or HITL_WAIT_MAX to queue longer." >&2
      exit 75
    fi
    echo "wait-quiet: $still after ${waited}s; going ahead" >&2
    break
  fi
  if [ $said = 0 ]; then
    echo "wait-quiet: $now, $goal" >&2; said=1
  elif [ "$timing" = 1 ] && [ "$waited" -ge "$next" ]; then
    echo "wait-quiet: still waiting after ${waited}s ($now)" >&2; next=$((next + say))
  fi
  sleep "$poll"
done
[ $said = 1 ] && echo "wait-quiet: waited $((SECONDS - t0))s" >&2
[ $# -gt 0 ] || exit 0
if [ "$timing" = 1 ]; then
  # The command inherits the lock, so it is held for as long as the measurement runs.
  dir="${HITL_LOCK_DIR:-$HOME/.cache/hitl-ci}"
  mkdir -p "$dir" && exec 8>>"$dir/timing.lock" && flock -s 8
fi
exec "$@"
