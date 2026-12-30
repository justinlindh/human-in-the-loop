#!/usr/bin/env bash
# What keeps our jobs off half the machine, for the desktop's owner: one half of the processor to run on,
# and low CPU and IO weight against the desktop's 100. A weight alone keeps no core free.
#   lane-limits.sh cpus           the CPUs our jobs may use, as systemd's AllowedCPUs takes them; empty
#                                 on a machine with one core
#   lane-limits.sh apply <unit>   set the limits on a running user unit, until it ends (--runtime), and pin
#                                 the CPU affinity of its processes and their descendants to the same half
# The affinity is what holds a program that moves itself into a scope of its own, as Chromium does: the
# unit's limit does not follow it there, and children inherit the affinity.
# The half is made of whole L3 caches where there are two or more, else of whole cores, and leaves CPU 0
# to the rest. HITL_SYSFS and HITL_CGROUPFS name other /sys/devices/system/cpu and /sys/fs/cgroup (tests).
set -uo pipefail
sys="${HITL_SYSFS:-/sys/devices/system/cpu}"
usage() { echo "usage: scripts/tools/lane-limits.sh cpus | apply <unit>" >&2; exit 2; }

# The distinct values of one per-CPU topology file, lowest CPU first.
groups() { cat "$sys"/cpu[0-9]*/"$1" 2>/dev/null | sort -u | sort -n; }

cpus() {
  local all n
  all="$(groups cache/index3/shared_cpu_list)"
  [ "$(grep -c . <<<"$all")" -ge 2 ] || all="$(groups topology/thread_siblings_list)"
  n="$(grep -c . <<<"$all")"
  [ "$n" -ge 2 ] || return 0
  tail -n $((n / 2)) <<<"$all" | paste -sd,
}

# Every process in the unit's cgroup, and every descendant of one wherever it has moved since.
processes() {
  local cg dir
  cg="$(systemctl --user show -p ControlGroup --value "$1")" && [ -n "$cg" ] || return 1
  dir="${HITL_CGROUPFS:-/sys/fs/cgroup}$cg"
  [ -d "$dir" ] || return 1
  # A cgroup lists a process from another PID namespace as 0, which would take in every process.
  awk 'NR==FNR { kids[$2] = kids[$2] " " $1; next }
    $1 > 0 { queue[++n] = $1 }
    END { for (i = 1; i <= n; i++) { p = queue[i]; if (seen[p]++) continue; print p
            m = split(kids[p], k, " "); for (j = 1; j <= m; j++) queue[++n] = k[j] } }' \
    <(ps -eo pid=,ppid=) <(find "$dir" -name cgroup.procs -exec cat {} +)
}

# A process that has ended since it was listed is not a failure.
pin() {
  local pid pids rc=0
  pids="$(processes "$1")" || return 1
  for pid in $pids; do
    taskset -a -c -p "$2" "$pid" >/dev/null 2>&1 || ! kill -0 "$pid" 2>/dev/null || rc=1
  done
  return $rc
}

case "${1:-}" in
  cpus) [ $# = 1 ] || usage; cpus ;;
  apply)
    [ $# = 2 ] && [ -n "$2" ] || usage
    half="$(cpus)"; rc=0
    # One property each, so a system without one controller still gets the others.
    for p in CPUWeight=20 IOWeight=10 ${half:+"AllowedCPUs=$half"}; do
      systemctl --user set-property --runtime "$2" "$p" || rc=1
    done
    [ -z "$half" ] || pin "$2" "$half" || rc=1
    exit $rc ;;
  *) usage ;;
esac
