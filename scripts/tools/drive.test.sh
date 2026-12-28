#!/usr/bin/env bash
# Cases for scripts/tools/drive.mjs: argument errors (no browser), then one real run on the mock
# floor with a passing and a failing expect. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TREE="${CI_DIR:-$HERE/../..}"
mkdir -p "${HITL_TMP:=$HOME/.cache/hitl-ci/tmp}"; tmp="$(mktemp -d -p "$HITL_TMP")"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
export HITL_TIMINGS=off
d() { (cd "$TREE" && timeout 240 node scripts/tools/drive.mjs "$@" 2>&1); }
# b is a run that opens a browser: it takes the render lock outside the time limit, so the limit does not count
# the wait in the queue. d is for the argument errors, which exit before any lock.
gl="${HITL_GL:-gpu}"; [ -z "${HITL_GL:-}" ] && [ -n "${CI:-}" ] && gl=software
b() { (cd "$TREE" && bash scripts/with-render-lock.sh "--$gl" timeout 240 node scripts/tools/drive.mjs "$@" 2>&1); }
out="$(d --sizes 800 --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] && grep -q 'unknown size "800"' <<<"$out" || fail "a bad size exits 2: $rc $out"
out="$(d --steps '{"shot":"a"}' --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] && grep -q 'must be a JSON array' <<<"$out" || fail "steps that aren't an array exit 2: $rc $out"
out="$(d --steps '[{"clik":"x"}]' --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] && grep -q 'step 0' <<<"$out" || fail "an unknown step exits 2: $rc $out"
out="$(d --steps '[{"tick":0}]' --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] && grep -q 'step 0' <<<"$out" || fail "an empty step exits 2: $rc $out"
out="$(d --steps '[{"shot":""}]' --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] || fail "an empty shot name exits 2: $rc $out"
out="$(d --mock floor --play squads:5 --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] || fail "--play with --mock exits 2: $rc $out"
out="$(d --play squads:5 --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] || fail "--play without --seed exits 2: $rc $out"
out="$(b --mock floor --sizes small,400x300t --name t --out "$tmp/o" --steps '[{"wait":200},{"eval":"1+1","as":"two"},{"count":"canvas","as":"canvases"},{"expect":"window.__HITL.state != null","msg":"has state"},{"shot":"s"}]' --json "$tmp/r.json")"; rc=$?
[ $rc -eq 0 ] && [ -s "$tmp/o/t-s-small.png" ] && [ -s "$tmp/o/t-s-400x300t.png" ] || fail "a run writes a shot per size: $rc $out"
grep -q '"two": 2' "$tmp/r.json" && grep -q '"has state": true' "$tmp/r.json" || fail "results reach the json: $(cat "$tmp/r.json" 2>&1 | head -5)"
out="$(b --mock floor --out "$tmp/o" --steps '[{"expect":"false","msg":"never"},{"click":".no-such-thing","timeout":1000},{"shot":"x"}]')"; rc=$?
[ $rc -eq 1 ] && grep -q 'expect failed: never' <<<"$out" && grep -q 'FAIL' <<<"$out" || fail "a failed expect or click exits 1 and says why: $rc $out"
out="$(b --mock floor --out "$tmp/o" --steps '[{"click":".no-such-thing","optional":true},{"press":"Escape"},{"dismiss":true}]')"; rc=$?
[ $rc -eq 0 ] || fail "an optional click that finds nothing passes: $rc $out"
out="$(d --steps '[{"menu":"nonsense"}]' --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] && grep -q 'unknown menu' <<<"$out" || fail "an unknown menu exits 2: $rc $out"
out="$(d --steps '[{"click":"a","force":"yes"}]' --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] && grep -q 'force is true or false' <<<"$out" || fail "a force that isn't a boolean exits 2: $rc $out"
# A covered button: a plain click waits it out and fails; a forced one presses there, and the cover gets it.
cover='{"eval":"const at=(id,z)=>{const e=document.createElement(\"button\"); e.id=id; e.textContent=id; e.style.cssText=\"position:fixed;left:0;top:0;width:80px;height:40px;z-index:\"+z; e.onclick=()=>{window.__hit=id}; document.body.appendChild(e)}; at(\"under\",99998); at(\"over\",99999); 0"}'
out="$(b --mock floor --out "$tmp/o" --steps "[$cover,{\"click\":\"#under\",\"timeout\":1500}]")"; rc=$?
[ $rc -eq 1 ] || fail "a plain click on a covered button fails: $rc $out"
out="$(b --mock floor --out "$tmp/o" --steps "[$cover,{\"click\":\"#under\",\"force\":true,\"timeout\":1500},{\"expect\":\"window.__hit === 'over'\",\"msg\":\"the cover got the press\"}]")"; rc=$?
[ $rc -eq 0 ] || fail "a forced click presses at a covered button's centre: $rc $out"
# {"answer": n} counts greyed-out choices, on either interface, and refuses to press one.
grey='{"waitFor":"document.querySelectorAll(\".modal.decision button.choice, .hud-card button.hud-choice\").length > 1"},{"eval":"const c=[...document.querySelectorAll(\".modal.decision button.choice, .hud-card button.hud-choice\")]; c.forEach((b)=>b.classList.remove(\"unavail\",\"hud-off\")); c[0].classList.add(\"unavail\",\"hud-off\"); window.__second=c[1]; document.addEventListener(\"click\",(e)=>{const b=e.target.closest(\"button.choice, button.hud-choice\"); if(b) window.__pressed = b===window.__second;},true); 0"}'
out="$(b --mock incident --out "$tmp/o" --steps "[$grey,{\"answer\":1},{\"expect\":\"window.__pressed === true\",\"msg\":\"second choice pressed\"}]")"; rc=$?
[ $rc -eq 0 ] || fail "answer 1 presses the second choice when the first is greyed out: $rc $out"
out="$(b --mock incident --out "$tmp/o" --steps "[$grey,{\"answer\":0}]")"; rc=$?
[ $rc -eq 1 ] && grep -q 'greyed out' <<<"$out" || fail "answering a greyed-out choice fails: $rc $out"
# A menu step opens a key's own panel and a tab under another key, and switches tabs with a panel up.
tab='{"expect":"!!document.querySelector(\".panel-sections [data-section=NAME][aria-pressed=true]\")","msg":"NAME is up"}'
out="$(b --mock hq --out "$tmp/o" --steps "[{\"menu\":\"marketing\"},${tab//NAME/marketing},{\"menu\":\"ops\"},${tab//NAME/ops},{\"menu\":\"build\"},${tab//NAME/build},{\"press\":\"Escape\"},{\"menu\":\"automation\"},${tab//NAME/automation},{\"press\":\"Escape\"},{\"menu\":\"staff\"},{\"expect\":\"!!document.querySelector('.panel')\",\"msg\":\"team is up\"}]")"; rc=$?
[ $rc -eq 0 ] || fail "menu steps open tabbed and plain panels: $rc $out"
out="$(d --saves 9 --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] && grep -q -- '--saves wants' <<<"$out" || fail "--saves out of range exits 2: $rc $out"
out="$(d --storage-file "$tmp/none.json" --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] && grep -q -- '--storage-file' <<<"$out" || fail "a missing --storage-file exits 2: $rc $out"
# --saves and --storage-file are in localStorage before any page script runs, and a reload keeps what the page did.
echo '{"probe":"seeded"}' >"$tmp/store.json"
out="$(b --mock floor --saves 2 --storage-file "$tmp/store.json" --out "$tmp/o" --json "$tmp/st.json" --steps '[{"eval":"Object.keys(JSON.parse(localStorage.getItem(\"hitl.saves.v2\")).slots).length","as":"slots"},{"eval":"localStorage.getItem(\"probe\")","as":"probe"},{"eval":"localStorage.setItem(\"probe\",\"changed\"); location.reload(); 0"},{"waitFor":"window.__HITL_READY === true"},{"eval":"localStorage.getItem(\"probe\")","as":"after"}]')"; rc=$?
[ $rc -eq 0 ] && grep -q '"slots": 2' "$tmp/st.json" && grep -q '"probe": "seeded"' "$tmp/st.json" && grep -q '"after": "changed"' "$tmp/st.json" || fail "storage is seeded once, before the page: $rc $out $(cat "$tmp/st.json" 2>&1 | head -8)"
out="$(d --cpu 0.5 --out "$tmp/o")"; rc=$?; [ $rc -eq 2 ] && grep -q -- '--cpu wants' <<<"$out" || fail "a --cpu under 1 exits 2: $rc $out"
# --cpu slows the steps and not the setup: the same loop, timed in each.
loop='const t=performance.now(); let x=0; for(let i=0;i<5e7;i++) x+=i%7; performance.now()-t'
out="$(b --mock floor --cpu 6 --out "$tmp/o" --setup "window.__plain=(()=>{ ${loop/; performance.now()-t/; return performance.now()-t;} })();" --steps "[{\"eval\":\"(()=>{ ${loop/; performance.now()-t/; return performance.now()-t;} })()\",\"as\":\"slowed\"},{\"expect\":\"(()=>{ ${loop/; performance.now()-t/; return performance.now()-t > 2*window.__plain;} })()\",\"msg\":\"steps run slowed\"}]")"; rc=$?
[ $rc -eq 0 ] || fail "--cpu slows the steps: $rc $out"
# --play is runBot's game: the same seed, bot and week give the same company as the balance tools' loop.
want="$(cd "$TREE" && node --input-type=module -e "
import { runBot } from './src/sim/bots.js'; import { dispatch } from './src/sim/index.js';
const s = runBot('allHumans', 7, 90).state;
if (s.pendingDecision) dispatch(s, { type: 'resolveDecision', choice: 0 });
console.log(JSON.stringify({ week: s.week, cash: s.cash, staff: s.staff.length }));")"
b --seed 7 --play allHumans:90 --setup 'return { week: s.week, cash: s.cash, staff: s.staff.length };' --out "$tmp/o" --json "$tmp/p.json" >/dev/null
got="$(node -e "const r = JSON.parse(require('fs').readFileSync('$tmp/p.json','utf8')).desktop.setup; console.log(JSON.stringify(r))")"
[ "$got" = "$want" ] || fail "--play matches runBot: drive $got, runBot $want"
[ $fails -eq 0 ] && echo "drive: all cases pass"
exit $fails
