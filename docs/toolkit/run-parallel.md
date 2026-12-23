---
tool: `scripts/lib/run-parallel.sh`
section: ci
who: integrator
covers: scripts/lib/run-parallel.sh tests/tools/run-parallel.test.js
---
Runs commands side by side, each with its own vite dependency cache (`HITL_VITE_CACHE`), and prints their output in order under `==== <name> (exit <n>, <s>s)`.

Cut off by a time limit (TERM, INT or HUP), it still prints every part's output so far, the finished ones first, then those still running, and ends with `run-parallel: stopped by <signal> after <s>s; still running: <names>; finished: <names>`. A `render-checks` timeout in a release log reads from that last line up.
