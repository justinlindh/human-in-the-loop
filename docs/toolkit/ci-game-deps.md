---
tool: `node scripts/ci-game-deps.mjs [--root <tree>] [--base <ref>]`
section: ci
who: integrator, reviewer
covers: scripts/ci-game-deps.mjs scripts/ci-game-deps.test.sh
---
Tells whether a dependency change reaches what the game is built with or runs on, from the two lockfiles alone (nothing is installed). Exit 0 with the changed packages, 1 when only release tools (`semantic-release`, `@semantic-release/*`, `conventional-changelog*`) and what only they install changed, 2 when it cannot tell. `ci-local.sh` asks it on a Dependabot run ([ci-pr](ci-pr.md)) and treats 2 as reaching the game.
