---
tool: `node scripts/perf/bench.js --scenes garage,floor,hq,music,floor-eras,floor-dotcom,floor-web2,hq-eras,hq-dotcom,hq-web2 --quality low,high --runs 1 --counts --json <f>` then `budget.js <f> --counts-only`
section: perf
who: integrator (local CI)
covers: scripts/perf/bench.js
---
The PR gate: renderer counts on the GPU. `--counts` seeds the game's randomness, holds its clock and reports the most of each count over 30 moments a game second apart, so a build gives the same numbers on any run. It covers the era art scenes (floor and hq in the classic, dotcom, web2 and eras looks) against their ceilings in `scripts/perf/budget.json`.
