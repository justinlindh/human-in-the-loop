#!/usr/bin/env bash
# Runs a command under one of the machine-wide render locks, so heavy browser work queues instead
# of piling onto the machine.
#   --software (the default)  one of HITL_SOFT_SLOTS software-GL slots (default: a quarter of the cores,
#                             at least 1). SwiftShader renders on the CPU, so each slot's jobs need
#                             cores of their own. Slot 1 is always available; another slot is taken
#                             only while load1 is under HITL_SOFT_LOAD (default: three quarters of the
#                             cores), so a loaded machine falls back to one holder at a time.
#                             Runs that need the whole machine (timing baselines) use a quiet window
#                             (scripts/lib/quiet.sh), which waits for every slot.
#   --gpu                     one of HITL_GPU_SLOTS (default 12) GPU slots, of which those past the first
#                             HITL_GPU_BASE_SLOTS (3) are taken only while the card has HITL_GPU_SPARE_MB
#                             (4500) free; they stay shut when the memory can't be read, and
#                             HITL_GPU_SPARE_MB=0 opens them always. Without that variable the value is
#                             read from the file gpu-spare-mb in HITL_LOCK_DIR on every look, so writing
#                             it reaches jobs already waiting. A job takes its memory some seconds after
#                             it starts, so each slot taken in the last HITL_GPU_SETTLE_S (30) seconds
#                             counts HITL_GPU_JOB_MB (1200) against what reads as free. GPU renders cost a small fraction of
#                             the CPU; the bound is about the card's memory: it holds more jobs than
#                             this, and the spare-memory rule protects it when something else fills it.
#                             A slot is taken only while the card
#                             has HITL_GPU_FREE_MB of free memory (default 3000; 0 turns this wait off,
#                             not the rule for the extra slots, and it is skipped when the memory can't be
#                             read): a job that holds most of the card (a model run) leaves browsers
#                             without a WebGL context, so they wait for it. After HITL_GPU_VRAM_WAIT seconds
#                             (180) of that, one small job at a time goes ahead if HITL_GPU_MIN_MB (800) is
#                             free; with less, and no team job holding a slot, it exits 75 and says so.
#                             A job that can also run one part at a time names a smaller floor in
#                             HITL_GPU_SERIAL_MB and, below HITL_GPU_MIN_MB, goes ahead with
#                             HITL_GPU_SHORT=1.
#                             Engine-only checks (stage.mjs, and sweep.mjs --no-screen) never wait for memory.
#                             A job that needs more than its share of the card (a model run) claims
#                             weight: `--gpu --slots <n>` takes n slots at once and `--gpu --exclusive`
#                             all of them, so it waits for the running jobs to finish and the small ones
#                             queue behind it. A weighted waiter closes a gate (gpu-gate.lock) that
#                             every GPU run passes before it takes a slot, so small jobs can't keep
#                             it waiting forever; it holds the gate only while it collects its slots.
# Inside a caller that already holds a lock that covers the request it runs straight away
# (scripts/render-lock-held.sh): a software slot covers both kinds, a GPU slot covers GPU work. The
# outermost call sets the weight; a nested call never asks for more.
# Otherwise it waits for a lock, exports its PID as the holder, and execs the command, which keeps
# the lock until it exits.
# It always says what it did on stderr: that it is waiting, as soon as it has to, then the lock it took
# and how long it waited, or that a holder already covers the run.
# --timeout <s> limits the command's own run, counted from when the lock is taken (exit 124 when it runs
# out, or 137 when the command ignores TERM and is killed 30 s later). A `timeout` around this script
# counts the wait too.
# Usage: scripts/with-render-lock.sh [--gpu [--slots <n>|--exclusive]|--software] [--timeout <s>] <command> [args...]
#        scripts/with-render-lock.sh [--gpu|--software] --held   exit 0 if a caller's lock covers it
#   RENDER_LOCK_WAIT  seconds to wait for a lock (default 1800); exit 75 if it runs out
set -uo pipefail
usage="usage: scripts/with-render-lock.sh [--gpu [--slots <n>|--exclusive]|--software] [--timeout <s>] <command> [args...] | [--gpu|--software] --held"
mode=software; weight=1; exclusive=0; limit=""
case "${1:-}" in --gpu) mode=gpu; shift ;; --software) shift ;; esac
while :; do
  case "${1:-}" in
    --slots) [ "$mode" = gpu ] && [[ "${2:-}" =~ ^[1-9][0-9]*$ ]] || { echo "$usage" >&2; exit 2; }; weight="$2"; shift 2 ;;
    --exclusive) [ "$mode" = gpu ] || { echo "$usage" >&2; exit 2; }; exclusive=1; shift ;;
    --timeout) [[ "${2:-}" =~ ^[1-9][0-9]*$ ]] || { echo "$usage" >&2; exit 2; }; limit="$2"; shift 2 ;;
    *) break ;;
  esac
done
[ $# -gt 0 ] || { echo "$usage" >&2; exit 2; }
# Becomes the command, under its time limit when it has one; either way this PID keeps the lock.
start() {
  [ -z "$limit" ] || exec timeout --verbose --kill-after=30 "$limit" "$@"
  exec "$@"
}
HERE="$(cd "$(dirname "$0")" && pwd)"
# Lock files live in HITL_LOCK_DIR, one place for the whole machine whatever else a run relocates.
DIR="${HITL_LOCK_DIR:-$HOME/.cache/hitl-ci}"
SOFT="$DIR/render-checks.lock"   # software slot 1; slot k is render-checks-k.lock
cores="$(nproc 2>/dev/null || echo 4)"
SOFT_SLOTS="${HITL_SOFT_SLOTS:-$((cores / 4 > 0 ? cores / 4 : 1))}"
# The load average covers the whole machine, however few of its cores this run may use.
SOFT_LOAD="${HITL_SOFT_LOAD:-$(($(nproc --all 2>/dev/null || echo "$cores") * 3 / 4))}"
soft_locks=("$SOFT"); for i in $(seq 2 "$SOFT_SLOTS"); do soft_locks+=("$DIR/render-checks-$i.lock"); done
# About the card's memory: it holds more jobs than this, and the spare-memory rule below protects it
# when something else fills it.
SLOTS="${HITL_GPU_SLOTS:-12}"
gpu_locks=(); for i in $(seq 1 "$SLOTS"); do gpu_locks+=("$DIR/gpu-render-$i.lock"); done
WAIT="${RENDER_LOCK_WAIT:-1800}"
mkdir -p "$DIR"
# Each wait for a lock goes to the team's timing log, labelled with what it was for.
source "$HERE/lib/timing.sh"
label() {
  local a b
  # Word by word, so a job given as one bash -c string is labelled by its first real command.
  for a in $*; do
    a="${a//\'/}"; a="${a//\"/}"; [ -n "$a" ] || continue
    b="$(basename -- "$a")"
    case "$b" in node|npm|npx|bash|sh|run|timeout|nice|-*|[0-9]*) continue ;; esac
    echo "$b"; return
  done
  echo "${1:-?}"
}
waited() { awk -v a="$EPOCHREALTIME" -v b="$t0" 'BEGIN { printf "%.1f", a - b }'; }
log_wait() { timing_log kind=lock mode="$mode" for="$(label "${cmd[@]}")" wait_s="$(waited)" "$@"; }
cmd=()

covered() {
  if [ "$mode" = software ]; then bash "$HERE/render-lock-held.sh" "${soft_locks[@]}"
  else bash "$HERE/render-lock-held.sh" "${soft_locks[@]}" "${gpu_locks[@]}"; fi
}
if [ "$1" = --held ]; then covered; exit; fi
if covered; then
  echo "with-render-lock: $mode run covered by the lock held by PID $HITL_RENDER_LOCK_HELD" >&2
  start "$@"
fi

cmd=("$@")
if [ "$mode" = software ]; then
  t0=$SECONDS; t0r=$EPOCHREALTIME
  # A quiet window (scripts/lib/quiet.sh) holds software renders back; its own run passes through.
  source "$HERE/lib/quiet.sh"
  slot=; said=0
  while :; do
    quiet_wait with-render-lock
    # Free slots first: slot 1 always, the others only while the machine has the cores for them.
    # With every slot taken, wait on slot 1 for a few seconds (so a waiter shows as blocked on the
    # lock) and look again.
    load="$(cut -d' ' -f1 /proc/loadavg)"
    for n in "${!soft_locks[@]}"; do
      [ "$n" -eq 0 ] || awk -v l="$load" -v m="$SOFT_LOAD" 'BEGIN { exit !(l < m) }' || break
      exec 8>"${soft_locks[$n]}"
      if flock -n 8; then slot=$((n + 1)); break; fi
      exec 8>&-
    done
    if [ -z "$slot" ]; then
      [ $said = 1 ] || { echo "with-render-lock: waiting for a software render lock" >&2; said=1; }
      exec 8>"$SOFT"
      if flock -w "${SOFT_POLL:-5}" 8; then slot=1; else exec 8>&-; fi
    fi
    if [ -z "$slot" ]; then
      [ $((SECONDS - t0)) -lt "$WAIT" ] || { t0=$t0r; log_wait timed_out=1; echo "with-render-lock: no software render lock after ${WAIT}s" >&2; exit 75; }
      continue
    fi
    # A window asked for while this waited for the lock: give the lock back and wait for the window.
    quiet_blocks || break
    exec 8>&-; slot=
  done
  echo "with-render-lock: waited $((SECONDS - t0))s for the software render lock" >&2
  t0=$t0r; log_wait slot="$slot"
  export HITL_RENDER_LOCK_HELD=$$
  start "$@"
fi

FREE_MB="${HITL_GPU_FREE_MB:-3000}"
BASE_SLOTS="${HITL_GPU_BASE_SLOTS:-3}"
SPARE_DEFAULT=4500
JOB_MB="${HITL_GPU_JOB_MB:-1200}"
SETTLE_S="${HITL_GPU_SETTLE_S:-30}"
# The first card's free memory in MiB; prints nothing when it can't be read.
vram_free_mb() {
  timeout 5 nvidia-smi --query-gpu=memory.total,memory.used --format=csv,noheader,nounits 2>/dev/null | head -n 1 \
    | awk -F', *' 'NF >= 2 && $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ { print $1 - $2 }'
}
GATE="$DIR/gpu-gate.lock"
stamp() { : >"$DIR/gpu-render-$(($1 + 1)).stamp"; }
# How many slots were taken in the last SETTLE_S seconds and are still held.
starting() {
  local n k=0 at now
  printf -v now '%(%s)T' -1
  for n in "${!gpu_locks[@]}"; do
    at="$(stat -c %Y "$DIR/gpu-render-$((n + 1)).stamp" 2>/dev/null)" || continue
    [ $((now - at)) -lt "$SETTLE_S" ] || continue
    flock -n "${gpu_locks[$n]}" true || k=$((k + 1))
  done
  echo "$k"
}
# Whether one of the team's own jobs holds a slot, and so may give memory back when it ends.
team_holds_slot() {
  local lock
  for lock in "${gpu_locks[@]}"; do flock -n "$lock" true || return 0; done
  return 1
}
PATIENCE="${HITL_GPU_VRAM_WAIT:-180}"
MIN_MB="${HITL_GPU_MIN_MB:-800}"
# A job that can also run one browser at a time names the smaller floor it can do that on. Below MIN_MB
# it goes ahead with HITL_GPU_SHORT=1, which it and its children read.
FLOOR_MB="$MIN_MB"
[[ "${HITL_GPU_SERIAL_MB:-}" =~ ^[0-9]+$ ]] && [ "$HITL_GPU_SERIAL_MB" -lt "$MIN_MB" ] && FLOOR_MB="$HITL_GPU_SERIAL_MB"
unset HITL_GPU_SHORT
[ "$exclusive" = 1 ] && weight="$SLOTS"
[ "$weight" -gt "$SLOTS" ] && weight="$SLOTS"
# Whether the command is an engine-only check, which opens no browser. Only a single plain call counts.
draws_nothing() {
  local w=" $* "
  w="${w//$'\n'/;}"
  case "$w" in *";"*|*"&"*|*"|"*) return 1 ;; esac
  case "$w" in *" --browser "*|*" --screen-only "*) return 1 ;; esac
  case "$w" in
    *blender/checks/stage.mjs" "*) return 0 ;;
    *blender/checks/sweep.mjs" "*) case "$w" in *" --no-screen "*) return 0 ;; esac ;;
  esac
  return 1
}
if [ "$weight" = 1 ] && draws_nothing "$@"; then FREE_MB=0; fi
t0=$SECONDS; t0r=$EPOCHREALTIME; said=0; queued=0; vram_wait=0; gate_held=""; short_since=""; low=0
while :; do
  # Read on every look, so a change to the machine's file reaches jobs already waiting.
  SPARE_MB="${HITL_GPU_SPARE_MB:-$(cat "$DIR/gpu-spare-mb" 2>/dev/null)}"
  [[ "$SPARE_MB" =~ ^[0-9]+$ ]] || SPARE_MB="$SPARE_DEFAULT"
  free=""; { [ "$FREE_MB" -gt 0 ] || [ "$SPARE_MB" -gt 0 ]; } 2>/dev/null && free="$(vram_free_mb)"
  need="$FREE_MB"
  if [ -n "$free" ] && [ "$free" -lt "$FREE_MB" ]; then
    [ $said = 1 ] || { echo "with-render-lock: waiting for $FREE_MB MiB of free GPU memory (${free} MiB free)" >&2; said=1; vram_wait=1; }
    [ -n "$short_since" ] || short_since=$SECONDS
    # After the patience runs out, one small job at a time goes ahead on whatever holds a browser.
    go=0
    if [ "$weight" = 1 ] && [ $((SECONDS - short_since)) -ge "$PATIENCE" ]; then
      if [ "$free" -ge "$FLOOR_MB" ]; then
        if [ "$low" = 1 ]; then go=1
        else
          exec 5>"$DIR/gpu-low.lock"
          if flock -n 5; then
            low=1; go=1
            echo "with-render-lock: only ${free} MiB of GPU memory free after ${PATIENCE}s; going ahead, one job at a time" >&2
          else exec 5>&-; fi
        fi
        if [ "$go" = 1 ]; then
          if [ "$free" -lt "$MIN_MB" ]; then export HITL_GPU_SHORT=1; else unset HITL_GPU_SHORT; fi
        fi
      elif ! team_holds_slot; then
        t0=$t0r; log_wait timed_out=1 vram_wait=1
        echo "with-render-lock: only ${free} MiB of GPU memory free after ${PATIENCE}s, held by other programs; a render needs $FLOOR_MB MiB, so this was not run" >&2
        exit 75
      fi
    fi
    if [ "$go" = 1 ]; then
      # The memory can drop before the slot is taken: only a job told it is short may go in below MIN_MB.
      if [ "${HITL_GPU_SHORT:-}" = 1 ]; then need="$FLOOR_MB"; else need="$MIN_MB"; fi
    else
      [ $((SECONDS - t0)) -lt "$WAIT" ] || { t0=$t0r; log_wait timed_out=1 vram_wait=1; echo "with-render-lock: GPU memory still under $FREE_MB MiB free after ${WAIT}s" >&2; exit 75; }
      sleep "${VRAM_POLL:-5}"
      continue
    fi
  else
    short_since=""; unset HITL_GPU_SHORT
    [ "$low" = 0 ] || { exec 5>&-; low=0; }
  fi
  if [ "$weight" -gt 1 ]; then
    # A weighted run closes the gate to new small runs, then collects its slots as the running ones end.
    if [ -z "$gate_held" ]; then exec 7>"$GATE"; if flock -w 1 7; then gate_held=1; else exec 7>&-; fi; fi
    if [ -n "$gate_held" ]; then
      got=(); fd=20
      for lock in "${gpu_locks[@]}"; do
        [ ${#got[@]} -lt "$weight" ] || break
        eval "exec $fd>\"\$lock\""
        if flock -n "$fd"; then got+=("$fd"); fd=$((fd + 1)); else eval "exec $fd>&-"; fi
      done
      if [ ${#got[@]} -ge "$weight" ]; then
        for n in "${!gpu_locks[@]}"; do flock -n "${gpu_locks[$n]}" true || stamp "$n"; done
        exec 7>&-
        echo "with-render-lock: waited $((SECONDS - t0))s for $weight GPU render slots" >&2
        t0=$t0r; log_wait slots="$weight" vram_wait="$vram_wait"
        export HITL_RENDER_LOCK_HELD=$$
        start "$@"
      fi
      for fd in "${got[@]}"; do eval "exec $fd>&-"; done
    fi
  else
    # A small run waits at the gate while a weighted run is collecting its slots.
    exec 7>"$GATE"
    # One small run at a time looks at the card and takes its slot, so two never count the same memory.
    exec 6>"$DIR/gpu-admit.lock"
    if flock -s -w 1 7 && flock -w 1 6; then
      # A job just started has not taken its memory yet: each one is held back from what reads as free.
      room="$free"
      if [ -n "$free" ]; then free="$(vram_free_mb)"; room=""; [ -z "$free" ] || room=$((free - $(starting) * JOB_MB)); fi
      for n in "${!gpu_locks[@]}"; do
        # Slots past the base ones are for a card with room: another tool's model can hold most of it.
        # A card whose memory can't be read counts as full.
        [ "$n" -lt "$BASE_SLOTS" ] || [ "$SPARE_MB" = 0 ] || { [ -n "$room" ] && [ "$room" -ge "$SPARE_MB" ]; } || break
        [ "$need" = 0 ] || [ -z "$room" ] || [ "$room" -ge "$need" ] || break
        lock="${gpu_locks[$n]}"
        exec 8>"$lock"
        if flock -n 8; then
          stamp "$n"
          exec 6>&- 7>&-
          slot="${lock##*-}"; echo "with-render-lock: waited $((SECONDS - t0))s for GPU render slot ${slot%.lock}" >&2
          t0=$t0r; log_wait slot="${slot%.lock}" vram_wait="$vram_wait" low_memory="$low"
          export HITL_RENDER_LOCK_HELD=$$
          start "$@"
        fi
        exec 8>&-
      done
    fi
    exec 6>&- 7>&-
  fi
  [ $queued = 1 ] || { echo "with-render-lock: waiting for $weight GPU render slot(s)" >&2; queued=1; }
  [ $((SECONDS - t0)) -lt "$WAIT" ] || { t0=$t0r; log_wait timed_out=1; echo "with-render-lock: no GPU render slot after ${WAIT}s" >&2; exit 75; }
  sleep 1
done
