#!/usr/bin/env bash
# Exit 0 when an ancestor of the caller already holds a render lock, so a nested taker runs
# instead of waiting on itself. HITL_RENDER_LOCK_HELD names the holder's PID, and it counts only
# when that process is alive, is an ancestor of this one, and has one of the given lock files open.
# Any other value (unset, stale, a sibling, a plain 1) exits 1 and the caller takes the lock normally.
# Usage: scripts/render-lock-held.sh <lock-file> [<lock-file>...]
set -u
[ $# -gt 0 ] || { echo "usage: scripts/render-lock-held.sh <lock-file> [<lock-file>...]" >&2; exit 2; }
holder="${HITL_RENDER_LOCK_HELD:-}"
case "$holder" in ''|*[!0-9]*) exit 1 ;; esac
[ "$holder" -gt 1 ] && [ -d "/proc/$holder" ] || exit 1
targets=()
for lock in "$@"; do t="$(readlink -f -- "$lock")" && targets+=("$t"); done
open=1
is_target() { local t; for t in "${targets[@]}"; do [ "$1" = "$t" ] && return 0; done; return 1; }
# The folder can list while its links stay unreadable, so a link is what gets probed.
if readlink /proc/"$holder"/cwd >/dev/null 2>&1; then
  for fd in /proc/"$holder"/fd/*; do
    f="$(readlink -f -- "$fd" 2>/dev/null)" || continue
    is_target "$f" && { open=0; break; }
  done
else
  # Inside a user namespace (scripts/tools/netns.mjs) an outside holder's open files can't be read, so
  # the list taken before entering stands in for them.
  while IFS= read -r f; do is_target "$f" && { open=0; break; }; done <<<"${HITL_NETNS_LOCKS:-}"
fi
[ $open -eq 0 ] || exit 1
p=$$
while [ -n "$p" ] && [ "$p" -gt 1 ]; do
  [ "$p" = "$holder" ] && exit 0
  p="$(sed -n 's/^PPid:[[:space:]]*//p' "/proc/$p/status" 2>/dev/null)"
done
exit 1
