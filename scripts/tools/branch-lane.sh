#!/usr/bin/env bash
# Notes which teammate pushed a branch, so the PR watch service and the compact gate can tell apart
# lanes that share a branch prefix (ui and ui2, tools and tools2, art and lab-outdoors).
# Usage: scripts/tools/branch-lane.sh record     (stdin: pre-push's ref lines; run by the pre-push hook)
# The name is $HITL_AGENT_NAME, else the --agent-name of the nearest ancestor process that has one.
# The record is $HITL_BRANCH_LANES (default ~/.cache/hitl-ci/branch-lanes), one `<branch> <name>` line
# per branch. A push by nobody with a name, or to a branch whose prefix isn't the name's own, records
# nothing. Exit 0, or 2 on bad arguments.
set -uo pipefail
[ $# -eq 1 ] && [ "$1" = record ] || { echo "usage: scripts/tools/branch-lane.sh record" >&2; exit 2; }

name="${HITL_AGENT_NAME:-}"
p=$$
while [ -z "$name" ] && [ "${p:-0}" -gt 1 ]; do
  name="$({ tr '\0' '\n' <"/proc/$p/cmdline"; } 2>/dev/null | awk 'f { print; exit } $0 == "--agent-name" { f = 1 }')"
  p="$(awk '/^PPid:/ { print $2 }' "/proc/$p/status" 2>/dev/null)"
done
[[ "$name" =~ ^[A-Za-z0-9_-]+$ ]] || exit 0

file="${HITL_BRANCH_LANES:-$HOME/.cache/hitl-ci/branch-lanes}"
mkdir -p "$(dirname "$file")" || exit 0
while read -r _ sha ref _; do
  case "${ref:-}" in refs/heads/*) ;; *) continue ;; esac
  [[ "$sha" =~ ^0+$ ]] && continue   # branch deletion
  branch="${ref#refs/heads/}"
  prefix="${branch%%/*}"
  [[ "$name" =~ ^${prefix}[0-9]*$ ]] || { [ "$prefix" = art ] && [ "$name" = lab-outdoors ]; } || continue
  (
    flock -w 5 9 || exit 0
    { [ -f "$file" ] && awk -v b="$branch" '$1 != b' "$file"; echo "$branch $name"; } >"$file.$$" && mv "$file.$$" "$file"
  ) 9>"$file.lock"
done
exit 0
