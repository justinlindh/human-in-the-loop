---
tool: `scripts/auto-ci.sh` (the hitl-auto-ci timer)
section: pr
who: all
covers: scripts/auto-ci.sh scripts/auto-ci.test.sh scripts/systemd/hitl-auto-ci.service scripts/systemd/hitl-auto-ci.timer
---
PR upkeep every 2 minutes. It runs no tests: a PR merges on GitHub's `smoke` check and the review.

- **Auto-merge safety net:** an open, non-draft PR by a trusted author with no `awaiting-user` label and auto-merge off gets `gh pr merge <n> --auto --merge`, once per head, and the log says whether it took. The PR-open hook (`pr-create-check.sh`) only sees a `gh pr create` typed as the tool call itself, so a PR opened from a script or a background job reaches this net instead.
- **Review carry:** once per head, `scripts/review-carry.sh` carries a review pass onto a head that only merges main in (a merge that needed conflict resolution still needs a fresh verdict).
- **The mods worktree** (`~/src/gamedev-mods`, override `AUTO_CI_MODS`) is moved to `origin/main` each pass when it has no local changes, so mods loaded from it reload on each merge.
- **Its worktree's install** is reinstalled (`npm ci`) when `npm ls` finds it stale; the other services run from that worktree.
- **Machine hygiene:** each pass clears vitest's leftover `/tmp/<21-character id>/ssr` directories over an hour old. Vitest leaves one behind per run, and on a tmpfs `/tmp` they cost memory.
- **The slow tests on an idle GitHub:** each pass runs `scripts/tools/idle-tests-step.sh` (`docs/toolkit/idle-tests.md`), which starts a background run and returns. The run outlives the pass, holds none of its locks, and a failed step only writes a line to the log. Turn it off with `touch ~/.cache/hitl-ci/idle-tests/off`.
- **The log** is in `~/.cache/hitl-ci/auto/log`.
- **Install:** `scripts/systemd/install.sh` installs the timer with its own worktree of main (`~/.cache/hitl-ci/auto/worktree`). `journalctl --user -u hitl-auto-ci` shows it.
