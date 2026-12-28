#!/usr/bin/env bash
# Cases for scripts/tmp-clean.sh in a scratch tmp directory. Exit 0 when all pass.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0; fail() { echo "FAIL $*"; fails=$((fails + 1)); }
# The work clock reads a seeded record, never the real history: hours worked up to <hours ago>.
export HITL_WORK_TRANSCRIPTS="$tmp/sessions" HITL_WORK_HOURS="$tmp/work-hours"
mkdir -p "$HITL_WORK_TRANSCRIPTS"
worked() { # <hours ago the work ended>
  local end=$(( $(date +%s) / 3600 - $1 ))
  printf '{"scanned":%s000,"hours":[%s]}' "$(date +%s)" "$(seq -s, $((end - 100)) "$end")" >"$HITL_WORK_HOURS"
}
worked 0
# A stand-in df, so how full this machine is changes no case.
mkdir -p "$tmp/bin"
printf '#!/bin/sh\necho "Use%% IUse%%"\necho "${DF_OUT:- 10%%    5%%}"\n' >"$tmp/bin/df"
chmod +x "$tmp/bin/df"; export PATH="$tmp/bin:$PATH"
t="$tmp/t"; mkdir -p "$t/claude-1000/-proj/old/sub" "$t/claude-1000/-proj/new" "$t/claude-1000/-proj/touched/x" "$t/tmp.AAA" "$t/tmp.BBB" "$t/other"
touch "$t/claude-1000/-proj/old/sub/f" "$t/claude-1000/-proj/new/f" "$t/claude-1000/-proj/touched/x/f" "$t/tmp.AAA/f" "$t/tmp.BBB/f" "$t/other/f"
old='3 days ago'
touch -d "$old" "$t/claude-1000/-proj/old/sub/f" "$t/claude-1000/-proj/old/sub" "$t/claude-1000/-proj/old" "$t/tmp.AAA/f" "$t/tmp.AAA" "$t/other" "$t/other/f"
touch -d "$old" "$t/claude-1000/-proj/touched/x" "$t/claude-1000/-proj/touched"   # a fresh file inside keeps it
touch -d "$old" "$t/tmp.BBB"
disk="$tmp/disk"; mkdir -p "$disk/oldrun" "$disk/newrun"; touch "$disk/oldrun/f" "$disk/newrun/f" "$disk/oldfile" "$disk/newfile"
touch -d "$old" "$disk/oldrun/f" "$disk/oldrun" "$disk/oldfile"
# Checkouts in the disk temp directory: one on a remote, and one of each kind that holds work.
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
git init -q --bare -b main "$tmp/origin.git"
git clone -q "$tmp/origin.git" "$tmp/main" 2>/dev/null
git -C "$tmp/main" -c commit.gpgsign=false commit -q --allow-empty -m base
git -C "$tmp/main" push -q origin HEAD:main
for c in clean loose stashed branch nested/deep; do git clone -q "$tmp/origin.git" "$disk/$c"; done
echo x >"$disk/loose/new"
echo x >"$disk/stashed/f"; git -C "$disk/stashed" stash push -q -u
git -C "$disk/branch" switch -q -c side; git -C "$disk/branch" -c commit.gpgsign=false commit -q --allow-empty -m work; git -C "$disk/branch" switch -q main
git -C "$disk/nested/deep" -c commit.gpgsign=false commit -q --allow-empty -m work
git -C "$tmp/main" worktree add -q --detach "$disk/broken"; rm -rf "$tmp/main/.git/worktrees/broken"
find "$disk/clean" "$disk/loose" "$disk/stashed" "$disk/branch" "$disk/nested" "$disk/broken" -exec touch -h -d "$old" {} +
run() { TMP_CLEAN_DIR="$t" TMP_CLEAN_DISK="$disk" TMP_CLEAN_REPO="$tmp" bash "$HERE/tmp-clean.sh" "$@" 2>&1; }
run --dry-run >/dev/null
[ -d "$t/claude-1000/-proj/old" ] || fail "a dry run removes nothing"
run >/dev/null
[ ! -e "$t/claude-1000/-proj/old" ] || fail "an untouched session directory goes"
[ -d "$t/claude-1000/-proj/new" ] || fail "a recent session directory stays"
[ -d "$t/claude-1000/-proj/touched" ] || fail "a session directory with a recent file inside stays"
[ ! -e "$t/tmp.AAA" ] || fail "an old mktemp directory goes"
[ -d "$t/tmp.BBB" ] || fail "a mktemp directory with a recent file stays"
[ -d "$t/other" ] || fail "other directories are never touched"
[ ! -e "$disk/oldrun" ] && [ ! -e "$disk/oldfile" ] || fail "untouched entries in the disk temp directory go"
[ -d "$disk/newrun" ] && [ -e "$disk/newfile" ] || fail "recent entries in the disk temp directory stay"
[ ! -e "$disk/clean" ] || fail "an old clean checkout with everything on a remote goes"
for c in loose stashed branch nested broken; do [ -e "$disk/$c" ] || fail "an old checkout that holds work stays: $c"; done
# Another project's fixtures: a read-only folder keeps the whole entry, the writable parts too.
mkdir -p "$disk/theirs/open" "$disk/theirs/locked"; echo x >"$disk/theirs/open/f"; echo x >"$disk/theirs/locked/f"
find "$disk/theirs" -exec touch -d "$old" {} +; chmod 500 "$disk/theirs/locked"
out="$(run)"
[ -e "$disk/theirs/open/f" ] && [ -e "$disk/theirs/locked/f" ] && [ "$(stat -c %a "$disk/theirs/locked")" = 500 ] \
  || fail "an entry holding a read-only folder is left whole: $out"
grep -q "kept $disk/theirs: not from this repo" <<<"$out" && ! grep -q "removed $disk/theirs" <<<"$out" || fail "and reported as kept: $out"
chmod 700 "$disk/theirs/locked"
# A folder that will not go is not counted as removed (the /tmp loops have no such rule).
mkdir -p "$t/tmp.CCC/locked"; echo x >"$t/tmp.CCC/locked/f"; find "$t/tmp.CCC" -exec touch -d "$old" {} +; chmod 500 "$t/tmp.CCC/locked"
out="$(run)"
grep -q "could not remove $t/tmp.CCC" <<<"$out" && ! grep -q "removed $t/tmp.CCC" <<<"$out" || fail "a failed rm is not reported as removed: $out"
chmod 700 "$t/tmp.CCC/locked"
# A team stopped for three days loses nothing, and neither does one whose history cannot be read.
pause="$t/claude-1000/-proj/paused"
mkdir -p "$pause"; echo x >"$pause/f"; find "$pause" -exec touch -d "$old" {} +
worked 72; out="$(run)"
[ -e "$pause/f" ] && grep -q 'nothing is old enough' <<<"$out" || fail "a scratch directory survives a three-day pause: $out"
worked 0; out="$(HITL_WORK_TRANSCRIPTS="$tmp/none" run)"
[ -e "$pause/f" ] || fail "nothing goes when the sessions cannot be read: $out"
out="$(TMP_CLEAN_HOURS=x run)"
[ -e "$pause/f" ] || fail "nothing goes when the age is not a number: $out"
out="$(run)"
[ ! -e "$pause" ] || fail "it goes once the team has been back a day: $out"
# A stopped team: a nearly empty /tmp keeps everything, and one more than half full is cleared by the
# clock. The disk folder keeps the team's hours in both.
seed() {
  mkdir -p "$pause" "$t/tmp.DDD" "$t/claude-1000/-proj/fresh" "$disk/paused"
  echo x >"$pause/f"; echo x >"$t/tmp.DDD/f"; echo x >"$t/claude-1000/-proj/fresh/f"; echo x >"$disk/paused/f"
  find "$pause" "$t/tmp.DDD" "$disk/paused" -exec touch -d "$old" {} +
}
worked 72
seed; out="$(DF_OUT=' 50%   50%' run)"
[ -e "$pause/f" ] && [ -e "$t/tmp.DDD/f" ] && [ -e "$disk/paused/f" ] || fail "a stopped team with a half-empty /tmp loses nothing: $out"
for df in ' 51%    4%' ' 17%   51%' ' 90%     -'; do
  seed; out="$(DF_OUT="$df" run)"
  [ ! -e "$pause" ] && [ ! -e "$t/tmp.DDD" ] || fail "a stopped team with a full /tmp ($df) is cleared by the clock: $out"
  [ -e "$t/claude-1000/-proj/fresh/f" ] || fail "a fresh directory stays in a full /tmp ($df): $out"
  [ -e "$disk/paused/f" ] || fail "a full /tmp ($df) does not touch the disk folder: $out"
done
seed; out="$(DF_OUT=' 90%    5%' TMP_CLEAN_HOURS=x run)"
[ -e "$pause/f" ] || fail "nothing goes from a full /tmp when the age is not a number: $out"
worked 0
[ $fails -eq 0 ] && echo "tmp-clean: all cases pass" || echo "tmp-clean: $fails failing"
[ $fails -eq 0 ]
