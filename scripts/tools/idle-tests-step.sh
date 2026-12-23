#!/usr/bin/env bash
# The auto CI pass's step for scripts/tools/idle-tests.mjs (docs/toolkit/idle-tests.md): moves a
# worktree of its own to origin/main (which the pass has fetched) and starts the tool from it in the
# background, so the pass is not held. It does nothing while a run is under way or while
# <state>/off exists. State, the worktree and the log are in HITL_IDLE_DIR (default
# ~/.cache/hitl-ci/idle-tests).
# Usage: scripts/tools/idle-tests-step.sh
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
state="${HITL_IDLE_DIR:-$HOME/.cache/hitl-ci/idle-tests}"
[ ! -e "$state/off" ] || exit 0
mkdir -p "$state" || exit 1
# Held by the run for as long as it goes, which also keeps its worktree where it is.
exec 8>"$state/step.lock"
flock -n 8 || exit 0
tree="$state/worktree"
if [ -e "$tree/.git" ]; then git -C "$tree" checkout -q -f --detach origin/main || exit 1
else git -C "$here" worktree add -q -f --detach "$tree" origin/main || exit 1; fi
[ -f "$tree/scripts/tools/idle-tests.mjs" ] || exit 0
# The last runs' output only.
[ ! -f "$state/log" ] || { tail -n 500 "$state/log" >"$state/log.tmp" && mv "$state/log.tmp" "$state/log"; }
cd "$tree" || exit 1
HITL_IDLE_DIR="$state" setsid nice -n 10 node scripts/tools/idle-tests.mjs >>"$state/log" 2>&1 </dev/null 9>&- &
exit 0
