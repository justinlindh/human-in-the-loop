# Machine-wide capacity for local CI runs. Source it, then:
#   ci_slot_take <fd>        wait for one of HITL_CI_SLOTS (default 3) run slots and hold it on <fd>,
#                            after any quiet window (scripts/lib/quiet.sh) ends;
#                            says on stderr while it waits; exit status 75 when CI_RUN_WAIT (default
#                            7200) seconds pass without one
#   ci_runs_going            how many run slots are held right now (the caller's own included)
#   vitest_workers <cores> <load> <runs>
#                            vitest workers for one run: the cores the load leaves free, shared among
#                            the runs going, at least 2 and at most a third of the cores
#   infra_failure <log> <seconds>
#                            prints why a failed step looks like the machine's fault, not the code's
#                            (nothing, and exit 1, when it doesn't)
# Slot files live in HITL_LOCK_DIR, next to the render locks.
# A quiet window (scripts/lib/quiet.sh) holds new runs back until it ends.
declare -F quiet_wait >/dev/null || source "$(dirname "${BASH_SOURCE[0]}")/quiet.sh"
ci_slot_dir() { echo "${HITL_LOCK_DIR:-$HOME/.cache/hitl-ci}"; }
ci_slot_count() { echo "${HITL_CI_SLOTS:-3}"; }

ci_slot_take() {
  local fd="$1" dir n i waited=0 said=0 max="${CI_RUN_WAIT:-7200}"
  dir="$(ci_slot_dir)"; n="$(ci_slot_count)"; mkdir -p "$dir"
  while :; do
    quiet_wait ci-local
    for i in $(seq 1 "$n"); do
      eval "exec $fd>\"\$dir/ci-run-$i.lock\""
      if flock -n "$fd"; then
        # A window asked for between the wait and the take: give the slot back and wait for it.
        if quiet_blocks; then eval "exec $fd>&-"; break; fi
        [ $said = 1 ] && echo "ci-local: got CI run slot $i after ${waited}s" >&2
        CI_SLOT="$i"; CI_SLOT_WAITED="$waited"
        return 0
      fi
      eval "exec $fd>&-"
    done
    [ $said = 1 ] || { echo "ci-local: waiting for a CI run slot (all $n taken; at most $n runs at once on this machine)" >&2; said=1; }
    [ "$waited" -ge "$max" ] && { echo "ci-local: no CI run slot after ${waited}s" >&2; return 75; }
    sleep "${CI_SLOT_POLL:-5}"; waited=$(( waited + ${CI_SLOT_POLL:-5} ))
  done
}

ci_runs_going() {
  local dir n i held=0
  dir="$(ci_slot_dir)"; n="$(ci_slot_count)"
  for i in $(seq 1 "$n"); do
    [ -e "$dir/ci-run-$i.lock" ] || continue
    flock -n "$dir/ci-run-$i.lock" true 2>/dev/null || held=$(( held + 1 ))
  done
  echo "$held"
}

# vitest_workers <cores this run may use> <load1> <CI runs going> [<the machine's cores>]
# The load average covers the whole machine, so the free cores are counted against all of them.
vitest_workers() {
  awk -v c="$1" -v l="$2" -v r="$3" -v m="${4:-$1}" 'BEGIN {
    if (r < 1) r = 1
    free = m - l; w = int(free / r); cap = int(c / 3)
    if (w > cap) w = cap
    if (w < 2) w = 2
    print w
  }'
}

# Signatures of a machine out of something (disk, memory, GPU, network), as the browsers, git and node report
# it. Only a log's last INFRA_TAIL lines (default 40) count, where a tool reports why it stopped, so
# the same words inside ordinary test output above an assertion don't turn a code failure into one.
INFRA_RE='ERR_INSUFFICIENT_RESOURCES|ENOSPC|No space left on device|unable to write file|Cannot allocate memory|ENOMEM|asked for the GPU but got no WebGL2|Error creating WebGL context|Could not create a WebGL context|WebGL context could not be created|GPU process (exited|crashed|isn.t usable)|CONTEXT_LOST_WEBGL|THREE\.WebGLRenderer: Context Lost|\[hitl\] webglcontextlost|GPU memory still under [0-9]+ MiB free|MiB of GPU memory free after [0-9]+s, held by other programs|signal=SIGTRAP|no (software render lock|CI run slot) after|net::ERR_(NETWORK_CHANGED|INTERNET_DISCONNECTED|CONNECTION_RESET|CONNECTION_TIMED_OUT)|golden-refs: could not fetch'
infra_failure() {
  local log="$1" secs="$2" hit tail
  tail="$(tail -n "${INFRA_TAIL:-40}" "$log" 2>/dev/null)"
  hit="$(grep -m1 -oE "$INFRA_RE" <<<"$tail")"
  # three.js prints "Shader Error n - VALIDATE_STATUS" for every failed program, a GLSL compile error
  # included. It is the machine's (a lost context) only when the compiler gave no line of its own.
  if [ -z "$hit" ] && ! grep -qE 'ERROR: [0-9]+:[0-9]+' <<<"$tail"; then
    hit="$(grep -m1 -oE 'Shader Error [0-9]+ - VALIDATE_STATUS' <<<"$tail")"
  fi
  # A dev server of ours that did not hand a module to the page. It is looked for in the whole log, since
  # the page says so when it loads and the test reports long afterwards. A file that is really broken
  # fails the retry too.
  if [ -z "$hit" ] && grep -qE 'Failed to fetch dynamically imported module: https?://(localhost|127\.0\.0\.1)[:/]' "$log" 2>/dev/null; then
    hit="a module did not load from the local dev server"
  fi
  if [ -n "$hit" ]; then echo "$hit"; return 0; fi
  if [ "$secs" -le 1 ] && ! grep -q '[^[:space:]]' "$log" 2>/dev/null; then echo "failed in ${secs}s with no output"; return 0; fi
  return 1
}
