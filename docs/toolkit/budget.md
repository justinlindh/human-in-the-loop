---
tool: `node scripts/perf/budget.js <result.json> [--counts-only]`
section: perf
who: reviewer, integrator
covers: scripts/perf/budget.js
---
Checks a bench result against `scripts/perf/budget.json`. Each scene's draw calls, triangles, programs and textures must stay under their ceilings (the baseline plus 20%, and at least 4 more programs and textures). With two builds in the result, the head's Low render time in garage and floor may be at most 1.4x the base's. A stutter gets its own line: when the result holds moment scenes (`--scenes move,printer,party`) for two builds, each one's longest freeze is judged, and the head fails when it is both 1.5x the base's and 50 ms longer (needs `--runs 5` or more; that is enough to catch a stall of about 250 ms, and a smaller one may slip through on a busy machine). `--counts-only` skips the timing checks. Exits 1 on a breach, or when the result holds no budgeted scene.

A scene over its programs ceiling also lists every shader program it drew with (name or material type, then feature defines) and the ones gained and lost since that scene last passed on this machine. Each pass records its names in `~/.cache/hitl-ci/program-names.json` (`--names <file>` to use another); a result from a `bench.js` without the names is judged as before.

A PR that touches `src/render/`, materials or models runs this on all scenes before review and pastes the `budget:` line and any `FAIL` lines: `node scripts/perf/bench.js --scenes garage,floor,hq,music,floor-eras,floor-dotcom,floor-web2,floor-preinternet,hq-eras,hq-dotcom,hq-web2,hq-preinternet --quality low,high --runs 1 --counts --json r.json` (the ceilings are for `--counts` results), then `node scripts/perf/budget.js r.json --counts-only`. The two take about two minutes on the team machine. A PR that adds a shader program says which one, and whether it compiles while the office loads or during play.

Real devices, from the `?speedtest` results people send back (frames a second on the garage, floor and HQ), for setting what Low may carry:

| Device (graphics chip) | Screen | Low | High | Version |
|---|---|---|---|---|
| none tested yet | | | | |
