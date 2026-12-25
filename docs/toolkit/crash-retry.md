---
tool: `node scripts/studio/crash-retry.mjs [--name <name>] -- <node arguments>`
section: run
who: all
covers: scripts/studio/crash-retry.mjs tests/tools/crash-guard.test.js
---
Runs a Node script once more when Node itself crashes under it (SIGABRT, SIGSEGV, SIGBUS or SIGILL, from a worker thread aborting in glibc). Use it for a long game run or a probe of your own, so a crash that is not yours doesn't cost the run. A run that ran out of memory also ends with SIGABRT: it is reported as that and never run again, and neither is an exit code or a stop. A run that ends crashed or killed says so in its last line, and exits 128 plus the signal. The second run starts from the beginning, so the script must be safe to repeat. Input, output and stop signals pass through; stderr is read on the way, so it is not a terminal to the script.

`golden.mjs`, `drive.mjs`, `pose.mjs` (not `--serve`), `pace.js`, `balance.js` and `phone-check.js` do this for themselves, and the engine checks do it for each child process. A tool of your own calls `await guardCrash('<name>')` before its work, after `holdRenderLock`. Vitest has no such retry.

    node scripts/studio/crash-retry.mjs -- probe.mjs sensible 1 11
