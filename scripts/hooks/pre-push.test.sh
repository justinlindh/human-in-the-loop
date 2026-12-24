#!/usr/bin/env bash
# Cases for scripts/hooks/pre-push in a scratch repo whose test:fast is a stand-in that counts its
# runs, with gh stubbed. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
unset CI
# The push record stays in the scratch directory, whoever runs this.
export HITL_BRANCH_LANES="$tmp/branch-lanes" HITL_AGENT_NAME=tools2
r="$tmp/repo"; mkdir -p "$r" "$tmp/bin"
printf '{ "scripts": { "test:fast": "bash fake.sh" } }\n' >"$r/package.json"
printf 'echo run >>"%s/runs"; echo "${GIT_DIR:-no GIT_DIR}" >"%s/gitdir"; echo "      Tests  3 passed (3)"; exit "${WANT:-0}"\n' "$tmp" "$tmp" >"$r/fake.sh"
git -C "$r" init -q -b main && git -C "$r" -c user.name=t -c user.email=t@t commit -qm base --allow-empty
# gh pr list answers with $tmp/prs (empty: no PR for the branch).
printf '#!/usr/bin/env bash\ncat "%s/prs" 2>/dev/null\n' "$tmp" >"$tmp/bin/gh"; chmod +x "$tmp/bin/gh"
SHA=1111111111111111111111111111111111111111 ZERO=0000000000000000000000000000000000000000
push() { # <stdin line>...: sets rc and out
  out="$(cd "$r" && printf '%s\n' "$@" | PATH="$tmp/bin:$PATH" bash "$HERE/pre-push" origin url 2>&1)"; rc=$?
}
runs() { wc -l <"$tmp/runs" 2>/dev/null || echo 0; }

push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
[ $rc -eq 0 ] && [ "$(runs)" -eq 1 ] && grep -q 'Tests  3 passed' <<<"$out" || fail "a passing push runs the tests: rc $rc runs $(runs): $out"
WANT=1 push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
[ $rc -eq 1 ] && grep -q 'refusing the push: npm run test:fast failed' <<<"$out" || fail "a failing test refuses the push: rc $rc: $out"
# With a test:push script the hook runs it instead of test:fast.
printf '{ "scripts": { "test:fast": "bash fake.sh", "test:push": "echo pushed >>%s/pushruns; exit ${WANT:-0}" } }\n' "$tmp" >"$r/package.json"
n=$(runs); push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
[ $rc -eq 0 ] && [ "$(runs)" -eq "$n" ] && [ "$(wc -l <"$tmp/pushruns")" -eq 1 ] || fail "test:push runs instead of test:fast: rc $rc: $out"
WANT=1 push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
[ $rc -eq 1 ] && grep -q 'refusing the push: npm run test:push failed' <<<"$out" || fail "a failing test:push refuses the push: rc $rc: $out"
printf '{ "scripts": { "test:fast": "bash fake.sh" } }\n' >"$r/package.json"
n=$(runs)
# The media branches belong to the media repository: pushing either to the game's is refused, in one line.
pushto() { local url="$1"; shift; out="$(cd "$r" && printf '%s\n' "$@" | PATH="$tmp/bin:$PATH" bash "$HERE/pre-push" origin "$url" 2>&1)"; rc=$?; }
for url in git@github.com:justinlindh/human-in-the-loop.git https://github.com/justinlindh/human-in-the-loop; do
  for b in pr-media feature-media; do
    pushto "$url" "refs/heads/$b $SHA refs/heads/$b $ZERO"
    [ $rc -eq 1 ] && [ "$(wc -l <<<"$out")" -eq 1 ] && grep -q "refusing to push $b" <<<"$out" || fail "$b on $url is refused: rc $rc: $out"
  done
  pushto "$url" "(delete) $ZERO refs/heads/pr-media $SHA"
  [ $rc -eq 0 ] || fail "deleting pr-media on $url is allowed: rc $rc: $out"
done
pushto git@github.com:justinlindh/human-in-the-loop-media.git "refs/heads/pr-media $SHA refs/heads/pr-media $ZERO"
! grep -q 'refusing to push pr-media' <<<"$out" || fail "the media repository takes pr-media: $out"
n=$(runs)
push "(delete) $ZERO refs/heads/tools/x $SHA"
[ $rc -eq 0 ] && [ "$(runs)" -eq "$n" ] || fail "a branch deletion skips the tests: rc $rc: $out"
CI=true WANT=1 push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
[ $rc -eq 0 ] && [ "$(runs)" -eq "$n" ] || fail "CI skips the tests: rc $rc: $out"
echo "5 MERGED" >"$tmp/prs"; push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
[ $rc -eq 1 ] && grep -q 'PR #5 is MERGED' <<<"$out" && [ "$(runs)" -eq "$n" ] || fail "a merged PR's branch is refused before the tests: rc $rc: $out"
rm -f "$tmp/prs"
GIT_DIR="$r/.git" push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
[ $rc -eq 0 ] && [ "$(cat "$tmp/gitdir")" = "no GIT_DIR" ] || fail "the tests run without git's hook variables (GIT_DIR): rc $rc, saw $(cat "$tmp/gitdir" 2>/dev/null)"

# Commit messages: a wip: commit beyond origin/main refuses the push before the tests run; a
# conventional one passes.
mkdir -p "$r/scripts/hooks"; cp "$HERE/../check-commits.sh" "$r/scripts/"; cp "$HERE/commit-msg" "$r/scripts/hooks/"
g() { git -C "$r" -c user.name=t -c user.email=t@t "$@"; }
g update-ref refs/remotes/origin/main HEAD
g checkout -q -b topic
g commit -q --allow-empty -m "wip: half done"; WIP="$(g rev-parse HEAD)"
n=$(runs); push "refs/heads/topic $WIP refs/heads/integ/topic $ZERO"
[ $rc -eq 1 ] && grep -q 'does not follow Conventional Commits' <<<"$out" && [ "$(runs)" -eq "$n" ] || fail "a wip: commit refuses the push before the tests: rc $rc runs $(runs): $out"
g commit -q --allow-empty --amend -m "ci(integ): a real message"; OK="$(g rev-parse HEAD)"
push "refs/heads/topic $OK refs/heads/integ/topic $ZERO"
[ $rc -eq 0 ] && [ "$(runs)" -gt "$n" ] || fail "a conventional commit passes: rc $rc: $out"

# The push record: one line per branch, the last pusher's, only for the pusher's own prefix.
rm -f "$HITL_BRANCH_LANES"
mkdir -p "$r/scripts/tools"; rm -f "$r/scripts/tools/branch-lane.sh"
push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
[ ! -e "$HITL_BRANCH_LANES" ] && ! grep -q 'branch-lane' <<<"$out" || fail "a checkout without the script records nothing and says nothing: $out"
cp "$HERE/../tools/branch-lane.sh" "$r/scripts/tools/"
push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
HITL_AGENT_NAME=tools push "refs/heads/x $SHA refs/heads/tools/x $ZERO" "refs/heads/y $SHA refs/heads/tools/y $ZERO"
HITL_AGENT_NAME=integrator push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
HITL_AGENT_NAME=lab-outdoors push "refs/heads/a $SHA refs/heads/art/a $ZERO"
HITL_AGENT_NAME=ui2 push "(delete) $ZERO refs/heads/ui/gone $SHA"
[ "$(sort "$HITL_BRANCH_LANES")" = "$(printf 'art/a lab-outdoors\ntools/x tools\ntools/y tools')" ] || fail "the push record: $(cat "$HITL_BRANCH_LANES")"
HITL_BRANCH_LANES=/dev/null/no push "refs/heads/x $SHA refs/heads/tools/x $ZERO"
[ $rc -eq 0 ] && ! grep -qi 'branch-lane\|/dev/null/no' <<<"$out" || fail "a record that can't be written doesn't stop or clutter a push: rc $rc: $out"

[ $fails -eq 0 ] && echo "pre-push: all cases pass"
exit $fails
