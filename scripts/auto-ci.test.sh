#!/usr/bin/env bash
# Cases for scripts/auto-ci.sh with a stand-in gh (PR list from a fixture) and a stand-in review-carry.
# Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fails=0
fail() { echo "FAIL $*"; fails=$((fails + 1)); }

cat >"$tmp/gh" <<'SH'
#!/usr/bin/env bash
case "$1 $2" in
  "pr list") while [ $# -gt 0 ]; do [ "$1" = --jq ] && { jq -r "$2" "$FIXTURE"; exit; }; shift; done ;;
  "pr merge") echo "$3" >>"$T/merged"; [ ! -e "$T/merge-refuses" ] ;;
esac
SH
# Fails like a dropped call on its first run, then answers.
cat >"$tmp/carry" <<'SH'
#!/usr/bin/env bash
echo "$1" >>"$T/carried"
echo "carry output"
[ "$(grep -c . "$T/carried")" -ge 2 ] && exit 0
exit 2
SH
# A stand-in npm: ls passes unless $T/npm-stale exists; ci is logged.
cat >"$tmp/npm" <<'SH'
#!/usr/bin/env bash
case "$1" in ls) [ ! -e "$T/npm-stale" ] ;; ci) echo ci >>"$T/npm-ci" ;; esac
SH
chmod +x "$tmp/gh" "$tmp/npm"
# A stand-in idle-tests step, so that no case starts a real run.
cat >"$tmp/idle" <<'SH'
echo idle >>"$T/idle-ran"
{ : >&9; } 2>/dev/null && echo open >>"$T/idle-lock"
[ ! -e "$T/idle-fails" ]
SH
export AUTO_CI_IDLE="$tmp/idle"
export T="$tmp" FIXTURE="$tmp/prs.json" AUTO_CI_STATE="$tmp/state" AUTO_CI_GH="$tmp/gh" AUTO_CI_CARRY="$tmp/carry" AUTO_CI_TREE="$tmp" AUTO_CI_TMP="$tmp/tmpfs" AUTO_CI_NPM="$tmp/npm" AUTO_CI_MODS="$tmp/mods"

pr() { # number head [review-state] [draft] [author] [label] [auto-merge: on]
  local ctx='[]'; [ -n "${3:-}" ] && ctx="[{\"context\":\"review\",\"state\":\"$3\"}]"
  local lab='[]'; [ -n "${6:-}" ] && lab="[{\"name\":\"$6\"}]"
  local am=null; [ "${7:-}" = on ] && am='{"mergeMethod":"MERGE"}'
  printf '{"number":%s,"headRefOid":"%s","isDraft":%s,"isCrossRepository":false,"author":{"login":"%s"},"statusCheckRollup":%s,"labels":%s,"autoMergeRequest":%s}' \
    "$1" "$2" "${4:-false}" "${5:-justinlindh}" "$ctx" "$lab" "$am"
}
fixture() { local IFS=,; echo "[$*]" >"$FIXTURE"; }
run() { bash "$HERE/auto-ci.sh"; }
has() { grep -qx "$2" "$tmp/$1" 2>/dev/null; }
count() { [ -f "$tmp/$1" ] && wc -l <"$tmp/$1" || echo 0; }

# Auto-merge goes on for a ready PR without it, once per head; drafts, awaiting-user, outside authors
# and PRs that already have it are left alone. A listed lane app counts as trusted.
: >"$tmp/carried"; : >"$tmp/merged"
fixture "$(pr 50 a50 SUCCESS)" "$(pr 51 a51 SUCCESS true)" "$(pr 52 a52 SUCCESS false justinlindh awaiting-user)" \
  "$(pr 53 a53 SUCCESS false someone)" "$(pr 54 a54 SUCCESS false justinlindh '' on)" \
  "$(pr 55 a55 SUCCESS false app/loop-reviewer-justinlindh)" "$(pr 56 a56 SUCCESS false app/other-app)"
run
[ "$(sort "$tmp/merged" | tr '\n' ' ')" = "50 55 " ] || fail "only #50 and #55 should get auto-merge (got: $(tr '\n' ' ' <"$tmp/merged"))"
grep -q "#50 a50: auto-merge was off; turned it on" "$tmp/state/log" || fail "the log should say auto-merge was turned on"
run
[ "$(count merged)" -eq 2 ] || fail "auto-merge should be tried once per head"
[ "$(count carried)" -eq 0 ] || fail "a head with a review pass needs no carry ($(tr '\n' ' ' <"$tmp/carried"))"
touch "$tmp/merge-refuses"
fixture "$(pr 50 b50 SUCCESS)"
run; run
[ "$(grep -c '^50$' "$tmp/merged")" -eq 2 ] || fail "a new head should be tried once, even when gh refuses"
grep -q "#50 b50: auto-merge was off and turning it on failed" "$tmp/state/log" || fail "the log should say turning auto-merge on failed"
rm -f "$tmp/merge-refuses"

# The review carry: tried again after a failed call, not again once it answers, and never for a draft
# or an outside author.
fixture "$(pr 70 zzz)" "$(pr 71 yyy '' true)" "$(pr 72 xxx '' false someone)"
run; run; run
[ "$(tr '\n' ' ' <"$tmp/carried")" = "70 70 " ] || fail "review-carry should run for #70 twice and nobody else (got: $(tr '\n' ' ' <"$tmp/carried"))"
grep -q 'review-carry #70: carry output' "$tmp/state/log" || fail "the carry's output should be in the log"

# A stale install in its worktree is refreshed.
fixture
rm -f "$tmp/npm-ci"; run
[ "$(count npm-ci)" -eq 0 ] || fail "a matching install should be left alone"
: >"$tmp/npm-stale"; run
[ "$(count npm-ci)" -eq 1 ] || fail "a stale install should be reinstalled ($(count npm-ci) installs)"
rm -f "$tmp/npm-stale"

# Vitest's leftover temp directories over an hour old go; recent ones and anything else stay.
mkdir -p "$tmp/tmpfs/AbCdEfGhIjKlMnOpQrStU/ssr" "$tmp/tmpfs/ZyXwVuTsRqPoNmLkJiHgF/ssr" "$tmp/tmpfs/keep-me-not-vitest-x/ssr" "$tmp/tmpfs/AAAAAAAAAAAAAAAAAAAAA/other"
touch -d '2 hours ago' "$tmp/tmpfs/AbCdEfGhIjKlMnOpQrStU" "$tmp/tmpfs/keep-me-not-vitest-x" "$tmp/tmpfs/AAAAAAAAAAAAAAAAAAAAA"
run
[ -e "$tmp/tmpfs/AbCdEfGhIjKlMnOpQrStU" ] && fail "an old vitest temp directory should be cleared"
[ -e "$tmp/tmpfs/ZyXwVuTsRqPoNmLkJiHgF" ] || fail "a recent vitest temp directory should stay"
[ -e "$tmp/tmpfs/keep-me-not-vitest-x" ] || fail "a directory not named like vitest's should stay"
[ -e "$tmp/tmpfs/AAAAAAAAAAAAAAAAAAAAA" ] || fail "a directory holding more than ssr should stay"

# The mods worktree moves to origin/main when clean and stays put when it has local changes.
g() { git -c user.name=t -c user.email=t@t "$@"; }
g init -q --bare "$tmp/origin.git"
g clone -q "$tmp/origin.git" "$tmp/seed" 2>/dev/null
: >"$tmp/seed/a"; g -C "$tmp/seed" add a; g -C "$tmp/seed" commit -q -m one; g -C "$tmp/seed" push -q origin HEAD:main
g clone -q "$tmp/origin.git" "$tmp/mods" 2>/dev/null; g -C "$tmp/mods" checkout -q --detach origin/main
: >"$tmp/seed/b"; g -C "$tmp/seed" add b; g -C "$tmp/seed" commit -q -m two; g -C "$tmp/seed" push -q origin HEAD:main
g -C "$tmp/mods" fetch -q origin
echo dirty >"$tmp/mods/a"
run
[ "$(git -C "$tmp/mods" rev-parse HEAD)" = "$(git -C "$tmp/mods" rev-parse origin/main~1)" ] || fail "a dirty mods worktree should stay put"
git -C "$tmp/mods" checkout -q -- a
run
[ "$(git -C "$tmp/mods" rev-parse HEAD)" = "$(git -C "$tmp/mods" rev-parse origin/main)" ] || fail "a clean mods worktree should follow origin/main"
: >"$tmp/seed/c"; g -C "$tmp/seed" add c; g -C "$tmp/seed" commit -q -m three; g -C "$tmp/seed" push -q origin HEAD:main
g -C "$tmp/mods" fetch -q origin
echo scratch >"$tmp/mods/untracked"
run
[ "$(git -C "$tmp/mods" rev-parse HEAD)" = "$(git -C "$tmp/mods" rev-parse origin/main)" ] || fail "untracked files should not hold the mods worktree back"

# The idle-tests step runs on every pass, without the pass's lock, and its failure does not fail one.
rm -f "$tmp/idle-ran"
run
[ "$(count idle-ran)" -eq 1 ] || fail "a pass should run the idle-tests step once ($(count idle-ran) runs)"
[ ! -e "$tmp/idle-lock" ] || fail "the idle-tests step should not get the pass's lock"
: >"$tmp/idle-fails"
run || fail "a failing idle-tests step should not fail the pass"
grep -q 'idle-tests step failed' "$tmp/state/log" || fail "the log should say the idle-tests step failed"
rm -f "$tmp/idle-fails"

[ $fails -eq 0 ] && echo "auto-ci: all cases pass" || echo "auto-ci: $fails failing"
[ $fails -eq 0 ]
