---
tool: `scripts/tools/lane-limits.sh <cpus|apply <unit>>`
section: hooks
who: tools, integrator
covers: scripts/tools/lane-limits.sh tests/tools/lane-limits.test.js
---
The limits that keep our jobs off half the machine, for the desktop's owner. `apply <unit>` sets them on a running user unit until it ends (`systemctl --user set-property --runtime`): `AllowedCPUs` to one half of the processor, `CPUWeight=20` and `IOWeight=10` against the desktop's 100. `cpus` prints that half, made of whole L3 caches where there are two or more, else of whole cores, without CPU 0.

`hitl-guards` applies them to every teammate's tmux pane as a session starts, so nobody runs this by hand. Inside a limited pane `nproc` and Node's `availableParallelism()` count the half, so size a worker pool with those, not `os.cpus().length`. The load average still covers the whole machine: compare it with `nproc --all`.

Lift a pane's CPU limit with `systemctl --user set-property --runtime <scope> AllowedCPUs=`.
