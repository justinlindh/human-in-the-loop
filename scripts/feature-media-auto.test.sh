#!/usr/bin/env bash
# Cases for scripts/feature-media-auto.sh with a scratch origin and a stand-in feature-media command and gh.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
export TMPDIR="$tmp"
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
g() { git -c user.name=t -c user.email=t@t "$@"; }
mkdir -p "$tmp/seed" && cd "$tmp/seed" || exit 1
git init -q -b main .
cat >package.json <<'EOF'
{"name":"fm","version":"1.0.0","scripts":{"feature-media":"node fm.js"}}
EOF
cat >fm.js <<'EOF'
const fs = require('fs'), a = process.argv.slice(2);
fs.appendFileSync(process.env.FM_CALLS, a.join(' ') + '\n');
fs.appendFileSync(process.env.FM_ENVLOG, (process.env.FEATURE_MEDIA_WORKTREE || 'unset') + '\n');
if (a.includes('--stale')) { process.stdout.write(fs.readFileSync(process.env.FM_STALE, 'utf8')); process.exit(Number(process.env.FM_STALE_RC || 0)); }
const id = a[a.indexOf('--only') + 1];
// A render holds a real GPU slot, as capture.js does, when FM_SLOT names with-render-lock.sh.
if (process.env.FM_SLOT) require('child_process').spawnSync('bash', [process.env.FM_SLOT, '--gpu', 'bash', '-c', `echo ${id} >>"$FM_ORDER"; sleep 2`], { stdio: 'inherit' });
if ((process.env.FM_SLOW || '').split(',').includes(id)) require('child_process').spawnSync('sleep', ['20']);
if (process.env.FM_HOLD_DURING === id) fs.writeFileSync(process.env.FM_AUTO_STATE + '/hold', `${Math.floor(Date.now() / 1000) + 60}\ntesting\n`);
if (process.env.FM_FAIL === id) process.exit(3);
process.exit(Number(process.env.FM_RENDER_RC || 0));
EOF
g add -A && g commit -q -m base
git clone -q --bare . "$tmp/origin.git"
cd "$HERE" || exit 1
cat >"$tmp/gh" <<'EOF'
#!/usr/bin/env bash
echo "$*" >>"$FM_GH_CALLS"
case "$*" in
  "issue list"*) [ -f "$FM_OPEN" ] && echo 7 ;;
  "issue create"*) : >"$FM_OPEN" ;;
  "issue close"*) rm -f "$FM_OPEN" ;;
esac
exit 0
EOF
chmod +x "$tmp/gh"
# npx, which the script asks for the browser build, logged beside the feature-media calls.
mkdir -p "$tmp/bin"; printf '#!/usr/bin/env bash\necho "npx $*" >>"$FM_CALLS"\nexit "${FM_NPX_RC:-0}"\n' >"$tmp/bin/npx"; chmod +x "$tmp/bin/npx"
export PATH="$tmp/bin:$PATH" GH="$tmp/gh" FM_AUTO_ORIGIN="$tmp/origin.git" FM_AUTO_STATE="$tmp/state" FM_CALLS="$tmp/calls" FM_GH_CALLS="$tmp/ghcalls" FM_STALE="$tmp/stale" FM_OPEN="$tmp/open" FM_ENVLOG="$tmp/envlog"
export FM_AUTO_GUARD_LOCK="$tmp/guard.lock" FM_AUTO_YIELD=0
run() { rm -f "$FM_CALLS" "$FM_GH_CALLS" "$FM_ENVLOG"; bash "$HERE/feature-media-auto.sh" "$@" >"$tmp/out" 2>&1; rc=$?; }

printf '' >"$FM_STALE"
run; [ $rc -eq 0 ] && grep -q 'is not on .* yet; skipping' "$tmp/out" && [ ! -e "$FM_CALLS" ] && [ ! -e "$tmp/state/last" ] \
  || fail "a main without --stale is skipped and not recorded: $rc $(cat "$tmp/out")"
( cd "$tmp/seed" && mkdir -p scripts/feature-media && echo "// --stale" >scripts/feature-media/render.mjs && g add -A && g commit -q -m "add --stale" && g push -q "$tmp/origin.git" main )
run; [ $rc -eq 0 ] && grep -q 'nothing stale' "$tmp/out" && ! grep -qE -- '--publish|^npx' "$FM_CALLS" || fail "nothing stale renders nothing: $rc $(cat "$tmp/out")"
run; [ $rc -eq 0 ] && [ ! -e "$FM_CALLS" ] && grep -q 'already handled' "$tmp/out" || fail "an already handled main does nothing and says so"
printf 'moment-a\nmoment-b\n' >"$FM_STALE"
run --force; [ $rc -eq 0 ] && [ "$(grep -- '--publish' "$FM_CALLS")" = $'--only moment-a --publish\n--only moment-b --publish' ] && ! grep -q 'issue create' "$FM_GH_CALLS" || fail "stale ids are re-rendered one at a time: $rc $(cat "$tmp/out") $(cat "$FM_CALLS")"
[ "$(sort -u "$FM_ENVLOG")" = "$tmp/state/publish" ] || fail "the publish worktree is the run's own: $(cat "$FM_ENVLOG")"
[ "$(grep -n -m1 -x 'npx --no-install playwright install chromium' "$FM_CALLS" | cut -d: -f1)" = 2 ] && [ "$(sed -n 3p "$FM_CALLS")" = '--only moment-a --publish' ] \
  || fail "the browser build is installed before the render: $(cat "$FM_CALLS")"
FM_NPX_RC=1 run --force; [ $rc -eq 0 ] && grep -q 'playwright install chromium failed' "$tmp/out" && grep -q -- '--publish' "$FM_CALLS" || fail "a failed install is said and the render still runs: $rc $(cat "$tmp/out")"
FM_RENDER_RC=3 run --force; [ $rc -eq 1 ] && grep -q 'issue create' "$FM_GH_CALLS" && grep -q 'label create feature-media-red' "$FM_GH_CALLS" || fail "a failed render opens a feature-media-red issue: $rc $(cat "$tmp/out")"
FM_RENDER_RC=3 run --force; [ $rc -eq 1 ] && grep -q 'issue comment 7' "$FM_GH_CALLS" && ! grep -q 'issue create' "$FM_GH_CALLS" || fail "a repeat failure comments on the open issue: $(cat "$FM_GH_CALLS")"
run --force; [ $rc -eq 0 ] && grep -q 'issue close 7' "$FM_GH_CALLS" || fail "a passing run closes the issue: $(cat "$FM_GH_CALLS")"
FM_STALE_RC=2 run --force; [ $rc -eq 1 ] && grep -q 'issue create' "$FM_GH_CALLS" && ! grep -q -- '--publish' "$FM_CALLS" || fail "a failing --stale is reported and renders nothing: $rc $(cat "$tmp/out")"

# A job waiting for the only GPU slot gets it after the id being rendered, not after the run.
export HITL_LOCK_DIR="$tmp/locks" HITL_GPU_SLOTS=1 HITL_GPU_FREE_MB=0 FM_ORDER="$tmp/order"
unset HITL_RENDER_LOCK_HELD
: >"$FM_ORDER"
( until [ -s "$FM_ORDER" ]; do sleep 0.2; done; bash "$HERE/with-render-lock.sh" --gpu bash -c 'echo waiting-check >>"$FM_ORDER"' >/dev/null 2>&1 ) &
waiter=$!
FM_SLOT="$HERE/with-render-lock.sh" FM_AUTO_YIELD=3 run --force; wait "$waiter"
[ $rc -eq 0 ] && [ "$(cat "$FM_ORDER")" = $'moment-a\nwaiting-check\nmoment-b' ] || fail "a waiting check gets the slot within one id: $(cat "$FM_ORDER") $(cat "$tmp/out")"

# A hold, set from the command line, keeps a run from starting, and ends by itself or by --unhold.
run --hold '+1 hour' 'a big visual change is about to merge'; [ $rc -eq 0 ] && grep -q 'held until .*: a big visual change is about to merge' "$tmp/out" || fail "--hold says what it holds: $rc $(cat "$tmp/out")"
run --force; [ $rc -eq 0 ] && grep -q 'not starting: held until' "$tmp/out" && [ ! -e "$FM_CALLS" ] || fail "a held run renders nothing: $(cat "$tmp/out")"
run --status; [ $rc -eq 0 ] && grep -q 'about to merge' "$tmp/out" || fail "--status gives the reason: $(cat "$tmp/out")"
run --unhold; run --status; grep -q 'free to render' "$tmp/out" || fail "--unhold ends the hold: $(cat "$tmp/out")"
printf '1\nlong over\n' >"$tmp/state/hold"
run --status; grep -q 'free to render' "$tmp/out" || fail "a hold past its end holds nothing: $(cat "$tmp/out")"
run --hold yesterday x; [ $rc -eq 2 ] || fail "an end in the past is refused: $rc"
run --hold '+1 hour'; [ $rc -eq 2 ] || fail "a hold needs a reason: $rc"
run --bogus; [ $rc -eq 2 ] || fail "an unknown option is refused: $rc"

# The release suite holds the guard lock: nothing starts.
exec 6>"$FM_AUTO_GUARD_LOCK"; flock 6
run --force; [ $rc -eq 0 ] && grep -q 'not starting: the release suite is running' "$tmp/out" && [ ! -e "$FM_CALLS" ] || fail "no render starts under a release: $rc $(cat "$tmp/out")"
exec 6>&-

# Held part way: the id in hand finishes, the rest waits, and the commit is left for a later run.
rm -f "$tmp/state/last"
FM_HOLD_DURING=moment-a run; [ $rc -eq 0 ] && [ "$(grep -c -- '--publish' "$FM_CALLS")" = 1 ] && grep -q 'stopped, held until' "$tmp/out" && [ ! -e "$tmp/state/last" ] \
  || fail "a hold stops the run before its next id: $rc $(cat "$tmp/out")"
rm -f "$tmp/state/hold"
run; [ $rc -eq 0 ] && [ "$(grep -c -- '--publish' "$FM_CALLS")" = 2 ] && [ -s "$tmp/state/last" ] || fail "a later run picks it up: $rc $(cat "$tmp/out")"

rm -f "$tmp/state/last"
FM_AUTO_TIMEOUT=0 run; [ $rc -eq 0 ] && ! grep -q -- '--publish' "$FM_CALLS" && grep -q 'out of time' "$tmp/out" && [ ! -e "$tmp/state/last" ] && [ ! -e "$FM_GH_CALLS" ] \
  || fail "ids past the pass's time wait for a later run, with no red issue: $rc $(cat "$tmp/out")"

# The pass's time ends inside an id, the first or the last: it waits for a later run, and nothing is red.
for slow in moment-a moment-b; do
  rm -f "$tmp/state/last"
  FM_SLOW=$slow FM_AUTO_TIMEOUT=6 run; [ $rc -eq 0 ] && grep -q 'stopped, out of time' "$tmp/out" && [ ! -e "$tmp/state/last" ] && [ ! -e "$FM_GH_CALLS" ] \
    || fail "an id cut by the pass's end ($slow) is no failure: $rc $(cat "$tmp/out")"
done
# An id that runs past its own cap is a failure.
FM_SLOW=moment-a FM_AUTO_ID_TIMEOUT=3 run --force; [ $rc -eq 1 ] && grep -q 'moment-a exit 124' "$tmp/out" && grep -q 'issue' "$FM_GH_CALLS" \
  || fail "an id past its own cap fails: $rc $(cat "$tmp/out")"
# A pass that stops early with a failed id reports it once for the commit, not on every retry.
rm -f "$tmp/state/last" "$tmp/state/slow" "$tmp/state/"*.reported
FM_FAIL=moment-a FM_HOLD_DURING=moment-a FM_AUTO_TIMEOUT=600 run; rm -f "$tmp/state/hold"
FM_FAIL=moment-a FM_SLOW=moment-b FM_AUTO_TIMEOUT=6 run; [ $rc -eq 1 ] && [ ! -e "$FM_GH_CALLS" ] || fail "the same failure is not reported twice: $rc $(cat "$tmp/out")"

# Ids that hang to their own cap go to the back of the next pass, and leave it again once they render.
printf 'moment-a\nmoment-b\nmoment-c\n' >"$FM_STALE"
order() { sed -n 's/^--only \(.*\) --publish$/\1/p' "$FM_CALLS" | paste -sd' '; }
rm -f "$tmp/state/slow"
FM_SLOW=moment-a,moment-b FM_AUTO_ID_TIMEOUT=3 run --force
run --force; [ $rc -eq 0 ] && [ "$(order)" = 'moment-c moment-a moment-b' ] || fail "hung ids go last, in the order they hung: $(order) $(cat "$tmp/out")"
run --force; [ "$(order)" = 'moment-a moment-b moment-c' ] || fail "an id that renders again takes its place back: $(order)"

[ $fails -eq 0 ] && echo "feature-media-auto: all cases pass"
exit $fails
