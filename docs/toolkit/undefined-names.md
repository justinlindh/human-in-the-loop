---
tool: `scripts/tools/undefined-names.mjs`
section: ci
who: all
covers: scripts/tools/undefined-names.mjs
---
Names every identifier in `src/` that a module uses but never imports or declares, and that no language, browser or worker global provides. Such a name (one dropped from an import, say) only fails when its line runs, so the build and the related tests can pass over it. `npm run smoke` runs it as the `names` step.

`node scripts/tools/undefined-names.mjs [--root <dir>] [file...]`; with no files it reads every `.js` and `.mjs` under `<root>/src` except tests. Each find is one `FAIL: path:line:column: name ...` line. Exit 0 clean, 1 on a find or a file that does not parse, 2 on bad usage or no files.

The browser and worker globals are a hand-written list in the script: a new platform API is added there. `window` properties such as `name`, `status` and `event` are left off it on purpose. Node's globals are allowed in tests, outside `src/`, and in a module under `src/` that imports from `node:` or starts with `#!`. `typeof x` passes for an unknown `x`.
