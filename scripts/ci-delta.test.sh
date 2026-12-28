#!/usr/bin/env bash
# Cases for scripts/ci-delta.sh. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
g() { git -c user.name=t -c user.email=t@t "$@"; }
export HITL_TESTED_TREES="$tmp/trees"
git init -q -b main "$tmp/r" && cd "$tmp/r" || exit 1
mkdir -p src scripts && echo a >src/a.js && echo b >scripts/b.sh && g add -A && g commit -q -m one
out="$tmp/delta"

bash "$HERE/ci-delta.sh" 7 "$tmp/r" "$out" >/dev/null && fail "a PR with no passed tree gets no delta"
[ ! -e "$out" ] || fail "no delta file is written without a passed tree"

bash "$HERE/tested-trees.sh" record "$tmp/r" 7 "$(git rev-parse HEAD)" main
bash "$HERE/ci-delta.sh" 7 "$tmp/r" "$out" >/dev/null || fail "the same tree is a delta of nothing"
[ -e "$out" ] && [ ! -s "$out" ] || fail "an unchanged tree has an empty delta"

echo a2 >src/a.js && echo c >docs.md && g add -A && g commit -q -m two
bash "$HERE/ci-delta.sh" 7 "$tmp/r" "$out" >/dev/null || fail "a changed tree has a delta"
[ "$(sort "$out" | tr '\n' ' ')" = "docs.md src/a.js " ] || fail "the delta lists the files that differ: $(cat "$out")"

CI_NO_DELTA=1 bash "$HERE/ci-delta.sh" 7 "$tmp/r" "$tmp/none" >/dev/null && fail "CI_NO_DELTA=1 gives no delta"
[ ! -e "$tmp/none" ] || fail "CI_NO_DELTA=1 writes nothing"

bash "$HERE/ci-delta.sh" 8 "$tmp/r" "$tmp/none" >/dev/null && fail "another PR's pass is not this PR's"
printf 'pr=9 head=x base=main at=now\n' >"$tmp/trees/0000000000000000000000000000000000000000"
bash "$HERE/ci-delta.sh" 9 "$tmp/r" "$tmp/none" >/dev/null && fail "a recorded tree the repository lacks gives no delta"
# ci-local.sh's gate: a check runs only when its inputs are among the PR's files and, with a delta, the delta.
eval "$(sed -n '/^reaches() {/,/^}/p' "$HERE/ci-local.sh")"
have_delta=0; delta=""
reaches '^src/' $'src/x.js\ndocs/y.md' || fail "without a delta the PR's files decide"
reaches '^src/' 'docs/y.md' && fail "without a delta a PR with no matching file does not run the check"
have_delta=1; delta=$'docs/z.md'
reaches '^src/' 'src/x.js' && fail "a delta with no matching file skips the check"
delta=$'src/q.js\ndocs/z.md'
reaches '^src/' 'src/x.js' || fail "a delta with a matching file runs the check"
delta=""
reaches '^src/' 'src/x.js' && fail "an empty delta skips the check"
bash "$HERE/ci-delta.sh" 2>/dev/null; [ $? -eq 2 ] || fail "missing arguments exit 2"

# A full run judges a step's own gate on everything since the last green commit: here the first of two
# merges changes the interface and the sim, and only the second is what --base names.
git init -q -b main "$tmp/two" && cd "$tmp/two" || exit 1
mkdir -p scripts blender/checks tests/sim/trailer-beats
touch scripts/phone-check.js
echo 'console.log("{}")' >tests/sim/trailer-beats/replay.mjs
g add -A && g commit -q -m green
green="$(git rev-parse HEAD)"
merge() { # <branch> <file>
  g switch -qc "$1" && mkdir -p "$(dirname "$2")" && echo x >"$2" && g add -A && g commit -q -m "$1" && g switch -q main && g merge -q --no-ff -m "$1" "$1"
}
merge ui src/ui/a.js; merge page index.html; merge sim src/sim/a.js; merge docs docs/a.md
mkdir -p "$tmp/self"; echo 'echo ran phone check' >"$tmp/self/with-render-lock.sh"
for f in touched phone_check beats_check; do eval "$(sed -n "/^$f() {/,/^}/p" "$HERE/ci-local.sh")"; done
render_step() { echo "ran $1"; }; note() { :; }
SELF="$tmp/self"; LOGS="$tmp/self"; BASE="HEAD^1"
gates() { phone_check; beats_check && echo "beats rc 0"; }
CI_FULL=1; full_delta=1; have_delta=1; delta="$(git diff --name-only "$green" HEAD)"
out="$(gates)"
grep -q 'ran phone check' <<<"$out" && ! grep -q skipped <<<"$out" || fail "a full run judges all since the last green commit: $out"
full_delta=0; have_delta=0; delta=""
out="$(gates)"; grep -q 'ran phone check' <<<"$out" && ! grep -q skipped <<<"$out" || fail "a full run without a base skips nothing: $out"
full_delta=1; have_delta=1; delta="docs/a.md"
out="$(gates)"; [ "$(grep -c skipped <<<"$out")" -eq 2 ] || fail "a full run whose delta touches neither skips both: $out"
CI_FULL=''; full_delta=0; have_delta=0; delta=""
out="$(gates)"; [ "$(grep -c skipped <<<"$out")" -eq 2 ] || fail "a PR run judges its own change since the merge base: $out"


# A dependency update that reaches the game changes no source file and still runs the picture checks.
mkdir -p blender/checks && touch blender/checks/stage.mjs && echo blender/checks/stage.mjs >>.git/info/exclude
eval "$(sed -n '/^stage_check() {/,/^}/p' "$HERE/ci-local.sh")"
pictures() { phone_check; stage_check; }
out="$(bot=tools pictures)"; [ "$(grep -c skipped <<<"$out")" -eq 2 ] || fail "a release-tool update skips the picture checks: $out"
out="$(bot=game pictures)"; grep -q 'ran phone check' <<<"$out" && grep -q 'ran stage' <<<"$out" && ! grep -q skipped <<<"$out" \
  || fail "a game dependency update runs the picture checks: $out"

[ $fails -eq 0 ] && echo "ci-delta: all cases pass"
exit $fails
