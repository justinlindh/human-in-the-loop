---
tool: `node scripts/tools/cleanup.mjs [--apply] [--days 14] [--scratch-hours 24] [--cache-gb 3]` (the hitl-cleanup timer, weekly)
section: ci
who: all
covers: scripts/tools/cleanup.mjs tests/tools/cleanup.test.js scripts/systemd/hitl-cleanup.service scripts/systemd/hitl-cleanup.timer
---
Lists this project's abandoned worktrees, merged local branches, scratch left by finished jobs and old cache entries; only `--apply` removes anything. Without it, it is safe to run at any time. The report is printed and kept under `~/.cache/hitl-ci/cleanup/`, and names what it kept and why.

- **Worktrees** go when clean, every commit is on origin, no process is inside or holds a file there, no open PR has the branch, and nothing changed for `--days` (14; `--scratch-hours`, 24, for one under `~/.cache/hitl-ci/tmp`). One holding another checkout that is staying, in any folder, stays too. Ignored files such as captures in `shots/` go with a removed worktree; its line says how many paths. The main checkout, each lane's own (`gamedev-<lane>`, the lanes being `lanes.txt`'s and every member of a team led from the main checkout; a numbered second such as tools2 counts whether or not it is running; `lab-<x>` works in `gamedev-art-<x>`; with no such team, every checkout beside the main one stays), `gamedev-artlab*`, `gamedev-mods` and the services' own are never candidates. A lane's sibling (`gamedev-<lane>-*`) goes only once its HEAD is merged into `origin/main`. A commit not on origin does not keep a checkout when it is a two-parent merge that `git merge-tree` makes again exactly, which is what review and gate checkouts leave; a merge resolved or amended by hand does.
- **node_modules**: a worktree's real copy of the same install as the main checkout's (identical hidden lockfile) is replaced by hard links to it, unless the worktree has loose edits or the install is in use.
- **Branches** go when merged into `origin/main`, not checked out, no open PR, not `lab/*`, and older than `--days`. Unmerged ones are only listed, those with commits not on GitHub by name.
- **Scratch**: an entry of `~/.cache/hitl-ci/tmp` untouched for `--scratch-hours` and not in use, unless a checkout inside it holds loose edits, a stash, commits not on origin, or belongs to another project. Agent session directories are left to `tmp-clean.sh`.
- **Caches**: while logs, reports and rebuildable entries total more than `--cache-gb`, the oldest of at least 1 MB go. Clones, state files, anything changed in the last day or open in a process, and the newest event index stay.

If origin cannot be fetched or `gh` cannot list the open PRs, nothing is removed and `--apply` exits 1. A bad argument exits 2.
The weekly timer runs it with `--apply` (`scripts/systemd/install.sh` installs it; `journalctl --user -u hitl-cleanup` shows each run). The owner approved the kinds of thing listed above for that: a rule that removes more than they do needs the owner's yes first.
