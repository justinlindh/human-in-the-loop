#!/usr/bin/env bash
# The main guard: checks the newest commit of origin/main with the full local suite and reports it, so
# a main that goes red (two PRs each green alone, say) is caught at once, not by the next PR.
#   - The gate: local CI (scripts/ci-local.sh from that commit, balance suite forced on, its own sweep
#     left out) and one strict scene sweep. A new sweep violation seen in any mock, moment or props state fails the gate; one seen
#     only in seeded games is a finding, not a failure.
#   - It sets the commit status "main-guard". When main is red it opens, or comments on, one issue
#     labelled main-red with the failing steps; if commits were skipped since the last green one, it
#     bisects them to name the first red merge. The first green commit after closes the issue.
#   - Findings never mark main red and go to their own issues: seed-only sweep violations
#     (sweep-finding, owner art) and timing regressions against the previous main commit
#     (perf-regression), and phone-check failures (phone-regression). Timing and phone-check run at most
#     once an hour and are filed after two bad runs in a row.
# It is built to stay out of the way: one guard at a time, only the newest head (commits merged in
# between are skipped unless a bisect needs them), and it waits while any other job is queued for the
# exclusive software render lock. Each tick it also fast-forwards the shared checkout named by
# HITL_SHARED_CHECKOUT when that is clean, on main, and no ci-pr or local CI runs in it.
# Usage: scripts/main-guard.sh [--sha <commit>] [--no-post] [--no-bisect] [--loop <seconds>]
#   --sha       check this commit instead of origin/main's tip (checked again even if seen)
#   --no-post   no status, no issues: print the verdict only
#   --no-bisect when red, do not bisect the merges since the last green commit
#   --loop      check, sleep, and check again forever (for running it by hand)
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/tmpdir.sh"
# Niced commands go through nice10.sh so a process manager that renices by name can't lift their children.
NICE10="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/nice10.sh"
usage="usage: scripts/main-guard.sh [--sha <commit>] [--no-post] [--no-bisect] [--loop <seconds>]"
sha_arg=""; post=1; loop=""; no_bisect=0
while [ $# -gt 0 ]; do
  case "$1" in
    --sha) sha_arg="${2:?$usage}"; shift 2 ;;
    --no-post) post=0; shift ;;
    --no-bisect) no_bisect=1; shift ;;
    --loop) loop="${2:?$usage}"; shift 2 ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
done
if [ -n "$loop" ]; then
  while :; do bash "$0" ${sha_arg:+--sha "$sha_arg"} $([ $post = 0 ] && echo --no-post); sleep "$loop"; done
fi

REPO="$(cd "$(dirname "$0")/.." && pwd)"
# infra_failure: tells a machine failure (out of disk, memory or GPU) from a real one.
source "$REPO/scripts/lib/ci-capacity.sh"
# release.sh's record of which steps have passed on the commit (none for any other run).
source "$REPO/scripts/tools/step-ledger.sh"
ledger_init
ROOT="${CI_WORKTREE_ROOT:-$HOME/.cache/hitl-ci}"
LOCKS="${HITL_LOCK_DIR:-$HOME/.cache/hitl-ci}"
STATE="$ROOT/main-guard"
PERF_EVERY="${MAIN_GUARD_PERF_EVERY:-3600}"
mkdir -p "$STATE"
exec 7>"$STATE/guard.lock"
flock -n 7 || { echo "main-guard: another guard is running"; exit 0; }

# True when a process whose working directory is $1 runs ci-pr or local CI (found by PID, not by name).
busy_in() {
  local dir="$1" q c a
  for q in /proc/[0-9]*; do
    c="$(readlink "$q/cwd" 2>/dev/null)" || continue
    case "$c" in "$dir"|"$dir"/*) ;; *) continue ;; esac
    a="$(tr '\0' ' ' <"$q/cmdline" 2>/dev/null)" || continue
    case "$a" in *scripts/ci-pr.sh*|*scripts/ci-local.sh*) return 0 ;; esac
  done
  return 1
}
sync_shared() {
  local dir="${HITL_SHARED_CHECKOUT:-}"
  [ -n "$dir" ] && [ -d "$dir/.git" ] || return 0
  local br; br="$(git -C "$dir" branch --show-current)"
  [ -z "$(git -C "$dir" status --porcelain)" ] || return 0
  [ "$br" = main ] || [ -z "$br" ] || return 0
  busy_in "$dir" && { echo "main-guard: the shared checkout is in use; not updating it"; return 0; }
  git -C "$dir" fetch -q origin main || return 0
  # A detached checkout that sits on a commit of main's history goes back onto the main branch,
  # unless a bisect, rebase or merge is in progress there.
  if [ -z "$br" ]; then
    local f
    for f in BISECT_LOG rebase-merge rebase-apply MERGE_HEAD; do
      [ -e "$(git -C "$dir" rev-parse --path-format=absolute --git-path "$f")" ] && return 0
    done
    git -C "$dir" merge-base --is-ancestor HEAD origin/main 2>/dev/null && git -C "$dir" checkout -q main 2>/dev/null || return 0
  fi
  if [ -n "$(git -C "$dir" rev-list HEAD..origin/main)" ]; then
    git -C "$dir" merge -q --ff-only origin/main && echo "main-guard: shared checkout now at $(git -C "$dir" rev-parse --short HEAD)"
  fi
  # Its install follows its lockfile, so tools run from it (and the reviewer's servers) have every package.
  local npm="${MAIN_GUARD_NPM:-npm}"
  if ! (cd "$dir" && $npm ls --depth=0 >/dev/null 2>&1); then
    if (cd "$dir" && timeout 900 bash "$NICE10" $npm ci --no-audit --no-fund >/dev/null 2>&1); then echo "main-guard: shared checkout's node_modules reinstalled from its lockfile"
    else echo "main-guard: npm ci failed in the shared checkout"; fi
  fi
}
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

sync_shared
# MAIN_GUARD_FETCH replaces the fetch in tests, so they don't depend on reaching GitHub.
if [ -n "${MAIN_GUARD_FETCH:-}" ]; then bash -c "$MAIN_GUARD_FETCH"; else git -C "$REPO" fetch -q origin main; fi \
  || { echo "main-guard: cannot fetch origin/main" >&2; exit 2; }
sha="$(git -C "$REPO" rev-parse "${sha_arg:-${MAIN_GUARD_REF:-origin/main}}")" || exit 2
short="${sha:0:7}"
if [ -z "$sha_arg" ] && [ "$(cat "$STATE/last" 2>/dev/null)" = "$sha" ]; then exit 0; fi
# A tip run waits MAIN_GUARD_MIN_MINUTES (default 90) after the last finished check, so a day of
# merges is checked a few times, not once per merge; a red still gets its first bad merge named by the
# bisect. --sha always runs.
if [ -z "$sha_arg" ] && [ -f "$STATE/last" ] && [ -n "$(find "$STATE/last" -mmin "-${MAIN_GUARD_MIN_MINUTES:-90}" 2>/dev/null)" ]; then exit 0; fi

status() { # <state> <description>
  [ $post = 1 ] || return 0
  gh api "repos/{owner}/{repo}/statuses/$sha" -f state="$1" -f context=main-guard -f description="${2:0:140}" >/dev/null 2>&1 \
    || echo "main-guard: could not set the status" >&2
}
# When the last checked commit was green and nothing changed since that any check reads (only paths on
# scripts/ci-skip-paths: docs and the like), the new tip inherits the verdict and nothing runs.
prev="$(cat "$STATE/last" 2>/dev/null)"
if [ -z "$sha_arg" ] && [ -n "$prev" ] && [ "$prev" = "$(cat "$STATE/last-green" 2>/dev/null)" ] \
  && [ "$(git -C "$REPO" diff --name-only --no-renames "$prev" "$sha" 2>/dev/null | bash "$REPO/scripts/ci-classify.sh" "${MAIN_GUARD_SKIP_LIST:-$REPO/scripts/ci-skip-paths}")" = light ]; then
  echo "main-guard: $short changes only paths no check reads since ${prev:0:7}; inherits its green verdict"
  status success "Unchanged for the checks since ${prev:0:7} (docs and other paths no check reads)"
  echo "$sha" >"$STATE/last"; echo "$sha" >"$STATE/last-green"
  exit 0
fi
# A tip whose tree local CI already passed in full (scripts/tested-trees.sh: the PR merged into the base,
# recorded by ci-pr) is the same code that passed every check, so nothing runs.
if [ -z "$sha_arg" ] && tested="$(bash "$REPO/scripts/tested-trees.sh" check "$sha" --repo "$REPO" 2>/dev/null)"; then
  echo "main-guard: $short has the tree local CI already passed ($tested); nothing to run"
  status success "Same tree as a full local CI pass (${tested%% at=*})"
  echo "$sha" >"$STATE/last"; echo "$sha" >"$STATE/last-green"
  exit 0
fi

# Each run can be replaced for tests (scripts/main-guard.test.sh): MAIN_GUARD_SUITE (writes $SUMMARY),
# MAIN_GUARD_STRICT (writes $OUT/report.json), MAIN_GUARD_GOLDEN (the uncached golden run) and
# MAIN_GUARD_PERF (prints budget lines, exit 1 on a breach).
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
  # Local CI's step logs, kept beside the commit's logs when the gate fails (for two weeks), so a red
  # step's own output can be read after its run's temporary files are gone.
  rm -rf "$STATE/$cs-steps"; mkdir -p "$STATE/$cs-steps"
  export CI_LOGS="$STATE/$cs-steps"
  # The last green commit is the base for skipping checks whose inputs have not changed since it passed
  # them (MAIN_GUARD_NO_DELTA=1 runs everything). The commit itself is never its own base.
  local base; base="$(cat "$STATE/last-green" 2>/dev/null)"
  { [ "${MAIN_GUARD_NO_DELTA:-}" = 1 ] || [ "$base" = "$c" ]; } && base=""
  # The record is one commit's: a bisect's other commits are not written to it.
  local ledger="${LEDGER:-}"
  [ "$c" = "$sha" ] || ledger=""
  (
    [ -z "$ledger" ] || export HITL_STEP_LEDGER="$ledger" HITL_STEP_RUN="$LEDGER_RUN" HITL_STEP_RESUME="$LEDGER_RESUME"
    run "${MAIN_GUARD_SUITE:-}" "$STATE/$cs.log" env CI_FULL=1 CI_SKIP_SWEEP=1 ${base:+CI_FULL_BASE=$base} CI_DIR="$WT" bash "$WT/scripts/ci-local.sh" --base "$c^1" --summary "$summary"
  )
  ci_rc=$?
  local LEDGER="$ledger"
  if [ -z "$base" ] || git -C "$WT" cat-file -e "$base^{commit}" 2>/dev/null; then ledger_env "$WT" "$base"; else LEDGER_ENV=""; fi
  unset CI_LOGS
  [ "$ci_rc" -eq 0 ] && rm -rf "$STATE/$cs-steps"
  find "$STATE" -maxdepth 1 -type d -name '*-steps' -mtime +14 -exec rm -rf {} + 2>/dev/null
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
  # worktree, which goes when the gate ends: keep them beside the commit's logs, for two weeks.
  if [ "$golden_rc" -ne 0 ] && compgen -G "$WT/shots/golden/*.png" >/dev/null; then
    mkdir -p "$STATE/$cs-golden" && cp "$WT"/shots/golden/*.png "$STATE/$cs-golden/" \
      && echo "main-guard: kept golden's failure images in $STATE/$cs-golden"
  fi
  find "$STATE" -maxdepth 1 -type d -name '*-golden' -mtime +14 -exec rm -rf {} + 2>/dev/null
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
  # seeded games, with no page errors, explain a failed exit that does not make main red.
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

# One open issue per kind of finding: opened, commented on when the findings change, closed when clean.
# The open issues under a label that this guard opened: each carries a hidden marker line, so an issue
# a lane filed by hand under the same label is never closed or commented on.
own_issues() { # <label>
  gh issue list --state open --label "$1" --limit 100 --json number,body \
    | jq -r --arg m "<!-- main-guard:$1 -->" '.[] | select((.body // "") | contains($m)) | .number'
}
finding() { # <label> <description> <title> <failed: 0|1> <body file>
  local label="$1" desc="$2" title="$3" failed="$4" bodyf="$5"
  [ $post = 1 ] || return 0
  local open; open="$(own_issues "$label" | head -n 1)"
  if [ "$failed" = 0 ]; then
    [ -n "$open" ] && gh issue close "$open" --comment "Clean at $short." >/dev/null && echo "main-guard: closed #$open ($label)"
    rm -f "$STATE/$label.last"; return 0
  fi
  local print; print="$(md5sum <"$bodyf" | cut -c1-12)"
  [ -n "$open" ] && [ "$(cat "$STATE/$label.last" 2>/dev/null)" = "$print" ] && return 0
  local body; body="$(mktemp)"
  { echo "<!-- main-guard:$label -->"; echo "Main guard, \`$short\`: $title."; echo; echo '```'; cat "$bodyf"; echo '```'; } >"$body"
  gh label create "$label" --color fbca04 --description "$desc" >/dev/null 2>&1
  if [ -n "$open" ]; then gh issue comment "$open" --body-file "$body" >/dev/null && echo "main-guard: updated #$open ($label)"
  else gh issue create --title "$title at $short" --label "$label" --body-file "$body" >/dev/null && echo "main-guard: opened a $label issue"; fi
  echo "$print" >"$STATE/$label.last"; rm -f "$body"
}
WT=""
trap '[ -n "$WT" ] && git -C "$REPO" worktree remove --force "$WT" 2>/dev/null' EXIT
trap 'exit 143' TERM INT HUP
echo "main-guard: checking $short $(git -C "$REPO" log -1 --format=%s "$sha" | cut -c1-80)"
status pending "Main guard running"
t0=$(date +%s)
gate "$sha"
# A commit that can't be judged (gate_err) is tried again next tick. The same commit unjudged
# MAIN_GUARD_UNJUDGED_MAX times (default 2) is recorded as checked and filed for a person: a failure
# that looks like the machine every time may come from the code (a leak, a GPU crash), and re-running
# the full gate every tick would add the load it complains about.
if [ "$gate_err" = 1 ]; then
  echo "main-guard: could not judge $short (${gate_why:-a machine failure}); no verdict"
  status error "Main guard could not judge this commit: ${gate_why:-a machine failure}"
  n=$(( $(cat "$STATE/$short.unjudged" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$STATE/$short.unjudged"
  if [ "$n" -ge "${MAIN_GUARD_UNJUDGED_MAX:-2}" ]; then
    echo "$sha" >"$STATE/last"
    uj="$(mktemp)"
    printf '%s\n\n%s\n' "Could not judge this commit $n times in a row: ${gate_why:-a machine failure}." \
      "Every attempt failed with what looks like the machine, so the guard stops retrying it. If the machine was fine, the code may cause it (a leak, a GPU crash): run npm run ci on this commit to see." >"$uj"
    finding main-unjudged "Main commits the main guard could not judge" "main could not be judged" 1 "$uj"
    rm -f "$uj"
  fi
  exit 2
fi
rm -f "$STATE/$short.unjudged"
finding main-unjudged "Main commits the main guard could not judge" "main could not be judged" 0 /dev/null
what="$(red_steps "$short")"
secs=$(( $(date +%s) - t0 ))
echo "$sha" >"$STATE/last"

if [ "$gate_new" = 0 ]; then
  finding sweep-finding "Scene sweep findings from the main guard (owner: art)" "new scene sweep violations seen only in seeded games" \
    "$([ "$seed_new" = 0 ] && echo 0 || echo 1)" "$STATE/$short.seed-new.txt"
fi

# Timing against the previous main commit, and phone-check: at most once per PERF_EVERY seconds, each
# filed after two bad runs in a row. A check that never got its render lock counts as neither a good run
# nor a bad one. perf's bench pins and nices itself, so it runs under timeout only.
now=$(date +%s)
if [ $(( now - $(cat "$STATE/perf-at" 2>/dev/null || echo 0) )) -ge "$PERF_EVERY" ] \
  && { [ -n "${MAIN_GUARD_PERF:-}" ] || git -C "$REPO" cat-file -e "$sha:scripts/perf/bench.js" 2>/dev/null; }; then
  echo "$now" >"$STATE/perf-at"
  yield
  WT="$ROOT/main-guard-perf-$short-$$"
  if git -C "$REPO" worktree add -q --detach "$WT" "$sha"; then
    [ -d "$REPO/node_modules" ] && [ ! -L "$REPO/node_modules" ] && [ ! -e "$WT/node_modules" ] && ln -s "$REPO/node_modules" "$WT/node_modules"
    summary=""; out=""
    waits timing software 1200
    run "${MAIN_GUARD_PERF:-}" "$STATE/$short.perf.log" bash -c "bash scripts/with-render-lock.sh --software bash -c 'timeout 1200 node scripts/perf/bench.js --software --cores 2 --quality low --scenes garage,floor --runs 3 --seconds 5 --refs \"$sha^1,$sha\" --json \"$STATE/$short.perf.json\" >\"$STATE/$short.perf.txt\" 2>&1'; [ \$? -ne 75 ] || exit 75; node scripts/perf/budget.js '$STATE/$short.perf.json'"
    perf_rc=$?
    # Phone and tablet playability on the same cadence, so a touch regression from a change the PR
    # path filter doesn't catch (render, sim) is found within the hour.
    phone_rc=0
    if [ -n "${MAIN_GUARD_PHONE:-}" ] || [ -f "$WT/scripts/phone-check.js" ]; then
      waits phone-check GPU 900
      run "${MAIN_GUARD_PHONE:-}" "$STATE/$short.phone.log" bash scripts/with-render-lock.sh "--${HITL_GL:-gpu}" timeout 900 node scripts/phone-check.js --out "$STATE/phone-$short"
      phone_rc=$?
    fi
    git -C "$REPO" worktree remove --force "$WT" 2>/dev/null; WT=""
    if [ $phone_rc -eq 75 ]; then echo "main-guard: phone-check did not run: $(machine_why 75)"
    else
      if [ $phone_rc -eq 0 ]; then pstreak=0; else pstreak=$(( $(cat "$STATE/phone-streak" 2>/dev/null || echo 0) + 1 )); fi
      echo "$pstreak" >"$STATE/phone-streak"
      echo "main-guard: phone-check $([ $phone_rc -eq 0 ] && echo passes || echo "fails (exit $phone_rc), $pstreak run(s) in a row")"
      phone_body="$STATE/$short.phone.issue"
      { echo "phone-check exit $phone_rc"; grep -E 'FAIL|Error|error' "$STATE/$short.phone.log"; tail -n 3 "$STATE/$short.phone.log"; } 2>/dev/null >"$phone_body"
      if [ $phone_rc -eq 0 ]; then finding phone-regression "Phone and tablet playability failures found by the main guard" "phone-check fails on main" 0 "$phone_body"
      elif [ "$pstreak" -ge 2 ]; then finding phone-regression "Phone and tablet playability failures found by the main guard" "phone-check fails on main, in $pstreak runs in a row" 1 "$phone_body"; fi
    fi
    if [ $perf_rc -eq 75 ]; then echo "main-guard: timing did not run: $(machine_why 75)"
    else
      if [ $perf_rc -eq 0 ]; then streak=0; else streak=$(( $(cat "$STATE/perf-streak" 2>/dev/null || echo 0) + 1 )); fi
      echo "$streak" >"$STATE/perf-streak"
      echo "main-guard: timing $([ $perf_rc -eq 0 ] && echo "within budget" || echo "over budget, $streak run(s) in a row")"
      perf_body="$STATE/$short.perf.issue"
      { grep -E 'FAIL|x[0-9]' "$STATE/$short.perf.log"; echo; head -n 1 "$STATE/$short.perf.txt" 2>/dev/null; grep -E 'render' "$STATE/$short.perf.txt" 2>/dev/null; } >"$perf_body"
      if [ $perf_rc -eq 0 ]; then finding perf-regression "Timing regressions found by the main guard" "a timing regression against the previous main commit" 0 "$perf_body"
      elif [ "$streak" -ge 2 ]; then finding perf-regression "Timing regressions found by the main guard" "a timing regression against the previous main commit, in $streak runs in a row" 1 "$perf_body"; fi
    fi
  fi
fi

if [ -z "$what" ]; then
  echo "main-guard: $short PASS in ${secs}s"
  echo "$sha" >"$STATE/last-green"
  # Main's red record for auto CI (scripts/auto-ci.sh) clears on a green verdict for main's newest commit.
  git -C "$REPO" merge-base --is-ancestor "${MAIN_GUARD_TIP:-origin/main}" "$sha" 2>/dev/null && rm -f "$STATE/red" "$STATE/red-seen"
  status success "Full suite and sweep pass (${secs}s)"
  # Warm the event index and reused queries for the sim code now on main. Exit 0 warm, 1 a query
  # unanswered, 2 the index could not be built (logged); none of these turn main red.
  pw_dir="${HITL_SHARED_CHECKOUT:-$REPO}"
  if [ -n "${MAIN_GUARD_PREWARM:-}" ]; then (cd "$pw_dir" && bash -c "$MAIN_GUARD_PREWARM") >"$STATE/$short.prewarm.log" 2>&1; pw_rc=$?
  elif [ -f "$pw_dir/scripts/events/prewarm.js" ]; then (cd "$pw_dir" && timeout 900 bash "$NICE10" node scripts/events/prewarm.js --quiet) >"$STATE/$short.prewarm.log" 2>&1; pw_rc=$?
  else pw_rc=0; fi
  case $pw_rc in 0) ;; 124) echo "main-guard: prewarm was killed after its time limit (see $STATE/$short.prewarm.log)" ;; 2) echo "main-guard: prewarm could not build the event index (see $STATE/$short.prewarm.log)" ;; *) echo "main-guard: prewarm left a query unanswered (see $STATE/$short.prewarm.log)" ;; esac
  if [ $post = 1 ]; then
    for n in $(own_issues main-red); do
      gh issue close "$n" --comment "Green again at $short: the full suite and the sweep pass." >/dev/null
    done
  fi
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
# The red record auto CI holds render PRs on (scripts/auto-ci.sh) names only the steps red in two
# verdicts in a row on main's newest commit (a new commit, or the same one checked again), so one flake
# holds nothing. Only those verdicts count, not an older commit a bisect checks.
if git -C "$REPO" merge-base --is-ancestor "${MAIN_GUARD_TIP:-origin/main}" "$sha" 2>/dev/null; then
  repeated=""
  if [ -f "$STATE/red-seen" ]; then
    for step in $(tr ',' ' ' <<<"$what"); do
      cut -d' ' -f2- "$STATE/red-seen" | tr ', ' '\n\n' | grep -qxF "$step" && repeated+="${repeated:+, }$step"
    done
  fi
  echo "$short $what" >"$STATE/red-seen"
  if [ -n "$repeated" ]; then echo "$short $repeated" >"$STATE/red"; else rm -f "$STATE/red"; fi
fi
status failure "Red: $what"
# Report first, so a run stopped later (by the service's time limit, say) cannot lose it: the next
# tick sees this commit as checked.
issue=""
if [ $post = 1 ]; then
  body="$(mktemp)"
  {
    echo "<!-- main-guard:main-red -->"
    echo "Main guard: \`$short\` ($(git -C "$REPO" log -1 --format=%s "$sha")) is red: **$what**."
    echo
    [ -s "$STATE/$short.md" ] && { cat "$STATE/$short.md"; echo; }
    if [ "$gate_new" != 0 ]; then
      echo "New sweep violations outside seeded games:"; echo; echo '```'; cat "$STATE/$short.gate-new.txt"; echo '```'
    fi
    if [ "$ci_rc" -ne 0 ]; then
      echo; echo "Local CI, last lines:"; echo; echo '```'; tail -n 25 "$STATE/$short.log"; echo '```'
      # Each red step's own failure lines (its whole tail when it prints none).
      for step in $(tr ',' ' ' <<<"$what"); do
        slog="$STATE/$short-steps/$step.log"
        [ -f "$STATE/$short-steps/$step.retry.log" ] && slog="$STATE/$short-steps/$step.retry.log"
        [ -s "$slog" ] || continue
        lines="$(grep -E '^FAIL|[^a-z]FAIL[: ]|Error' "$slog" | head -n 40)"
        [ -n "$lines" ] || lines="$(tail -n 25 "$slog")"
        echo; echo "\`$step\` failed:"; echo; echo '```'; echo "$lines"; echo '```'
      done
    fi
  } >"$body"
  gh label create main-red --color b60205 --description "main fails the main guard" >/dev/null 2>&1
  issue="$(own_issues main-red | head -n 1)"
  if [ -n "$issue" ]; then
    gh issue comment "$issue" --body-file "$body" >/dev/null && echo "main-guard: commented on #$issue"
  else
    url="$(gh issue create --title "main is red at $short: $what" --label main-red --body-file "$body")" && echo "main-guard: opened $url"
    issue="${url##*/}"
  fi
  rm -f "$body"
fi

# Merges since the last green commit were skipped: bisect them to name the first red one, within
# MAIN_GUARD_BISECT_BUDGET seconds (waits for the lock included); past it, report the range narrowed so far.
[ "$no_bisect" = 1 ] && exit 1   # a release reports the commit, not the first red merge
green="$(cat "$STATE/last-green" 2>/dev/null)"
[ -n "$green" ] && git -C "$REPO" merge-base --is-ancestor "$green" "$sha" 2>/dev/null || exit 1
mapfile -t range < <(git -C "$REPO" rev-list --first-parent --reverse "$green..$sha")
lo=0; hi=$(( ${#range[@]} - 1 ))
[ "$hi" -gt 0 ] || exit 1
deadline=$(( $(date +%s) + ${MAIN_GUARD_BISECT_BUDGET:-2400} ))
echo "main-guard: bisecting ${#range[@]} merges since the last green ${green:0:7}"
while [ $lo -lt $hi ] && [ "$(date +%s)" -lt "$deadline" ]; do
  mid=$(( (lo + hi) / 2 ))
  YIELD_MAX=$(( deadline - $(date +%s) )) gate "${range[$mid]}"
  [ "$gate_err" = 1 ] && { stopped="${range[$mid]:0:7}"; break; }
  if [ -z "$(red_steps "${range[$mid]:0:7}")" ]; then lo=$((mid + 1)); else hi=$mid; fi
done
subject() { git -C "$REPO" log -1 --format=%s "$1"; }
if [ $lo -eq $hi ]; then
  note="First red merge since the last green \`${green:0:7}\`: \`${range[$lo]:0:7}\` ($(subject "${range[$lo]}"))."
  echo "main-guard: first red merge ${range[$lo]:0:7}"
else
  why="ran out of time"; [ -n "${stopped:-}" ] && why="could not judge \`$stopped\` (a machine failure)"
  note="The bisect $why: the first red merge is between \`${range[$lo]:0:7}\` ($(subject "${range[$lo]}")) and \`${range[$hi]:0:7}\` ($(subject "${range[$hi]}"))."
  echo "main-guard: bisect stopped at ${range[$lo]:0:7}..${range[$hi]:0:7}"
fi
[ -n "$issue" ] && gh issue comment "$issue" --body "$note" >/dev/null
exit 1
