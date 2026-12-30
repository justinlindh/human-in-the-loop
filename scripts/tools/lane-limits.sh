#!/usr/bin/env bash
# What keeps our jobs off half the machine, for the desktop's owner: one half of the processor to run on,
# and low CPU and IO weight against the desktop's 100. A weight alone keeps no core free.
#   lane-limits.sh cpus           the CPUs our jobs may use, as systemd's AllowedCPUs takes them; empty
#                                 on a machine with one core
#   lane-limits.sh apply <unit>   set the limits on a running user unit, until it ends (--runtime)
# The half is made of whole L3 caches where there are two or more, else of whole cores, and leaves CPU 0
# to the rest. HITL_SYSFS names another /sys/devices/system/cpu (tests).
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

case "${1:-}" in
  cpus) [ $# = 1 ] || usage; cpus ;;
  apply)
    [ $# = 2 ] && [ -n "$2" ] || usage
    half="$(cpus)"; rc=0
    # One property each, so a system without one controller still gets the others.
    for p in CPUWeight=20 IOWeight=10 ${half:+"AllowedCPUs=$half"}; do
      systemctl --user set-property --runtime "$2" "$p" || rc=1
    done
    exit $rc ;;
  *) usage ;;
esac
