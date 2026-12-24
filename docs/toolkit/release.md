---
tool: `scripts/release.sh [--resume] [--sha <rev>] [--dry-run]`, `.github/workflows/release.yml`
section: ci
who: team-lead (cuts releases on the owner's go), integrator
covers: scripts/release.sh scripts/release-remote.sh scripts/release.test.sh scripts/tools/step-ledger.sh scripts/tools/prewarm-step.sh
---
Releases happen when we choose, not on every merge. `scripts/release.sh` runs the whole suite on a commit of main and publishes it only if everything passes. It runs on this machine because the checks need its GPU.

1. It fetches `origin/main` (or takes `--sha`, which must be a commit on it: otherwise exit 2 and nothing runs) and runs the main guard's full gate on that commit with nothing posted (`scripts/main-guard.sh --sha <commit> --no-post`): the whole of local CI in full mode (full vitest suite including the whole-game cases, balance, the browser lifecycle and soak checks, render checks, golden, stage, phone check, perf budget, the tool self-tests), plus a strict scene sweep.
2. **All green**: the commit gets the `release-gate` status and `release.yml` is dispatched for it. The workflow publishes only a commit that carries that status. It makes that commit the `release` branch and runs semantic-release from there (tag, GitHub release), so a main that has moved on since the suite started changes nothing, then deploys Pages from the new tag. A real release that makes no tag (nothing releasable since the last one) fails the run. The script waits for the workflow's result: a failed workflow opens or comments on a `release-red` issue, and only a published release closes an open one.
   **Published, but the site did not deploy** (the workflow's `release` job passed and a Pages job did not): the version is out, so a `release-red` issue is closed, a `deploy-red` one opens (or takes a comment) and the script exits 3. Deploy again with `gh run rerun <run> --failed`, which the script and the issue name; do not release the commit again. In `pages.yml` the ImageMagick step has a 2-minute limit and one retry, and the jobs have their own limits, so a hung step ends.
3. **Anything red, or the run could not judge** (a machine failure twice): nothing is published, and one issue labelled `release-red` opens (or takes a comment) naming the commit and the failing steps. Fix forward or revert, then run it again.
4. **`--dry-run`**: runs the suite and prints what would happen. No status, no issue; `release.yml` is asked only for its own dry run, which prints the next version, publishes nothing and leaves the `release` branch where it is. For a commit older than that branch it says the local branch is behind and prints no version.

**The tool cache is warmed last.** Once the release is published (or the dry run finished), the script runs `scripts/events/prewarm.js`, niced, capped at 15 minutes, in `HITL_SHARED_CHECKOUT` else this checkout. It prints `release: prewarm started` and `finished` with the times, logs to `<sha>.prewarm.log` beside the step record, and a failure changes nothing; stopping the script there loses only the warm cache. `MAIN_GUARD_PREWARM=true` skips it.

**The long tests play on GitHub.** At the start the script runs `scripts/release-remote.sh start` for the commit: three runs on GitHub's runners ([remote-balance](remote-balance.md)), 14 shards in all, one run for each of the `exits`, `balance` and `full` steps. Seven play the era exit test (`tests/sim/era-exits.full.test.js`), each a seventh of the seeds of every start and bot (`ERA_EXITS_PART`), and `collect` judges their counts together with `tests/sim/era-exits-judge.mjs`: a count that is missing or repeated runs the step here, a rate outside its band is red. One plays `test:balance`, three the pre-internet runway file split by test name, two the [interruption check](interruptions.md) split by `INTERRUPTIONS_START`, and one every other whole-game file outside `tests/tools/`. The `tests/tools/` ones need a browser or the GPU: `test:full` plays them here while GitHub plays, then collects.

- A release gets the runners first: its runs start at once, take each runner as it comes free, and no other balance, pair, exec or PR test run starts until they end. A run already playing is left to finish.
- The release's own output says where each step is playing (the run's address, jobs done), how each ended, and which one will play here and why. At the start it lists the other runs playing and when each expects to end.
- A step passes only when every shard reports that commit and exit 0, and a failed test is red, like a local failure. A step is never skipped: a shard that is missing, played another commit or was killed makes it run here, and the release prints why.
- When GitHub does not deliver a step (none of its shards has started playing after `HITL_RELEASE_START_WAIT` seconds, 1800 by default, its run fails, or it takes more than `HITL_RELEASE_REMOTE_WAIT` seconds, 5400 by default), that step runs here. A spent GitHub API limit is not a failure: the release waits for the reset, which counts against neither time, and then collects the results. A release that ends early cancels its GitHub runs.
- `--resume` runs everything it has left on this machine, and `HITL_RELEASE_GITHUB=0` keeps a whole release here.

**A red that was not the commit's fault** (a flaky check, a test's time limit on a busy machine): `scripts/release.sh --resume --sha <sha>` runs only the steps that have not passed on that exact commit, and publishes if every step then has.

- Every release run records each step's result as it finishes, in `~/.cache/hitl-ci/release/<sha>.tsv` (`HITL_RELEASE_STATE` moves it). Only `--resume` reads passes back.
- A pass is reused when it is under 12 hours old, newer than the step's last failure and last start, and ran with the same node, installed packages and delta base. Anything else runs: a step cut off (even one that passed in an earlier run), one that never ran, and every step when any line of the record is broken. `deps`, `browsers` and `no-node-modules` always run.
- The output names what was reused and from which run, and every step that passed only on a second try (a release-red issue closed by the release says so too).
- A step that has failed twice on the commit stops the release. So does a step that failed and was then skipped for reading nothing that changed; a run without `--resume` judges it afresh. Only a real run clears a failure: a step with one outstanding runs with every check cache off.
- A failure of the machine (disk, memory, GPU, lock time) is not one of the two. The same step failing on the machine twice without a pass between stops `--resume` with that reason. Every machine failure on the commit is named in the output.
- The strict sweep is red when it exits non-zero on page errors, or with no new violation that explains it.
- A commit whose `ci-local.sh` keeps no record runs all of local CI again.

The main guard does not run on every merge (no timer); the guard script itself is the release's suite. The `smoke` check ([smoke](smoke.md)) is what a PR passes.

`release.yml` has no push trigger: it runs from `scripts/release.sh`, or from a manual dispatch with a `sha` that already carries the status (and `dry_run`, which needs no status).
