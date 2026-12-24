---
tool: `scripts/smoke.sh [--base <ref>]` (also `npm run smoke`; GitHub's `smoke` check runs it)
section: pr
who: all
covers: scripts/smoke.sh
---
The gate a PR passes, in minutes: PRs merge on `smoke`, `commits` and the reviewer's `review` status. It runs six checks every time, and prints a table slowest first:

- **syntax**: each `.js` and `.mjs` the change touches parses;
- **names**: nothing under `src/` uses a name it never imports or declares ([undefined-names](undefined-names.md));
- **related**: the tests that import the changed JS (`scripts/test-push.sh`, the same pick as the pre-push hook, never a whole-game `*.full.test.js` or the balance test, which run at release); at most `HITL_SMOKE_TEST_CAP` test files of the changed lanes (default 40) plus half as many from other folders the change reaches (`scripts/tools/rank-related.mjs`), so a wide change runs its most relevant tests and the step prints `CAPPED` with how many it left to the release;
- **features**: `docs/features` ids match the data (`scripts/features-ids.mjs`);
- **toolkit**: every script has a `docs/toolkit` entry (`npm run toolkit -- --check`);
- **build**: a production build.

A **selftests** step joins them when the change could break a self-test ([ci-selftests](ci-selftests.md)).

Three quick release checks run too, only when the change touches what they read, so a docs slip does not cost a release run:

- **feature-media** (`docs/features/`, `scripts/feature-media/`, `scripts/reels/era-manifest.js`, `scripts/capture-manifest.js`, `public/memes/`): every entry with an id has media, a spec or `media: none` with its reason (`npm run feature-media -- --check`);
- **effects** (`docs/effects/`, `src/data/`, `src/sim/`, `scripts/effects.mjs`): the generated `docs/effects/` matches (`node scripts/effects.mjs --check`; run `npm run effects` to fix it);
- **no-node-modules** (`node_modules`): nothing under it is tracked.

When a step fails, the table is followed by `--- red steps ---`, then `<step> failed:` with that step's own FAIL and Error lines (at most 40, or its last 25 lines when it prints none), then `--- end red steps ---`, so the reason is at the bottom of the log without a re-run. Each step's output is kept in a temporary directory under `~/.cache/hitl-ci/tmp`, removed when smoke exits.

`--base` is what "touched" is measured against (default `origin/main`; the GitHub job passes the PR's base). Run `npm run smoke` in any worktree before pushing: it is the check CI will make.

Everything else, which used to run on every PR (the whole-game cases, balance, the browser and render checks, golden, the phone check, the other self-tests), runs when a release is cut: see [release](release.md). `npm run ci` still runs the old full local run by hand (`scripts/ci-local.sh`), selecting only the self-tests a change reaches ([ci-covers](ci-covers.md)).
