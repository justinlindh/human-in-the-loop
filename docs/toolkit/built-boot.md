---
tool: `node scripts/built-boot.mjs [--wait <ms>]`
section: browser
who: integrator, reviewer
covers: scripts/built-boot.mjs
---
Starts the built game once: serves the `dist/` of the tree you run it in, opens a new game at High quality and fails on a failed boot or any console or page error. Run `npm run build` first. It takes a render slot itself. It sees what the dev server hides: a bundler or dependency change that only breaks the built files.
