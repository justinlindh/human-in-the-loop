---
tool: `node scripts/tools/rank-related.mjs --cap <n> [--base <ref>] --changed <path>... < test-files`
section: ci
who: all
covers: scripts/tools/rank-related.mjs
---
Reads candidate test files on stdin, one per line, and prints at most `n` of them, the most relevant to the changed paths first. The order is: changed tests; tests in a changed file's lane (`src/sim`, `src/data` and `src/save` go with `tests/sim`; `src/<x>` with `src/<x>` and `tests/<x>`; `scripts` and `blender` with `tests/tools`); tests naming more of the changed modules and of the keys on their changed lines (against `--base`, by default the merge base with `origin/main`); the shorter import distance to a changed file through full-select's graph (imports, plus string literals naming a repo file), unconnected tests last; the shorter test in whole seconds (`test-order.mjs` durations); then a hash of the path, which spreads equal tests. `scripts/test-push.sh --cap N` uses it, and smoke runs that with `HITL_SMOKE_TEST_CAP` (default 40) so a wide change still runs its nearest tests on a PR and says `CAPPED`. Exit 0, or 2 on bad arguments.
