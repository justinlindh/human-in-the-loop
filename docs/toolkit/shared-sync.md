---
tool: `scripts/shared-sync.sh` (the hitl-shared-sync timer, every 3 minutes)
section: ci
who: all
covers: scripts/shared-sync.sh scripts/shared-sync.test.sh scripts/systemd/hitl-shared-sync.service scripts/systemd/hitl-shared-sync.timer
---
Reviewers and every lane run tools out of the shared checkout (the repo's main worktree), so a stale one runs old scripts. This fast-forwards it to `origin/main` and, when `package-lock.json` changed, runs `npm ci`. It only fast-forwards: a checkout that is on another branch, has tracked changes, has commits of its own or is mid-bisect, rebase or merge, or has `ci-pr.sh` or `ci-local.sh` running in it is left alone (untracked files don't count). A lead or integrator who commits there keeps working; the timer resumes once the checkout is clean and level with main again. `scripts/systemd/install.sh` installs the timer; `journalctl --user -u hitl-shared-sync` shows each run.
