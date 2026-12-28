#!/usr/bin/env bash
# Keeps the RAM-backed /tmp from filling: removes agent session scratch directories
# (<tmp>/claude-<uid>/<project>/<session>) that nothing has touched for TMP_CLEAN_HOURS (default 24),
# leftover mktemp directories (<tmp>/tmp.*) older than that, then prunes git's records of worktrees
# whose directories are gone. Run hourly by hitl-tmp-clean.timer. The hours are hours the team worked
# (scripts/tools/work-clock.mjs), so a stopped team loses nothing, except in a /tmp that is more than
# half full, where they are the clock's hours.
# Usage: scripts/tmp-clean.sh [--dry-run]
# Env: TMP_CLEAN_DIR (default /tmp), TMP_CLEAN_HOURS, TMP_CLEAN_REPO (the repo whose worktrees get pruned;
#      default this script's).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
dry=0; [ "${1:-}" = --dry-run ] && dry=1
TMP="${TMP_CLEAN_DIR:-/tmp}"
REPO="${TMP_CLEAN_REPO:-$(cd "$HERE/.." && pwd)}"
# Untouched: nothing in it, at any depth, changed since the cut-off. No cut-off, nothing is stale.
HOURS="${TMP_CLEAN_HOURS:-24}"
CUT="$(node "$HERE/tools/work-clock.mjs" cutoff "$HOURS" --repo "$REPO")" || CUT=0
[[ "$CUT" =~ ^[1-9][0-9]*$ ]] || { CUT=0; echo "tmp-clean: nothing is old enough (or the work history cannot be read)"; }
# /tmp is shared memory that other projects fill too, so once it is more than half full, by space or
# by file count, its own cut-off is the clock's and no longer waits for the team.
TMP_CUT="$CUT"
full="$(df --output=pcent,ipcent "$TMP" 2>/dev/null | tail -n 1 | tr -d '%' | awk '$1 + 0 > 50 || $2 + 0 > 50 { print "yes" }')"
if [ "$full" = yes ] && [[ "$HOURS" =~ ^[0-9]+$ ]] && [ "$HOURS" -gt 0 ]; then
  TMP_CUT=$(( $(date +%s) - HOURS * 3600 ))
  echo "tmp-clean: $TMP is more than half full, so there the hours are the clock's"
fi
stale() { # <entry> <cut-off>
  [ "$2" -gt 0 ] && [ -z "$(find "$1" -newermt "@$2" -print -quit 2>/dev/null)" ]
}
gone=0
# Whether a checkout under an entry holds work that would be lost, printing which and why: loose
# edits, a stash, commits no remote has, or one git cannot judge. A clone (its .git is a directory)
# keeps its own branches and stash; a linked worktree's stay in the repository it belongs to.
holds_work() { # <entry>
  [ -d "$1" ] && [ ! -L "$1" ] || return 1
  local mark dir status ahead
  local -a refs
  while IFS= read -r -d '' mark; do
    dir="${mark%/.git}"
    refs=(HEAD); [ -d "$mark" ] && refs+=(--branches)
    # No optional locks: a refreshed index would make the checkout look touched.
    status="$(GIT_OPTIONAL_LOCKS=0 git -C "$dir" status --porcelain 2>/dev/null)" || { echo "$dir: git cannot read it"; return 0; }
    [ -z "$status" ] || { echo "$dir: loose edits"; return 0; }
    [ ! -d "$mark" ] || [ -z "$(git -C "$dir" stash list 2>/dev/null)" ] || { echo "$dir: stashed work"; return 0; }
    ahead="$(git -C "$dir" rev-list --count "${refs[@]}" --not --remotes 2>/dev/null)" || { echo "$dir: git cannot read its history"; return 0; }
    [ "$ahead" = 0 ] || { echo "$dir: $ahead commit(s) on no remote"; return 0; }
  done < <(find "$1" -maxdepth 7 -name node_modules -prune -o -name .git -print0 2>/dev/null)
  return 1
}
# Whether an entry holds a folder this user cannot write, read or does not own. Nothing here makes one,
# so its contents are not known to be this repo's, and rm would take only part of them.
foreign() { # <entry>
  local found
  [ -d "$1" ] && [ ! -L "$1" ] || return 1
  found="$(find "$1" -type d \( ! -perm -u+w -o ! -user "$(id -u)" \) -print -quit 2>/dev/null)" || return 0
  [ -n "$found" ]
}
drop() { # <dir>
  if [ $dry = 1 ]; then echo "would remove $1"
  elif rm -rf -- "$1"; then echo "removed $1"
  else echo "could not remove $1"; return 0; fi
  gone=$((gone + 1))
}
for d in "$TMP"/claude-*/*/*/ ; do
  [ -d "$d" ] || continue
  d="${d%/}"; [ -O "$d" ] || continue
  stale "$d" "$TMP_CUT" && drop "$d"
done
for d in "$TMP"/tmp.*/ ; do
  [ -d "$d" ] || continue
  d="${d%/}"; [ -O "$d" ] || continue
  stale "$d" "$TMP_CUT" && drop "$d"
done
# The team's disk temp directory (TMPDIR for CI, the guard and the test scripts): entries nothing has
# touched within the window go, files and directories alike.
DISK="${TMP_CLEAN_DISK:-${HITL_TMPDIR:-$HOME/.cache/hitl-ci/tmp}}"
if [ -d "$DISK" ]; then
  for d in "$DISK"/* "$DISK"/.[!.]*; do
    [ -e "$d" ] || continue
    [ -O "$d" ] || continue
    stale "$d" "$CUT" || continue
    if foreign "$d"; then echo "kept $d: not from this repo (it holds read-only folders)"; continue; fi
    if work="$(holds_work "$d")"; then echo "kept $work"; continue; fi
    drop "$d"
  done
fi
[ $dry = 1 ] || git -C "$REPO" worktree prune 2>/dev/null || true
echo "tmp-clean: $gone director$([ $gone = 1 ] && echo y || echo ies) $([ $dry = 1 ] && echo would go || echo removed)"
