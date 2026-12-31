#!/usr/bin/env bash
# Runs locally everything the CI workflow runs, gated on exit codes, and prints a summary table.
# Usage: scripts/ci-local.sh [--base <ref>] [--title "<pr title>"] [--summary <file>]
#   --base     ref the commit check compares against (default origin/main)
#   --title    PR title for the commit check (skipped when empty)
#   --summary  also write the summary table (markdown) to this file
# The balance suite runs alongside the other steps; the rest run in order. Exit 0 when all pass, 1
# when a step fails on the code, 3 when the only failures are the machine's (see machine_why).
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/tmpdir.sh"

BASE="origin/main"; TITLE=""; SUMMARY=""
while [ $# -gt 0 ]; do
  case "$1" in
    --base) BASE="$2"; shift 2 ;;
    --title) TITLE="$2"; shift 2 ;;
    --summary) SUMMARY="$2"; shift 2 ;;
    *) echo "ci-local: unknown option $1" >&2; exit 2 ;;
  esac
done

# Tools come from this script's own checkout; the tree under test is CI_DIR (default: that checkout).
SELF="$(cd "$(dirname "$0")" && pwd)"
# A release run records each step's result, and a resumed one skips the steps already passed
# (scripts/tools/step-ledger.sh). Every other run has no record.
source "$SELF/tools/step-ledger.sh"
ledger_init
# Where release.sh's GitHub runs of the long test steps leave their results. Taken out of the
# environment like the ledger, so a self-test's stand-in suite cannot read them.
REMOTE="${HITL_RELEASE_REMOTE:-}"; unset HITL_RELEASE_REMOTE
# Every test run here is real: scripts/test-cache.sh never skips one.
export HITL_NO_TEST_CACHE=1
# Every step's wall and CPU time go to the team's timing log (scripts/lib/timing.sh).
source "$SELF/lib/timing.sh"
cd "${CI_DIR:-$SELF/..}"
# CI_LOGS keeps the step logs in that directory instead of a temporary one removed at the end.
LOGS="${CI_LOGS:-$(mktemp -d)}"; mkdir -p "$LOGS"
declare -a NAMES RESULTS TIMES
now() { date +%s; }
# Notes for the summary, kept in a file so steps running in the background can add them.
note() { echo "$*" >>"$LOGS/notes"; }
# CI_DELTA_FILE (ci-pr.sh, from scripts/ci-delta.sh) lists the files that differ from the tree this PR last
# passed in full. A check's result depends only on its inputs, so one whose inputs are none of those files
# passed before and is skipped. reaches <regex> <files>: the check's gate matches the PR's files and, when a
# delta is known, also the delta. The main guard (CI_FULL=1) never uses a delta.
have_delta=0; delta=""; full_delta=0
if [ "${CI_FULL:-}" != 1 ] && [ -n "${CI_DELTA_FILE:-}" ] && [ -f "$CI_DELTA_FILE" ]; then have_delta=1; delta="$(cat "$CI_DELTA_FILE")"; fi
# The main guard (CI_FULL=1) hands over the commit its last green run passed (CI_FULL_BASE). A check that
# reads none of the files differing from that commit passed there and is skipped; one that reads any of
# them runs. Without the base, or one the repository does not have, every check runs.
if [ "${CI_FULL:-}" = 1 ] && [ -n "${CI_FULL_BASE:-}" ] && git cat-file -e "${CI_FULL_BASE}^{commit}" 2>/dev/null; then
  full_delta=1; have_delta=1; delta="$(git diff --name-only --no-renames "$CI_FULL_BASE" HEAD)"
fi
# An empty delta (the tree equals the passed one) matches nothing, so every gated check is skipped.
reaches() {
  grep -qE "$1" <<<"$2" || return 1
  [ "$have_delta" = 1 ] || return 0
  grep -qE "$1" <<<"$delta"
}
# touched <regex>: the gate of a check that reads the change's own file list. A full run judges everything
# since CI_FULL_BASE, not the last merge alone, and without a base skips nothing; a PR run judges its
# files since the merge base with BASE, and its delta.
touched() {
  if [ "${CI_FULL:-}" = 1 ]; then
    [ "$full_delta" = 1 ] || return 0
    reaches "$1" "$delta"; return
  fi
  local mb
  mb="$(git merge-base "$BASE" HEAD 2>/dev/null)" || mb=""
  reaches "$1" "$({ [ -n "$mb" ] && git diff --name-only --no-renames "$mb"; git ls-files --others --exclude-standard; })"
}
if [ "$full_delta" = 1 ]; then note "Checks whose inputs match ${CI_FULL_BASE:0:7}, the commit the last green full run checked, were skipped: $(grep -c . <<<"$delta" || true) file(s) differ."
elif [ "$have_delta" = 1 ]; then note "Checks whose inputs match the tree this PR last passed were skipped: $(grep -c . <<<"$delta" || true) file(s) differ (scripts/ci-delta.sh)."; fi
load1() { cut -d' ' -f1 /proc/loadavg 2>/dev/null || echo 0; }

# At most HITL_CI_SLOTS runs at once on the machine (scripts/lib/ci-capacity.sh); a run past the cap
# waits here, before it installs anything. The slot is held on fd 6 until the run exits. A run that
# gets no slot is a machine failure (exit 3), not a code one.
source "$SELF/lib/ci-capacity.sh"
slot_t0=$EPOCHREALTIME
ci_slot_take 6; slot_rc=$?
timing_log kind=lock mode=ci-run for=ci-local wait_s="$(awk -v a="$EPOCHREALTIME" -v b="$slot_t0" 'BEGIN { printf "%.1f", a - b }')" ${CI_SLOT:+slot=$CI_SLOT} $([ $slot_rc = 0 ] || echo timed_out=1)
if [ $slot_rc -ne 0 ]; then
  echo "ci-local: gave up waiting for a CI run slot; the machine is full, re-run later"
  [ -n "$SUMMARY" ] && printf '| step | result | seconds |\n|---|---|---|\n| ci-run-slot | error: machine (no CI run slot after %ss) | 0 |\n' "${CI_RUN_WAIT:-7200}" >"$SUMMARY"
  exit 3
fi
[ "${CI_SLOT_WAITED:-0}" -gt 0 ] && note "waited ${CI_SLOT_WAITED}s for a CI run slot (at most $(ci_slot_count) runs at once)"
run_load0="$(load1)"; run_going0="$(ci_runs_going)"

record() { NAMES+=("$1"); RESULTS+=("$2"); TIMES+=("$3"); }

bal_pid=""
bal_running() { [ -n "$bal_pid" ] && kill -0 "$bal_pid" 2>/dev/null && echo 1 || echo 0; }
# A failed step whose output says the machine ran out of something (infra_failure) runs once more
# after a pause. Failing that way again records "error: machine (...)", which makes the run exit 3
# instead of 1. Render steps retry inside render_step, so here they are only classified, from their
# last pass (<name>.retry.log when there was one). Exit 75, a lock wait that ran out, is the machine.
machine_why() { # <rc> <log> <seconds>: prints the reason when the failure is the machine's
  [ "$1" -eq 75 ] && { echo "timed out waiting for a lock"; return 0; }
  infra_failure "$2" "$3"
}
reused_step() { # <name>: records a step an earlier release run passed, instead of running it
  local from
  from="$(ledger_reuse "$1")" || return 1
  record "$1" "skipped: passed in release run $from" 0
  timing_log kind=step tool=ci-local step="$1" skipped=1 reused=1 wall_s=0 exit=0
}
# A check whose whole output is one `skipped: <why>` line did nothing: the table records that line.
only_skip() { # <log>
  awk 'NR == 1 && /^skipped: / { line = $0; next } { more = 1 } END { if (line == "" || more) exit 1; print line }' "$1" 2>/dev/null
}
step() {
  local name="$1"; shift
  ! reused_step "$name" || return 0
  if ledger_failing "$name"; then local -x HITL_NO_CHECK_CACHE=1; fi
  ledger_start "$name"
  local t0 c0 b0 rc=0; t0=$(now); c0=$(timing_child_cpu); b0=$(bal_running)
  local log="$LOGS/$name.log" why=""
  rm -f "$LOGS/$name.retry.log"
  "$@" >"$log" 2>&1 || rc=$?
  local last=$(( $(now) - t0 ))
  if [ $rc -ne 0 ] && [ "$1" != render_step ] && why="$(machine_why "$rc" "$log" "$last")"; then
    echo "$name: failed on the machine ($why); retrying once"
    timing_log kind=infra tool=ci-local step="$name" why="$why" load1="$(load1)" exit=$rc
    sleep "${CI_INFRA_RETRY_WAIT:-20}"
    local t1; t1=$(now); rc=0
    "$@" >"$LOGS/$name.retry.log" 2>&1 || rc=$?
    last=$(( $(now) - t1 ))
    { echo "---- retry after a machine failure ($why)"; cat "$LOGS/$name.retry.log"; } >>"$log"
    [ $rc -eq 0 ] && { note "$name passed only on its retry after a machine failure ($why)"; ledger_add "$name" recovered; }
  fi
  local wall=$(( $(now) - t0 ))
  if [ $rc -eq 0 ]; then
    local said="$log"; [ -f "$LOGS/$name.retry.log" ] && said="$LOGS/$name.retry.log"
    record "$name" "$(only_skip "$said" || echo pass)" "$wall"; ledger_done "$name" 0 "$said"
  else
    local lastlog="$log"; [ -f "$LOGS/$name.retry.log" ] && lastlog="$LOGS/$name.retry.log"
    if why="$(machine_why "$rc" "$lastlog" "$last")"; then record "$name" "error: machine ($why)" "$wall"; ledger_done "$name" "$rc" "" machine
    else record "$name" FAIL "$wall"; ledger_done "$name" "$rc"; fi
    echo "---- $name failed; last lines:"; tail -n 25 "$log"
  fi
  # CPU counts only when the background balance run did not finish (and add its own) meanwhile.
  local cpu=""
  [ "$b0" = "$(bal_running)" ] && cpu="cpu_s=$(awk -v a="$(timing_child_cpu)" -v b="$c0" 'BEGIN { printf "%.2f", a - b }')"
  timing_log kind=step tool=ci-local step="$name" wall_s="$wall" $cpu exit=$rc
}

# pstep <name> <command...> starts a step in the background (golden, alongside the GPU steps): its output goes to $LOGS/<name>.log and
# its result to $LOGS/<name>.result, with its own vite cache (a dev server re-optimizing a dependency
# must not reload another step's page) and its own CPU in the timing log. pjoin waits for the
# background steps and records them.
declare -a PNAMES PPIDS
pstep() {
  local name="$1"; shift
  ! reused_step "$name" || return 0
  (
    if ledger_failing "$name"; then export HITL_NO_CHECK_CACHE=1; fi
    ledger_start "$name"
    me=$BASHPID; c0=$(timing_child_cpu "$me"); t0=$(now); rc=0
    rm -f "$LOGS/$name.retry.log"
    HITL_VITE_CACHE=".vite/parallel-$name" "$@" >"$LOGS/$name.log" 2>&1 || rc=$?
    wall=$(( $(now) - t0 ))
    echo "$rc $wall" >"$LOGS/$name.result"
    # Written here, not when the step is collected, so a run cut off meanwhile keeps the result.
    if [ $rc -ne 0 ] && machine_why "$rc" "$LOGS/$name.log" "$wall" >/dev/null; then ledger_done "$name" "$rc" "" machine
    else ledger_done "$name" "$rc" "$LOGS/$name.log"; fi
    timing_log kind=step tool=ci-local step="$name" wall_s="$wall" cpu_s="$(awk -v a="$(timing_child_cpu "$me")" -v b="$c0" 'BEGIN { printf "%.2f", a - b }')" exit=$rc parallel=1
  ) &
  PNAMES+=("$name"); PPIDS+=($!)
}
pjoin() { # <start time> [phase name]
  local t0="$1" i rc wall sum=0
  for i in "${!PPIDS[@]}"; do
    wait "${PPIDS[$i]}"
    read -r rc wall <"$LOGS/${PNAMES[$i]}.result" 2>/dev/null || { rc=1; wall=0; }
    sum=$(( sum + wall ))
    if [ "$rc" = 0 ]; then record "${PNAMES[$i]}" "$(only_skip "$LOGS/${PNAMES[$i]}.log" || echo pass)" "$wall"
    else
      local log="$LOGS/${PNAMES[$i]}.log" why; [ -f "$LOGS/${PNAMES[$i]}.retry.log" ] && log="$LOGS/${PNAMES[$i]}.retry.log"
      if why="$(machine_why "$rc" "$log" "$wall")"; then record "${PNAMES[$i]}" "error: machine ($why)" "$wall"
      else record "${PNAMES[$i]}" FAIL "$wall"; fi
      echo "---- ${PNAMES[$i]} failed; last lines:"; tail -n 25 "$LOGS/${PNAMES[$i]}.log"
    fi
  done
  local phase=$(( $(now) - t0 ))
  timing_log kind=phase tool=ci-local phase="${2:-browser}" wall_s="$phase" background_s="$sum" steps="$(IFS=,; echo "${PNAMES[*]}")"
  PNAMES=(); PPIDS=()
}

# The tooling self-tests (the CI, lock, hook and guard scripts' own tests) run only when the change
# touches scripts/ or .claude/ (where those scripts, the timing log and the perf budget live) or the
# package files and vite.config.js (the tools' dependencies and dev servers); the main guard
# (CI_FULL=1) runs them when a release is cut.
tool_changes=1
if [ "$full_delta" = 1 ]; then
  tool_mb="$CI_FULL_BASE"; tool_files="$delta"
  reaches '^(scripts/|\.claude/|package\.json$|package-lock\.json$|vite\.config\.js$)' "$tool_files" || tool_changes=0
elif [ "${CI_FULL:-}" != 1 ]; then
  tool_mb="$(git merge-base "$BASE" HEAD 2>/dev/null)" || tool_mb=""
  # The file list is read whole before matching: grep -q exits at the first match and a writer still
  # sending would die of SIGPIPE, which pipefail turns into "no match" (the self-tests skipped).
  tool_files="$({ git diff --name-only --no-renames "$tool_mb"; git ls-files --others --exclude-standard; } 2>/dev/null)"
  if [ -n "$tool_mb" ] && ! reaches '^(scripts/|\.claude/|package\.json$|package-lock\.json$|vite\.config\.js$)' "$tool_files"; then
    tool_changes=0
  fi
fi
# Of the self-tests, a PR runs only those whose tool the change touches (ci-covers.sh reads each toolkit
# entry's `covers:`); the main guard runs them all. Without a merge base every self-test runs.
tool_select=0; tool_relevant=""
if { [ "${CI_FULL:-}" != 1 ] || [ "$full_delta" = 1 ]; } && [ -n "${tool_mb:-}" ] && [ "$tool_changes" = 1 ]; then
  tool_relevant="$(printf '%s\n' "$tool_files" | bash "$SELF/ci-covers.sh" "$PWD")" && tool_select=1
fi
# Under ci-pr (CI_PR_SELFTESTS=1) a self-test the PR changes runs as the PR wrote it, in place in the
# PR's tree, so it exercises the PR's own copies of the scripts it tests (a PR that adds behaviour and
# its test together passes, and one that fixes a broken test is judged by the fix). The run says so.
pr_selftest() { # <name> <command...>: sets PR_TEST_TMP to the PR's test file when the step's test was swapped
  PR_TEST_TMP=""; PR_TEST_ORIG=""
  [ "${CI_PR_SELFTESTS:-}" = 1 ] && [ -n "${tool_mb:-}" ] || return 0
  local arg rel
  for arg in "${@:2}"; do
    case "$arg" in "$SELF"/*.test.sh|"$SELF"/*.test.mjs|"$SELF"/*/*.test.sh|"$SELF"/*/*.test.mjs) rel="${arg#"$SELF"/}" ;; *) continue ;; esac
    [ -f "scripts/$rel" ] && ! cmp -s "scripts/$rel" "$arg" || return 0
    git diff --quiet --no-renames "$tool_mb" -- "scripts/$rel" 2>/dev/null && return 0
    PR_TEST_ORIG="$arg"; PR_TEST_TMP="$PWD/scripts/$rel"
    note "$1 ran this PR's version of \`scripts/$rel\` against the PR's scripts, not main's; check the test was not weakened"
    return 0
  done
}
tool_step() { # <name> <command...>
  if [ "$tool_changes" = 1 ] && [ "$tool_select" = 1 ]; then
    local a rel=""
    for a in "${@:2}"; do case "$a" in "$SELF"/*.test.*) rel="scripts/${a#"$SELF"/}"; break ;; esac; done
    if [ -n "$rel" ] && ! grep -Fxq -- "$rel" <<<"$tool_relevant"; then
      record "$1" "skipped: nothing this self-test covers changed" 0; timing_log kind=step tool=ci-local step="$1" skipped=1 wall_s=0 exit=0
      return 0
    fi
  fi
  if [ "$tool_changes" = 1 ]; then
    pr_selftest "$@"
    # The self-tests are independent and light: a few run side by side (collected by tool_join).
    while [ "$(jobs -rp | wc -l)" -ge "${CI_SELFTEST_JOBS:-4}" ]; do wait -n; done
    if [ -n "$PR_TEST_TMP" ]; then
      local args=() a
      for a in "$@"; do [ "$a" = "$PR_TEST_ORIG" ] && a="$PR_TEST_TMP"; args+=("$a"); done
      pstep "${args[@]}"
    else pstep "$@"; fi
  else record "$1" "skipped: no tooling changes" 0; timing_log kind=step tool=ci-local step="$1" skipped=1 wall_s=0 exit=0; fi
}

# Dependencies: a clean install unless node_modules already matches the lockfile.
# npm ci empties a symlinked node_modules's target, so a shared link is dropped first.
deps() {
  if [ -d node_modules ] && npm ls --depth=0 >/dev/null 2>&1; then return 0; fi
  if [ -L node_modules ]; then rm node_modules; fi
  npm ci
}
step deps deps
# The browser builds the installed Playwright asks for, which a package bump changes.
step browsers bash "$SELF/playwright-browsers.sh"
tracked_modules() { test -z "$(git ls-files node_modules)" || { echo "node_modules is tracked by git"; return 1; }; }
step no-node-modules tracked_modules
# From here on a resumed release may reuse a pass: the steps above set up the tree and always run. A
# delta base this repository does not have says nothing about what an earlier run skipped.
if [ "$full_delta" = 1 ]; then ledger_env "$PWD" "$CI_FULL_BASE"
elif [ -z "${CI_FULL_BASE:-}" ]; then ledger_env "$PWD" ""; fi
# Steps GitHub's own checks (.github/workflows/ci.yml) already run on the same merged code: a PR run
# records them as covered there, and the main guard (CI_FULL=1) still runs them here.
gh_step() { # <name> <github job> <command...>
  local name="$1" job="$2"; shift 2
  if [ "${CI_FULL:-}" = 1 ]; then step "$name" "$@"
  else record "$name" "skipped: GitHub's $job check runs it" 0; timing_log kind=step tool=ci-local step="$name" skipped=1 github=1 wall_s=0 exit=0; fi
}
# A dependency update (CI_BOT=1, ci-pr.sh --allow-bot) is nobody's branch: no author ran anything on it.
# One that reaches what the game is built with or runs on (scripts/ci-game-deps.mjs) runs the unit tests,
# the build, a start of the built game, lifecycle and soak here. Any doubt counts as reaching it.
bot=""
if [ "${CI_BOT:-}" = 1 ] && [ "${CI_FULL:-}" != 1 ]; then
  bot_rc=0; bot_deps="$(node "$SELF/ci-game-deps.mjs" --root "$PWD" --base "$BASE" 2>"$LOGS/game-deps.log")" || bot_rc=$?
  case $bot_rc in
    1) bot=tools; note "Dependency update: no package the game is built with or runs on changes (release tools or Actions only), so test:fast, build, built-boot, lifecycle and soak were skipped." ;;
    0) bot=game; note "Dependency update: it reaches the game (${bot_deps}), so test:fast, build, built-boot, lifecycle, soak, phone-check and stage ran here." ;;
    *) bot=game; note "Dependency update: could not tell what it reaches ($(head -c 200 "$LOGS/game-deps.log")), so test:fast, build, built-boot, lifecycle, soak, phone-check and stage ran here." ;;
  esac
fi
# game_step <name> <github job> <command...>: gh_step, except on a dependency update.
game_step() {
  case "$bot" in
    game) local name="$1"; shift 2; step "$name" "$@" ;;
    tools) record "$1" "skipped: no game dependency changed" 0; timing_log kind=step tool=ci-local step="$1" skipped=1 wall_s=0 exit=0 ;;
    *) gh_step "$@" ;;
  esac
}
# A parse check of every script, so a syntax error fails in seconds with its file and line.
syntax() {
  local failed=0
  while IFS= read -r f; do node --check "$f" || failed=1; done < <(git ls-files 'src/**.js' 'src/**.mjs' 'scripts/**.js' 'scripts/**.mjs' 'blender/**.mjs')
  return $failed
}
gh_step syntax test syntax
# docs/features/ against the data: every staged event, item, perk, moment kind, quick post, prompt,
# music night genre and era has an entry, and every id the file names exists (scripts/features-ids.mjs).
step features-ids node "$SELF/features-ids.mjs" --root "$PWD"
# Every docs/features/ entry with an id has media, a spec or an explicit none; no rendering (about 0.2 s).
feature_media_check() { [ -f scripts/feature-media/render.mjs ] || { echo "no scripts/feature-media in this tree"; return 0; }; npm run -s feature-media -- --check; }
step feature-media-check feature_media_check
# Every script and check has a docs/toolkit/ entry, and every entry is well formed (scripts/toolkit.mjs).
toolkit_check() { [ -f scripts/toolkit.mjs ] || { echo "no scripts/toolkit.mjs in this tree"; return 0; }; node scripts/toolkit.mjs --check; }
step toolkit toolkit_check
# A changed golden image or sweep-baseline entry needs its own before/after media on the PR
# (scripts/baseline-media.sh); without a PR number it only says so.
step baseline-media env BASE="$BASE" bash "$SELF/baseline-media.sh" --check
selftests_t0=$(now)
tool_step ci-classify bash "$SELF/ci-classify.test.sh"
tool_step ci-keep-logs bash "$SELF/ci-keep-logs.test.sh"
tool_step ci-pr-selftest bash "$SELF/ci-pr-selftest.test.sh"
tool_step wait-for bash "$SELF/wait-for.test.sh"
tool_step check-commits bash "$SELF/check-commits.test.sh"
tool_step review-prep bash "$SELF/review-prep.test.sh"
tool_step review-verdict bash "$SELF/review-verdict.test.sh"
tool_step pr-body bash "$SELF/pr-body.test.sh"
tool_step test-cache bash "$SELF/test-cache.test.sh"
tool_step tmp-clean bash "$SELF/tmp-clean.test.sh"
tool_step shared-sync bash "$SELF/shared-sync.test.sh"
tool_step feature-media-auto bash "$SELF/feature-media-auto.test.sh"
tool_step tested-trees bash "$SELF/tested-trees.test.sh"
tool_step ci-delta bash "$SELF/ci-delta.test.sh"
tool_step heavy bash "$SELF/heavy.test.sh"
tool_step ci-merge-only bash "$SELF/ci-merge-only.test.sh"
tool_step nice10 bash "$SELF/nice10.test.sh"
tool_step ci-covers bash "$SELF/ci-covers.test.sh"
tool_step release bash "$SELF/release.test.sh"
tool_step remote-queue bash "$SELF/remote-queue.test.sh"
tool_step main-red bash "$SELF/main-red.test.sh"
tool_step pwa-plugin bash "$SELF/pwa-plugin.test.sh"
tool_step playwright-browsers bash "$SELF/playwright-browsers.test.sh"
# Install, update, kill and relaunch in WebKit (about two minutes): the main guard's full run only.
# It builds the whole game and serves it, so the game's source, its assets and page, the build config and the PWA scripts are its inputs.
pwa_inputs='^(src/|public/|index\.html$|package(-lock)?\.json$|vite\.config\.js$|scripts/(pwa|vite-pwa|lib/))'
if [ "${CI_FULL:-}" = 1 ]; then
  if [ "$full_delta" = 1 ] && ! grep -qE "$pwa_inputs" <<<"$delta"; then
    record pwa-webkit "skipped: nothing it reads differs from the last green full run" 0; timing_log kind=step tool=ci-local step=pwa-webkit skipped=1 wall_s=0 exit=0
  else step pwa-webkit node "$SELF/pwa-webkit.js"; fi
fi
tool_step test-push bash "$SELF/test-push.test.sh"
tool_step ci-pr-trust bash "$SELF/ci-pr-trust.test.sh"
tool_step drive bash "$SELF/tools/drive.test.sh"
tool_step reset-teammate bash "$SELF/team/reset-teammate.test.sh"
tool_step pace-browser node "$SELF/pace-browser.test.mjs"
tool_step test-related bash "$SELF/tools/test-related.test.sh"
tool_step job bash "$SELF/tools/job.test.sh"
tool_step changelog-auto bash "$SELF/tools/changelog-auto.test.sh"
tool_step gh-as bash "$SELF/tools/gh-as.test.sh"
tool_step node-modules bash "$SELF/node-modules.test.sh"
tool_step commit-msg bash "$SELF/hooks/commit-msg.test.sh"
tool_step pre-push bash "$SELF/hooks/pre-push.test.sh"
tool_step render-lock bash "$SELF/render-lock-held.test.sh"
tool_step with-render-lock bash "$SELF/with-render-lock.test.sh"
tool_step ci-bot-check bash "$SELF/ci-bot-check.test.sh"
tool_step ci-game-deps bash "$SELF/ci-game-deps.test.sh"
tool_step review-carry bash "$SELF/review-carry.test.sh"
tool_step auto-ci bash "$SELF/auto-ci.test.sh"
tool_step watched-media bash "$SELF/watched-media.test.sh"
tool_step golden-resolve bash "$SELF/golden-resolve.test.sh"
tool_step baseline-media-test bash "$SELF/baseline-media.test.sh"
tool_step merge-union-check bash "$SELF/merge-union-check.test.sh"
tool_step claude-hooks bash "$SELF/hooks/claude/test.sh"
# Minutes long, so the full run takes it only when the guard or its test changed.
if [ "${CI_FULL:-}" = 1 ]; then tool_step main-guard bash "$SELF/main-guard.test.sh"
else gh_step main-guard tools bash "$SELF/main-guard.test.sh"; fi
tool_step gl node "$SELF/lib/gl.test.mjs"
tool_step boot node "$SELF/lib/boot.test.mjs"
tool_step ci-capacity bash "$SELF/ci-capacity.test.sh"
tool_step quiet bash "$SELF/quiet.test.sh"
tool_step dashboard node --test "$SELF/dashboard/dashboard.test.mjs"
tool_step features-ids-test bash "$SELF/features-ids.test.sh"
tool_step gates bash "$SELF/gates.test.sh"
tool_step toolkit-test node "$SELF/toolkit.test.mjs"
tool_step capture bash "$SELF/capture.test.sh"
pjoin "$selftests_t0" selftests

# The balance suite is the slow one; start it now and collect it at the end.
# ...unless the change cannot move the game's balance: every changed path (commits since the base,
# uncommitted edits and new files) matches scripts/ci-balance-skip-paths. The list and the classifier
# come from the base, and any doubt (no list, no classifier, nothing to compare) runs the suite.
# CI_FULL=1 (the main guard) always runs it.
bal_mode=full
[ "${CI_FULL:-}" = 1 ] || bal_mode=github
if [ "$bal_mode" = full ] && [ "${CI_FULL:-}" != 1 ] && git show "$BASE:scripts/ci-balance-skip-paths" >"$LOGS/bal-skip" 2>/dev/null \
  && git show "$BASE:scripts/ci-classify.sh" >"$LOGS/classify.sh" 2>/dev/null \
  && bal_mb="$(git merge-base "$BASE" HEAD 2>/dev/null)"; then
  bal_mode="$({ git diff --name-only --no-renames "$bal_mb"; git ls-files --others --exclude-standard; } | bash "$LOGS/classify.sh" "$LOGS/bal-skip")"
fi
# The run through the PR's own ci-local.sh leaves out what main's run already did on the same tree.
[ "${CI_OWN:-}" = 1 ] && [ "${CI_FULL:-}" != 1 ] && bal_mode=github
# Vitest defaults to a worker per core, so a few runs at once (several PRs gating, or balance beside
# test:fast) oversubscribe the machine and slow bot-run tests past their timeout. Each run takes its
# share of the cores the load leaves free (vitest_workers), read when test:fast starts. A release's test:fast
# takes the cap instead (fast_workers).
VITEST_WORKERS="${VITEST_WORKERS:-}"
# fast_workers <VITEST_WORKERS as given> <this run's share>: the workers test:fast runs with. A release takes
# the cap whatever the load: the suite costs about the same CPU time at any count, so the few workers a busy
# machine leaves only stretch it out.
fast_workers() {
  if [ -z "$1" ] && [ "${CI_FULL:-}" = 1 ]; then vitest_workers "$(nproc)" 0 1; else echo "$2"; fi
}
# The suite is deterministic in its inputs: the sim and its data (which import nothing else), the
# balance test and its worker, the test config, the lockfile and Node. A pass is recorded under that
# hash, and the same inputs later skip the suite (a retest, or main moving without touching the sim).
# HITL_NO_CHECK_CACHE=1 turns this off, as it does for the render checks.
BAL_CACHE="$HOME/.cache/hitl-ci/balance"
balance_hash() {
  { node --version
    find src/sim src/data tests/sim/balance.test.js tests/sim/balance-worker.js vite.config.js package-lock.json -type f 2>/dev/null \
      | LC_ALL=C sort | xargs sha256sum
  } | sha256sum | cut -c1-32
}
bal_hash=""; bal_passed=""
if [ "$bal_mode" = full ] && [ "${HITL_NO_CHECK_CACHE:-}" != 1 ]; then
  bal_hash="$(balance_hash 2>/dev/null)" || bal_hash=""
  [ -n "$bal_hash" ] && [ -f "$BAL_CACHE/$bal_hash.pass" ] && bal_passed="$(cat "$BAL_CACHE/$bal_hash.pass")"
  [ -n "$bal_hash" ] && timing_log kind=cache tool=test:balance cache="$([ -n "$bal_passed" ] && echo hit || echo miss)" input="$bal_hash"
fi
# remote_part <exits|balance|full>:0 or 1 is the GitHub run's verdict on this commit; 75 means run it here
# (no GitHub run, or one that did not deliver).
remote_part() {
  [ -n "$REMOTE" ] || return 75
  bash "$SELF/release-remote.sh" collect "$REMOTE" "$(git rev-parse HEAD)" "$1"
}
balance_check() {
  local rc=0
  remote_part balance || rc=$?
  [ $rc -eq 75 ] || return $rc
  npm run test:balance
}
bal_t0=$(now); bal_reused=""
# A balance run that failed on this commit is not answered by a cached pass of the same sim inputs.
bal_failing=0
if ledger_failing test:balance; then bal_failing=1; bal_passed=""; fi
if bal_reused="$(ledger_reuse test:balance)"; then
  echo "test:balance: passed in release run $bal_reused"
elif [ "$bal_mode" = github ]; then
  echo "test:balance: skipped: GitHub's balance check runs it"
elif [ "$bal_mode" = light ]; then
  echo "test:balance: skipped: no sim changes"
elif [ -n "$bal_passed" ]; then
  echo "test:balance: skipped: these sim inputs passed on ${bal_passed:-an earlier run}"
else
  (
    [ "$bal_failing" = 0 ] || export HITL_NO_CHECK_CACHE=1
    ledger_start test:balance
    me=$BASHPID; c0=$(timing_child_cpu "$me"); t0=$(now); rc=0
    balance_check || rc=$?
    timing_log kind=step tool=ci-local step=test:balance wall_s=$(( $(now) - t0 )) cpu_s="$(awk -v a="$(timing_child_cpu "$me")" -v b="$c0" 'BEGIN { printf "%.2f", a - b }')" exit=$rc
    if [ $rc -ne 0 ] && infra_failure "$LOGS/test:balance.log" $(( $(now) - t0 )) >/dev/null; then ledger_done test:balance "$rc" "" machine
    else ledger_done test:balance "$rc"; fi
    if [ $rc -eq 0 ] && [ -n "$bal_hash" ]; then
      { mkdir -p "$BAL_CACHE" && git rev-parse --short HEAD >"$BAL_CACHE/$bal_hash.pass"; } 2>/dev/null || true
    fi
    exit $rc
  ) >"$LOGS/test:balance.log" 2>&1 &
  bal_pid=$!
fi

given_workers="$VITEST_WORKERS"
[ -n "$VITEST_WORKERS" ] || VITEST_WORKERS="$(vitest_workers "$(nproc)" "$(load1)" "$(ci_runs_going)" "$(nproc --all)")"
FAST_WORKERS="$(fast_workers "$given_workers" "$VITEST_WORKERS")"
[ -n "$given_workers" ] || timing_log kind=vitest tool=ci-local workers="$VITEST_WORKERS" fast="$FAST_WORKERS" cores="$(nproc)" load1="$(load1)" runs="$(ci_runs_going)"
# GitHub's test job runs test:fast on every push to main, so the full run plays it here only when that
# check on this commit is missing or not green.
github_test_passed() {
  local n
  n="$(gh api "repos/{owner}/{repo}/commits/$(git rev-parse HEAD)/check-runs?check_name=test&per_page=100" \
    --jq '[.check_runs[] | select(.app.slug == "github-actions" and .conclusion == "success")] | length' 2>/dev/null)" || return 1
  [ "${n:-0}" -gt 0 ] 2>/dev/null
}
if [ "${CI_FULL:-}" = 1 ] && github_test_passed; then
  record test:fast "skipped: GitHub's test check passed on this commit" 0; timing_log kind=step tool=ci-local step=test:fast skipped=1 github=1 wall_s=0 exit=0
else game_step test:fast test npm run test:fast -- --maxWorkers="$FAST_WORKERS"; fi
# The whole-game cases test:fast leaves out (tests/**/*.full.test.js) play many games, which takes minutes.
# A PR run does not play them: the main guard (CI_FULL=1) plays all of them when a release is cut.
# One part of test:full run here. A part that failed on the machine runs once more by itself, so a tools
# failure never replays the whole games, nor the other way round. Each part's output is in
# test:full.part.log while it runs, and joins the step's log when it is over; a first pass that is
# replayed is kept in test:full.first.log, so that it does not classify the step's final result.
full_run() { # <command...>
  local log="$LOGS/test:full.part.log" rc=0 why
  "$@" >"$log" 2>&1 || rc=$?
  if [ $rc -ne 0 ] && why="$(infra_failure "$log" 999)"; then
    cat "$log" >>"$LOGS/test:full.first.log"
    echo "test:full: a part failed on the machine; running that part once more (its first output is in test:full.first.log)"
    sleep "${CI_INFRA_RETRY_WAIT:-20}"
    rc=0; "$@" >"$log" 2>&1 || rc=$?
    [ $rc -ne 0 ] || note "test:full passed only on its retry after a machine failure ($why)"
  fi
  cat "$log"; return $rc
}
full_check() {
  local workers="--maxWorkers=$VITEST_WORKERS" rc=0 exits=0 rest=0
  rm -f "$LOGS/test:full.first.log"
  if [ -z "$REMOTE" ]; then
    full_run npm run test:full -- "$workers" --exclude 'tests/sim/**' || rc=1
    full_run npm run test:full -- "$workers" --exclude 'tests/tools/**' || rc=1
    return $rc
  fi
  # What always runs here goes first, while GitHub plays tests/sim; then whatever it did not deliver.
  full_run npm run test:full -- "$workers" --exclude 'tests/sim/**' || rc=1
  remote_part exits || exits=$?
  remote_part full || rest=$?
  [ $exits -eq 0 ] || [ $exits -eq 75 ] || rc=1
  [ $rest -eq 0 ] || [ $rest -eq 75 ] || rc=1
  if [ $exits -eq 75 ] && [ $rest -eq 75 ]; then full_run npm run test:full -- "$workers" --exclude 'tests/tools/**' || rc=1
  elif [ $exits -eq 75 ]; then full_run bash scripts/nice10.sh npx vitest run tests/sim/era-exits.full.test.js "$workers" || rc=1
  elif [ $rest -eq 75 ]; then full_run npm run test:full -- "$workers" --exclude 'tests/tools/**' --exclude tests/sim/era-exits.full.test.js || rc=1
  fi
  return $rc
}
# The whole-game tests import or read much of the repository, so they are skipped only when every changed file
# is on this short list of paths none of them reads (checked against the files they import, transitively, and
# against every file under tests/): CI config, design docs, the dashboard and systemd units, memes.
no_full_inputs='^(\.github/|docs/(proposals|superpowers|readme|trailer|reels)/|scripts/(systemd|dashboard)/|public/memes/|CLAUDE\.md$)'
full_reads="$(grep -vE "$no_full_inputs" <<<"$delta" | grep . || true)"
if [ "${CI_FULL:-}" = 1 ] && [ "$full_delta" = 1 ] && [ -z "$full_reads" ]; then
  record test:full "skipped: nothing it reads differs from the last green full run" 0; timing_log kind=step tool=ci-local step=test:full skipped=1 wall_s=0 exit=0
elif [ "${CI_FULL:-}" = 1 ]; then pstep test:full full_check
else record test:full "skipped: the whole-game cases run on main (the main guard)" 0; timing_log kind=step tool=ci-local step=test:full skipped=1 wall_s=0 exit=0; fi
game_step build test npm run build
[ -z "$bot" ] || game_step built-boot browser bash "$SELF/nice10.sh" node "$SELF/built-boot.mjs"
# Trailer and landing beats (tests/sim/trailer-beats/replay.mjs, sim only, about 20 s), for changes to
# what a beat's capture setup runs against or the setups themselves. A beat whose setup throws (its
# moment no longer fires) fails the PR. A beat whose moment only moves against main is a note.
beats_check() {
  [ -f tests/sim/trailer-beats/replay.mjs ] || { echo "skipped: no tests/sim/trailer-beats/replay.mjs in this tree"; return 0; }
  if ! touched '^(src/sim/|src/data/|src/save/|scripts/trailer/|scripts/capture-manifest\.js$|scripts/feature-media/manifest\.js$|tests/sim/trailer-beats/)'; then
    echo "skipped: no sim, data, save or beat-setup changes"; return 0
  fi
  local json="$LOGS/beats.json" broken
  node tests/sim/trailer-beats/replay.mjs --json >"$json" || return 1
  broken="$(node -e 'const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); for (const [id, m] of Object.entries(r)) if (m.error) console.log(id + ": " + m.error)' "$json")" || return 1
  if [ -n "$broken" ]; then echo "beats whose setup throws:"; echo "$broken"; return 1; fi
  local moved
  moved="$(scripts/tools/ab.sh -- node tests/sim/trailer-beats/replay.mjs 2>/dev/null | awk '/^[-+][a-z0-9]/ { print substr($1, 2) }' | sort -u | tr '\n' ' ')"
  [ -n "${moved// /}" ] && note "beats whose moment differs from main: ${moved}(node tests/sim/trailer-beats/replay.mjs, compared with scripts/tools/ab.sh; tell video)"
  return 0
}
step beats beats_check
# Render checks, twenty minutes at most per pass, each under a render lock (scripts/with-render-lock.sh)
# whose wait does not count against the twenty minutes:
#   render-checks  clipping with and without the rig, standups, and (unless CI_SKIP_SWEEP=1) the scene sweep (new violations in
#                  mocks and props fail; seed-only ones are advisory), on the GPU (a GPU slot). They
#                  check geometry and behaviour, not exact pixels.
#   golden         the golden images, on the GPU (a GPU slot), one scene at a time: the references are
#                  GPU renders, reproduced byte for byte only when scenes render serially.
# A run can lose a page to vite reloading while it optimizes a dependency, so a failed pass is
# retried once; a real failure fails both. A retry is reported in the summary (and so in the PR
# comment) with the first pass's error.
render_pass() { # <gpu|software> <command>
  HITL_GL="$1" bash "$SELF/with-render-lock.sh" "--$1" timeout 1200 bash -c "$2"
}
render_step() { # <name> <gpu|software> <command>
  local name="$1" mode="$2" pass="$3" first="$LOGS/$1.first.log"
  render_pass "$mode" "$pass" >"$first" 2>&1; local rc=$?
  cat "$first"
  local waited; waited="$(grep -o 'waited [1-9][0-9]*s for [a-zA-Z -]*' "$first" | head -1)"
  [ -n "$waited" ] && note "$name $waited"
  [ $rc -eq 0 ] && return 0
  # A lock wait that runs out (30 minutes by default) exits 75: nothing rendered, so nothing to retry.
  if [ $rc -eq 75 ]; then note "$name: timed out waiting for the $mode render lock"; return 75; fi
  # A pass that hit its time limit would only hit it again: a retry doubles the loss.
  if [ $rc -eq 124 ]; then note "$name: timed out after 1200 s while running; not retried"; return 124; fi
  echo "$name: first pass failed; retrying once"
  local why; why="$(grep -m1 -E 'Error|FAIL|failed' "$first" | cut -c1-200)"
  # A machine that ran out of something gets a moment to recover first.
  local second=retried
  infra_failure "$first" 999 >/dev/null && { second=recovered; sleep "${CI_INFRA_RETRY_WAIT:-20}"; }
  render_pass "$mode" "$pass" >"$LOGS/$name.retry.log" 2>&1; rc=$?
  cat "$LOGS/$name.retry.log"
  if [ $rc -eq 75 ]; then note "$name: timed out waiting for the $mode render lock (on the retry)"; return 75; fi
  if [ $rc -eq 0 ]; then
    note "$name passed only on its retry. First pass: ${why:-exit without a message}"
    ledger_add "$name" "$second"
    return 0
  fi
  note "$name failed twice. First pass: ${why:-exit without a message}"
  return 1
}
# The render checks run side by side (scripts/lib/run-parallel.sh), each with its own vite cache.
# CI_SKIP_SWEEP=1 (the main guard, which runs its own strict sweep) leaves the sweep out.
source "$SELF/tools/render-parts.sh"
# Renderer counts (draw calls, triangles, programs, textures) against scripts/perf/budget.json: exact
# on any machine, so they can gate; timing is never checked here. A production build per run, on a GPU slot.
perf_budget() {
  [ -f scripts/perf/bench.js ] || { echo "no scripts/perf in this tree"; return 0; }
  bash "$SELF/with-render-lock.sh" "--${HITL_GL:-gpu}" timeout 900 node scripts/perf/bench.js --scenes garage,floor,hq,music,floor-eras,floor-dotcom,floor-web2,hq-eras,hq-dotcom,hq-web2 --quality low,high --runs 1 --counts --json "$LOGS/perf-counts.json" \
    && node scripts/perf/budget.js "$LOGS/perf-counts.json" --counts-only
}
# Phone and tablet playability (scripts/phone-check.js, on a GPU slot), for changes that can affect
# touch play: the UI, audio, the page, the game loop, quality defaults, and the render code that takes
# pointer input or picks (build.js places by tap, camera.js drags and pinches, index.js picks).
phone_check() {
  [ -f scripts/phone-check.js ] || { echo "skipped: no scripts/phone-check.js in this tree"; return 0; }
  # A dependency update that reaches the game changes no source file but can change what is on screen.
  if [ "${bot:-}" != game ] && ! touched '^(src/ui/|src/audio/|index\.html$|src/main\.js$|src/quality\.js$|src/render/(build|camera|index)\.js$)'; then
    echo "skipped: no UI, audio, page, camera or input changes"; return 0
  fi
  # The lock comes before the time limit, here and in perf_budget, so the limit covers the run and not the
  # queue for a slot.
  bash "$SELF/with-render-lock.sh" "--${HITL_GL:-gpu}" timeout 1500 node scripts/phone-check.js --out "$LOGS/phone"
}
# Staging readability (blender/checks/stage.mjs, on a GPU slot), for changes that can affect how a
# character moment reads on screen: the renderer, the models, and the staging check and its helpers.
# A failing spec, or a role a moment stages with no spec, fails the PR; a rule an open issue tracks
# (known: <issue>) is reported and passes.
stage_check() {
  [ -f blender/checks/stage.mjs ] || { echo "skipped: no blender/checks/stage.mjs in this tree"; return 0; }
  if [ "${bot:-}" != game ] && ! touched '^(src/render/|public/models/|blender/checks/(stage|harness|report|cache)\.mjs$)'; then
    echo "skipped: no render, model or staging-check changes"; return 0
  fi
  render_step stage gpu "node blender/checks/stage.mjs --out '$LOGS/stage.json'"
}
# Tool loading (blender/checks/tool-rng.mjs, on a GPU slot): importing a page-side tool module takes
# nothing from the game's random stream, and idle time before warm-up changes nothing. Runs for
# changes to the page-side tool modules, the harness or the renderer.
rng_check() {
  [ -f blender/checks/tool-rng.mjs ] || { echo "skipped: no blender/checks/tool-rng.mjs in this tree"; return 0; }
  if ! touched '^(src/render/|blender/checks/([^/]*\.js|harness\.mjs|tool-rng\.mjs)$|package-lock\.json$)'; then
    echo "skipped: no render, harness or page-side tool changes"; return 0
  fi
  render_step tool-rng gpu "node blender/checks/tool-rng.mjs"
}
# Material UUIDs stay unique after the game stream is reseeded (tests/tools/harness-uuid.full.test.js
# drives a browser, so it runs here on a GPU slot, not in GitHub's balance job). Runs for changes to the
# renderer, the harness or the probe; the main guard always runs it.
uuid_check() {
  [ -f tests/tools/harness-uuid.full.test.js ] || { echo "skipped: no harness-uuid test in this tree"; return 0; }
  if [ "${CI_FULL:-}" != 1 ] && ! touched '^(src/render/|blender/checks/harness\.mjs$|tests/tools/harness-uuid|package-lock\.json$)'; then
    echo "skipped: no render, harness or probe changes"; return 0
  fi
  render_step harness-uuid gpu "npx vitest run tests/tools/harness-uuid.full.test.js"
}
# golden opens one page at a time, so it runs in the background while the other GPU steps run one
# after another: those open many browsers each, and running them all at once exhausts the GPU's
# WebGL contexts (Chromium then blocks WebGL for the page).
browser_t0=$(now)
# A step with many browsers needs far more of the card than the render lock's default floor.
export HITL_GPU_MIN_MB="${HITL_GPU_MIN_MB:-3000}"
# CI_TIER=tests (ci-pr sets it for a change only tests read, scripts/ci-tests-only-paths) leaves out the
# render, browser and perf checks; the main guard (CI_FULL=1) always runs them.
#
# A PR runs them only when it changes what they look at: the renderer, the UI, the audio code, the page,
# the game's entry and quality code, the models and other rendered assets, the render harness
# (scripts/lib, blender) or the build config. A sim, docs or tooling change does not, and neither does the
# run through the PR's own ci-local.sh (main's run made them on the same tree). The main guard always does.
render_pr_inputs='^(src/(render|ui|audio)/|src/(main|quality)\.js$|public/(models|fonts|icons|memes)/|blender/|index\.html$|vite\.config\.js$|package(-lock)?\.json$|scripts/lib/)'
no_render=""
if [ "${CI_FULL:-}" != 1 ]; then
  if [ "${CI_OWN:-}" = 1 ]; then no_render="the run through the PR's own ci-local.sh leaves out what main's run already did"
  elif [ "${CI_TIER:-}" = tests ]; then no_render="tests tier (only tests read these changes)"
  elif [ -n "${tool_mb:-}" ] && ! grep -qE "$render_pr_inputs" <<<"$tool_files"; then no_render="no render, UI, page or entry change"; fi
fi
if [ -n "$no_render" ]; then
  for name in golden lifecycle soak render-checks perf-budget phone-check stage tool-rng harness-uuid; do
    record "$name" "skipped: $no_render" 0
    timing_log kind=step tool=ci-local step="$name" skipped=1 tier=tests wall_s=0 exit=0
  done
  [ "${CI_TIER:-}" = tests ] && note "Tests tier: every changed file is on scripts/ci-skip-paths or scripts/ci-tests-only-paths, so the tests and the light checks ran, and the render, browser and balance checks did not."
else
# What the golden images and the render checks read: the game, the assets, the harness and the page. With a
# delta, they run only when one of those differs from the tree that last passed.
render_inputs='^(src/|public/|blender/|index\.html$|package(-lock)?\.json$|vite\.config\.js$|scripts/(lib/|capture|studio/|perf/|events/|tools/))'
render_gate() { # <command...>
  if [ "$have_delta" = 1 ] && ! grep -qE "$render_inputs" <<<"$delta"; then
    echo "skipped: no render input differs from the tree this PR last passed"; return 0
  fi
  "$@"
}
HITL_GPU_MIN_MB=800 pstep golden render_gate render_step golden gpu "node blender/checks/golden.mjs"
game_step lifecycle browser bash "$SELF/with-render-lock.sh" --gpu bash "$SELF/nice10.sh" npm run lifecycle -- --quality low --no-shots
game_step soak browser bash "$SELF/with-render-lock.sh" --gpu bash "$SELF/nice10.sh" npm run soak
HITL_GPU_SERIAL_MB="${HITL_GPU_SERIAL_MB:-${render_serial_mb:-}}" step render-checks render_gate render_step render-checks gpu "bash '$SELF/lib/run-parallel.sh' $render_parts"
gh_step perf-budget tools perf_budget
step phone-check phone_check
step stage stage_check
step tool-rng rng_check
step harness-uuid uuid_check
fi
pjoin "$browser_t0"
commits() { "$SELF/check-commits.sh" "$(git merge-base "$BASE" HEAD)" HEAD "$TITLE"; }
gh_step commits commits commits

if [ -n "$bal_reused" ]; then record test:balance "skipped: passed in release run $bal_reused" 0; timing_log kind=step tool=ci-local step=test:balance skipped=1 reused=1 wall_s=0 exit=0;
elif [ -n "$bal_passed" ]; then record test:balance "skipped: these sim inputs passed on $bal_passed" 0; timing_log kind=step tool=ci-local step=test:balance skipped=1 cached=1 wall_s=0 exit=0;
elif [ "$bal_mode" = github ]; then record test:balance "skipped: GitHub's balance check runs it" 0; timing_log kind=step tool=ci-local step=test:balance skipped=1 github=1 wall_s=0 exit=0;
elif [ -z "$bal_pid" ]; then record test:balance "skipped: no sim changes" 0; timing_log kind=step tool=ci-local step=test:balance skipped=1 wall_s=0 exit=0;
elif wait "$bal_pid"; then record test:balance pass $(( $(now) - bal_t0 ));
else
  bal_wall=$(( $(now) - bal_t0 ))
  if why="$(infra_failure "$LOGS/test:balance.log" "$bal_wall")"; then record test:balance "error: machine ($why)" "$bal_wall"
  else record test:balance FAIL "$bal_wall"; fi
  echo "---- test:balance failed; last lines:"; tail -n 25 "$LOGS/test:balance.log"
fi

# Exit 1 when any step failed on the code; else 3 when a step failed on the machine twice; else 0.
failed=0; machine=0
# The slowest steps first, so the table says where the time went.
rows=""
for i in "${!NAMES[@]}"; do
  rows+="| ${NAMES[$i]} | ${RESULTS[$i]} | ${TIMES[$i]} |"$'\n'
  case "${RESULTS[$i]}" in pass|skipped:*) ;; "error: machine"*) machine=1 ;; *) failed=1 ;; esac
done
table="| step | result | seconds |"$'\n'"|---|---|---|"$'\n'"$(printf '%s' "$rows" | sort -t'|' -k4,4 -rn -s)"
[ $failed = 0 ] && [ $machine = 1 ] && note "Machine failures only: the machine ran out of something (disk, memory, GPU) twice. Nothing here judges the code; re-run when the machine is quieter."
tests="$(grep -hE '^ +Tests ' "$LOGS/test:fast.log" "$LOGS/test:balance.log" 2>/dev/null | sed 's/^ *//' | paste -sd ';' -)"
notes=""
NOTES=(); [ -f "$LOGS/notes" ] && mapfile -t NOTES <"$LOGS/notes"
for n in "${NOTES[@]}"; do notes+="**Note:** $n"$'\n'; done
# A failed step's full log is kept in CI_KEEP_DIR (set by ci-pr, which prunes it) and its last
# 30 lines go in the summary with the log's location, since the run's own log directory is removed.
failtext=""
if [ -n "${CI_KEEP_DIR:-}" ]; then
  for i in "${!NAMES[@]}"; do
    case "${RESULTS[$i]}" in pass|skipped:*) continue ;; esac
    lg="$LOGS/${NAMES[$i]}.log"; [ -f "$lg" ] || continue
    mkdir -p "$CI_KEEP_DIR" && cp "$lg" "$CI_KEEP_DIR/${NAMES[$i]}.log" || continue
    failtext+=$'\n'"**${NAMES[$i]}** failed; last 30 lines (full log: \`${CI_KEEP_DIR/#$HOME/\~}/${NAMES[$i]}.log\`):"$'\n\n```\n'"$(tail -n 30 "$lg" | cut -c1-300)"$'\n```\n'
  done
fi
echo
echo "$table"
echo "vitest: $tests"
[ -n "$notes" ] && printf '\n%s' "$notes"
[ -n "$failtext" ] && printf '%s' "$failtext"
if [ -n "$SUMMARY" ]; then { echo "$table"; echo; echo "vitest: $tests"; [ -n "$notes" ] && printf '\n%s' "$notes"; [ -n "$failtext" ] && printf '%s' "$failtext"; } >"$SUMMARY"; fi
[ -n "${CI_LOGS:-}" ] || rm -rf "$LOGS"
rc=$failed; [ $failed = 0 ] && [ $machine = 1 ] && rc=3
timing_log kind=run tool=ci-local wall_s=$SECONDS exit="$rc" load1_start="$run_load0" load1_end="$(load1)" runs_start="$run_going0" slot_wait_s="${CI_SLOT_WAITED:-0}"
exit "$rc"
