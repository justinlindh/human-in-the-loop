#!/usr/bin/env bash
# Cases for scripts/main-guard.sh, with a stand-in gh and stand-in runs. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
tmp="$(mktemp -d)"; bg=""
trap '[ -n "$bg" ] && { pkill -P "$bg" 2>/dev/null; kill "$bg" 2>/dev/null; }; rm -rf "$tmp"; git -C "$REPO" worktree prune' EXIT
mkdir -p "$tmp/bin"
export HITL_TESTED_TREES="$tmp/trees"  # never the real record of tested trees
# GH_OPEN holds "label number [hand]" lines: an open issue per line, opened by the guard (its body carries
# the marker) or, with "hand", filed by a person under the same label (no marker).
cat >"$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
echo "gh $*" >>"$GH_LOG"
case "$*" in
  "issue list"*) args="$*"; label="${args#*--label }"; label="${label%% *}"
    awk -v l="$label" 'BEGIN { printf "[" } $1 == l { printf "%s{\"number\":%s,\"body\":\"%s\"}", (n++ ? "," : ""), $2, ($3 == "hand" ? "filed by hand" : "<!-- main-guard:" l " -->") } END { print "]" }' "$GH_OPEN" 2>/dev/null ;;
  "issue create"*) echo "https://github.com/o/r/issues/99" ;;
esac
# An issue body goes in the log too, so a case can check what it says.
while [ $# -gt 0 ]; do [ "$1" = --body-file ] && cat "$2" >>"$GH_LOG"; shift; done
GH
chmod +x "$tmp/bin/gh"
fails=0
PASS='printf "| step | result | seconds |\n|---|---|---|\n| test:fast | pass | 1 |\n" >"$SUMMARY"'
FAIL_BAL='printf "| step | result | seconds |\n|---|---|---|\n| test:fast | pass | 1 |\n| test:balance | FAIL | 9 |\n" >"$SUMMARY"; exit 1'
report() { # <status> <states json>: a stand-in strict sweep writing one violation
  echo "printf '{\"violations\":[{\"key\":\"overlap|a|b\",\"status\":\"$1\",\"states\":$2}]}' >\"\$OUT/report.json\""
}
CLEAN="$(report baseline '["mock:hq"]')"
NEW_MOCK="$(report new '["mock:hq","seed:1:w303"]')"
NEW_SEED="$(report new '["seed:1:w303"]')"
BAD_PERF='echo "FAIL floor/low render x1.6 > x1.4"; exit 1'
case_root=""
guard() { # <gh log> <open file> [env assignments...] -- [guard args...]
  local log="$1" open="$2"; shift 2
  local envs=(); while [ $# -gt 0 ] && [ "$1" != -- ]; do envs+=("$1"); shift; done; shift
  env GH_LOG="$log" GH_OPEN="$open" PATH="$tmp/bin:$PATH" CI_WORKTREE_ROOT="$case_root" HITL_LOCK_DIR="$tmp/locks" \
    MAIN_GUARD_NPM="${MAIN_GUARD_NPM:-true}" MAIN_GUARD_FETCH=true MAIN_GUARD_PERF_EVERY=0 MAIN_GUARD_PERF='exit 0' MAIN_GUARD_PHONE='exit 0' MAIN_GUARD_GOLDEN='exit 0' MAIN_GUARD_PREWARM='exit 0' "${envs[@]}" bash "$HERE/main-guard.sh" "$@" >"$log.out" 2>&1
}
expect() { # <name> <gh log> <patterns, | separated; !x means absent; out:x looks in the guard's output>
  local w want; IFS='|' read -ra want <<<"$3"
  for w in "${want[@]}"; do
    local f="$2" p="$w" neg=0
    case "$p" in !*) neg=1; p="${p#!}" ;; esac
    case "$p" in out:*) f="$2.out"; p="${p#out:}" ;; esac
    if grep -qF -- "$p" "$f"; then [ $neg = 1 ] && { echo "FAIL $1: unexpected $p"; fails=$((fails + 1)); shown "$2"; }
    else [ $neg = 0 ] && { echo "FAIL $1: missing $p"; fails=$((fails + 1)); shown "$2"; }; fi
  done
}
# A failing case shows the guard's last lines, so a failure in CI can be read without rerunning it.
shown() { tail -n 15 "$1.out" 2>/dev/null | sed 's/^/    guard: /'; }
one() { # <name> <suite> <strict> <open "label n" lines, ; separated> <patterns> [extra env...]
  case_root="$(mktemp -d "$tmp/root-XXXXXX")"; local log open; log="$(mktemp "$tmp/log-XXXXXX")"; open="$(mktemp "$tmp/open-XXXXXX")"; : >"$log"; printf '%s' "$4" | tr ';' '\n' >"$open"
  local name="$1" suite="$2" strict="$3" pats="$5"; shift 5
  guard "$log" "$open" MAIN_GUARD_SUITE="$suite" MAIN_GUARD_STRICT="$strict" "$@" -- --sha HEAD
  expect "$name" "$log" "$pats"
}

one 'green, nothing open: success, no issue' "$PASS" "$CLEAN" '' 'state=success|!issue create|!issue close'
one 'green closes the open main-red issue' "$PASS" "$CLEAN" 'main-red 41' 'state=success|issue close 41'
one 'red opens a main-red issue' "$FAIL_BAL" "$CLEAN" '' 'state=failure|description=Red: test:balance|issue create --title main is red at|--label main-red'
one 'red again comments on the open main-red issue' "$FAIL_BAL" "$CLEAN" 'main-red 41' 'state=failure|issue comment 41|!issue create'
# A red step's own log is kept and its FAIL lines go in the issue; a green gate keeps no step logs.
FAIL_PHONE='printf "| step | result | seconds |\n|---|---|---|\n| phone-check | FAIL | 9 |\n" >"$SUMMARY"; printf "pass  android  toasts\nFAIL  android  taps  crashed: boom\n" >"$CI_LOGS/phone-check.log"; exit 1'
one 'a red step'"'"'s FAIL lines go in the issue' "$FAIL_PHONE" "$CLEAN" '' 'description=Red: phone-check|`phone-check` failed:|FAIL  android  taps  crashed: boom|!pass  android  toasts'
compgen -G "$case_root/main-guard/*-steps/phone-check.log" >/dev/null || { echo "FAIL a red gate should keep its step logs"; fails=$((fails + 1)); }
one 'a green gate keeps no step logs' "$PASS" "$CLEAN" '' 'state=success'
compgen -G "$case_root/main-guard/*-steps" >/dev/null && { echo "FAIL a green gate should remove its step logs"; fails=$((fails + 1)); }
one 'a new violation outside seeded games makes main red' "$PASS" "$NEW_MOCK" '' 'state=failure|description=Red: sweep|--label main-red'
one 'a seed-only violation leaves main green and opens a sweep-finding issue' "$PASS" "$NEW_SEED" '' 'state=success|--label sweep-finding|!--label main-red --body'
one 'a row seen only in an indexed moment and a seeded game is a finding too' "$PASS" "$(report new '["event:printer_jam:s1","seed:1:w303"]')" '' 'state=success|--label sweep-finding|!--label main-red --body'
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
one 'the sweep'"'"'s seed-only rows leave main green' "$PASS" "$(swept '[["known","mock:hq"],["fresh","seed:1:w303"]]')" '' 'state=success|--label sweep-finding|!--label main-red --body'
one 'the sweep'"'"'s new row in a mock makes main red' "$PASS" "$(swept '[["fresh","mock:hq"],["other","seed:1:w303"]]')" '' 'state=failure|description=Red: sweep|--label main-red'
one 'a clean sweep closes the open sweep-finding issue' "$PASS" "$CLEAN" 'sweep-finding 52' 'state=success|issue close 52'
one 'a clean sweep leaves a hand-filed sweep-finding issue open' "$PASS" "$CLEAN" 'sweep-finding 53 hand' 'state=success|!issue close 53'
one 'a clean sweep closes only its own sweep-finding issue' "$PASS" "$CLEAN" 'sweep-finding 53 hand;sweep-finding 52' 'state=success|issue close 52|!issue close 53'
one 'a seed-only violation opens its own issue beside a hand-filed one' "$PASS" "$NEW_SEED" 'sweep-finding 53 hand' 'state=success|issue create|!issue comment 53'
one 'green leaves a hand-filed main-red issue open' "$PASS" "$CLEAN" 'main-red 54 hand' 'state=success|!issue close 54'
one 'a missing sweep report fails the gate' "$PASS" 'true' '' 'state=failure|description=Red: sweep'
one 'a prewarm that cannot build the index is logged and main stays green' "$PASS" "$CLEAN" '' 'state=success|!issue create|out:prewarm could not build' MAIN_GUARD_PREWARM='exit 2'
one 'a prewarm with an unanswered query is logged and main stays green' "$PASS" "$CLEAN" '' 'state=success|!issue create|out:prewarm left a query unanswered' MAIN_GUARD_PREWARM='exit 1'
one 'a warm prewarm says nothing' "$PASS" "$CLEAN" '' 'state=success|!out:main-guard: prewarm' MAIN_GUARD_PREWARM='exit 0'
one 'a prewarm killed by its time limit is named as such and main stays green' "$PASS" "$CLEAN" '' 'state=success|!issue create|out:prewarm was killed' MAIN_GUARD_PREWARM='exit 124'
case_root="$tmp/root-np"; np="$tmp/np.log"; : >"$np"; : >"$tmp/np.open"
guard "$np" "$tmp/np.open" MAIN_GUARD_SUITE="$FAIL_BAL" MAIN_GUARD_STRICT="$NEW_MOCK" -- --sha HEAD --no-post
expect 'no-post posts nothing' "$np" '!statuses|!issue|out:FAIL'

# Timing: one bad run files nothing, the second in a row files an issue; a good run closes it; and it
# runs at most once per interval.
case_root="$tmp/root-perf"; pl="$tmp/perf.log"; po="$tmp/perf.open"; : >"$po"
: >"$pl"; guard "$pl" "$po" MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_PERF="$BAD_PERF" -- --sha HEAD
expect 'one bad timing run files nothing' "$pl" '!perf-regression|out:1 run(s) in a row'
: >"$pl"; guard "$pl" "$po" MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_PERF="$BAD_PERF" -- --sha HEAD
expect 'a second bad run in a row files perf-regression' "$pl" '--label perf-regression|state=success'
echo "perf-regression 60" >"$po"
: >"$pl"; guard "$pl" "$po" MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
expect 'a good timing run closes it' "$pl" 'issue close 60'
: >"$pl"; guard "$pl" "$po" MAIN_GUARD_PERF_EVERY=3600 MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_PERF="$BAD_PERF" -- --sha HEAD
expect 'timing runs at most once per interval' "$pl" '!out:timing'

# phone-check, hourly with perf: one failure files nothing, two in a row file phone-regression (main stays
# green), and a pass closes it.
case_root="$tmp/root-phone"; phl="$tmp/phone.log"; pho="$tmp/phone.open"; : >"$pho"
BAD_PHONE='echo "FAIL iphone14 placement: tap-to-place did not place"; exit 1'
: >"$phl"; guard "$phl" "$pho" MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_PHONE="$BAD_PHONE" -- --sha HEAD
expect 'one phone-check failure files nothing' "$phl" '!phone-regression|out:fails (exit 1), 1 run(s) in a row|state=success'
: >"$phl"; guard "$phl" "$pho" MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_PHONE="$BAD_PHONE" -- --sha HEAD
expect 'a second phone-check failure files phone-regression, main stays green' "$phl" '--label phone-regression|state=success|!--label main-red --body'
echo "phone-regression 70" >"$pho"
: >"$phl"; guard "$phl" "$pho" MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
expect 'a passing phone-check closes it' "$phl" 'issue close 70'

# A render lock that never comes (exit 75) judges nothing: no verdict from the sweep or golden, and no good
# or bad run for timing or phone-check.
case_root="$tmp/root-lock"; ll="$tmp/lock.log"; lo="$tmp/lock.open"; printf 'phone-regression 70\nperf-regression 60\n' >"$lo"
: >"$ll"; guard "$ll" "$lo" MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_PHONE='exit 75' MAIN_GUARD_PERF='exit 75' -- --sha HEAD
expect 'phone-check and timing without a lock neither fail nor close' "$ll" 'out:phone-check did not run|out:timing did not run|state=success|!issue close|!issue create'
: >"$ll"; guard "$ll" /dev/null MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT='exit 75' -- --sha HEAD
expect 'a sweep without a lock gives no verdict' "$ll" 'out:could not judge|out:sweep: timed out waiting for the render lock|!state=failure|!main-red --body'
: >"$ll"; guard "$ll" /dev/null MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_GOLDEN='exit 75' -- --sha HEAD
expect 'a golden without a lock gives no verdict' "$ll" 'out:could not judge|out:golden: timed out waiting for the render lock|!state=failure'
expect 'each rendering step says its limit starts with the lock' "$ll" 'out:sweep takes a GPU render lock|out:golden takes a GPU render lock'

# Yield: while another process waits for the software lock, the guard does not start its gate.
mkdir -p "$tmp/locks"; flock "$tmp/locks/render-checks.lock" sleep 30 & bg=$!
sleep 0.3; flock "$tmp/locks/render-checks.lock" true & waiter=$!
sleep 0.3
case_root="$tmp/root-yield"; yl="$tmp/yield.log"; : >"$yl"
( guard "$yl" /dev/null MAIN_GUARD_SUITE='echo ran >"$SUMMARY"' MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD --no-post ) & g=$!
sleep 3
[ -s "$case_root/main-guard/$(git -C "$REPO" rev-parse --short=7 HEAD).md" ] && { echo "FAIL the guard ran while a job waited for the lock"; fails=$((fails + 1)); }
kill "$waiter" 2>/dev/null; pkill -P "$bg" 2>/dev/null; kill "$bg" 2>/dev/null; bg=""
for p in $(pgrep -P "$g"); do pkill -P "$p" 2>/dev/null; kill "$p" 2>/dev/null; done; kill "$g" 2>/dev/null
wait 2>/dev/null

# Shared checkout: fast-forwarded when clean and idle, left alone when a ci-pr runs in it.
# A bare stand-in origin whose main is this HEAD, and a clone of it one commit behind.
git init -q --bare -b main "$tmp/origin.git"
git -C "$REPO" push -q --no-verify "$tmp/origin.git" "HEAD:refs/heads/main" \
  || { echo "FAIL the stand-in origin could not be seeded (the push above failed); the shared-checkout cases cannot run"; exit 1; }
shared="$tmp/shared"; git clone -q "$tmp/origin.git" "$shared" 2>/dev/null
[ -n "$(git -C "$shared" rev-parse --verify -q HEAD)" ] \
  || { echo "FAIL the stand-in origin's clone is empty; the shared-checkout cases cannot run"; exit 1; }
git -C "$shared" checkout -q -B main "$(git -C "$REPO" rev-parse HEAD~1)"
case_root="$tmp/root-sync"; sl="$tmp/sync.log"; : >"$sl"
guard "$sl" /dev/null MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" HITL_SHARED_CHECKOUT="$shared" -- --sha HEAD --no-post
[ "$(git -C "$shared" rev-parse HEAD)" = "$(git -C "$REPO" rev-parse HEAD)" ] || { echo "FAIL an idle shared checkout was not fast-forwarded"; fails=$((fails + 1)); }
git -C "$shared" reset -q --hard HEAD~1
(cd "$shared" && exec -a "bash scripts/ci-pr.sh 1" sleep 20) & busy=$!
sleep 0.3
guard "$sl" /dev/null MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" HITL_SHARED_CHECKOUT="$shared" -- --sha HEAD --no-post
[ "$(git -C "$shared" rev-parse HEAD)" != "$(git -C "$REPO" rev-parse HEAD)" ] || { echo "FAIL a busy shared checkout was updated"; fails=$((fails + 1)); }
kill "$busy" 2>/dev/null
wait "$busy" 2>/dev/null
# A detached checkout in the middle of a bisect is left alone.
git -C "$shared" checkout -q --detach HEAD
: >"$(git -C "$shared" rev-parse --path-format=absolute --git-path BISECT_LOG)"
guard "$sl" /dev/null MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" HITL_SHARED_CHECKOUT="$shared" -- --sha HEAD --no-post
[ -z "$(git -C "$shared" branch --show-current)" ] || { echo "FAIL a shared checkout in a bisect was moved onto main"; fails=$((fails + 1)); }
rm -f "$(git -C "$shared" rev-parse --path-format=absolute --git-path BISECT_LOG)"
# A clean detached checkout on main's history is put back on main and updated.
guard "$sl" /dev/null MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" HITL_SHARED_CHECKOUT="$shared" -- --sha HEAD --no-post
[ "$(git -C "$shared" branch --show-current)" = main ] && [ "$(git -C "$shared" rev-parse HEAD)" = "$(git -C "$REPO" rev-parse HEAD)" ] || { echo "FAIL a detached shared checkout was not put back on main"; fails=$((fails + 1)); }
# A shared checkout whose install doesn't match its lockfile is reinstalled.
cat >"$tmp/npm" <<SH
#!/usr/bin/env bash
case "\$1" in ls) exit 1 ;; ci) echo ci >>"$tmp/npm-ci" ;; esac
SH
chmod +x "$tmp/npm"
MAIN_GUARD_NPM="$tmp/npm" guard "$sl" /dev/null MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" HITL_SHARED_CHECKOUT="$shared" -- --sha HEAD --no-post
[ "$(wc -l <"$tmp/npm-ci" 2>/dev/null || echo 0)" -ge 1 ] || { echo "FAIL a stale shared install was not reinstalled"; fails=$((fails + 1)); }

# Bisect: last green four merges back, red from the second of them on: the first red one is named.
mapfile -t fp < <(git -C "$REPO" rev-list --first-parent -n 5 HEAD)
if [ ${#fp[@]} -eq 5 ]; then
  case_root="$tmp/root-bisect"; mkdir -p "$case_root/main-guard"; echo "${fp[4]}" >"$case_root/main-guard/last-green"
  bl="$tmp/bisect.log"; : >"$bl"
  guard "$bl" /dev/null MAIN_GUARD_SUITE="git merge-base --is-ancestor ${fp[2]} HEAD && { printf '| test:balance | FAIL | 1 |\n' >\"\$SUMMARY\"; exit 1; }; true" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD --no-post
  expect 'a red head bisects to the first red merge' "$bl" "out:bisecting 4 merges|out:first red merge ${fp[2]:0:7}"
  RED_FROM="git merge-base --is-ancestor ${fp[2]} HEAD && { printf '| test:balance | FAIL | 1 |\n' >\"\$SUMMARY\"; exit 1; }; true"
  case_root="$tmp/root-bisect2"; mkdir -p "$case_root/main-guard"; echo "${fp[4]}" >"$case_root/main-guard/last-green"
  : >"$bl"; guard "$bl" /dev/null MAIN_GUARD_SUITE="$RED_FROM" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
  expect 'a posted bisect comments the first red merge on the issue' "$bl" "--label main-red|First red merge since the last green|${fp[2]:0:7}"
  case_root="$tmp/root-bisect3"; mkdir -p "$case_root/main-guard"; echo "${fp[4]}" >"$case_root/main-guard/last-green"
  : >"$bl"; guard "$bl" /dev/null MAIN_GUARD_BISECT_BUDGET=0 MAIN_GUARD_SUITE="$RED_FROM" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
  expect 'a bisect out of time still reports red first, then the range' "$bl" "--label main-red|bisect ran out of time|out:bisect stopped"
  first_post="$(grep -n 'issue create' "$bl" | head -1 | cut -d: -f1)"; first_comment="$(grep -n 'ran out of time' "$bl" | head -1 | cut -d: -f1)"
  [ -n "$first_post" ] && [ -n "$first_comment" ] && [ "$first_post" -lt "$first_comment" ] || { echo "FAIL the red issue must be posted before the bisect note"; fails=$((fails + 1)); }
fi

# A checkout that fails is no verdict: never red. A stand-in git fails `worktree add` for commits
# starting with GIT_FAIL_CO (all when "any"), GIT_FAIL_TIMES times (unlimited when unset).
real_git="$(command -v git)"; mkdir -p "$tmp/gitbin"
cat >"$tmp/gitbin/git" <<GIT
#!/usr/bin/env bash
if [[ " \$* " == *" worktree add "* ]] && [ -n "\${GIT_FAIL_CO:-}" ] && { [ "\$GIT_FAIL_CO" = any ] || [[ " \$* " == *" \$GIT_FAIL_CO"* ]]; }; then
  n=\$(cat "\$GIT_FAIL_COUNT" 2>/dev/null || echo 0); echo \$((n + 1)) >"\$GIT_FAIL_COUNT"
  if [ -z "\${GIT_FAIL_TIMES:-}" ] || [ "\$n" -lt "\$GIT_FAIL_TIMES" ]; then echo "error: unable to write file x" >&2; exit 128; fi
fi
exec "$real_git" "\$@"
GIT
chmod +x "$tmp/gitbin/git"
gp="PATH=$tmp/gitbin:$tmp/bin:$PATH"
case_root="$tmp/root-co1"; cl="$tmp/co.log"; : >"$cl"
guard "$cl" /dev/null "$gp" GIT_FAIL_CO=any GIT_FAIL_COUNT="$tmp/co1.n" MAIN_GUARD_RETRY_WAIT=0 MAIN_GUARD_SUITE="$FAIL_BAL" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
expect 'a head that cannot be checked out gets no verdict' "$cl" "state=error|!state=failure|!issue create|out:no verdict"
[ "$(cat "$tmp/co1.n")" = 2 ] || { echo "FAIL a failed checkout should be tried twice (got $(cat "$tmp/co1.n"))"; fails=$((fails + 1)); }
case_root="$tmp/root-co2"; : >"$cl"
guard "$cl" /dev/null "$gp" GIT_FAIL_CO=any GIT_FAIL_TIMES=1 GIT_FAIL_COUNT="$tmp/co2.n" MAIN_GUARD_RETRY_WAIT=0 MAIN_GUARD_SUITE="$FAIL_BAL" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
expect 'a checkout that fails once is retried and judged' "$cl" "state=failure|--label main-red"
if [ ${#fp[@]} -eq 5 ]; then
  case_root="$tmp/root-co3"; mkdir -p "$case_root/main-guard"; echo "${fp[4]}" >"$case_root/main-guard/last-green"; : >"$cl"
  guard "$cl" /dev/null "$gp" GIT_FAIL_CO="${fp[2]:0:7}" GIT_FAIL_COUNT="$tmp/co3.n" MAIN_GUARD_RETRY_WAIT=0 MAIN_GUARD_SUITE="$RED_FROM" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
  expect 'a bisect stops at a commit it cannot check out' "$cl" "--label main-red|could not judge \`${fp[2]:0:7}\`|!First red merge"
fi
# The uncached golden run: a failure marks main red, one that fails on the machine gives no verdict.
case_root="$tmp/root-golden"; gl="$tmp/golden.log"; : >"$gl"
guard "$gl" /dev/null MAIN_GUARD_TIP=HEAD MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_GOLDEN='mkdir -p shots/golden && printf x >shots/golden/office.actual.png && printf y >shots/golden/char-lineup.stepped.png && echo "golden: office differs from its reference"; exit 1' -- --sha HEAD
expect 'an uncached golden failure marks main red' "$gl" "state=failure|golden-uncached|--label main-red"
ls "$tmp/root-golden/main-guard/"*-golden/office.actual.png "$tmp/root-golden/main-guard/"*-golden/char-lineup.stepped.png >/dev/null 2>&1 \
  || { echo "FAIL a failing golden's images should be kept beside the commit's logs"; fails=$((fails + 1)); }
[ -e "$tmp/root-golden/main-guard/red" ] && { echo "FAIL one red verdict (a possible flake) should not hold render PRs yet"; fails=$((fails + 1)); }
guard "$gl" /dev/null MAIN_GUARD_TIP=HEAD MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_GOLDEN='echo "golden: office differs from its reference"; exit 1' -- --sha HEAD
grep -q "golden-uncached" "$tmp/root-golden/main-guard/red" 2>/dev/null || { echo "FAIL the same step red twice in a row should leave its red steps for auto CI"; fails=$((fails + 1)); }
guard "$gl" /dev/null MAIN_GUARD_TIP=HEAD MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
[ -e "$tmp/root-golden/main-guard/red" ] && { echo "FAIL a green newest commit should clear the red steps"; fails=$((fails + 1)); }
# Several steps red twice: every repeated step is named, not only the first.
case_root="$tmp/root-multi"; : >"$gl"
TWO='printf "| step | result | seconds |\n|---|---|---|\n| stage | FAIL | 1 |\n| render-checks | FAIL | 1 |\n" >"$SUMMARY"; exit 1'
for _ in 1 2; do guard "$gl" /dev/null MAIN_GUARD_TIP=HEAD MAIN_GUARD_SUITE="$TWO" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_GOLDEN='echo "golden: office differs from its reference"; exit 1' -- --sha HEAD; done
for s in stage render-checks golden-uncached; do
  cut -d' ' -f2- "$case_root/main-guard/red" 2>/dev/null | tr ', ' '\n\n' | grep -qxF "$s" || { echo "FAIL $s red twice should be in the red record (got: $(cat "$case_root/main-guard/red" 2>/dev/null))"; fails=$((fails + 1)); }
done
case_root="$tmp/root-golden2"; : >"$gl"
guard "$gl" /dev/null MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" MAIN_GUARD_GOLDEN='echo "Error: ENOSPC: no space left on device"; exit 1' -- --sha HEAD
expect 'an uncached golden run that fails on the machine gives no verdict' "$gl" "state=error|golden: ENOSPC|!state=failure|!--label main-red"
case_root="$tmp/root-golden3"; : >"$gl"
guard "$gl" /dev/null MAIN_GUARD_SUITE="$PASS" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
expect 'a passing uncached golden run leaves main green' "$gl" "state=success|!golden-uncached"
# Local CI failing only on the machine (exit 3) is no verdict either.
MACHINE='printf "| step | result | seconds |\n|---|---|---|\n| lifecycle | error: machine (ENOSPC) | 1 |\n" >"$SUMMARY"; exit 3'
case_root="$tmp/root-machine"; : >"$cl"
guard "$cl" /dev/null MAIN_GUARD_SUITE="$MACHINE" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
expect 'local CI failing on the machine gets no verdict' "$cl" "state=error|error: machine (ENOSPC)|!state=failure|!issue create|out:no verdict"
[ -f "$case_root/main-guard/last" ] && fail_last=1 || fail_last=0
[ $fail_last = 0 ] || { echo "FAIL an unjudged commit must be tried again on the next tick"; fails=$((fails + 1)); }
# The same commit unjudged twice: recorded as checked, and filed for a person.
: >"$cl"; guard "$cl" /dev/null MAIN_GUARD_SUITE="$MACHINE" MAIN_GUARD_STRICT="$CLEAN" -- --sha HEAD
expect 'a commit unjudged twice is filed' "$cl" "--label main-unjudged|!--label main-red|!state=failure"
[ "$(cat "$case_root/main-guard/last" 2>/dev/null)" = "$(git -C "$REPO" rev-parse HEAD)" ] \
  || { echo "FAIL a commit unjudged twice should be recorded as checked"; fails=$((fails + 1)); shown "$cl"; }

# Tip runs (no --sha): a tip whose changes since the last green check are all on the skip list runs
# nothing, and a tip inside the minimum gap after the last check waits.
printf '**\n' >"$tmp/skip-all"; printf 'nothing/matches\n' >"$tmp/skip-none"
# The tip and the commit before it are made here (unreferenced commits, one new file apart), not taken from
# the checkout's own history: a PR's merge commit can differ from main by nothing, and an empty change counts
# as a full one.
base_commit="$(git -C "$REPO" rev-parse HEAD)"
idx="$tmp/tip-index"; rm -f "$idx"
GIT_INDEX_FILE="$idx" git -C "$REPO" read-tree "$base_commit^{tree}"
blob="$(echo tip-case | git -C "$REPO" hash-object -w --stdin)"
GIT_INDEX_FILE="$idx" git -C "$REPO" update-index --add --cacheinfo "100644,$blob,docs/tip-case.md"
tip_tree="$(GIT_INDEX_FILE="$idx" git -C "$REPO" write-tree)"
ct() { git -C "$REPO" -c user.name=t -c user.email=t@t commit-tree "$@"; }
before="$(ct "$base_commit^{tree}" -p "$base_commit" -m before)"
tip="$(ct "$tip_tree" -p "$before" -m tip)"
tipcase() { # <name> <last> <green> <skip list> <min minutes> <expected: ran|skipped> [touch last: old|new]
  case_root="$(mktemp -d "$tmp/root-tip-XXXXXX")"; mkdir -p "$case_root/main-guard"; local l="$tmp/tip.log"; : >"$l"; rm -f "$tmp/tip.ran"
  [ -n "$2" ] && echo "$2" >"$case_root/main-guard/last"; [ -n "$3" ] && echo "$3" >"$case_root/main-guard/last-green"
  [ "${7:-}" = old ] && touch -d '3 hours ago' "$case_root/main-guard/last"
  guard "$l" /dev/null MAIN_GUARD_REF="$tip" MAIN_GUARD_SKIP_LIST="$4" MAIN_GUARD_MIN_MINUTES="$5" MAIN_GUARD_SUITE="touch '$tmp/tip.ran'; $PASS" MAIN_GUARD_STRICT="$CLEAN" -- --no-post
  if [ "$6" = ran ]; then [ -e "$tmp/tip.ran" ] || { echo "FAIL $1: the gate should have run"; fails=$((fails + 1)); }
  else [ ! -e "$tmp/tip.ran" ] || { echo "FAIL $1: the gate should not have run"; fails=$((fails + 1)); }; fi
}
tipcase 'a tip changing only skip-list paths since a green check inherits it' "$before" "$before" "$tmp/skip-all" 0 skipped old
grep -q "inherits its green verdict" "$tmp/tip.log.out" || { echo "FAIL the inherited verdict should be printed"; fails=$((fails + 1)); }
[ "$(cat "$case_root/main-guard/last-green")" = "$tip" ] || { echo "FAIL an inherited verdict should move last-green"; fails=$((fails + 1)); }
tipcase 'a tip changing checked paths runs' "$before" "$before" "$tmp/skip-none" 0 ran old
tipcase 'a tip after a check that was not green runs' "$before" "" "$tmp/skip-all" 0 ran old
tipcase 'a tip inside the minimum gap waits' "$before" "$before" "$tmp/skip-none" 90 skipped new
tipcase 'a tip past the minimum gap runs' "$before" "$before" "$tmp/skip-none" 90 ran old
tipcase 'a first run has no gap to wait out' "" "" "$tmp/skip-none" 90 ran
# A tip whose tree local CI already passed in full (scripts/tested-trees.sh) runs nothing, even with no
# green check before it; the tree of another commit does not count.
tipcase 'a tip with an unrecorded tree runs' "$before" "" "$tmp/skip-none" 0 ran old
tree="$(git -C "$REPO" rev-parse "$tip^{tree}")"; mkdir -p "$tmp/trees"; echo "pr=9 head=abc1234 base=main at=2026-01-01T00:00:00Z" >"$tmp/trees/$tree"
tipcase 'a tip whose tree local CI passed runs nothing' "$before" "" "$tmp/skip-none" 0 skipped old
grep -q "has the tree local CI already passed (pr=9" "$tmp/tip.log.out" || { echo "FAIL the recorded pass should be printed"; fails=$((fails + 1)); }
[ "$(cat "$case_root/main-guard/last-green")" = "$tip" ] || { echo "FAIL a recorded tree should move last-green"; fails=$((fails + 1)); }
rm -f "$tmp/trees/$tree"

[ $fails -eq 0 ] && echo "main-guard: all cases pass" || echo "main-guard: $fails failing"
[ $fails -eq 0 ]
