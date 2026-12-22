#!/usr/bin/env bash
# Cases for scripts/release.sh with a stand-in suite (RELEASE_GUARD) and a stand-in gh that records its
# calls. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"; git -C "$HERE/.." worktree prune' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
export HITL_RELEASE_STATE="$tmp/state"  # never the real record of release steps
git init -q -b main "$tmp/repo" && git -C "$tmp/repo" -c user.name=t -c user.email=t@t commit -q --allow-empty -m "feat: a thing"
git init -q --bare "$tmp/origin.git" && git -C "$tmp/repo" remote add origin "$tmp/origin.git" && git -C "$tmp/repo" push -q origin main
mkdir -p "$tmp/bin"
cat >"$tmp/bin/gh" <<'SH'
#!/usr/bin/env bash
echo "$*" >>"$CALLS"
a1="$1"; a2="$2"
while [ $# -gt 0 ]; do [ "$1" = --body-file ] && cat "$2" >>"$CALLS"; shift; done
case "$a1 $a2" in
  "issue list") echo "${OPEN:-}" ;;
  "run list") echo "${RUN_ID-55}" ;;
  "run view") echo "https://x/run/55" ;;
  "run watch") exit "${WATCH_RC:-0}" ;;
esac
exit 0
SH
chmod +x "$tmp/bin/gh"
run() { # <guard output> <guard exit> [args...]
  local out="$1" rc="$2"; shift 2
  : >"$tmp/calls"
  ( cd "$tmp/repo" && PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" RELEASE_GUARD="printf '%s\n' \"$out\"; exit $rc" bash "$HERE/release.sh" "$@" ) >"$tmp/out" 2>&1
}
calls() { cat "$tmp/calls"; }

run "main-guard: abc1234 PASS in 90s" 0
rc=$?
[ $rc -eq 0 ] && calls | grep -q 'statuses/.* -f state=success -f context=release-gate' && calls | grep -q 'workflow run release.yml .*dry_run=false' \
  || fail "a green suite sets release-gate and dispatches the release: $rc $(calls)"
OPEN=7 run "main-guard: abc1234 PASS in 90s" 0
calls | grep -q '^issue close 7 ' || fail "a release clears an open release-red issue: $(calls)"

calls | grep -q '^run watch 55 ' || fail "a release waits for the workflow's result: $(calls)"
WATCH_RC=1 OPEN=7 run "main-guard: abc1234 PASS in 90s" 0
rc=$?
[ $rc -eq 1 ] && ! calls | grep -q '^issue close' && calls | grep -q '^issue comment 7 ' \
  || fail "a failed release workflow is red: no issue closed, the open one gets a comment: $rc $(calls)"
RUN_ID= RELEASE_POLL=0 run "main-guard: abc1234 PASS in 90s" 0
[ $? -eq 2 ] || fail "a run that cannot be found is an error, not a pass"

run "main-guard: abc1234 FAIL (golden,render-checks) in 120s" 1
rc=$?
[ $rc -eq 1 ] && ! calls | grep -q 'workflow run' && ! calls | grep -q 'release-gate' && calls | grep -q '^issue create .*--label release-red' && calls | grep -q 'golden,render-checks' \
  || fail "a red suite publishes nothing and opens a release-red issue naming the steps: $rc $(calls)"
run "main-guard: abc1234 FAIL (main-guard) in 5s
--- red steps ---
main-guard failed:
FAIL a red head bisects: missing bisecting 4 merges
--- end red steps ---" 1
calls | grep -q '^FAIL a red head bisects: missing bisecting 4 merges' && ! calls | grep -q 'red steps ---' \
  || fail "the issue quotes the red step's own failure lines: $(calls)"
run "main-guard: abc1234 FAIL (golden) in 5s
some last line of output" 1
calls | grep -q '^some last line of output' || fail "with no step lines the issue ends with the suite's last output: $(calls)"
OPEN=9 run "main-guard: abc1234 FAIL (phone-check) in 5s" 1
calls | grep -q '^issue comment 9 ' && ! calls | grep -q '^issue create' || fail "a second red release comments on the open issue: $(calls)"

run "main-guard: could not judge abc1234 (golden: GPU process crashed); no verdict" 2
rc=$?
[ $rc -eq 1 ] && ! calls | grep -q 'workflow run' && calls | grep -q 'GPU process crashed' || fail "an unjudged suite publishes nothing and says why: $rc $(calls)"

run "main-guard: another guard is running" 0
rc=$?
[ $rc -eq 2 ] && ! calls | grep -q 'workflow run' || fail "a busy guard is not a pass: $rc $(calls)"

run "main-guard: abc1234 PASS in 90s" 0 --dry-run
rc=$?
[ $rc -eq 0 ] && ! calls | grep -q 'release-gate' && calls | grep -q 'workflow run release.yml .*dry_run=true' || fail "a dry run sets no status and asks for the workflow's dry run: $rc $(calls)"
run "main-guard: abc1234 FAIL (golden) in 5s" 1 --dry-run
rc=$?
[ $rc -eq 1 ] && ! calls | grep -q '^issue ' && grep -q 'not opened' "$tmp/out" || fail "a red dry run opens no issue: $rc $(calls)"

run "main-guard: abc1234 PASS in 5s" 0 --bogus
[ $? -eq 2 ] || fail "an unknown option is a usage error"


# --resume, against a stand-in suite that runs its steps through ci-local.sh's own step, pstep and
# record functions. A step fails while $tmp/fail-<step> exists and sleeps while $tmp/hang-<step> does.
{
  echo 'source "'"$HERE"'/tools/step-ledger.sh"; ledger_init'
  grep -E '^(record|now|bal_running)\(\)' "$HERE/ci-local.sh"
  for f in reused_step step pstep pjoin; do sed -n "/^$f() {/,/^}/p" "$HERE/ci-local.sh"; done
  cat <<'SH'
timing_log() { :; }; timing_child_cpu() { echo 0; }; note() { :; }; machine_why() { return 1; }
declare -a NAMES RESULTS TIMES PNAMES PPIDS; LOGS="$(mktemp -d)"; bal_pid=""
ledger_env "$PWD" ""
work() {
  echo "$1" >>"$T/ran"
  [ ! -e "$T/hang-$1" ] || sleep 60
  [ ! -e "$T/skip-$1" ] || { echo "skipped: nothing it reads changed"; return 0; }
  [ ! -e "$T/fail-$1" ]
}
step alpha work alpha
pstep gamma work gamma
pjoin "$(now)" >/dev/null
step beta work beta
rm -rf "$LOGS"
red=""; for i in "${!NAMES[@]}"; do [ "${RESULTS[$i]}" != FAIL ] || red+="${red:+,}${NAMES[$i]}"; done
[ -z "$red" ] && { echo "main-guard: abc1234 PASS in 1s"; exit 0; }
echo "main-guard: abc1234 FAIL ($red) in 1s"; exit 1
SH
} >"$tmp/suite.sh"
mkdir -p "$tmp/repo/node_modules"; echo one >"$tmp/repo/node_modules/.package-lock.json"
sha() { git -C "$tmp/repo" rev-parse HEAD; }
commit() { git -C "$tmp/repo" -c user.name=t -c user.email=t@t commit -q --allow-empty -m "feat: $1" && git -C "$tmp/repo" push -q origin main; }
suite() { # [release.sh args...]
  : >"$tmp/calls"; : >"$tmp/ran"
  ( cd "$tmp/repo" && PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" T="$tmp" RELEASE_GUARD="bash '$tmp/suite.sh'" bash "$HERE/release.sh" "$@" ) >"$tmp/out" 2>&1
}
ran() { sort "$tmp/ran" | paste -sd' ' -; }
published() { calls | grep -q 'workflow run release.yml'; }
told() { grep -q -- "$1" "$tmp/out"; }
resume() { suite --resume --sha "$(sha)"; }

commit resume; : >"$tmp/fail-beta"
suite; rc=$?
[ $rc -eq 1 ] && ! published && [ "$(ran)" = "alpha beta gamma" ] && calls | grep -q -- '--resume --sha' \
  || fail "the first run records a failed step and offers --resume: $rc $(ran) $(cat "$tmp/out")"
rm "$tmp/fail-beta"; resume; rc=$?
[ $rc -eq 0 ] && published && [ "$(ran)" = beta ] && told 'reused from run .*: alpha gamma' && told 'passed only on a second try: beta (failed in run' \
  || fail "one step failing then passing: only it runs again, and it is named: $rc ran=[$(ran)] $(cat "$tmp/out")"
suite; rc=$?
[ $rc -eq 0 ] && [ "$(ran)" = "alpha beta gamma" ] && ! told 'reused from' || fail "without --resume everything runs: $rc $(ran)"

commit twice; : >"$tmp/fail-beta"
suite; resume; rc=$?
[ $rc -eq 1 ] && [ "$(ran)" = beta ] && ! published || fail "a step failing again is not published: $rc $(ran)"
rm "$tmp/fail-beta"; resume; rc=$?
[ $rc -eq 1 ] && [ -z "$(ran)" ] && ! published && told 'failed twice on this commit: beta' || fail "a second failure stops the release: $rc $(ran) $(cat "$tmp/out")"

commit other; resume; rc=$?
[ $rc -eq 0 ] && [ "$(ran)" = "alpha beta gamma" ] || fail "another commit takes nothing from this one: $rc $(ran)"

commit packages; : >"$tmp/fail-beta"; suite; rm "$tmp/fail-beta"
echo two >"$tmp/repo/node_modules/.package-lock.json"; resume; rc=$?
[ $rc -eq 0 ] && [ "$(ran)" = "alpha beta gamma" ] || fail "changed packages run everything: $rc $(ran)"

commit interrupted; : >"$tmp/hang-beta"
: >"$tmp/calls"; : >"$tmp/ran"
( cd "$tmp/repo" && PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" T="$tmp" RELEASE_GUARD="bash '$tmp/suite.sh'" exec setsid bash "$HERE/release.sh" ) >"$tmp/out" 2>&1 & runner=$!
for _ in $(seq 100); do grep -q beta "$tmp/ran" && break; sleep 0.1; done
kill -TERM -- "-$runner" 2>/dev/null; wait "$runner"; rc=$?
[ $rc -ne 0 ] && ! published || fail "an interrupted run publishes nothing: $rc"
rm "$tmp/hang-beta"; resume; rc=$?
[ $rc -eq 0 ] && published && [ "$(ran)" = beta ] && ! told 'second try' || fail "after an interrupted run the cut-off step runs and finished ones are reused: $rc $(ran) $(cat "$tmp/out")"

commit skipped; : >"$tmp/fail-beta"; suite; rm "$tmp/fail-beta"
: >"$tmp/skip-beta"; resume; rc=$?
[ $rc -eq 1 ] && ! published && told 'not passed since: beta' || fail "a failed step that then only skipped itself has not passed: $rc $(cat "$tmp/out")"
rm "$tmp/skip-beta"

commit broken; suite; printf '123\tx' >>"$HITL_RELEASE_STATE/$(sha).tsv"; resume; rc=$?
[ $rc -eq 0 ] && [ "$(ran)" = "alpha beta gamma" ] && told 'broken line' || fail "a half-written line runs everything: $rc $(ran)"

commit old; suite
awk -F'\t' -v OFS='\t' '{ $1 = $1 - 43300 } 1' "$HITL_RELEASE_STATE/$(sha).tsv" >"$tmp/aged" && mv "$tmp/aged" "$HITL_RELEASE_STATE/$(sha).tsv"
resume; rc=$?
[ $rc -eq 0 ] && [ "$(ran)" = "alpha beta gamma" ] || fail "a pass over 12 hours old runs again: $rc $(ran)"

suite --resume; [ $? -eq 2 ] && [ -z "$(ran)" ] || fail "--resume without --sha is a usage error"

# Through the real main guard: its strict sweep and uncached golden run are reused the same way.
mkdir -p "$tmp/guard"
guard_suite='printf "| step | result | seconds |\n|---|---|---|\n| test:fast | pass | 1 |\n" >"$SUMMARY"; [ -e node_modules/.package-lock.json ] || { mkdir -p node_modules; echo x >node_modules/.package-lock.json; }'
guarded() { # <golden exit> [release.sh args...]
  local golden="$1"; shift
  : >"$tmp/calls"; : >"$tmp/ran"
  ( cd "$tmp/repo" && PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" T="$tmp" \
      CI_WORKTREE_ROOT="$tmp/guard" HITL_LOCK_DIR="$tmp/guard" MAIN_GUARD_NPM=true MAIN_GUARD_FETCH=true MAIN_GUARD_PERF=true MAIN_GUARD_PHONE=true MAIN_GUARD_PREWARM=true \
      MAIN_GUARD_SUITE="$guard_suite" MAIN_GUARD_STRICT='echo sweep >>"$T/ran"; echo "{\"violations\":[]}" >"$OUT/report.json"' \
      MAIN_GUARD_GOLDEN="echo golden >>'$tmp/ran'; exit $golden" RELEASE_GUARD="bash '$HERE/main-guard.sh' --sha HEAD --no-post --no-bisect" bash "$HERE/release.sh" "$@" ) >"$tmp/out" 2>&1
}
commit guarded
guarded 1; rc=$?
[ $rc -eq 1 ] && ! published && [ "$(ran)" = "golden sweep" ] || fail "the guard's golden failure is red: $rc $(ran) $(cat "$tmp/out")"
guarded 0 --resume --sha "$(sha)"; rc=$?
[ $rc -eq 0 ] && published && [ "$(ran)" = golden ] && told 'reused from run .*strict-sweep' && told 'second try: golden-uncached' \
  || fail "a resumed guard runs golden again and not the sweep: $rc $(ran) $(cat "$tmp/out")"

[ $fails -eq 0 ] && echo "release: all cases pass"
exit $fails
