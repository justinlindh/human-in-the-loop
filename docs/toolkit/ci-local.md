---
tool: `npm run ci` (`scripts/ci-local.sh`)
section: pr
covers: scripts/ci-local.sh
---
The same checks in the current worktree, with a summary table. After the packages it makes sure the browser builds their Playwright asks for are installed and WebKit starts (the `browsers` step, [playwright-browsers](playwright-browsers.md)). It runs golden (on the GPU, one scene at a time) in the background while the other GPU steps run one after another, and runs the tooling self-tests only when a change touches `scripts/` or `.claude/` (a full run runs them all). The `harness-uuid` step runs `tests/tools/harness-uuid.full.test.js` on a GPU slot for renderer, harness or probe changes (always in a full run).

A full run (`CI_FULL=1`) is the release's suite ([release](release.md), through [main-guard](main-guard.md)) and runs every step here (bar the one exception below). A PR does not run local CI: it passes [smoke](smoke.md). A run by hand without `CI_FULL` skips the steps GitHub's workflow jobs cover and records them so:
- test:fast, build and syntax (`test`, which GitHub runs on pushes to `main`);
- test:balance (`balance`);
- soak and lifecycle (`browser`);
- commits (`commits`, which GitHub runs on PRs);
- the main guard's cases and the renderer counts against `scripts/perf/budget.json` (`tools`).

GitHub runs `balance`, `browser` and `tools` only on a manual dispatch of the workflow. A full run runs all of them here. The one exception is test:fast: when GitHub's `test` check passed on the commit being judged, the full run records it as skipped, and it runs here when that check is missing, unfinished or red.

A full run judges every gated step on the files changed since `CI_FULL_BASE`, the last commit that passed, not on the last merge; without a base it skips none of them.

Under `ci-pr.sh` (now only the reviewer's Dependabot path), a PR that has passed before runs only the checks whose inputs differ from its last passed tree (`CI_DELTA_FILE`, see [ci-delta](ci-delta.md)); that is what makes a head that only merged main cheap.

`test:full` (`npm run test:full`) runs the `*.full.test.js` whole-game cases that test:fast leaves out, except `harness-uuid.full.test.js`, which needs a browser and has its own GPU step. It runs in parts (tools tests and whole games), and a part that fails on the machine, a module the local dev server did not hand to the page among them, runs once more by itself. A part's output is in `test:full.part.log` while it runs and joins the step's log when it ends; a first pass that was replayed is in `test:full.first.log`. A full run plays all of them; a PR run records the step as skipped, and GitHub does not run them, whose two-core runner takes half an hour on one of the files. A PR run also runs only the tooling self-tests whose tool the change touches, and the render and browser checks only for a render, UI or page change; see [ci-covers](ci-covers.md).

Every step that renders takes its render lock before its time limit starts (`perf-budget` and `phone-check` included), so a queue never counts against it. A render step that fails is retried once, except when it hit its 1200 s limit (exit 124) or timed out waiting for the render lock (75): the summary names the step and it fails without a second try.

The tooling self-tests run four at a time (`CI_SELFTEST_JOBS`), each in the background with its own log, and are collected into the summary table before the balance step. The timing log records the group as `phase=selftests`.

The tooling self-tests include `pace-browser`: browser fixtures check visible presentation records, toast queue provenance, and panel origins under the shared render lock.

A check that does nothing records `skipped: <why>` in the table, never `pass`: a step that exits 0 with that one line as its whole output, and a resumed release runs it again.

On a dependency update (`ci-pr.sh --allow-bot`) that reaches the game ([ci-game-deps](ci-game-deps.md)), the unit tests, the build, [built-boot](built-boot.md), `lifecycle`, `soak`, `phone-check` and `stage` run here, though no source file changed.

The `beats` step replays every trailer and landing beat against the sim ([trailer-beats](trailer-beats.md)) when a change touches `src/sim/`, `src/data/`, `src/save/`, `scripts/trailer/` or the capture manifests. A beat whose setup throws (its moment no longer fires) fails the step; a beat whose moment only differs from main is a note in the summary, named so video can re-check it. It runs locally only, since GitHub has no equivalent.
