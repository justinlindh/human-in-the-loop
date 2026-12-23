# Sourced by main-guard.sh and release.sh: warms the event index and reused queries for the sim code
# (scripts/events/prewarm.js) after a green run. Nothing waits on the cache for a verdict, so a failure
# is only said and logged.
# prewarm_step <prefix for messages> <checkout> <log>; needs $NICE10, the nice wrapper.
# MAIN_GUARD_PREWARM replaces the command (tests, or `true` to skip it). Returns prewarm's exit code:
# 0 warm, 1 a query unanswered, 2 the index could not be built, 124 killed at its time limit.
prewarm_step() {
  local who="$1" dir="$2" log="$3" rc=0
  if [ -n "${MAIN_GUARD_PREWARM:-}" ]; then (cd "$dir" && bash -c "$MAIN_GUARD_PREWARM") >"$log" 2>&1 || rc=$?
  elif [ -f "$dir/scripts/events/prewarm.js" ]; then (cd "$dir" && timeout 900 bash "$NICE10" node scripts/events/prewarm.js --quiet) >"$log" 2>&1 || rc=$?
  fi
  case $rc in
    0) ;;
    124) echo "$who: prewarm was killed after its time limit (see $log)" ;;
    2) echo "$who: prewarm could not build the event index (see $log)" ;;
    *) echo "$who: prewarm left a query unanswered (see $log)" ;;
  esac
  return $rc
}
