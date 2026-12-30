---
tool: `scripts/tools/lane-limits.sh <cpus|apply <unit>>`
section: hooks
who: tools, integrator
covers: scripts/tools/lane-limits.sh tests/tools/lane-limits.test.js
---
The limits that keep our jobs off half the machine, for the desktop's owner. `apply <unit>` sets them on a running user unit until it ends (`systemctl --user set-property --runtime`): `AllowedCPUs` to one half of the processor, `CPUWeight=20` and `IOWeight=10` against the desktop's 100. It also pins the CPU affinity of the unit's processes and their descendants to the same half. That is what holds a headless Chromium, which moves itself into a scope of its own where the unit's limit does not reach; whatever a pinned process starts inherits the affinity. `cpus` prints that half, made of whole L3 caches where there are two or more, else of whole cores, without CPU 0.

`hitl-guards` applies them to every teammate's tmux pane as a session starts, so nobody runs this by hand. `scripts/systemd/install.sh` gives our services the same, in a `limits.conf` drop-in per service, and runs `apply` on any service that is in the middle of a run, which the drop-in alone would leave unpinned until its next start. Inside a limited pane `nproc` and Node's `availableParallelism()` count the half, so size a worker pool with those, not `os.cpus().length`. The load average still covers the whole machine: compare it with `nproc --all`.

To lift a pane's CPU limit, run `systemctl --user set-property --runtime <scope> AllowedCPUs=` and `taskset -a -c -p 0-$(($(nproc --all)-1)) <pid>` for each of its processes.
