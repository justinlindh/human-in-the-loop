---
tool: `scripts/release-precheck.sh [<sha>]`
section: ci
who: team-lead (before cutting a release), integrator
covers: scripts/release-precheck.sh scripts/tools/render-parts.sh tests/tools/release-precheck.test.js
---
Run it on the commit about to be released (default: `origin/main`, fetched), before `scripts/release.sh`. It meets the failures that are quick to find without spending a release on them: it runs, in a checkout of that commit of its own, `npm run smoke`, `feature-media --check`, `toolkit --check`, `watched-media.test.sh`, the trailer and landing beats (`beats`: a setup that throws fails it, and is named under the part's line) and `perf-budget` at once, then the parts of the release's `render-checks` step (the list in `scripts/tools/render-parts.sh`, without the sweep, which the release's guard runs itself) on a GPU slot under the step's 1200 s limit.

The draw-count budget (`perf-budget`, all its scenes) is taken from the commit's own `scripts/ci-local.sh` and runs on a GPU slot of its own. A count over budget is printed under the part's line, naming the scene; all the counts are in `perf-budget.log`. It waits at most 600 s for the slot (`RENDER_LOCK_WAIT`, if shorter). With no slot, the other first parts are still reported, the render parts are not run, and the exit is 1 if one of those failed, else 2.

It prints one line per part, `<name> pass|FAIL <seconds>s`, with the log's path on a failure, and `WARNING: over half of the step's 1200 s limit` on a render part that takes more than 600 s. Each part's output stays in `~/.cache/hitl-ci/precheck/<sha>/` until the next pre-check of that commit. Exit 0 every part passed, 1 a part failed, 2 nothing was judged (a bad argument, no checkout or no GPU slot), and 128 plus the signal when interrupted. It tags, publishes, deploys and posts nothing.

It loads the machine as a release does, so run it by hand and in the background. It does not play the whole-game tests or balance.
