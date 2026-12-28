---
tool: `scripts/heavy.sh [--priority review|release] [--timeout <s>] [--wait-max <s>] -- <command...>`, `scripts/heavy.sh --status`
section: run
who: all
covers: scripts/heavy.sh scripts/heavy.test.sh scripts/tools/job.sh
---
The machine's shared queue for heavy commands: full test runs, captures, render batches. Balance and pair runs go through the [game pool](game-pool.md) instead, never inside this queue. It takes one of `HITL_HEAVY_SLOTS` slots (default 2, locks under `~/.cache/hitl-ci/heavy`, the same for every lane and worktree), then holds the slot while the 1-minute load is above `HITL_HEAVY_LOAD` (default three quarters of the cores) for at most `HITL_HEAVY_QUIET` seconds (180), then runs the command niced to 10 or more under `timeout` (exit 124). No slot within `--wait-max` (7200 s) exits 75. It prints its limit and how long it waited, ends with `heavy: exit <code> after <n>s`, and its exit code is the command's.

**Turns.** Jobs get slots in the order they asked. A review or release check, marked with `--priority review|release` or `HITL_HEAVY_PRIORITY=review|release`, takes the next free slot ahead of the ordinary jobs still waiting; after `HITL_HEAVY_STREAK` (3) of those in a row, the oldest ordinary job goes next. A running job is never stopped. A waiter whose place file is removed takes the same place again. A checkout with an older `heavy.sh` shares the same slots but has no place in the line: it takes a slot whenever its own poll finds one free, it refuses `--priority`, and it ignores the variable.

**The limit** is `--timeout` seconds of running (exit 124). Without it, it is `job.sh`'s `--timeout` when that was given, else 3600. `job.sh`'s own limit also counts the wait for a slot; `heavy.sh` warns when that one would cut the command off first.

**`--status`** lists each slot (how long it has been held, the job's priority, pid, checkout and command) and everyone waiting, in turn order. Below them, once the [game pool](game-pool.md) is in the checkout, come the games playing and waiting here by lane and GitHub's free places.

    HITL_HEAVY_PRIORITY=review scripts/heavy.sh -- npx vitest run tests/tools
    scripts/heavy.sh --status

Use it instead of an uptime check or a wait loop, as one background call so the harness wakes you once with the code and the log tail:

    scripts/tools/job.sh run tests -- scripts/heavy.sh -- npx vitest run tests/tools    # with run_in_background

PR CI keeps its own run slots (`HITL_CI_SLOTS`); this queue is for everything a lane starts by hand.
