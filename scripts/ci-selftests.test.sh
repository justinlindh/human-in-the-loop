#!/usr/bin/env bash
# Cases for scripts/ci-selftests.sh over a scratch repository. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
r="$tmp/repo"; git init -q -b main "$r"
mkdir -p "$r/scripts" "$r/src/ui/styles" "$r/docs/toolkit"
commit() { git -C "$r" add -A; git -C "$r" -c commit.gpgsign=false commit -q --allow-empty -m "$1"; }
printf 'exit 0\n' >"$r/scripts/good.sh"; printf 'exit 0\n' >"$r/scripts/good.test.sh"
printf 'exit 0\n' >"$r/scripts/bad.sh"; printf 'echo "FAIL the bad case"; exit 3\n' >"$r/scripts/bad.test.sh"
echo a >"$r/src/ui/styles/01-base.css"
commit base
run() { (cd "$r" && bash "$HERE/ci-selftests.sh" --base main "$@") >"$tmp/out" 2>&1; }
branch() { git -C "$r" switch -q main; git -C "$r" switch -q -c "$1"; }

branch quiet; echo x >"$r/notes.txt"; commit notes
run; [ $? -eq 0 ] && [ ! -s "$tmp/out" ] || fail "a change no test reads runs nothing: $(cat "$tmp/out")"
branch tool; echo '# more' >>"$r/scripts/good.sh"; commit good
run; [ $? -eq 0 ] && grep -q '^pass scripts/good.test.sh' "$tmp/out" && ! grep -q bad "$tmp/out" || fail "a changed tool runs its own test: $(cat "$tmp/out")"
branch broken; echo '# more' >>"$r/scripts/bad.sh"; commit bad
run; [ $? -eq 1 ] && grep -q '^FAIL: scripts/bad.test.sh (exit 3' "$tmp/out" && grep -q 'the bad case' "$tmp/out" || fail "a failing test is named with its lines: $(cat "$tmp/out")"
run --list; [ $? -eq 0 ] && [ "$(cat "$tmp/out")" = scripts/bad.test.sh ] || fail "--list runs nothing: $(cat "$tmp/out")"
run --all; [ $? -eq 1 ] && grep -q good.test.sh "$tmp/out" && grep -q bad.test.sh "$tmp/out" || fail "--all runs every one: $(cat "$tmp/out")"

# Each branch takes number 02 and is fine alone; the base moves on after the second one branched.
branch first; echo b >"$r/src/ui/styles/02-first.css"; commit first
branch second; echo c >"$r/src/ui/styles/02-second.css"; commit second
run; [ $? -eq 0 ] || fail "a free number passes: $(cat "$tmp/out")"
git -C "$r" switch -q main; git -C "$r" merge -q --ff-only first; git -C "$r" switch -q second
run; [ $? -eq 1 ] && grep -q '02-first.css 02-second.css' "$tmp/out" || fail "a number the base has taken since fails: $(cat "$tmp/out")"
branch renamed; git -C "$r" mv src/ui/styles/02-first.css src/ui/styles/02-renamed.css; commit rename
run; [ $? -eq 0 ] || fail "renaming a stylesheet keeps its own number: $(cat "$tmp/out")"

branch browser; mkdir -p "$r/scripts/tools"
echo 'exit 1' >"$r/scripts/tools/drive.test.sh"; echo 'x' >"$r/scripts/tools/drive.mjs"; commit drive
PLAYWRIGHT_BROWSERS_PATH="$tmp/none" run; [ $? -eq 0 ] && grep -q '^skip scripts/tools/drive.test.sh (no browser' "$tmp/out" || fail "a test with no browser is skipped and said so: $(cat "$tmp/out")"
mkdir -p "$tmp/browsers/chromium-1"
PLAYWRIGHT_BROWSERS_PATH="$tmp/browsers" run; [ $? -eq 1 ] || fail "with a browser it runs: $(cat "$tmp/out")"

branch slow; mkdir -p "$r/tests/sim"; echo x >"$r/tests/sim/balance.test.js"; echo x >"$r/tests/sim/long.full.test.js"; commit slow
run --list; [ $? -eq 0 ] && ! grep -qE 'balance|full' "$tmp/out" || fail "the balance and full tests are left to the release: $(cat "$tmp/out")"

run --nonsense; [ $? -eq 2 ] || fail "a bad argument exits 2"
[ $fails -eq 0 ] && echo "ci-selftests: all cases pass" || echo "ci-selftests: $fails failing"
[ $fails -eq 0 ]
