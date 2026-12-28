#!/usr/bin/env bash
# Cases for scripts/release.sh with a stand-in suite (RELEASE_GUARD) and a stand-in gh that records its
# calls. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"; git -C "$HERE/.." worktree prune' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
export HITL_RELEASE_STATE="$tmp/state"  # never the real record of release steps
export HITL_IDLE_DIR="$tmp/idle"  # never the real passes of the idle runs
git init -q -b main "$tmp/repo" && git -C "$tmp/repo" -c user.name=t -c user.email=t@t commit -q --allow-empty -m "feat: a thing"
git init -q --bare "$tmp/origin.git" && git -C "$tmp/repo" remote add origin "$tmp/origin.git" && git -C "$tmp/repo" push -q origin main
mkdir -p "$tmp/bin"
cat >"$tmp/bin/gh" <<'SH'
#!/usr/bin/env bash
echo "$*" >>"$CALLS"
a1="$1"; a2="$2"; all="$*"
while [ $# -gt 0 ]; do [ "$1" = --body-file ] && cat "$2" >>"$CALLS"; shift; done
case "$a1 $a2" in
  "issue list") echo "${OPEN:-}" ;;
  "run list") echo "${RUN_ID-55}" ;;
  "run view") case "$all" in *"--json jobs"*) echo "${RELEASE_JOB:-failure}" ;; *) echo "https://x/run/55" ;; esac ;;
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
# The cache is warmed only after the publish, and its failure leaves the release green.
MAIN_GUARD_PREWARM="echo prewarm >>'$tmp/calls'; exit 2" run "main-guard: abc1234 PASS in 90s" 0
rc=$?
[ $rc -eq 0 ] && [ "$(calls | grep -nE '^(run watch|prewarm)' | cut -d: -f2 | cut -c1-9 | paste -sd,)" = 'run watch,prewarm' ] \
  && grep -q 'release: prewarm started ' "$tmp/out" && grep -q 'release: prewarm could not build the event index' "$tmp/out" && grep -q 'release: prewarm finished .*exit 2' "$tmp/out" \
  || fail "the publish comes before the prewarm, and a failed one is only said: $rc $(calls) $(cat "$tmp/out")"
MAIN_GUARD_PREWARM="echo prewarm >>'$tmp/calls'" run "main-guard: abc1234 FAIL (golden) in 5s" 1
calls | grep -q '^prewarm' && fail "a red release warms nothing: $(calls)"
WATCH_RC=1 OPEN=7 run "main-guard: abc1234 PASS in 90s" 0
rc=$?
[ $rc -eq 1 ] && ! calls | grep -q '^issue close' && calls | grep -q '^issue comment 7 ' \
  || fail "a failed release workflow is red: no issue closed, the open one gets a comment: $rc $(calls)"
RELEASE_JOB=success WATCH_RC=1 OPEN=7 run "main-guard: abc1234 PASS in 90s" 0
rc=$?
[ $rc -eq 3 ] && calls | grep -q '^issue close 7 ' && calls | grep -q '^issue comment 7 ' && calls | grep -q 'gh run rerun 55 --failed' && ! calls | grep -q 'Nothing was published' \
  && grep -q 'release: published, but the site did not deploy' "$tmp/out" \
  || fail "a failed deploy after a publish is told apart from a blocked release: $rc $(calls)"
RELEASE_JOB=success WATCH_RC=1 run "main-guard: abc1234 PASS in 90s" 0
calls | grep -q '^issue create .*--label deploy-red' && ! calls | grep -q '^issue create .*--label release-red' \
  || fail "it opens a deploy-red issue and no release-red one: $(calls)"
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

MAIN_GUARD_PREWARM="echo prewarm >>'$tmp/calls'" run "main-guard: abc1234 PASS in 90s" 0 --dry-run
rc=$?
calls | grep -q '^prewarm' && fail "a dry run warms nothing, so the publish after it does not wait: $(calls)"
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
  for f in reused_step only_skip step pstep pjoin; do sed -n "/^$f() {/,/^}/p" "$HERE/ci-local.sh"; done
  cat <<'SH'
timing_log() { :; }; timing_child_cpu() { echo 0; }; note() { :; }; load1() { echo 0; }; CI_INFRA_RETRY_WAIT=0
machine_why() { grep -q 'no space left' "$2" && echo "out of disk"; }
declare -a NAMES RESULTS TIMES PNAMES PPIDS; LOGS="$(mktemp -d)"; bal_pid=""
ledger_env "$PWD" ""
work() {
  echo "$1" >>"$T/ran"
  [ ! -e "$T/hang-$1" ] || sleep 60
  [ ! -e "$T/skip-$1" ] || { echo "skipped: nothing it reads changed"; return 0; }
  # A check with a remembered pass skips itself, unless every check cache is off.
  if [ -e "$T/cached-$1" ] && [ "${HITL_NO_CHECK_CACHE:-}" != 1 ]; then echo "phone-check: skipped, reusing the clean pass"; return 0; fi
  [ ! -e "$T/machine-$1" ] || { echo "no space left"; return 1; }
  [ ! -e "$T/fail-$1" ]
}
step alpha work alpha
pstep gamma work gamma
pjoin "$(now)" >/dev/null
step beta work beta
for i in "${!NAMES[@]}"; do echo "${NAMES[$i]}=${RESULTS[$i]}"; done >"$T/results"
rm -rf "$LOGS"
red=""; for i in "${!NAMES[@]}"; do [[ "${RESULTS[$i]}" != FAIL && "${RESULTS[$i]}" != error:* ]] || red+="${red:+,}${NAMES[$i]}"; done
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
told 'release: not enough earlier runs to say' || fail "the release reports on its step times: $(cat "$tmp/out")"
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

# A step that only printed why it skipped itself says so, never pass, and --resume runs it again.
commit says-skipped; : >"$tmp/skip-beta"; : >"$tmp/skip-gamma"; : >"$tmp/fail-alpha"; suite
for step in beta gamma; do
  grep -qx "$step=skipped: nothing it reads changed" "$tmp/results" || fail "a skipped $step is not a pass: $(cat "$tmp/results")"
done
rm "$tmp/fail-alpha"; resume; rc=$?
[ $rc -eq 0 ] && [ "$(ran)" = "alpha beta gamma" ] && grep -qx 'alpha=pass' "$tmp/results" \
  || fail "--resume runs a skipped step again: $rc ran=[$(ran)] $(cat "$tmp/results")"
rm "$tmp/skip-beta" "$tmp/skip-gamma"

# A run cut off during a step voids the pass an earlier run recorded for it.
commit cut; suite; : >"$tmp/hang-beta"
: >"$tmp/calls"; : >"$tmp/ran"
( cd "$tmp/repo" && PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" T="$tmp" RELEASE_GUARD="bash '$tmp/suite.sh'" exec setsid bash "$HERE/release.sh" ) >"$tmp/out" 2>&1 & runner=$!
for _ in $(seq 100); do grep -q beta "$tmp/ran" && break; sleep 0.1; done
kill -TERM -- "-$runner" 2>/dev/null; wait "$runner"
rm "$tmp/hang-beta"; resume; rc=$?
[ $rc -eq 0 ] && [ "$(ran)" = beta ] || fail "a step cut off after an earlier pass runs again: $rc ran=[$(ran)] $(cat "$tmp/out")"

# A step that failed runs with every check cache off, so a remembered pass cannot clear it.
for step in beta gamma; do
  commit "cached-$step"; : >"$tmp/fail-$step"; suite; : >"$tmp/cached-$step"; resume; rc=$?
  [ $rc -eq 1 ] && ! published && [ "$(ran)" = "$step" ] || fail "a check that would skip itself does not clear $step's failure: $rc ran=[$(ran)] $(cat "$tmp/out")"
  rm "$tmp/fail-$step" "$tmp/cached-$step"
done

commit machine; : >"$tmp/machine-beta"; suite; rm "$tmp/machine-beta"; resume; rc=$?
[ $rc -eq 0 ] && published && told 'failures of the machine on this commit: beta (run' || fail "one machine failure then a pass publishes and is named: $rc $(cat "$tmp/out")"
commit sick; : >"$tmp/machine-beta"; suite; resume; rc=$?
[ $rc -eq 1 ] && [ "$(ran)" = "beta beta" ] && told 'on the machine twice, so --resume stops here: beta' && ! told 'failed twice on this commit' \
  || fail "a second machine failure says why it stops: $rc ran=[$(ran)] $(cat "$tmp/out")"
rm "$tmp/machine-beta"; resume; rc=$?
[ $rc -eq 1 ] && [ -z "$(ran)" ] && ! published && told 'failed on the machine (disk' || fail "two machine failures stop --resume: $rc $(ran) $(cat "$tmp/out")"
suite; rc=$?
[ $rc -eq 0 ] && published || fail "a run without --resume judges a fixed machine afresh: $rc $(cat "$tmp/out")"
resume; rc=$?
[ $rc -eq 0 ] || fail "a pass since the machine failures lets --resume run again: $rc $(cat "$tmp/out")"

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
clean_sweep='echo sweep >>"$T/ran"; echo "{\"violations\":[]}" >"$OUT/report.json"'
seed_row='echo "{\"violations\":[{\"key\":\"k\",\"status\":\"new\",\"state\":\"seed:2\"}]}" >"$OUT/report.json"'
guarded() { # <golden exit> [release.sh args...]
  local golden="$1"; shift
  : >"$tmp/calls"; : >"$tmp/ran"
  ( cd "$tmp/repo" && PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" T="$tmp" \
      CI_WORKTREE_ROOT="$tmp/guard" HITL_LOCK_DIR="$tmp/guard" MAIN_GUARD_FETCH=true MAIN_GUARD_PREWARM="${PREWARM:-true}" \
      MAIN_GUARD_SUITE="$guard_suite" MAIN_GUARD_STRICT="${SWEEP:-$clean_sweep}" \
      MAIN_GUARD_GOLDEN="echo golden >>'$tmp/ran'; exit $golden" RELEASE_GUARD="bash '$HERE/main-guard.sh' --sha HEAD --no-post --no-bisect" bash "$HERE/release.sh" "$@" ) >"$tmp/out" 2>&1
}
commit guarded
guarded 1; rc=$?
[ $rc -eq 1 ] && ! published && [ "$(ran)" = "golden sweep" ] || fail "the guard's golden failure is red: $rc $(ran) $(cat "$tmp/out")"
guarded 0 --resume --sha "$(sha)"; rc=$?
[ $rc -eq 0 ] && published && [ "$(ran)" = golden ] && told 'reused from run .*strict-sweep' && told 'second try: golden-uncached' \
  || fail "a resumed guard runs golden again and not the sweep: $rc $(ran) $(cat "$tmp/out")"

# A green dry run makes its commit last-green; the publish after it still finds the base its steps ran against.
commit dry-then-publish
git -C "$HERE/.." rev-parse HEAD^ >"$tmp/guard/main-guard/last-green"
guarded 0 --dry-run; rc=$?
[ $rc -eq 0 ] && [ "$(ran)" = "golden sweep" ] || fail "the dry run plays the guard's steps: $rc $(ran) $(cat "$tmp/out")"
guarded 0 --resume --sha "$(sha)"; rc=$?
[ $rc -eq 0 ] && published && [ -z "$(ran)" ] || fail "after a green dry run, --resume publishes without starting a step: $rc $(ran) $(cat "$tmp/out")"

commit guard-prewarm
PREWARM="echo prewarm >>'$tmp/calls'" guarded 0; rc=$?
[ $rc -eq 0 ] && [ "$(calls | grep -E '^(run watch|prewarm)' | cut -c1-7 | paste -sd,)" = 'run wat,prewarm' ] \
  || fail "in a release the real guard does not warm the cache, only the release does, after publishing: $rc $(calls) $(cat "$tmp/out")"

commit page-errors
SWEEP="$clean_sweep; echo 'sweep: page errors: screen and tooltip step failed (exit 1)'; exit 1" guarded 0; rc=$?
[ $rc -eq 1 ] && ! published && calls | grep -q 'page errors: screen and tooltip' || fail "a sweep with page errors and no new row is red: $rc $(cat "$tmp/out")"
commit silent-exit
SWEEP="$clean_sweep; exit 1" guarded 0; rc=$?
[ $rc -eq 1 ] && ! published || fail "a sweep that exits non-zero with nothing new is red: $rc $(cat "$tmp/out")"
commit seed-rows
SWEEP="$seed_row; exit 1" guarded 0; rc=$?
[ $rc -eq 0 ] && published || fail "new rows from seeded games alone still publish: $rc $(cat "$tmp/out")"
commit seed-rows-and-errors
SWEEP="$seed_row; echo 'sweep: page errors: seed:2: boom'; exit 1" guarded 0; rc=$?
[ $rc -eq 1 ] && ! published || fail "page errors are red beside seeded rows too: $rc $(cat "$tmp/out")"

# The long steps on GitHub: a stand-in for remote-balance.mjs plays each shard as $FAKE says.
# The counts an exit shard prints: part <i> of 7, with <n> exits for pre-internet balanced and half of
# each other start and bot.
cat >"$tmp/bin/counts" <<'SH'
#!/usr/bin/env bash
i="$1" games=57
[ "$i" != 1 ] || games=58
for s in classic preinternet dotcom web2 chatgbt agents consolidation plateau; do
  for b in balanced sensible; do
    exits=28
    [ "$s:$b" != preinternet:balanced ] || exits="${2:-28}"
    echo "era-exits: part $i/7 $s:$b $exits exits in $games games"
  done
done
SH
chmod +x "$tmp/bin/counts"
cat >"$tmp/bin/remote" <<'SH'
#!/usr/bin/env bash
# remote exec --ref <sha> --shards <n> -- bash -c <shard command>, whose first line says which of the
# step's shards this run's first one is
sha="$3"; n="$5"
off="$(sed -n 's/.*shard=$(({shard}+\([0-9]*\))).*/\1/p' <<<"$*" | head -n 1)"
echo "$*" >>"$T/remote"
echo "remote-balance: queued, 0/$n jobs done"
case "${FAKE:-pass}" in
  down) echo "GitHub would not start the run" >&2; exit 1 ;;
  slow) trap 'echo cancelled >>"$T/remote"; exit 143' TERM; sleep 30 & wait; exit 0 ;;
esac
[ "${FAKE:-pass}" != other ] || sha=0000
for ((i = off; i < off + n; i++)); do
  code=0; [ "${FAKE:-pass}" != red ] || [ $i != 0 ] || code=1
  [ "${FAKE:-pass}" != redbalance ] || [ $i != 7 ] || code=1
  [ "${FAKE:-pass}" != redfull ] || [ $i != 11 ] || code=1
  [[ "${FAKE:-pass}" != *part ]] || [ $i != 0 ] || continue
  [ "${FAKE:-pass}" != killed ] || [ $i != 0 ] || code=137
  [ "${FAKE:-pass}" != redpart ] || [ $i != 1 ] || code=1
  echo "release-remote: shard $i at $sha"
  if [ $i -lt 7 ] && [ "${FAKE:-pass}" != nocounts ]; then "$T/bin/counts" $((i + 1)) "$([ "${FAKE:-pass}" != band ] || echo 0)"; fi
  echo "release-remote: shard $i exit $code"
done
[[ "${FAKE:-pass}" != red* ]]
SH
chmod +x "$tmp/bin/remote"
export HITL_REMOTE_BALANCE="$tmp/bin/remote" T="$tmp"
judged() { # <fake> <part> <wanted exit of collect>
  local d rc
  d="$(mktemp -d "$tmp/r.XXXXXX")"
  FAKE="$1" HITL_RELEASE_REMOTE_BACKSTOP=2 HITL_RELEASE_POLL=1 bash "$HERE/release-remote.sh" start "$d" abc123 >"$tmp/said" 2>&1
  bash "$HERE/release-remote.sh" collect "$d" abc123 "$2" >"$tmp/out" 2>&1; rc=$?
  [ $rc -eq "$3" ] || fail "collect of a $1 $2 run should exit $3: $rc $(cat "$tmp/out")"
}
: >"$tmp/remote"
judged pass exits 0; judged pass balance 0; judged pass full 0
judged redfull full 1; judged redfull exits 0; judged redfull balance 0; judged down full 75
# Every shard passing is not enough for the exit games: their counts are judged together.
judged band exits 1; grep -q "Error: preinternet balanced: 0 of 400 games against Classic's 196: outside its band" "$tmp/out" || fail "a rate outside its band is red: $(cat "$tmp/out")"
judged nocounts exits 75; grep -q 'NOT JUDGED' "$tmp/out" || fail "games that are not all there are not judged: $(cat "$tmp/out")"
judged pass exits 0
for p in "dot-com handoff, for balanced" "dot-com handoff, for sensible" "^(?!.*(dot-com handoff, for balanced|dot-com handoff, for sensible))"; do
  grep -qF "preinternet-runway.full.test.js -t '$p'" "$tmp/remote" || fail "the runway file plays in three parts by name: $p"
done
# A renamed test falls to the third part, so the two named ones must still be names in the file.
runway_test="$HERE/../tests/sim/preinternet-runway.full.test.js"
grep -qF "('the dot-com handoff, for %s, " "$runway_test" && grep -qF "['balanced', '" "$runway_test" && grep -qF "['sensible', '" "$runway_test" \
  || fail "the runway handoff tests are no longer named as release-remote.sh splits them"
for s in classic preinternet; do
  grep -qF "INTERRUPTIONS_START=$s npx vitest run tests/sim/interruptions.full.test.js ;;" "$tmp/remote" || fail "the interruption check plays $s in a shard of its own"
done
grep -F 'npx vitest run .full.test.js' "$tmp/remote" | grep -qF -- '--exclude tests/sim/interruptions.full.test.js' || fail "the shard with the rest leaves the interruption check out"
for n in 7 1 6; do
  grep -q -- "--shards $n --front --start-within 1800 --finish-within 5400 -- bash -c" "$tmp/remote" || fail "each step is its own run of $n shard(s): $(cat "$tmp/remote")"
done
grep -q 'ERA_EXITS_PART=.*npx vitest run tests/sim/era-exits.full.test.js' "$tmp/remote" && grep -q 'npx vitest run tests/sim/balance.test.js' "$tmp/remote" \
  || fail "the runs play the split era exit test, balance and the rest: $(cat "$tmp/remote")"
# The starter says where each step is playing and how it ended, without leaving collect's notes.
judged part exits 75
grep -q '^release: exits on GitHub: queued, 0/7 jobs done$' "$tmp/said" && grep -q '^release: balance passed on GitHub in 1 shard(s)$' "$tmp/said" \
  && grep -q '^release: exits lost shard(s) 0 on GitHub; running it here$' "$tmp/said" || fail "the release says where each step is: $(cat "$tmp/said")"
[ "$(grep -c . "$(ls -td "$tmp"/r.* | head -n 1)/notes")" = 1 ] || fail "a step that plays here is noted once"
judged red exits 1; judged red balance 0; judged redbalance balance 1; judged redbalance exits 0; judged redpart exits 1
judged part exits 75; grep -q 'exits lost shard(s) 0 on GitHub; running it here' "$tmp/out" || fail "a lost shard is named: $(cat "$tmp/out")"
judged killed exits 75; judged other balance 75; judged down exits 75
: >"$tmp/remote"; judged slow balance 75
grep -q cancelled "$tmp/remote" || fail "a run past its limit is cancelled"
# Passes the idle runs kept for this commit are used as they are, all three with nothing started.
mkdir -p "$tmp/idle/passed"
for p in exits balance full; do
  read -r n <<<"$(bash "$HERE/release-remote.sh" command "$p")"
  case $p in exits) i=0 ;; balance) i=7 ;; full) i=8 ;; esac
  for ((s = i; s < i + n; s++)); do
    printf 'release-remote: shard %s at abc123\n' "$s"
    [ $p != exits ] || "$tmp/bin/counts" $((s + 1))
    printf 'release-remote: shard %s exit 0\n' "$s"
  done >"$tmp/idle/passed/abc123.$p.out"
done
: >"$tmp/remote"; judged down exits 0; judged down balance 0; judged down full 0
[ ! -s "$tmp/remote" ] && grep -q '^release: full passed on GitHub for this commit while it was idle' "$tmp/said" || fail "kept passes are not played again: $(cat "$tmp/remote" "$tmp/said")"
# A pass of another commit is not used.
for p in exits balance full; do mv "$tmp/idle/passed/abc123.$p.out" "$tmp/idle/passed/def456.$p.out"; done
judged down full 75
rm -rf "$tmp/idle"
unset FAKE

# release.sh starts both for its commit and hands their place to the suite; --resume starts none.
peek='for p in exits balance full; do bash '"$HERE"'/release-remote.sh collect "$HITL_RELEASE_REMOTE" "$(git rev-parse HEAD)" $p || exit 1; done; echo "main-guard: abc1234 PASS in 1s"'
commit remote
: >"$tmp/calls"; : >"$tmp/remote"
( cd "$tmp/repo" && PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" RELEASE_GUARD="$peek" bash "$HERE/release.sh" ) >"$tmp/out" 2>&1; rc=$?
[ $rc -eq 0 ] && [ "$(grep -c -- "exec --ref $(sha) " "$tmp/remote")" = 3 ] && grep -q '^release: balance on GitHub: ' "$tmp/out" \
  || fail "a release starts a run per step for its commit and says where they are: $rc $(cat "$tmp/out" "$tmp/remote")"
: >"$tmp/remote"
( cd "$tmp/repo" && PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" RELEASE_GUARD="echo 'main-guard: abc1234 PASS in 1s'" bash "$HERE/release.sh" --resume --sha "$(sha)" ) >"$tmp/out" 2>&1
[ ! -s "$tmp/remote" ] || fail "a resumed release stays on this machine: $(cat "$tmp/remote")"
: >"$tmp/remote"
( cd "$tmp/repo" && PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" FAKE=slow RELEASE_GUARD="sleep 1; echo 'main-guard: abc1234 FAIL (golden) in 1s'; exit 1" bash "$HERE/release.sh" ) >"$tmp/out" 2>&1
[ "$(grep -c cancelled "$tmp/remote")" = 3 ] || fail "a release that ends early cancels its GitHub runs: $(cat "$tmp/remote")"

# Local CI's two long steps: test:full plays what GitHub cannot first, then only what GitHub did not
# deliver, and a red run is red without a second go.
ran_as() { # <collect exit of exits> <function> [<collect exit of full>]
  ( SELF="$HERE"; VITEST_WORKERS=2; REMOTE=x; LOGS="$tmp"
    source "$HERE/lib/ci-capacity.sh"; note() { :; }
    for f in full_run full_check balance_check; do eval "$(sed -n "/^$f() {/,/^}/p" "$HERE/ci-local.sh")"; done
    eval "remote_part() { echo collect:\$1; [ \$1 = full ] && return ${3:-$1}; return $1; }"
    npm() { echo "npm $*"; }
    bash() { echo "run $*"; }
    "$2"; echo "rc=$?" ) | paste -sd' ' -
}
here="npm run test:full -- --maxWorkers=2 --exclude tests/sim/** collect:exits collect:full"
all="npm run test:full -- --maxWorkers=2 --exclude tests/tools/**"
[ "$(ran_as 0 full_check)" = "$here rc=0" ] || fail "after a GitHub pass only what stays runs here: $(ran_as 0 full_check)"
[ "$(ran_as 75 full_check)" = "$here $all rc=0" ] || fail "without GitHub the rest runs here too: $(ran_as 75 full_check)"
[ "$(ran_as 75 full_check 0)" = "$here run scripts/nice10.sh npx vitest run tests/sim/era-exits.full.test.js --maxWorkers=2 rc=0" ] || fail "a lost exit test runs here alone: $(ran_as 75 full_check 0)"
[ "$(ran_as 0 full_check 75)" = "$here $all --exclude tests/sim/era-exits.full.test.js rc=0" ] || fail "a lost rest runs here without the exit test: $(ran_as 0 full_check 75)"
[ "$(ran_as 1 full_check 0)" = "$here rc=1" ] && [ "$(ran_as 0 full_check 1)" = "$here rc=1" ] && [ "$(ran_as 1 balance_check)" = "collect:balance rc=1" ] || fail "a red GitHub run fails the step"
# A part whose dev server did not hand a module over runs once more, and only that part.
flaky_full() { # <which part fails once: tools|sim|broken>
  ( SELF="$HERE"; VITEST_WORKERS=2; REMOTE=""; LOGS="$tmp/flaky-$1"; CI_INFRA_RETRY_WAIT=0; mkdir -p "$LOGS"
    source "$HERE/lib/ci-capacity.sh"; note() { echo "$*" >>"$LOGS/notes"; }
    for f in full_run full_check; do eval "$(sed -n "/^$f() {/,/^}/p" "$HERE/ci-local.sh")"; done
    npm() { local half=tools; case "$*" in *'tests/tools/**'*) half=sim ;; esac
      echo "$half" >>"$LOGS/calls"
      if [ "$1-$half" = run-sim ] && [ "$which" = sim ] && [ ! -e "$LOGS/failed" ] || { [ "$half" = tools ] && { [ "$which" = broken ] || { [ "$which" = tools ] && [ ! -e "$LOGS/failed" ]; }; }; }; then
        : >"$LOGS/failed"; echo 'TypeError: Failed to fetch dynamically imported module: http://localhost:1/src/sim/index.js'; return 1
      fi; }
    which="$1"; full_check >"$LOGS/step"; echo "$(paste -sd' ' "$LOGS/calls") rc=$?" )
}
[ "$(flaky_full tools)" = "tools tools sim rc=0" ] || fail "only the tools part is replayed: $(flaky_full tools)"
[ "$(flaky_full sim)" = "tools sim sim rc=0" ] || fail "only the games part is replayed: $(flaky_full sim)"
grep -q 'passed only on its retry' "$tmp/flaky-tools/notes" || fail "a pass on the retry is noted"
grep -q 'dynamically imported' "$tmp/flaky-tools/step" && fail "the replayed first pass stays out of the step's log"
flaky_full broken >/dev/null
[ "$(paste -sd' ' "$tmp/flaky-broken/calls")" = "tools tools sim" ] && grep -q 'dynamically imported' "$tmp/flaky-broken/step" || fail "a part that fails twice is replayed once and says why"

[ "$(ran_as 0 balance_check)" = "collect:balance rc=0" ] && [ "$(ran_as 75 balance_check)" = "collect:balance npm run test:balance rc=0" ] || fail "balance runs here only without GitHub"

# A commit that does not exist, or is not on origin/main, runs nothing.
git -C "$tmp/repo" -c user.name=t -c user.email=t@t commit -q --allow-empty -m "feat: not pushed"
for bad in 0123456789012345678901234567890123456789 nonsense "$(sha)"; do
  run "main-guard: abc1234 PASS in 1s" 0 --sha "$bad"; rc=$?
  [ $rc -eq 2 ] && [ -z "$(calls)" ] && ! grep -q 'running the whole suite' "$tmp/out" || fail "--sha $bad runs nothing: $rc $(cat "$tmp/out")"
done

[ $fails -eq 0 ] && echo "release: all cases pass"
exit $fails
