---
tool: `scripts/node-modules.sh [<worktree>...] | --linked` (the `post-checkout` and `post-merge` hooks)
section: pr
who: all
covers: scripts/node-modules.sh scripts/node-modules.test.sh scripts/hooks/post-checkout scripts/hooks/post-merge
---
Gives each worktree its own `node_modules`: a hard-linked copy of the main checkout's install, made in well under a second and costing little disk. `npm ci` and `npm install` in a worktree are safe, since they remove or replace only that worktree's links.
- **When it runs:** after `git worktree add`, a branch checkout, and a merge or pull that finishes without conflicts (the hooks, installed by `npm run hooks`). After resolving a conflicted merge, run it by hand.
- **What it changes:** a symlinked `node_modules` becomes a copy. A missing one, or one that no longer matches the worktree's `package-lock.json`, is copied from the main checkout when that install matches. An install that already matches, and the main checkout, are left alone.
- **When it says `run npm ci there`** (exit 1): neither install matches this lockfile (the branch changes packages, or the main checkout is behind). A linked worktree still gets a copy of what the link pointed at, so tools keep resolving.
- **`--linked`** converts every worktree of the repository whose `node_modules` is a symlink. A worktree on a branch without these hooks keeps its link until it merges main, and `npm ci` through a link empties the install it points at.
