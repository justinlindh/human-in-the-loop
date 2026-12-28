#!/usr/bin/env bash
# Cases for scripts/main-guard.sh, with stand-in runs and a gh that only records calls. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
tmp="$(mktemp -d)"; bg=""
trap '[ -n "$bg" ] && { pkill -P "$bg" 2>/dev/null; kill "$bg" 2>/dev/null; }; rm -rf "$tmp"; git -C "$REPO" worktree prune' EXIT
mkdir -p "$tmp/bin" "$tmp/locks"
# The guard posts nothing, so any gh call fails a case.
printf '#!/bin/sh\necho "gh $*" >>"%s/gh.calls"\n' "$tmp" >"$tmp/bin/gh"
chmod +x "$tmp/bin/gh"
fails=0
fail() { echo "FAIL $*"; fails=$((fails + 1)); }
PASS='printf "| step | result | seconds |\n|---|---|---|\n| test:fast | pass | 1 |\n" >"$SUMMARY"'
FAIL_BAL='printf "| step | result | seconds |\n|---|---|---|\n| test:fast | pass | 1 |\n| test:balance | FAIL | 9 |\n" >"$SUMMARY"; exit 1'
report() { # <status> <states json>: a stand-in strict sweep writing one violation
  echo "printf '{\"violations\":[{\"key\":\"overlap|a|b\",\"status\":\"$1\",\"states\":$2}]}' >\"\$OUT/report.json\""
}
CLEAN="$(report baseline '["mock:hq"]')"
case_root=""; log=""; rc=0
new_case() { case_root="$(mktemp -d "$tmp/root-XXXXXX")"; log="$case_root/out"; }
guard() { # [env assignments...] -- [guard args...]
  local envs=(); while [ $# -gt 0 ] && [ "$1" != -- ]; do envs+=("$1"); shift; done; shift
  env PATH="$tmp/bin:$PATH" CI_WORKTREE_ROOT="$case_root" HITL_LOCK_DIR="$tmp/locks" MAIN_GUARD_FETCH=true MAIN_GUARD_SUITE="$PASS" \
    MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_GOLDEN='exit 0' MAIN_GUARD_PREWARM='exit 0' "${envs[@]}" bash "$HERE/main-guard.sh" "$@" >"$log" 2>&1
  rc=$?
}
expect() { # <name> <exit code> <patterns, | separated; !x means absent>
  local w want p neg bad=0; IFS='|' read -ra want <<<"$3"
  [ "$rc" = "$2" ] || { fail "$1: exit $rc, not $2"; bad=1; }
  for w in "${want[@]}"; do
    p="$w"; neg=0
    case "$p" in !*) neg=1; p="${p#!}" ;; esac
    if grep -qF -- "$p" "$log"; then [ $neg = 0 ] || { fail "$1: unexpected $p"; bad=1; }
    else [ $neg = 1 ] || { fail "$1: missing $p"; bad=1; }; fi
  done
  # A failing case shows the guard's last lines, so a failure can be read without rerunning it.
  [ $bad = 0 ] || tail -n 15 "$log" | sed 's/^/    guard: /'
}
one() { # <name> <exit> <patterns> [env assignments...]: one run of HEAD
  local name="$1" code="$2" pats="$3"; shift 3
  new_case; guard "$@" -- --sha HEAD
  expect "$name" "$code" "$pats"
}
last_green() { cat "$case_root/main-guard/last-green" 2>/dev/null; }
head_sha="$(git -C "$REPO" rev-parse HEAD)"

one 'a green commit passes' 0 'PASS in|!FAIL'
[ "$(last_green)" = "$head_sha" ] || fail "a green commit should be recorded as last-green"
[ "$(cat "$case_root/main-guard/last")" = "$head_sha" ] || fail "a judged commit should be recorded as last"
one 'a red step names itself' 1 'FAIL (test:balance) in' MAIN_GUARD_SUITE="$FAIL_BAL"
[ -z "$(last_green)" ] || fail "a red commit should not be recorded as last-green"
FAIL_PHONE='printf "| step | result | seconds |\n|---|---|---|\n| phone-check | FAIL | 9 |\n" >"$SUMMARY"; printf "pass  android  toasts\nFAIL  android  taps  crashed: boom\n" >"$CI_LOGS/phone-check.log"; exit 1'
one "a red step's FAIL lines are printed between markers" 1 'FAIL (phone-check)|--- red steps ---|phone-check failed:|FAIL  android  taps  crashed: boom|--- end red steps ---|!pass  android  toasts' MAIN_GUARD_SUITE="$FAIL_PHONE"
compgen -G "$case_root/main-guard/*-steps/phone-check.log" >/dev/null || fail "a red run should keep its step logs"
one 'a green run keeps no step logs' 0 'PASS in'
compgen -G "$case_root/main-guard/*-steps" >/dev/null && fail "a green run should remove its step logs"

one 'a new violation outside seeded games is red' 1 'FAIL (sweep)' MAIN_GUARD_STRICT="$(report new '["mock:hq","seed:1:w303"]')"
one 'a seed-only violation is not' 0 'PASS in' MAIN_GUARD_STRICT="$(report new '["seed:1:w303"]')"
one 'nor one seen only in an indexed moment and a seeded game' 0 'PASS in' MAIN_GUARD_STRICT="$(report new '["event:printer_jam:s1","seed:1:w303"]')"
# The guard reads the report as the sweep writes it: rows judged and listed by the sweep's own code,
# exiting 1 when any is new, as a strict run does.
cat >"$tmp/strict.mjs" <<JS
import { writeFileSync } from 'node:fs';
import { judge, reportRows } from '$REPO/blender/checks/sweep-plan.js';
const rows = JSON.parse(process.argv[2]).map(([key, state]) => ({ key, value: 0.1, states: [state] }));
const judged = judge(rows, [{ key: 'known', worst: 0.1 }], true);
writeFileSync(process.env.OUT + '/report.json', JSON.stringify({ violations: reportRows(rows, judged) }));
process.exit(judged.fresh.length ? 1 : 0);
JS
swept() { echo "node '$tmp/strict.mjs' '$1'"; }
one "the sweep's seed-only rows pass" 0 'PASS in' MAIN_GUARD_STRICT="$(swept '[["known","mock:hq"],["fresh","seed:1:w303"]]')"
one "the sweep's new row in a mock is red" 1 'FAIL (sweep)' MAIN_GUARD_STRICT="$(swept '[["fresh","mock:hq"],["other","seed:1:w303"]]')"
one 'a missing sweep report is red' 1 'FAIL (sweep)' MAIN_GUARD_STRICT=true

new_case; guard MAIN_GUARD_SUITE="$FAIL_BAL" -- --sha HEAD --no-post --no-bisect
expect "release.sh's flags are accepted" 1 'FAIL (test:balance)|!bisect'
new_case; guard -- --loop 5
expect 'an unknown option is refused' 2 'usage:'

one 'a prewarm that cannot build the index is logged and the commit passes' 0 'PASS in|prewarm could not build' MAIN_GUARD_PREWARM='exit 2'
one 'so is one with an unanswered query' 0 'prewarm left a query unanswered' MAIN_GUARD_PREWARM='exit 1'
one 'and one killed by its time limit' 0 'prewarm was killed' MAIN_GUARD_PREWARM='exit 124'
one 'a warm prewarm says nothing' 0 '!main-guard: prewarm'
one 'a release has the guard leave the prewarm to it' 0 'PASS in|!main-guard: prewarm' MAIN_GUARD_NO_PREWARM=1 MAIN_GUARD_PREWARM='exit 2'

# A render lock that never comes (exit 75) judges nothing.
one 'a sweep without a lock gives no verdict' 2 'could not judge|sweep: timed out waiting for the render lock|!FAIL (' MAIN_GUARD_STRICT='exit 75'
one 'a golden without a lock gives no verdict' 2 'could not judge|golden: timed out waiting for the render lock|!FAIL (|sweep takes a GPU render lock|golden takes a GPU render lock' MAIN_GUARD_GOLDEN='exit 75'
one 'an uncached golden failure is red' 1 'golden-uncached' MAIN_GUARD_GOLDEN='mkdir -p shots/golden && printf x >shots/golden/office.actual.png && echo "golden: office differs from its reference"; exit 1'
compgen -G "$case_root/main-guard/*-golden/office.actual.png" >/dev/null || fail "a failing golden's images should be kept"
one 'a golden that fails on the machine gives no verdict' 2 'golden: ENOSPC|!FAIL (' MAIN_GUARD_GOLDEN='echo "Error: ENOSPC: no space left on device"; exit 1'
MACHINE='printf "| step | result | seconds |\n|---|---|---|\n| lifecycle | error: machine (ENOSPC) | 1 |\n" >"$SUMMARY"; exit 3'
one 'local CI failing on the machine gives no verdict' 2 'could not judge|error: machine (ENOSPC)|!FAIL (' MAIN_GUARD_SUITE="$MACHINE"
[ -e "$case_root/main-guard/last" ] && fail "an unjudged commit should not be recorded"

# Waits for a condition rather than a time; the minute only ends a broken run.
until_true() { for _ in $(seq 600); do "$@" && return; sleep 0.1; done; fail "waited a minute for: $*"; }
locked() { [ -e "$1" ] && ! flock -n "$1" true; }
# A process blocked in flock on the file, as /proc/locks lists it.
queued_for() { grep -qs -- "-> FLOCK .*:$(stat -c %i "$1" 2>/dev/null) " /proc/locks; }

# One guard at a time.
new_case; mkdir -p "$case_root/main-guard"; flock "$case_root/main-guard/guard.lock" sleep 60 & bg=$!
until_true locked "$case_root/main-guard/guard.lock"; guard -- --sha HEAD
expect 'a second guard says so and stops' 0 'another guard is running|!checking'
pkill -P "$bg" 2>/dev/null; kill "$bg" 2>/dev/null; wait "$bg" 2>/dev/null; bg=""

# Yield: while another process waits for the software lock, the guard does not start its gate.
flock "$tmp/locks/render-checks.lock" sleep 120 & bg=$!
until_true locked "$tmp/locks/render-checks.lock"; flock "$tmp/locks/render-checks.lock" true & waiter=$!
until_true queued_for "$tmp/locks/render-checks.lock"
new_case
( guard MAIN_GUARD_SUITE='echo ran >"$SUMMARY"' -- --sha HEAD ) & g=$!
sleep 3
[ -s "$case_root/main-guard/${head_sha:0:7}.md" ] && fail "the guard ran while a job waited for the lock"
kill "$waiter" 2>/dev/null; pkill -P "$bg" 2>/dev/null; kill "$bg" 2>/dev/null; bg=""
for p in $(pgrep -P "$g"); do pkill -P "$p" 2>/dev/null; kill "$p" 2>/dev/null; done; kill "$g" 2>/dev/null
wait 2>/dev/null

# A checkout that fails is no verdict: never red. A stand-in git fails `worktree add` GIT_FAIL_TIMES
# times (always when unset).
real_git="$(command -v git)"; mkdir -p "$tmp/gitbin"
cat >"$tmp/gitbin/git" <<GIT
#!/usr/bin/env bash
if [[ " \$* " == *" worktree add "* ]] && [ -n "\${GIT_FAIL_COUNT:-}" ]; then
  n=\$(cat "\$GIT_FAIL_COUNT" 2>/dev/null || echo 0); echo \$((n + 1)) >"\$GIT_FAIL_COUNT"
  if [ -z "\${GIT_FAIL_TIMES:-}" ] || [ "\$n" -lt "\$GIT_FAIL_TIMES" ]; then echo "error: unable to write file x" >&2; exit 128; fi
fi
exec "$real_git" "\$@"
GIT
chmod +x "$tmp/gitbin/git"
gp="PATH=$tmp/gitbin:$tmp/bin:$PATH"
one 'a commit that cannot be checked out gets no verdict' 2 'no verdict|!FAIL (' "$gp" GIT_FAIL_COUNT="$tmp/co1.n" MAIN_GUARD_RETRY_WAIT=0 MAIN_GUARD_SUITE="$FAIL_BAL"
[ "$(cat "$tmp/co1.n")" = 2 ] || fail "a failed checkout should be tried twice (got $(cat "$tmp/co1.n"))"
one 'a checkout that fails once is retried and judged' 1 'FAIL (test:balance)' "$gp" GIT_FAIL_TIMES=1 GIT_FAIL_COUNT="$tmp/co2.n" MAIN_GUARD_RETRY_WAIT=0 MAIN_GUARD_SUITE="$FAIL_BAL"

[ -e "$tmp/gh.calls" ] && fail "the guard should call gh for nothing: $(head -3 "$tmp/gh.calls")"

# Old step logs and golden images go, but a blocked release's stay, and so does everything when the
# issues or the work history cannot be read, or the team has not been back a day. gh here only answers
# the release-red listing, and the work clock reads a seeded record.
mkdir -p "$tmp/redbin" "$tmp/sessions"
cat >"$tmp/redbin/gh" <<'GH'
#!/usr/bin/env bash
[ "$1 $2" = "issue list" ] && [ -z "${GH_FAIL:-}" ] && { echo 'release blocked at ccccccc1: test:full'; exit 0; }
exit 1
GH
chmod +x "$tmp/redbin/gh"
pruned() { # <name> <hours ago the work ended> <directories left> [env assignments...]
  local name="$1" end=$(( $(date +%s) / 3600 - $2 )) want="$3" d; shift 3
  new_case; mkdir -p "$case_root/main-guard"
  for d in aaaaaaa-steps bbbbbbb-golden ccccccc-steps ccccccc-golden ddddddd-steps; do mkdir "$case_root/main-guard/$d"; done
  for d in aaaaaaa-steps bbbbbbb-golden ccccccc-steps ccccccc-golden; do touch -d '20 days ago' "$case_root/main-guard/$d"; done
  printf '{"scanned":%s000,"hours":[%s]}' "$(date +%s)" "$(seq -s, $((end - 100)) "$end")" >"$case_root/work-hours"
  guard PATH="$tmp/redbin:$PATH" HITL_WORK_HOURS="$case_root/work-hours" HITL_WORK_TRANSCRIPTS="$tmp/sessions" "$@" -- --sha HEAD
  local left; left="$(cd "$case_root/main-guard" && ls -d ./*-steps ./*-golden 2>/dev/null | sed 's|^\./||' | sort | paste -sd' ' -)"
  [ "$left" = "$want" ] || fail "$name: left [$left], not [$want]"
}
all='aaaaaaa-steps bbbbbbb-golden ccccccc-golden ccccccc-steps ddddddd-steps'
pruned 'old logs go, a blocked release keeps its own' 0 'ccccccc-golden ccccccc-steps ddddddd-steps'
pruned 'nothing goes when the issues cannot be listed' 0 "$all" GH_FAIL=1
pruned 'nothing goes when the sessions cannot be read' 0 "$all" HITL_WORK_TRANSCRIPTS="$tmp/none"
pruned 'nothing goes while the team is stopped' 72 "$all"

[ $fails -eq 0 ] && echo "main-guard: all cases pass" || echo "main-guard: $fails failing"
[ $fails -eq 0 ]
