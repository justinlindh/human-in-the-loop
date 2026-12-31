#!/usr/bin/env bash
# Runs shell commands side by side, each with its own vite dependency cache (HITL_VITE_CACHE), then
# prints each one's output in order under a header. Exits 0 only if every command did.
# Stopped by TERM, INT or HUP (a time limit), it still prints each one's output, the finished ones
# first, and names the ones still running; it then exits 128 plus the signal.
# With HITL_GPU_SHORT=1 (the render lock's word for a card short of memory) the commands run one after
# another instead.
# Usage: scripts/lib/run-parallel.sh <name>=<command> ...
set -uo pipefail
dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
names=(); pids=()

# A part's "<exit> <seconds>", or nothing while it runs. A part the stop itself killed counts as running.
ended() {
  local r s
  read -r r s 2>/dev/null <"$dir/$1.rc" || return 1
  case "$r" in 129|130|137|143) return 1 ;; esac
  echo "$r $s"
}
report() { # <name> <header note>
  echo "==== $1 ($2)"
  cat "$dir/$1.log"
  # A progress line cut off mid-way must not swallow the next header.
  [ -z "$(tail -c1 "$dir/$1.log")" ] || echo
}
stopped() { # <signal> <number>
  trap '' TERM INT HUP
  local i name r s running=() done_=()
  for name in "${names[@]}"; do
    if ended "$name" >/dev/null; then done_+=("$name"); else running+=("$name"); fi
  done
  for name in "${done_[@]}"; do read -r r s < <(ended "$name"); report "$name" "exit $r, ${s}s"; done
  for name in "${running[@]}"; do report "$name" "still running after ${SECONDS}s"; done
  local unstarted=("${all[@]:${#names[@]}}")
  unstarted=("${unstarted[@]%%=*}")
  r=""; [ ${#unstarted[@]} = 0 ] || r="; not started: ${unstarted[*]}"
  echo "run-parallel: stopped by $1 after ${SECONDS}s; still running: ${running[*]:-none}; finished: ${done_[*]:-none}$r"
  for i in "${!pids[@]}"; do pkill -TERM -P "${pids[$i]}" 2>/dev/null; kill "${pids[$i]}" 2>/dev/null; done
  exit $((128 + $2))
}
trap 'stopped TERM 15' TERM
trap 'stopped INT 2' INT
trap 'stopped HUP 1' HUP

all=("$@")
for arg in "$@"; do
  name="${arg%%=*}"; cmd="${arg#*=}"
  names+=("$name")
  HITL_VITE_CACHE=".vite/parallel-$name" bash -c 'bash -c "$1"; r=$?; echo "$r $SECONDS" >"$2"; exit "$r"' _ "$cmd" "$dir/$name.rc" >"$dir/$name.log" 2>&1 &
  pids+=($!)
  # The loop below collects the exit code again.
  [ "${HITL_GPU_SHORT:-}" != 1 ] || wait "$!"
done
rc=0
for i in "${!pids[@]}"; do
  wait "${pids[$i]}"; r=$?
  s="$SECONDS"; read -r _ s 2>/dev/null <"$dir/${names[$i]}.rc"
  report "${names[$i]}" "exit $r, ${s}s"
  [ $r -eq 0 ] || rc=$r
done
exit $rc
