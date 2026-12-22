# The record of which release-suite steps have passed on a commit, so `scripts/release.sh --resume`
# runs only the rest. Sourced by release.sh, main-guard.sh and ci-local.sh. One line per event in
# $HITL_STEP_LEDGER (one file per commit): <epoch> <run> <env> <step> <result>, tab-separated, where
# result is start, pass, fail, machine (failed on the machine), recovered or retried (passed on a second
# attempt within one run, after a machine failure or any other), or reused.
# A step is reused only when its last pass is newer than its last start or failure, ran with the same
# node, installed packages and delta base, and is under 12 hours old. Anything else runs, and so does
# every step when any line of the file cannot be read as written.
LEDGER_MAX_AGE=43200
# Takes the settings from the environment and removes them from it, so nothing a step starts (the
# tool self-tests run this same code on stand-in suites) can write to or read from this record.
ledger_init() {
  LEDGER="${HITL_STEP_LEDGER:-}"; LEDGER_RUN="${HITL_STEP_RUN:-}"; LEDGER_RESUME="${HITL_STEP_RESUME:-0}"; LEDGER_ENV=""
  unset HITL_STEP_LEDGER HITL_STEP_RUN HITL_STEP_RESUME
}
# ledger_env <tree under test> <delta base or empty>: without an installed-package list nothing is
# recorded as reusable.
ledger_env() {
  local pkgs
  LEDGER_ENV=""
  [ -f "$1/node_modules/.package-lock.json" ] || return 0
  pkgs="$(sha256sum <"$1/node_modules/.package-lock.json" | cut -c1-16)"
  LEDGER_ENV="node=$(node --version),packages=$pkgs,base=${2:-none}"
}
ledger_add() { # <step> <result>
  [ -n "${LEDGER:-}" ] || return 0
  # A line cut off by a killed run stays on its own line, where it keeps reading as broken.
  [ ! -s "$LEDGER" ] || [ -z "$(tail -c 1 "$LEDGER")" ] || echo >>"$LEDGER"
  printf '%s\t%s\t%s\t%s\t%s\n' "$(date +%s)" "$LEDGER_RUN" "${LEDGER_ENV:-unknown}" "$1" "$2" >>"$LEDGER"
}
# A step about to run voids any earlier pass of it, so one cut off in any way runs again.
ledger_start() { ledger_add "$1" start; }
# ledger_done <step> <exit code> [log] [machine]: records a step that just finished. One stopped by a
# signal, or that only printed why it skipped itself, is left out, so it runs again.
ledger_done() {
  [ -n "${LEDGER:-}" ] || return 0
  case "$2" in
    0) if [ -f "${3:-}" ] && [[ "$(head -n 1 "$3")" == skipped:* ]]; then return 0; fi; ledger_add "$1" pass ;;
    130|143) ;;
    *) if [ -n "${4:-}" ]; then ledger_add "$1" machine; else ledger_add "$1" fail; fi ;;
  esac
}
# True when every line of the file is whole.
ledger_readable() { # <file>
  [ -f "$1" ] && [ -r "$1" ] || return 1
  [ -z "$(tail -c 1 "$1")" ] || return 1
  awk -F'\t' 'NF != 5 || $1 !~ /^[0-9]+$/ || $2 == "" || $3 == "" || $4 == "" || $5 !~ /^(start|pass|fail|machine|recovered|retried|reused)$/ { exit 1 }' "$1"
}
# ledger_reuse <step>: when the step needs no run, records that and prints the run that passed it.
ledger_reuse() {
  [ "${LEDGER_RESUME:-0}" = 1 ] && [ -n "${LEDGER_ENV:-}" ] && ledger_readable "${LEDGER:-}" || return 1
  local from
  from="$(awk -F'\t' -v step="$1" -v env="$LEDGER_ENV" -v now="$(date +%s)" -v max="$LEDGER_MAX_AGE" '
    $4 != step { next }
    $5 == "start" || $5 == "fail" || $5 == "machine" { run = "" }
    $5 == "pass" { run = ($3 == env && now - $1 <= max && $1 <= now) ? $2 : "" }
    END { if (run == "") exit 1; print run }' "$LEDGER")" || return 1
  ledger_add "$1" reused
  echo "$from"
}
# The steps whose last failure has no later pass, one per line.
ledger_outstanding() { # <file>
  [ -f "$1" ] || return 0
  awk -F'\t' '$5 == "fail" || $5 == "machine" { bad[$4] = 1 } $5 == "pass" { delete bad[$4] } END { for (s in bad) print s }' "$1" | sort
}
# True when the step's last failure has no later pass. Such a step runs with every check cache off: a
# check that skips itself on a remembered pass has not run.
ledger_failing() { # <step>
  [[ $'\n'"$(ledger_outstanding "${LEDGER:-}")"$'\n' == *$'\n'"$1"$'\n'* ]]
}
# The steps that have failed on the machine twice or more since they last passed, one per line.
ledger_machine_twice() { # <file>
  [ -f "$1" ] || return 0
  awk -F'\t' '$5 == "machine" { n[$4]++ } $5 == "pass" { delete n[$4] } END { for (s in n) if (n[s] > 1) print s }' "$1" | sort
}
# The steps that have failed twice or more on anything but the machine, one per line.
ledger_failed_twice() { # <file>
  [ -f "$1" ] || return 0
  awk -F'\t' '$5 == "fail" { n[$4]++ } END { for (s in n) if (n[s] > 1) print s }' "$1" | sort
}
