---
tool: `node scripts/tools/idle-tests.mjs [--sha <rev>] [--dry-run]`, `scripts/tools/idle-tests-step.sh`
section: ci
who: the auto CI timer; team-lead (gets its reds)
covers: scripts/tools/idle-tests.mjs scripts/tools/idle-tests-step.sh tests/tools/idle-tests.test.js
---
Plays the release's GitHub test parts (`balance`, `exits`, `full`, the shards `scripts/release-remote.sh` plays) on `origin/main`'s tip while nobody else wants GitHub's runners, so a slow test that breaks is known before a release meets it. Each auto CI pass runs `idle-tests-step.sh`, which starts the tool in the background from a worktree of its own.

**Turn it off:** `touch ~/.cache/hitl-ci/idle-tests/off` (delete the file to turn it on). A run already playing finishes.

- **Last in line:** it starts a part only when no workflow run is queued or playing on GitHub and the line (`scripts/remote-queue.mjs`) is empty, plays one run at a time, and cancels its own run within seconds of another run or a release taking a place. It never cancels anyone else's. The cancelled part starts again from nothing next time, so on a busy day the long parts may never finish.
- **Once per input:** a part judged on the same sim inputs (`src/sim`, `src/data`, `src/save`, `src/contract`, `tests/sim`, the lockfile, the vite config; for `full` also `src/pacing.js` and `scripts/pace.js`) is not played again.
- **Red:** team-lead gets one message for each set of failing tests, with their names, the lines with the numbers and the run's address. The same set is not sent again until that part has passed in between. A shard GitHub lost or killed judges nothing and is played again.
- **Reuse:** a passed part's output is kept as `passed/<sha>.<part>.out`, and `release-remote.sh start` for that commit takes it instead of playing the part. A balance pass is also written to `~/.cache/hitl-ci/balance/`, where `ci-local.sh` looks, so a release of the same sim inputs skips `test:balance`.

`--dry-run` says what would play and does nothing else. State and the log are in `~/.cache/hitl-ci/idle-tests/` (delete `state.json` to have it all played again).
