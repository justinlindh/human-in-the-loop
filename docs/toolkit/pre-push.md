---
tool: `scripts/hooks/pre-push` (`npm run hooks`)
section: pr
covers: scripts/hooks/pre-push scripts/hooks/pre-push.test.sh scripts/test-push.sh scripts/test-push.test.sh
---
Before every push:
- It refuses pushes to a branch whose PR has already merged or closed.
- It runs `npm run test:push` and refuses the push when that fails, so an ungated push can't happen. `test:push` (`scripts/test-push.sh`) runs only the tests related to the plain JS under `src/`, `tests/` and `scripts/` that the branch changed, niced, through `scripts/tools/test-related.sh` and the test cache; with no such file it runs nothing. A wide change runs every test it reaches here, since smoke caps its own run (`--cap`, the nearest tests first); `HITL_PUSH_TEST_MAX=N` skips a change that reaches more than N test files and says that no tests ran. The full suite runs at release (`scripts/release.sh`), and `npm run test:fast` runs it by hand. Where `package.json` has no `test:push` the hook runs `test:fast`. A cached run on a tree that already passed costs well under a second.
- It tests the checkout as it is, uncommitted changes included, and says so when the tree is dirty.
- It refuses a push of `pr-media` or `feature-media` to the game's repository: those branches live in the media repository ([media-repo](media-repo.md)). Deleting them is allowed.
- The test gate is skipped in CI, for a push that only deletes branches, and where `package.json` has no `test:fast`.
- `git push --no-verify` skips both once.
Before the tests it runs `scripts/check-commits.sh` over the commits the push adds beyond `origin/main`, so a `wip:` or otherwise non-conventional commit, or one with attribution, refuses the push (skipped in CI and when `origin/main` or the script is missing). A new `git worktree add` worktree gets its own copy of `node_modules` (see [node-modules](node-modules.md)), so this gate runs there without an install.
