#!/usr/bin/env bash
# Cases for remote-balance.mjs --wip, on a scratch repository with its own origin and a stand-in for gh.
# Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'kill $(jobs -p) 2>/dev/null; rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export HITL_REMOTE_QUEUE="$tmp/queue" HITL_REMOTE_QUEUE_POLL=50 HITL_REMOTE_POLL_MS=50 HOME="$tmp/home"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
mkdir -p "$HOME" "$tmp/bin"

git init -q --bare -b main "$tmp/origin.git"
git clone -q "$tmp/origin.git" "$tmp/repo" 2>/dev/null
r="$tmp/repo"
mkdir -p "$r/scripts/events" "$r/src"
cp "$HERE/remote-balance.mjs" "$HERE/remote-queue.mjs" "$r/scripts/"
cp "$HERE/events/pair-report.js" "$r/scripts/events/"
echo '{"type":"module"}' >"$r/package.json"
echo old >"$r/src/rule.js"
git -C "$r" add -A; git -C "$r" commit -qm 'chore: start'; git -C "$r" push -q origin HEAD:main; git -C "$r" fetch -q

# A run that ends as $tmp/conclusion says, or never while $tmp/hang exists. What the branch held when
# GitHub was asked is kept in $tmp/seen.
cat >"$tmp/bin/gh" <<SH
#!/usr/bin/env bash
case "\$1 \$2" in
  "workflow run")
    for a in "\$@"; do case "\$a" in tag=*) echo "\${a#tag=}" >"$tmp/tag" ;; esac; done
    for b in \$(git -C "$tmp/origin.git" for-each-ref --format='%(refname:short)' refs/heads/wip); do
      git -C "$tmp/origin.git" show "\$b:src/rule.js" "\$b:src/new.js" >"$tmp/seen" 2>&1 || true
    done ;;
  "run list") [ -f "$tmp/tag" ] && echo "[{\"databaseId\":7,\"displayTitle\":\"balance \$(cat "$tmp/tag")\"}]" || echo '[]' ;;
  "run view")
    case "\$*" in
      *--log-failed*) echo boom ;;
      *) if [ -f "$tmp/hang" ]; then echo '{"status":"in_progress","conclusion":null,"jobs":[],"url":"u","attempt":1}'
         else echo "{\"status\":\"completed\",\"conclusion\":\"\$(cat "$tmp/conclusion")\",\"jobs\":[],\"url\":\"u\",\"attempt\":1}"; fi ;;
    esac ;;
  "run download") while [ \$# -gt 0 ]; do [ "\$1" = --dir ] && d="\$2"; shift; done; echo 'the table' >"\$d/table.txt"; echo 0 >"\$d/exit.txt" ;;
  "run cancel") echo "\$3" >>"$tmp/cancelled" ;;
  *) case "\$*" in *balance.yml*) echo '[]' ;; *) echo '[]' ;; esac ;;
esac
SH
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH"
play() { (cd "$r" && timeout 60 node scripts/remote-balance.mjs exec "$@" -- node -v) >"$tmp/out" 2>&1; }
wips() { git -C "$tmp/origin.git" for-each-ref refs/heads/wip | wc -l; }
reset() { rm -f "$tmp/tag" "$tmp/seen" "$tmp/hang" "$tmp/cancelled"; echo success >"$tmp/conclusion"; }

echo new >"$r/src/rule.js"; echo added >"$r/src/new.js"; echo private >"$r/notes.txt"
status="$(git -C "$r" status --porcelain)"; head="$(git -C "$r" rev-parse HEAD)"

reset; play --wip || fail "a working copy plays: $(cat "$tmp/out")"
[ "$(cat "$tmp/seen" 2>/dev/null)" = $'new\nadded' ] || fail "the branch holds the changed and new files: $(cat "$tmp/seen" 2>&1)"
grep -q 'the table' "$tmp/out" || fail "the output comes back: $(cat "$tmp/out")"
grep -q 'leaves out new files.*notes.txt' "$tmp/out" || fail "it names what stays behind: $(cat "$tmp/out")"
[ "$(wips)" = 0 ] || fail "the branch is deleted after a run"
[ "$(git -C "$r" status --porcelain)" = "$status" ] && [ "$(git -C "$r" rev-parse HEAD)" = "$head" ] || fail "the checkout is left as it was"

reset; echo failure >"$tmp/conclusion"; play --wip; [ $? = 1 ] || fail "a failed run exits 1: $(cat "$tmp/out")"
[ "$(wips)" = 0 ] || fail "the branch is deleted after a failed run"

reset; touch "$tmp/hang"
(cd "$r" && exec node scripts/remote-balance.mjs exec --wip -- node -v) >"$tmp/out" 2>&1 & pid=$!
for _ in $(seq 200); do grep -q 'jobs done' "$tmp/out" && break; sleep 0.1; done
[ "$(wips)" = 1 ] || fail "the branch is there while the run plays: $(cat "$tmp/out")"
kill -TERM "$pid"; wait "$pid"; [ $? = 143 ] || fail "an interrupt exits 143: $(cat "$tmp/out")"
[ "$(cat "$tmp/cancelled" 2>/dev/null)" = 7 ] || fail "an interrupt cancels the run"
[ "$(wips)" = 0 ] || fail "the branch is deleted after an interrupt"

reset; play --wip --start; [ $? = 2 ] || fail "--wip refuses --start: $(cat "$tmp/out")"
[ "$(wips)" = 0 ] || fail "nothing is pushed for a refused run"

reset; play --ref . ; [ $? = 2 ] || fail "a changed checkout needs --wip: $(cat "$tmp/out")"
grep -q 'pass --wip' "$tmp/out" || fail "and is told so: $(cat "$tmp/out")"

git -C "$r" checkout -q -- src/rule.js; rm "$r/src/new.js"
reset; play --wip || fail "a clean checkout plays: $(cat "$tmp/out")"
grep -q 'deleted wip/' "$tmp/out" && fail "a commit GitHub has needs no branch: $(cat "$tmp/out")"

# Two runs of one commit that is on no branch: each has a branch of its own, and one ending leaves the other's.
git -C "$r" commit -qm 'chore: not pushed' --allow-empty
reset; touch "$tmp/hang"
start() { (cd "$r" && exec node scripts/remote-balance.mjs exec --wip -- node -v) >"$1" 2>&1 & }
started() { for _ in $(seq 200); do grep -q 'jobs done' "$1" && return; sleep 0.1; done; fail "a run starts: $(cat "$1")"; }
start "$tmp/one"; one=$!; started "$tmp/one"
start "$tmp/two"; two=$!; started "$tmp/two"
[ "$(wips)" = 2 ] || fail "each run has its own branch: $(wips), $(cat "$tmp/two")"
kill -TERM "$two"; wait "$two"
[ "$(wips)" = 1 ] || fail "the first run keeps its branch when the second ends: $(wips)"
kill -TERM "$one"; wait "$one"
[ "$(wips)" = 0 ] || fail "both branches are gone"

# --wip with only named refs would play the pushed commit and drop the working copy without a word.
echo changed >"$r/src/rule.js"
reset; play --ref origin/main --wip; [ $? = 2 ] || fail "--wip refuses a named ref: $(cat "$tmp/out")"
grep -q 'no side is this checkout' "$tmp/out" || fail "and says why: $(cat "$tmp/out")"
git -C "$r" checkout -q -- src/rule.js

# A new file with a name git would quote.
echo added >"$r/src/naïve rule.js"
reset; play --wip || fail "a new file with a non-ASCII name goes up: $(cat "$tmp/out")"
rm "$r/src/naïve rule.js"

# The runner's steps for `balance --set --training --play --baseline main`, with a balance.js that writes down
# what it was given. main's copy says so; the checkout's stands for the workflow's branch.
mkdir -p "$r/scripts/lib"; : >"$r/scripts/lib/timing.js"
echo '// no options' >"$r/scripts/balance.js"
stub() { printf '%s\n' "import { appendFileSync, writeFileSync } from 'node:fs';" "const a = process.argv.slice(2);" \
  "appendFileSync('$tmp/played', '$1: ' + a.join(' ') + '\\n');" \
  "for (const f of ['--json', '--part-out']) if (a.includes(f)) writeFileSync(a[a.indexOf(f) + 1], '{}');"; }
stub main >"$r/scripts/balance.js"
git -C "$r" add -A; git -C "$r" commit -qm 'chore: a balance stub'; git -C "$r" push -q origin HEAD:main; a="$(git -C "$r" rev-parse HEAD)"
git -C "$r" commit -qm 'chore: a branch' --allow-empty; git -C "$r" push -q origin HEAD:topic; b="$(git -C "$r" rev-parse HEAD)"
git -C "$r" fetch -q
SPEC="{\"kind\":\"balance\",\"shards\":1,\"a\":\"$a\",\"b\":\"$b\",\"options\":{\"seeds\":2,\"bots\":[\"x\"],\"sets\":[\"s.on=true\"],\"startMode\":\"garage\",\"startEra\":null,\"training\":\"lot\",\"plays\":[\"updates=well\",\"x=y\"]}}"
step() { rm -rf "$tmp/runner/side-a" "$tmp/runner/side-b"; git -C "$r" worktree prune; (cd "$r" && SPEC="$SPEC" RUNNER_TEMP="$tmp/runner" GITHUB_OUTPUT="$tmp/output" GITHUB_STEP_SUMMARY="$tmp/summary" timeout 60 node scripts/remote-balance.mjs ci "$@") >"$tmp/out" 2>&1; }
mkdir -p "$tmp/runner"

step plan; [ $? = 2 ] || fail "a runner without --training refuses it: $(cat "$tmp/out")"
grep -q -- '--workflow-ref' "$tmp/out" || fail "and says how to run it: $(cat "$tmp/out")"
{ stub harness; echo "// arg('training'"; } >"$r/scripts/balance.js"
step plan; [ $? = 2 ] || fail "a runner without --play refuses it: $(cat "$tmp/out")"
grep -q -- '--play: the runner' "$tmp/out" || fail "and names it: $(cat "$tmp/out")"
{ stub harness; echo "// arg('training' '--play'"; } >"$r/scripts/balance.js"
step plan || fail "a runner with both plans: $(cat "$tmp/out")"

for s in "shard 0" join; do
  : >"$tmp/played"
  step $s || fail "$s: $(cat "$tmp/out")"
  grep '^main:' "$tmp/played" | grep -qE -- '--set|--training|--play' && fail "$s: main plays as it is: $(cat "$tmp/played")"
  [ "$(grep -c '^main:' "$tmp/played")" = 1 ] || fail "$s: main plays with its own balance.js: $(cat "$tmp/played")"
  grep '^harness:' "$tmp/played" | grep -q -- '--training lot --play updates=well --play x=y --set s.on=true' || fail "$s: the branch gets them all: $(cat "$tmp/played")"
done

[ "$fails" = 0 ] && echo "remote-balance.test.sh: all cases passed"
exit "$((fails > 0))"
