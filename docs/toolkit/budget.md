---
tool: `node scripts/perf/budget.js <result.json> [--counts-only]`
section: perf
who: reviewer, integrator
covers: scripts/perf/budget.js
---
Checks a bench result against `scripts/perf/budget.json`. Each scene's draw calls, triangles, programs and textures must stay under their ceilings (the baseline plus 20%, and at least 4 more programs and textures). With two builds in the result, the head's Low render time in garage and floor may be at most 1.4x the base's. A stutter gets its own line: when the result holds moment scenes (`--scenes move,printer,party`) for two builds, each one's longest freeze is judged, and the head fails when it is both 1.5x the base's and 50 ms longer (needs `--runs 3` or more). `--counts-only` skips the timing checks. Exits 1 on a breach, or when the result holds no budgeted scene.

Real devices, from the `?speedtest` results people send back (frames a second on the garage, floor and HQ), for setting what Low may carry:

| Device (graphics chip) | Screen | Low | High | Version |
|---|---|---|---|---|
| none tested yet | | | | |
