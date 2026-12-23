#!/usr/bin/env bash
# PR upkeep, run by hitl-auto-ci.timer. It runs no tests: a PR merges on GitHub's smoke check and the
# review. Each pass:
#   - turns on auto-merge for an open, non-draft PR by a trusted author that has it off and no
#     awaiting-user label, once per head;
#   - once per head, carries a review pass onto a head that only merges main (scripts/review-carry.sh),
#     for the same PRs, drafts and outside authors excluded;
#   - moves the mods worktree to origin/main when it has no local changes;
#   - reinstalls its own worktree's packages when `npm ls` finds them out of step with the lockfile
#     (the other services run from that worktree);
#   - clears vitest's leftover temp directories;
#   - starts scripts/tools/idle-tests-step.sh, which plays main's slow tests on GitHub when it is idle.
# Usage: scripts/auto-ci.sh [--once]  (the timer runs it with no arguments; --once is the same)
# Env: AUTO_CI_STATE (default ~/.cache/hitl-ci/auto), AUTO_CI_TREE (the checkout of main it works
#      from; default this script's), AUTO_CI_GH, AUTO_CI_CARRY and AUTO_CI_IDLE (stand-ins for tests).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/lib/tmpdir.sh"
STATE="${AUTO_CI_STATE:-$HOME/.cache/hitl-ci/auto}"
TREE="${AUTO_CI_TREE:-$(cd "$HERE/.." && pwd)}"
GH="${AUTO_CI_GH:-gh}"
CARRY="${AUTO_CI_CARRY:-$TREE/scripts/review-carry.sh}"
mkdir -p "$STATE/auto-merge" "$STATE/carried"
exec 9>"$STATE/lock"
flock -n 9 || exit 0
log() { printf '%s %s\n' "$(date -Is)" "$*" >>"$STATE/log"; }

# The mods worktree follows origin/main (the pass has just fetched), so mods loaded from it reload
# on each merge. A worktree with edits to tracked files is left alone; untracked files do not hold it.
MODS="${AUTO_CI_MODS:-$HOME/src/gamedev-mods}"
if [ -e "$MODS/.git" ]; then
  if [ -n "$(git -C "$MODS" status --porcelain --untracked-files=no 2>/dev/null)" ]; then log "mods worktree has local changes; left as is"
  else git -C "$MODS" checkout -q --detach origin/main 2>/dev/null || log "mods worktree: checkout of origin/main failed"; fi
fi

if ! (cd "$TREE" && ${AUTO_CI_NPM:-npm} ls --depth=0 >/dev/null 2>&1); then
  if (cd "$TREE" && timeout 900 bash "$HERE/nice10.sh" ${AUTO_CI_NPM:-npm} ci --no-audit --no-fund >/dev/null 2>&1); then log "reinstalled node_modules from the lockfile"
  else log "npm ci failed in $TREE"; fi
fi

# Open PRs: number, draft or untrusted, head, review state, and whether auto-merge is still to be turned
# on (no awaiting-user label, not on yet).
# Trusted app authors (scripts/ci-trusted-bots) show up in gh as app/<login without [bot]>.
bots="$(grep -Ev '^[[:space:]]*(#|$)' "$HERE/ci-trusted-bots" 2>/dev/null | sed -e 's/[[:space:]]//g' -e 's/\[bot\]$//' -e 's#^#app/#' | jq -Rnc '[inputs]')"
list="$("$GH" pr list --state open --limit 100 \
  --json number,isDraft,isCrossRepository,author,headRefOid,statusCheckRollup,labels,autoMergeRequest \
  --jq '.[] | [.number, (.isDraft or .isCrossRepository or (.author.login != "justinlindh" and ((.author.login as $a | '"$bots"' | index($a)) == null))),
        .headRefOid, ([.statusCheckRollup[]? | select(.context == "review") | .state][0] // "none"),
        (.autoMergeRequest == null and ([.labels[]?.name] | index("awaiting-user") == null))] | @tsv')" || { log "pr list failed"; exit 1; }

while IFS=$'\t' read -r n skip h review am; do
  [ -n "$n" ] && [ "$skip" = false ] || continue
  # Auto-merge is normally turned on when the PR opens, by the PR-open hook; a PR opened from a
  # script or a background job skips that hook. Tried once per head, so a refusal isn't repeated.
  if [ "$am" = true ] && [ ! -e "$STATE/auto-merge/$n-$h" ]; then
    : >"$STATE/auto-merge/$n-$h"
    if "$GH" pr merge "$n" --auto --merge >/dev/null 2>&1; then log "#$n ${h:0:7}: auto-merge was off; turned it on"
    else log "#$n ${h:0:7}: auto-merge was off and turning it on failed"; fi
  fi
  if [ "$review" != SUCCESS ] && [ ! -e "$STATE/carried/$h" ]; then
    out="$(bash "$CARRY" "$n" 2>&1)"; rc=$?
    [ -n "$out" ] && while IFS= read -r l; do log "review-carry #$n: $l"; done <<<"$out"
    # Exit 0 (carried or not needed) and 1 (nothing to carry: the changes differ, or no earlier pass) are
    # answers for this head; anything else (a failed call) is tried again on the next pass.
    case "$rc" in 0|1) : >"$STATE/carried/$h" ;; esac
  fi
done <<<"$list"

find "$STATE/auto-merge" "$STATE/carried" -type f -mtime +7 -delete 2>/dev/null
# Vitest leaves a /tmp/<21-character id>/ssr directory behind for every run, and /tmp is a tmpfs, so
# they add up to gigabytes of memory. Clear the ones over an hour old; nothing else is shaped like them.
find "${AUTO_CI_TMP:-${TMPDIR:-/tmp}}" -maxdepth 1 -mindepth 1 -type d -regextype posix-extended \
  -regex '.*/[A-Za-z0-9_-]{21}' -mmin +60 2>/dev/null | while read -r d; do
  [ "$(ls -A "$d" 2>/dev/null)" = ssr ] && rm -rf -- "$d"
done
# The slow tests on main while GitHub is idle (docs/toolkit/idle-tests.md). The step only starts a
# background run; it gets no hold on this pass's lock, and its failure does not fail the pass.
timeout 120 bash "${AUTO_CI_IDLE:-$HERE/tools/idle-tests-step.sh}" 9>&- >>"$STATE/log" 2>&1 || log "idle-tests step failed"
exit 0
