#!/usr/bin/env bash
# Keeps the shared checkout (the repo's main worktree) level with origin/main, so the scripts people
# run from it are current. Run every few minutes by hitl-shared-sync.timer.
# It fast-forwards only: a checkout that is not on main, has tracked changes, has commits of its own,
# is in the middle of a bisect, rebase or merge, or has ci-pr.sh or ci-local.sh running in it is left
# alone. Untracked files don't count.
# After a lockfile change it reinstalls packages with npm ci.
# Usage: scripts/shared-sync.sh
# Env: SHARED_SYNC_DIR (the checkout to update; default the repo's main worktree), SHARED_SYNC_NPM
#      (default npm).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="${SHARED_SYNC_DIR:-$(git -C "$HERE" worktree list --porcelain | sed -n '1s/^worktree //p')}"
NPM="${SHARED_SYNC_NPM:-npm}"
[ -n "$DIR" ] && [ -e "$DIR/.git" ] || { echo "shared-sync: no checkout to update"; exit 0; }
# True when a process whose working directory is inside $1 runs ci-pr or local CI (found by PID, not name).
busy_in() {
  local dir="$1" q c a
  for q in /proc/[0-9]*; do
    c="$(readlink "$q/cwd" 2>/dev/null)" || continue
    case "$c" in "$dir"|"$dir"/*) ;; *) continue ;; esac
    a="$(tr '\0' ' ' <"$q/cmdline" 2>/dev/null)" || continue
    case "$a" in *scripts/ci-pr.sh*|*scripts/ci-local.sh*) return 0 ;; esac
  done
  return 1
}
[ "$(git -C "$DIR" branch --show-current)" = main ] || exit 0
busy_in "$(cd "$DIR" && pwd -P)" && { echo "shared-sync: the checkout is in use; not updating it"; exit 0; }
[ -z "$(git -C "$DIR" status --porcelain --untracked-files=no)" ] || exit 0
for f in BISECT_LOG rebase-merge rebase-apply MERGE_HEAD; do
  [ -e "$(git -C "$DIR" rev-parse --path-format=absolute --git-path "$f")" ] && exit 0
done
git -C "$DIR" fetch -q origin main || { echo "shared-sync: fetch failed"; exit 0; }
[ -n "$(git -C "$DIR" rev-list HEAD..origin/main)" ] || exit 0
old="$(git -C "$DIR" rev-parse HEAD)"
git -C "$DIR" merge -q --ff-only origin/main 2>/dev/null || { echo "shared-sync: main has diverged from origin/main; left alone"; exit 0; }
echo "shared-sync: now at $(git -C "$DIR" rev-parse --short HEAD)"
if ! git -C "$DIR" diff --quiet "$old" HEAD -- package-lock.json; then
  if (cd "$DIR" && timeout 900 nice -n 10 $NPM ci --no-audit --no-fund >/dev/null 2>&1); then
    echo "shared-sync: packages reinstalled from the lockfile"
  else
    echo "shared-sync: npm ci failed"
  fi
fi
