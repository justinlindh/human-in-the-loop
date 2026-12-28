#!/usr/bin/env bash
# The main guard: the release's suite (scripts/release.sh). It checks one commit and prints the verdict:
#   - local CI (scripts/ci-local.sh from that commit, balance suite forced on, its own sweep left out);
#   - one strict scene sweep. A new sweep violation seen in any mock, moment or props state fails; one
#     seen only in seeded games does not;
#   - golden with no check cache.
# It posts nothing. A green commit becomes the base the next run skips unchanged checks against, and
# warms the event index. One guard runs at a time, and it waits while any other job is queued for the
# exclusive software render lock.
# Usage: scripts/main-guard.sh [--sha <commit>] [--no-post] [--no-bisect]
#   --sha                    the commit to check (default origin/main's tip)
#   --no-post, --no-bisect   accepted and ignored: release.sh passes them
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/tmpdir.sh"
# Niced commands go through nice10.sh so a process manager that renices by name can't lift their children.
NICE10="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/nice10.sh"
usage="usage: scripts/main-guard.sh [--sha <commit>] [--no-post] [--no-bisect]"
sha_arg=""
while [ $# -gt 0 ]; do
  case "$1" in
    --sha) sha_arg="${2:?$usage}"; shift 2 ;;
    --no-post|--no-bisect) shift ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
done

REPO="$(cd "$(dirname "$0")/.." && pwd)"
# infra_failure: tells a machine failure (out of disk, memory or GPU) from a real one.
source "$REPO/scripts/lib/ci-capacity.sh"
# release.sh's record of which steps have passed on the commit (none for any other run).
source "$REPO/scripts/tools/step-ledger.sh"
ledger_init
source "$REPO/scripts/tools/prewarm-step.sh"
# Taken out of the environment, so the guard self-tests this run starts still warm their stand-ins.
no_prewarm="${MAIN_GUARD_NO_PREWARM:-}"; unset MAIN_GUARD_NO_PREWARM
ROOT="${CI_WORKTREE_ROOT:-$HOME/.cache/hitl-ci}"
LOCKS="${HITL_LOCK_DIR:-$HOME/.cache/hitl-ci}"
STATE="$ROOT/main-guard"
mkdir -p "$STATE"
exec 7>"$STATE/guard.lock"
flock -n 7 || { echo "main-guard: another guard is running"; exit 0; }

# True while any process waits (blocked in flock) for the exclusive software render lock. /proc/locks
# lists blocked waiters as "N: -> FLOCK ... <major>:<minor>:<inode> ...", which does not depend on kernel
# symbol names; the wchan scan is the fallback when /proc/locks is unreadable.
someone_waits() {
  local soft; soft="$(readlink -f "$LOCKS/render-checks.lock" 2>/dev/null)" || return 1
  if [ -r /proc/locks ]; then
    local dev ino id
    read -r dev ino < <(stat -c '%d %i' "$soft" 2>/dev/null) || return 1
    id="$(printf '%02x:%02x:%d' $(( (dev >> 8) & 0xfff )) $(( (dev & 0xff) | ((dev >> 12) & 0xfff00) )) "$ino")"
    awk -v id="$id" '$2 == "->" && $0 ~ (" " id " ") { f = 1 } END { exit !f }' /proc/locks
    return
  fi
  local q f
  for q in /proc/[0-9]*; do
    case "$(cat "$q/wchan" 2>/dev/null)" in *flock*inode_wait*|*locks_lock_inode_wait*) ;; *) continue ;; esac
    for f in "$q"/fd/*; do [ "$(readlink -f "$f" 2>/dev/null)" = "$soft" ] && return 0; done
  done
  return 1
}
yield() { # waits (up to an hour, or YIELD_MAX seconds) while others queue for the software lock
  local waited=0 max="${YIELD_MAX:-3600}"
  while someone_waits && [ $waited -lt "$max" ]; do sleep 30; waited=$((waited + 30)); done
  [ $waited -gt 0 ] && echo "main-guard: yielded ${waited}s to jobs waiting for the software render lock"
  return 0
}

# MAIN_GUARD_FETCH replaces the fetch in tests, so they don't depend on reaching GitHub.
if [ -n "${MAIN_GUARD_FETCH:-}" ]; then bash -c "$MAIN_GUARD_FETCH"; else git -C "$REPO" fetch -q origin main; fi \
  || { echo "main-guard: cannot fetch origin/main" >&2; exit 2; }
sha="$(git -C "$REPO" rev-parse "${sha_arg:-${MAIN_GUARD_REF:-origin/main}}")" || exit 2
short="${sha:0:7}"

# Each run can be replaced for tests (scripts/main-guard.test.sh): MAIN_GUARD_SUITE (writes $SUMMARY),
# MAIN_GUARD_STRICT (writes $OUT/report.json) and MAIN_GUARD_GOLDEN (the uncached golden run).
run() { # <override> <log> <command...>, in the worktree $WT
  local override="$1" log="$2"; shift 2
  if [ -n "$override" ]; then (cd "$WT" && SUMMARY="$summary" OUT="$out" bash -c "$override") >"$log" 2>&1
  else (cd "$WT" && "$@") >"$log" 2>&1; fi
}
# A step that renders takes its render lock before its time limit starts, so the limit covers the run and
# not the queue. A queue longer than RENDER_LOCK_WAIT exits 75, which says nothing about the commit.
waits() { # <step> <GPU|software> <seconds>
  echo "main-guard: $1 takes a $2 render lock; its ${3}s limit starts once it holds it"
}
# The reason a failure is the machine's: a lock wait that ran out (exit 75), or what infra_failure reads
# in the log.
machine_why() { # <exit code> [log]
  [ "$1" -eq 75 ] && { echo "timed out waiting for the render lock"; return 0; }
  infra_failure "${2:-/dev/null}" 999
}

# A failed gate's step logs and golden images go after two weeks. A blocked release's stay: those of
# every commit an open release-red issue names. Nothing goes until the team has been back at work for a
# day (scripts/tools/work-clock.mjs), or when the clock or the issues cannot be read.
prune_kept() {
  local cut old due named dir sha
  cut="$(node "$REPO/scripts/tools/work-clock.mjs" cutoff 24 --repo "$REPO" 2>/dev/null)" || return 0
  [[ "$cut" =~ ^[1-9][0-9]*$ ]] || return 0
  old=$(( $(date +%s) - 14 * 86400 )); [ "$cut" -lt "$old" ] && old="$cut"
  due="$(find "$STATE" -maxdepth 1 -type d \( -name '*-steps' -o -name '*-golden' \) ! -newermt "@$old" 2>/dev/null)"
  [ -n "$due" ] || return 0
  named="$(cd "$REPO" && gh issue list --label release-red --state open --limit 100 --json title,body,comments \
    --jq '.[] | .title, .body, .comments[].body' 2>/dev/null)" || return 0
  named="$(grep -oE '\b[0-9a-f]{7,40}\b' <<<"$named" | cut -c1-7)"
  while IFS= read -r dir; do
    sha="${dir##*/}"; sha="${sha%-*}"
    grep -qxF -- "${sha:0:7}" <<<"$named" || rm -rf -- "$dir"
  done <<<"$due"
}

# gate <commit>: runs the gate there. Sets ci_rc, gate_new (new sweep violations outside seeded games)
# and seed_new (new ones only in seeded games), with the summary and logs under $STATE.
gate() {
  local c="$1" cs="${1:0:7}"
  WT="$ROOT/main-guard-$cs-$$"
  # A failed checkout (a full disk, a git lock) says nothing about the commit: retry once, then set
  # gate_err so no caller counts it as red. So does local CI failing only on the machine (exit 3).
  gate_err=0; gate_why=""; golden_rc=0
  if ! git -C "$REPO" worktree add -q --detach "$WT" "$c"; then
    rm -rf "$WT"; git -C "$REPO" worktree prune
    sleep "${MAIN_GUARD_RETRY_WAIT:-30}"
    if ! git -C "$REPO" worktree add -q --detach "$WT" "$c"; then
      rm -rf "$WT"; git -C "$REPO" worktree prune
      WT=""; gate_err=1; gate_why="the checkout failed twice"; ci_rc=0; gate_new=0; seed_new=0; return
    fi
  fi
  if cmp -s "$REPO/package-lock.json" "$WT/package-lock.json" && [ -d "$REPO/node_modules" ] && [ ! -L "$REPO/node_modules" ] \
    && (cd "$REPO" && npm ls --depth=0 >/dev/null 2>&1); then
    [ -e "$WT/node_modules" ] || ln -s "$REPO/node_modules" "$WT/node_modules"
  fi
  summary="$STATE/$cs.md"; out="$STATE/strict-$cs"; mkdir -p "$out"
  yield
  # Local CI's step logs, kept beside the commit's logs when the gate fails (prune_kept), so a red
  # step's own output can be read after its run's temporary files are gone.
  rm -rf "$STATE/$cs-steps"; mkdir -p "$STATE/$cs-steps"
  export CI_LOGS="$STATE/$cs-steps"
  # The last green commit is the base for skipping checks whose inputs have not changed since it passed
  # them (MAIN_GUARD_NO_DELTA=1 runs everything). The commit itself is never its own base.
  local base; base="$(cat "$STATE/last-green" 2>/dev/null)"
  { [ "${MAIN_GUARD_NO_DELTA:-}" = 1 ] || [ "$base" = "$c" ]; } && base=""
  # A resumed release looks its steps up against the base they were recorded with, which last-green no
  # longer gives once a dry run has passed this commit or another one.
  if [ -n "${LEDGER:-}" ] && [ "${MAIN_GUARD_NO_DELTA:-}" != 1 ]; then
    if [ "$LEDGER_RESUME" = 1 ] && [ -f "${LEDGER%.tsv}.base" ]; then base="$(cat "${LEDGER%.tsv}.base")"
    else echo "$base" >"${LEDGER%.tsv}.base"; fi
  fi
  (
    [ -z "${LEDGER:-}" ] || export HITL_STEP_LEDGER="$LEDGER" HITL_STEP_RUN="$LEDGER_RUN" HITL_STEP_RESUME="$LEDGER_RESUME"
    run "${MAIN_GUARD_SUITE:-}" "$STATE/$cs.log" env CI_FULL=1 CI_SKIP_SWEEP=1 ${base:+CI_FULL_BASE=$base} CI_DIR="$WT" bash "$WT/scripts/ci-local.sh" --base "$c^1" --summary "$summary"
  )
  ci_rc=$?
  if [ -z "$base" ] || git -C "$WT" cat-file -e "$base^{commit}" 2>/dev/null; then ledger_env "$WT" "$base"; else LEDGER_ENV=""; fi
  unset CI_LOGS
  [ "$ci_rc" -eq 0 ] && rm -rf "$STATE/$cs-steps"
  if [ "$ci_rc" -eq 3 ]; then
    gate_err=1; ci_rc=0
    gate_why="$(grep -oE 'error: machine \([^|]*\)' "$summary" 2>/dev/null | sed 's/ *$//' | sort -u | paste -sd';' -)"
  fi
  local strict_rc=0 strict_reused="" golden_reused=""
  if strict_reused="$(ledger_reuse strict-sweep)"; then
    echo "main-guard: the strict sweep passed in release run $strict_reused; not run again"
  else
    # A report left by an earlier run of this commit must not stand in for one this run never wrote.
    rm -f "$out/report.json"
    waits sweep GPU 1800
    ledger_start strict-sweep
    run "${MAIN_GUARD_STRICT:-}" "$STATE/$cs.strict.log" bash scripts/with-render-lock.sh --gpu timeout 1800 bash "$NICE10" node blender/checks/sweep.mjs --gpu --strict --out "$out"
    strict_rc=$?
  fi
  # Golden with no cache: local CI's golden skips scenes whose inputs it has seen pass, so a cache bug
  # would quietly stop it catching regressions. Here every scene renders, on every commit checked.
  if golden_reused="$(ledger_reuse golden-uncached)"; then
    echo "main-guard: the uncached golden run passed in release run $golden_reused; not run again"
    golden_rc=0
  else
    waits golden GPU 900
    ledger_start golden-uncached
    run "${MAIN_GUARD_GOLDEN:-}" "$STATE/$cs.golden.log" env HITL_NO_CHECK_CACHE=1 bash scripts/with-render-lock.sh --gpu timeout 900 bash "$NICE10" node blender/checks/golden.mjs
    golden_rc=$?
    if [ "$golden_rc" -ne 0 ] && machine_why "$golden_rc" "$STATE/$cs.golden.log" >/dev/null; then ledger_done golden-uncached "$golden_rc" "" machine
    else ledger_done golden-uncached "$golden_rc"; fi
  fi
  # A failing golden's images (actual, diff, and the identity check's two renders) live in this gate's
  # worktree, which goes when the gate ends: keep them beside the commit's logs (prune_kept).
  if [ "$golden_rc" -ne 0 ] && compgen -G "$WT/shots/golden/*.png" >/dev/null; then
    mkdir -p "$STATE/$cs-golden" && cp "$WT"/shots/golden/*.png "$STATE/$cs-golden/" \
      && echo "main-guard: kept golden's failure images in $STATE/$cs-golden"
  fi
  prune_kept
  if [ "$golden_rc" -ne 0 ] && gwhy="$(machine_why "$golden_rc" "$STATE/$cs.golden.log")"; then
    gate_err=1; golden_rc=0; gate_why="${gate_why:+$gate_why; }golden: $gwhy"
  fi
  local counts="0 0"
  if [ -n "$strict_reused" ]; then : >"$STATE/$cs.gate-new.txt"; : >"$STATE/$cs.seed-new.txt"
  else counts="$(node -e '
    const fs = require("fs"); let r;
    try { r = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); } catch { console.log("-1 0"); process.exit(0); }
    const states = (v) => v.states ?? [v.state];
    const seedOnly = (v) => states(v).every((s) => /^(seed|event):/.test(String(s)));
    const fresh = (r.violations ?? []).filter((v) => v.status === "new");
    const lines = (list) => list.map((v) => `${v.key} (${states(v).join(", ")})`).join("\n");
    fs.writeFileSync(process.argv[2], lines(fresh.filter((v) => !seedOnly(v))));
    fs.writeFileSync(process.argv[3], lines(fresh.filter(seedOnly)));
    console.log(`${fresh.filter((v) => !seedOnly(v)).length} ${fresh.filter(seedOnly).length}`);
  ' "$out/report.json" "$STATE/$cs.gate-new.txt" "$STATE/$cs.seed-new.txt")"
  fi
  gate_new="${counts% *}"; seed_new="${counts#* }"
  # The sweep also exits non-zero on page errors, which its report does not carry. Only new rows from
  # seeded games, with no page errors, explain a failed exit that does not make the commit red.
  local page_errors; page_errors="$(grep '^sweep: page errors:' "$STATE/$cs.strict.log" 2>/dev/null | head -n 1)"
  if [ -z "$strict_reused" ] && [ "$strict_rc" -ne 0 ] && [ "$strict_rc" -ne 75 ] && [ "$gate_new" = 0 ] \
    && { [ "$seed_new" = 0 ] || [ -n "$page_errors" ]; }; then
    gate_new=1
    echo "the sweep exited $strict_rc: ${page_errors:-with no new violation to explain it}" >"$STATE/$cs.gate-new.txt"
    echo "main-guard: $(cat "$STATE/$cs.gate-new.txt")"
  fi
  if [ -z "$strict_reused" ]; then
    case "$strict_rc" in
      75) ledger_done strict-sweep 75 "" machine ;;
      130|143) ;;
      *) if [ "$gate_new" = 0 ]; then ledger_done strict-sweep 0; else ledger_done strict-sweep 1; fi ;;
    esac
  fi
  # A sweep that never got its lock ran nothing, so its missing report says nothing about the commit.
  if [ "$strict_rc" -eq 75 ]; then
    gate_err=1; gate_new=0; seed_new=0; gate_why="${gate_why:+$gate_why; }sweep: $(machine_why 75)"
  fi
  git -C "$REPO" worktree remove --force "$WT" 2>/dev/null
  WT=""
}
red_steps() { # <short>: the failing parts of the gate just run
  local cs="$1" parts=()
  [ "$ci_rc" -eq 0 ] || parts+=("$(grep -E '\| (FAIL|error)' "$STATE/$cs.md" 2>/dev/null | cut -d'|' -f2 | tr -d ' ' | paste -sd, - | sed 's/^$/local-ci/')")
  [ "$gate_new" = 0 ] || parts+=("sweep")
  [ "$golden_rc" = 0 ] || parts+=("golden-uncached")
  local IFS=', '; echo "${parts[*]}"
}

WT=""
trap '[ -n "$WT" ] && git -C "$REPO" worktree remove --force "$WT" 2>/dev/null' EXIT
trap 'exit 143' TERM INT HUP
echo "main-guard: checking $short $(git -C "$REPO" log -1 --format=%s "$sha" | cut -c1-80)"
t0=$(date +%s)
gate "$sha"
if [ "$gate_err" = 1 ]; then
  echo "main-guard: could not judge $short (${gate_why:-a machine failure}); no verdict"
  exit 2
fi
what="$(red_steps "$short")"
secs=$(( $(date +%s) - t0 ))
# The dashboard shows the last commit checked.
echo "$sha" >"$STATE/last"

if [ -z "$what" ]; then
  echo "main-guard: $short PASS in ${secs}s"
  echo "$sha" >"$STATE/last-green"
  # release.sh warms the cache itself, after it publishes.
  [ -n "$no_prewarm" ] || prewarm_step main-guard "${HITL_SHARED_CHECKOUT:-$REPO}" "$STATE/$short.prewarm.log"
  exit 0
fi

echo "main-guard: $short FAIL ($what) in ${secs}s"
# Each red step's own failure lines (its whole tail when it prints none), between markers, for whoever
# reads this output: a release quotes them in its issue.
if [ "$ci_rc" -ne 0 ]; then
  echo "--- red steps ---"
  for step in $(tr ',' ' ' <<<"$what"); do
    slog="$STATE/$short-steps/$step.log"
    [ -f "$STATE/$short-steps/$step.retry.log" ] && slog="$STATE/$short-steps/$step.retry.log"
    [ -s "$slog" ] || continue
    lines="$(grep -E '^FAIL|[^a-z]FAIL[: ]|Error' "$slog" | head -n 40)"
    [ -n "$lines" ] || lines="$(tail -n 25 "$slog")"
    echo "$step failed:"; echo "$lines"
  done
  echo "--- end red steps ---"
fi
exit 1
