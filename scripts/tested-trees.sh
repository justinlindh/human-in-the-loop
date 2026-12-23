#!/usr/bin/env bash
# The trees local CI has passed, so the next run for a PR can skip what an earlier one checked.
# ci-pr.sh records the tree it tested (the PR head merged into the base) after a pass. A tree hash
# covers every file, so an equal tree is the same code, whatever commits led to it. Records older than
# 14 days are dropped when one is written.
# Usage: scripts/tested-trees.sh record <worktree> <pr> <head sha> <base> [delta]
#        scripts/tested-trees.sh last <pr> [--repo <checkout>]   prints the newest recorded tree of that PR, exit 1 when none
# Env: HITL_TESTED_TREES (default ~/.cache/hitl-ci/tested-trees).
set -uo pipefail
dir="${HITL_TESTED_TREES:-$HOME/.cache/hitl-ci/tested-trees}"
case "${1:-}" in
  record)
    wt="${2:?}"; pr="${3:?}"; head="${4:?}"; base="${5:?}"; mode="${6:-}"
    tree="$(git -C "$wt" rev-parse 'HEAD^{tree}' 2>/dev/null)" || exit 1
    mkdir -p "$dir" && find "$dir" -type f -mtime +14 -delete 2>/dev/null
    # A pass that skipped checks by delta (scripts/ci-delta.sh) is tagged in its record.
    printf 'pr=%s head=%s base=%s at=%s%s\n' "$pr" "${head:0:7}" "$base" "$(date -u +%FT%TZ)" "${mode:+ mode=$mode}" >"$dir/$tree" ;;
  last)
    pr="${2:?}"; repo="."; [ "${3:-}" = --repo ] && repo="${4:?}"
    # The newest recorded tree of this PR that the repository still has.
    for f in $(ls -t "$dir" 2>/dev/null); do
      grep -q "^pr=$pr " "$dir/$f" 2>/dev/null || continue
      git -C "$repo" cat-file -e "$f^{tree}" 2>/dev/null && { echo "$f"; exit 0; }
    done
    exit 1 ;;
  *) echo "usage: scripts/tested-trees.sh record <worktree> <pr> <head> <base> | last <pr> [--repo <checkout>]" >&2; exit 2 ;;
esac
