#!/usr/bin/env bash
# Cases for scripts/with-render-lock.sh. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
W="$HERE/with-render-lock.sh"
tmp="$(mktemp -d)"; bg=""
# The lock holder is flock with a child; stop the child first so nothing keeps the lock.
stop_holder() { [ -n "$bg" ] || return 0; pkill -P "$bg" 2>/dev/null; kill "$bg" 2>/dev/null; wait "$bg" 2>/dev/null; bg=""; }
trap 'stop_holder; rm -rf "$tmp"' EXIT
export HITL_LOCK_DIR="$tmp"; L="$tmp/render-checks.lock"
export HITL_TIMINGS=off
export HITL_SOFT_SLOTS=1   # the pool cases below set their own
export HITL_GPU_FREE_MB=0 HITL_GPU_SPARE_MB=0  # the memory cases below turn them on
export HITL_GPU_SETTLE_S=0                     # and the starting-job case its own
fails=0
expect() { [ "$2" = "$3" ] || { echo "FAIL $1: want $3, got $2"; fails=$((fails + 1)); }; }

out="$(bash "$W" bash -c 'flock -n "$0" true && echo free || echo held' "$L")"
expect 'holds the lock while the command runs' "$out" held
out="$(bash "$W" bash "$HERE/render-lock-held.sh" "$L" && echo nested-ok)"
expect 'the command sees itself as the holder' "$out" nested-ok
out="$(RENDER_LOCK_WAIT=2 bash "$W" bash "$W" echo inner)"
expect 'a nested call runs without waiting on itself' "$out" inner
bash "$W" sh -c 'exit 7'; expect 'passes the exit code through' "$?" 7

flock "$L" sleep 30 & bg=$!
sleep 0.3
RENDER_LOCK_WAIT=1 bash "$W" echo ran >/dev/null 2>&1; expect 'waits, then exits 75 when the lock is busy' "$?" 75
HITL_RENDER_LOCK_HELD=1 RENDER_LOCK_WAIT=1 bash "$W" echo ran >/dev/null 2>&1; expect 'a stray HITL_RENDER_LOCK_HELD does not skip the lock' "$?" 75
stop_holder

bash "$W" >/dev/null 2>&1; expect 'no command is a usage error' "$?" 2
bash "$W" --gpu >/dev/null 2>&1; expect 'a mode with no command is a usage error' "$?" 2

out="$(env -u HITL_GPU_SLOTS -u HITL_RENDER_LOCK_HELD bash "$W" --gpu --exclusive true 2>&1)"
expect 'there are twelve GPU slots by default' "$(grep -c 'for 12 GPU render slots' <<<"$out")" 1

# --timeout counts from when the lock is taken, not the wait for it.
flock "$L" sleep 3 & bg=$!
sleep 0.3
out="$(RENDER_LOCK_WAIT=15 SOFT_POLL=1 bash "$W" --timeout 2 echo ran 2>/dev/null)"; expect 'a wait longer than the time limit does not spend it' "$out" ran
stop_holder
bash "$W" --timeout 1 sleep 10 >/dev/null 2>&1; expect 'a command over its time limit exits 124' "$?" 124
bash "$W" --gpu --timeout 5 sh -c 'exit 7' >/dev/null 2>&1; expect 'under a time limit the exit code passes through' "$?" 7
out="$(RENDER_LOCK_WAIT=2 bash "$W" --timeout 10 bash "$W" echo inner 2>/dev/null)"; expect 'a nested call under a time limit is covered by the lock' "$out" inner
out="$(bash "$W" --gpu --timeout 10 bash -c 'flock -n "$0" true && echo free || echo held' "$tmp/gpu-render-1.lock" 2>/dev/null)"
expect 'the lock is held while a limited command runs' "$out" held
bash "$W" --timeout x true >/dev/null 2>&1; expect '--timeout needs a number' "$?" 2

# GPU slots (set here so a caller's own count does not change the cases).
export HITL_GPU_SLOTS=3
G1="$tmp/gpu-render-1.lock"; G2="$tmp/gpu-render-2.lock"; G3="$tmp/gpu-render-3.lock"
busy() { for f in "$@"; do flock -n "$f" true || { echo held; return; }; done; echo free; }
out="$(bash "$W" --gpu bash -c "$(declare -f busy); busy $G1 $G2 $G3")"
expect 'a GPU run holds a slot' "$out" held
out="$(bash "$W" --gpu bash -c "$(declare -f busy); busy $L")"
expect 'a GPU run leaves the software lock free' "$out" free
holders=()
for f in "$G1" "$G2"; do flock "$f" sleep 30 & holders+=($!); done
sleep 0.3
out="$(RENDER_LOCK_WAIT=2 bash "$W" --gpu echo ran)"; expect 'runs on the last free slot' "$out" ran
flock "$G3" sleep 30 & holders+=($!)
sleep 0.3
RENDER_LOCK_WAIT=1 bash "$W" --gpu echo ran >/dev/null 2>&1; expect 'waits, then exits 75 when every slot is busy' "$?" 75
# A waiter killed from outside has already said it was waiting.
out="$(RENDER_LOCK_WAIT=30 timeout 3 bash "$W" --gpu echo ran 2>&1)"
expect 'a GPU waiter says so at once' "$(grep -c 'waiting for 1 GPU render slot' <<<"$out")" 1
out="$(SOFT_POLL=1 RENDER_LOCK_WAIT=30 timeout 3 bash -c 'flock "$1" bash "$0" --software echo ran' "$W" "$L" 2>&1)"
expect 'a software waiter says so at once' "$(grep -c 'waiting for a software render lock' <<<"$out")" 1
out="$(RENDER_LOCK_WAIT=2 bash "$W" --software echo ran)"; expect 'busy GPU slots do not block the software lock' "$out" ran
for h in "${holders[@]}"; do pkill -P "$h" 2>/dev/null; kill "$h" 2>/dev/null; wait "$h" 2>/dev/null; done
out="$(HITL_GPU_SLOTS=1 RENDER_LOCK_WAIT=1 bash "$W" --gpu bash "$W" --gpu echo inner)"
expect 'a GPU run nested in a GPU run does not wait for a second slot' "$out" inner
out="$(HITL_GPU_SLOTS=1 RENDER_LOCK_WAIT=1 bash "$W" --software bash "$W" --gpu echo inner)"
expect 'a GPU run nested in a software run goes straight through' "$out" inner
out="$(bash "$W" --gpu bash "$W" --software bash -c "$(declare -f busy); busy $L")"
expect 'a software run nested in a GPU run still takes the software lock' "$out" held
# Software pool (three slots; the load cap is lifted unless a case sets it).
export HITL_SOFT_SLOTS=3 HITL_SOFT_LOAD=100000
S1="$L"; S2="$tmp/render-checks-2.lock"; S3="$tmp/render-checks-3.lock"
out="$(bash "$W" --software bash -c "$(declare -f busy); busy $S1 $S2 $S3")"
expect 'a software run holds one slot' "$out" held
holders=()
flock "$S1" sleep 30 & holders+=($!)
sleep 0.3
out="$(RENDER_LOCK_WAIT=2 bash "$W" --software bash -c "$(declare -f busy); busy $S2")"
expect 'a busy first slot sends a software run to the next one' "$out" held
out="$(RENDER_LOCK_WAIT=2 bash "$W" --software bash -c "$(declare -f busy); busy $S1")"
expect 'the busy slot stays held by its owner' "$out" held
flock "$S2" sleep 30 & holders+=($!)
flock "$S3" sleep 30 & holders+=($!)
sleep 0.3
SOFT_POLL=1 RENDER_LOCK_WAIT=2 bash "$W" --software echo ran >/dev/null 2>&1; expect 'waits, then exits 75 when every software slot is busy' "$?" 75
out="$(RENDER_LOCK_WAIT=2 bash "$W" --gpu echo ran)"; expect 'busy software slots do not block a GPU run' "$out" ran
for h in "${holders[@]}"; do pkill -P "$h" 2>/dev/null; kill "$h" 2>/dev/null; wait "$h" 2>/dev/null; done
# A loaded machine uses only slot 1.
flock "$S1" sleep 30 & bg=$!
sleep 0.3
HITL_SOFT_LOAD=0 SOFT_POLL=1 RENDER_LOCK_WAIT=2 bash "$W" --software echo ran >/dev/null 2>&1; expect 'over the load cap only slot 1 is used' "$?" 75
stop_holder
out="$(bash "$W" --software bash "$W" --software echo inner)"; expect 'a software run nested in a software run does not take a second slot' "$out" inner
# Weighted GPU runs (three slots here).
nheld() { local n=0 f; for f in "$@"; do flock -n "$f" true || n=$((n + 1)); done; echo "$n"; }
out="$(bash "$W" --gpu --exclusive bash -c "$(declare -f nheld); nheld $G1 $G2 $G3" 2>/dev/null)"
expect '--exclusive holds every GPU slot' "$out" 3
out="$(bash "$W" --gpu --slots 2 bash -c "$(declare -f nheld); nheld $G1 $G2 $G3" 2>/dev/null)"
expect '--slots 2 holds two of three' "$out" 2
out="$(bash "$W" --gpu --slots 9 bash -c "$(declare -f nheld); nheld $G1 $G2 $G3" 2>/dev/null)"
expect 'a weight above the slot count takes them all' "$out" 3
out="$(bash "$W" --gpu --exclusive bash "$W" --gpu echo inner 2>/dev/null)"; expect 'a nested call under an exclusive holder runs' "$out" inner
bash "$W" --software --exclusive echo x >/dev/null 2>&1; expect '--exclusive needs --gpu' "$?" 2
bash "$W" --slots 2 echo x >/dev/null 2>&1; expect '--slots needs --gpu' "$?" 2
bash "$W" --gpu --slots 0 echo x >/dev/null 2>&1; expect '--slots needs a positive number' "$?" 2
bash "$W" --gpu --slots >/dev/null 2>&1; expect '--slots with no number is a usage error' "$?" 2
# It waits for a running small job to end.
flock "$G1" sleep 3 & bg=$!
sleep 0.3
s=$(date +%s); out="$(RENDER_LOCK_WAIT=15 bash "$W" --gpu --exclusive echo ran 2>/dev/null)"; w=$(( $(date +%s) - s ))
expect '--exclusive waits for a running job' "$out" ran
[ "$w" -ge 2 ] || { echo "FAIL --exclusive should have waited for the held slot (waited ${w}s)"; fails=$((fails + 1)); }
stop_holder
# A small run that arrives while a weighted run is collecting its slots queues behind it.
flock "$G1" sleep 4 & bg=$!
sleep 0.3
order="$tmp/order"; : >"$order"
( RENDER_LOCK_WAIT=20 bash "$W" --gpu --exclusive bash -c "echo exclusive >>'$order'; sleep 1" >/dev/null 2>&1 ) & ex=$!
sleep 1
( RENDER_LOCK_WAIT=20 bash "$W" --gpu bash -c "echo small >>'$order'" >/dev/null 2>&1 ) & sm=$!
wait "$ex" "$sm"
expect 'a small run waits behind a weighted one that is collecting slots' "$(tr '\n' ' ' <"$order")" "exclusive small "
stop_holder
# With every slot busy a weighted run gives up at RENDER_LOCK_WAIT.
flock "$G1" sleep 30 & bg=$!
sleep 0.3
RENDER_LOCK_WAIT=2 bash "$W" --gpu --exclusive echo ran >/dev/null 2>&1; expect '--exclusive exits 75 when a slot never frees' "$?" 75
stop_holder
# A GPU run waits for free GPU memory (a stand-in nvidia-smi reads the used MiB from a file).
mkdir -p "$tmp/bin"
printf '#!/usr/bin/env bash\necho "1000, $(cat "%s/used")"\n' "$tmp" >"$tmp/bin/nvidia-smi"; chmod +x "$tmp/bin/nvidia-smi"
echo 900 >"$tmp/used"
out="$(PATH="$tmp/bin:$PATH" HITL_GPU_FREE_MB=50 RENDER_LOCK_WAIT=3 bash "$W" --gpu echo ran 2>/dev/null)"
expect 'a GPU run starts when enough memory is free' "$out" ran
echo 990 >"$tmp/used"
PATH="$tmp/bin:$PATH" HITL_GPU_FREE_MB=50 VRAM_POLL=1 RENDER_LOCK_WAIT=2 bash "$W" --gpu echo ran >"$tmp/o" 2>&1; expect 'a GPU run exits 75 when the memory never frees up' "$?" 75
grep -q 'GPU memory still under 50 MiB free' "$tmp/o" || { echo "FAIL the wait should say what it waited for: $(cat "$tmp/o")"; fails=$((fails + 1)); }
( sleep 2; echo 900 >"$tmp/used" ) &
out="$(PATH="$tmp/bin:$PATH" HITL_GPU_FREE_MB=50 VRAM_POLL=1 RENDER_LOCK_WAIT=10 bash "$W" --gpu echo ran 2>/dev/null)"
expect 'a GPU run waits for the memory, then starts' "$out" ran
echo 990 >"$tmp/used"
out="$(PATH="$tmp/bin:$PATH" HITL_GPU_FREE_MB=0 RENDER_LOCK_WAIT=2 bash "$W" --gpu echo ran 2>/dev/null)"
expect 'a free-memory floor of 0 turns the check off' "$out" ran
out="$(PATH="$tmp/bin:$PATH" HITL_GPU_FREE_MB=50 RENDER_LOCK_WAIT=2 bash "$W" --software echo ran 2>/dev/null)"
expect 'a software run does not wait for GPU memory' "$out" ran
out="$(HITL_GPU_FREE_MB=50 PATH="/usr/bin:/bin" RENDER_LOCK_WAIT=2 bash "$W" --gpu echo ran 2>/dev/null)"
expect 'without nvidia-smi the check is skipped' "$out" ran

# A card that stays short: engine-only checks never wait, and others go ahead one at a time or say why not.
echo 990 >"$tmp/used"
short() { PATH="$tmp/bin:$PATH" HITL_GPU_FREE_MB=50 HITL_GPU_VRAM_WAIT=1 VRAM_POLL=1 RENDER_LOCK_WAIT=4 bash "$W" --gpu "$@" 2>"$tmp/o"; }
for c in 'blender/checks/sweep.mjs --no-screen' 'blender/checks/stage.mjs --only=letter'; do
  out="$(HITL_GPU_VRAM_WAIT=60 RENDER_LOCK_WAIT=2 short echo $c)"; expect "does not wait for memory: $c" "$out" "$c"
done
for c in 'blender/checks/sweep.mjs --gpu' 'blender/checks/sweep.mjs --no-screen --browser' 'blender/checks/stage.mjs --browser' 'blender/checks/stage.mjs ; node scripts/snap.js'; do
  HITL_GPU_MIN_MB=20 short echo "$c" >/dev/null; expect "waits for memory: $c" "$?" 75
done
out="$(HITL_GPU_MIN_MB=5 short echo ran)"; expect 'a job goes ahead on what is free after the patience' "$out" ran
HITL_GPU_MIN_MB=20 short echo ran >/dev/null; expect 'too little for a render exits 75' "$?" 75
grep -q 'held by other programs' "$tmp/o" || { echo "FAIL it should say why it did not run: $(cat "$tmp/o")"; fails=$((fails + 1)); }
flock "$tmp/gpu-low.lock" sleep 30 & bg=$!
sleep 0.3
HITL_GPU_MIN_MB=5 short echo ran >/dev/null; expect 'only one job at a time goes ahead on a short card' "$?" 75
stop_holder
# A job that can run one browser at a time goes ahead below its floor, and is told to.
told=(bash -c 'echo ${HITL_GPU_SHORT:-no}')
out="$(HITL_GPU_MIN_MB=20 HITL_GPU_SERIAL_MB=5 short "${told[@]}")"; expect 'a job with a serial floor goes ahead below its own' "$out" 1
HITL_GPU_MIN_MB=30 HITL_GPU_SERIAL_MB=20 short echo ran >/dev/null; expect 'and not below the serial floor' "$?" 75
out="$(HITL_GPU_SHORT=1 HITL_GPU_MIN_MB=5 HITL_GPU_SERIAL_MB=2 short "${told[@]}")"; expect 'a job with its own floor free is not told the card is short' "$out" no
out="$(HITL_GPU_SHORT=1 PATH="$tmp/bin:$PATH" HITL_GPU_FREE_MB=0 bash "$W" --gpu "${told[@]}" 2>/dev/null)"; expect 'nor is an inherited word passed on' "$out" no

# Slots past the base ones open only while the card has spare memory (two slots, one of them base here).
flock "$G1" sleep 30 & bg=$!
sleep 0.3
echo 500 >"$tmp/used"
two() { PATH="$tmp/bin:$PATH" HITL_GPU_SLOTS=2 HITL_GPU_BASE_SLOTS=1 HITL_GPU_FREE_MB=50 RENDER_LOCK_WAIT=2 bash "$W" --gpu echo ran 2>/dev/null; }
out="$(HITL_GPU_SPARE_MB=400 two)"; expect 'a slot past the base ones is taken on a card with room' "$out" ran
HITL_GPU_SPARE_MB=600 two >/dev/null; expect 'and left alone on a card without it' "$?" 75
HITL_GPU_FREE_MB=0 HITL_GPU_SPARE_MB=600 two >/dev/null; expect 'also with the free-memory wait off' "$?" 75
mkdir -p "$tmp/broken"; printf '#!/usr/bin/env bash\nexit 9\n' >"$tmp/broken/nvidia-smi"; chmod +x "$tmp/broken/nvidia-smi"
PATH="$tmp/broken:$PATH" HITL_GPU_SLOTS=2 HITL_GPU_BASE_SLOTS=1 HITL_GPU_SPARE_MB=400 RENDER_LOCK_WAIT=2 bash "$W" --gpu echo ran >/dev/null 2>&1
expect 'and left alone when the memory cannot be read' "$?" 75
out="$(PATH="$tmp/broken:$PATH" HITL_GPU_SLOTS=2 HITL_GPU_BASE_SLOTS=1 RENDER_LOCK_WAIT=2 bash "$W" --gpu echo ran 2>/dev/null)"
expect 'a spare-memory floor of 0 opens every slot' "$out" ran
# A job just started is held back from what reads as free (slot 1 is held and was stamped just now).
: >"$tmp/gpu-render-1.stamp"
out="$(HITL_GPU_SETTLE_S=60 HITL_GPU_JOB_MB=50 HITL_GPU_SPARE_MB=400 two)"; expect 'room left beside a starting job is taken' "$out" ran
HITL_GPU_SETTLE_S=60 HITL_GPU_JOB_MB=200 HITL_GPU_SPARE_MB=400 two >/dev/null; expect 'a starting job is counted against the spare memory' "$?" 75
touch -d '-5 min' "$tmp/gpu-render-1.stamp"
out="$(HITL_GPU_SETTLE_S=60 HITL_GPU_JOB_MB=200 HITL_GPU_SPARE_MB=400 two)"; expect 'a job that has settled is not' "$out" ran
# The machine's file sets the spare memory, and a waiter reads it again on every look.
echo 600 >"$tmp/gpu-spare-mb"
( sleep 1; echo 400 >"$tmp/gpu-spare-mb" ) &
out="$(unset HITL_GPU_SPARE_MB; two)"; expect 'a waiter takes up a new value from the file' "$out" ran
rm -f "$tmp/gpu-spare-mb"
stop_holder
# A command that ignores TERM is killed after the grace period and reports 137.
bash "$W" --gpu --timeout 1 bash -c 'trap "" TERM; while :; do sleep 1; done' >/dev/null 2>&1
expect 'a command that ignores TERM past --timeout exits 137' "$?" 137

mkdir -p "$tmp/hang"; printf '#!/usr/bin/env bash\nsleep 60\n' >"$tmp/hang/nvidia-smi"; chmod +x "$tmp/hang/nvidia-smi"
s=$(date +%s); out="$(PATH="$tmp/hang:$PATH" HITL_GPU_FREE_MB=50 RENDER_LOCK_WAIT=30 bash "$W" --gpu echo ran 2>/dev/null)"
expect 'a hung nvidia-smi skips the check' "$out" ran
[ $(( $(date +%s) - s )) -lt 15 ] || { echo "FAIL a hung nvidia-smi should not hold the run past its timeout"; fails=$((fails + 1)); }
[ $fails -eq 0 ] && echo "with-render-lock: all cases pass" || echo "with-render-lock: $fails failing"
[ $fails -eq 0 ]
