---
tool: `scripts/tools/wait-quiet.sh [--timing] [--max <s>] [-- <command...>]`
section: run
who: all
covers: scripts/tools/wait-quiet.sh tests/tools/wait-quiet.test.js
---
Waits for cores to spare, then runs the command (or just returns). A render or a capture that does not measure time needs no wait: start it, and let the render lock's GPU slots bound it. Where a wait is wanted, use this instead of any hand-written wait on the load: `hitl-guards` refuses a `while` or `until` loop on `/proc/loadavg`. It waits while three quarters or more of the cores it may run on are busy (measured from `/proc/stat`, iowait counted as idle; the load average also counts processes waiting on disk). It waits at most 10 minutes (`--max`), then goes ahead, since a sweep, a seeded run or a stepped capture gives the same result on a busy machine, only later. A look that reads nothing, or counters that did not move, counts as not yet known: it looks again, and at the cap it behaves as on a busy machine. Only where `/proc/stat` cannot be read at all does it run without waiting. `--timing` is for frame-time measurements alone: a time taken under load looks real once copied out of its log, so after the same 10 minutes it runs nothing and exits 75 with a message (`--max` or `HITL_WAIT_MAX` queues longer). While its command runs it holds `timing.lock`, which keeps a fresh-player sitting from starting; a run still waiting does not. perf's `scripts/lib/quiet.sh` is the stricter window that also holds other work back. It says how long it waited, and exits with the command's status.

    scripts/tools/wait-quiet.sh -- node scripts/balance.js --seeds 200    # with run_in_background
