---
tool: `node scripts/tools/whats-new-card.mjs [--from <url|dir>] [--out <dir>] [--version <v>] | --check <dir>`
section: run
who: ui2, integrator, team-lead (cutting a release)
covers: scripts/tools/whats-new-card.mjs tests/tools/whats-new-card.test.js
---
Builds the game's What's New card from the site changelog's `entries.json`, so nobody writes one. The Pages build does it by itself: with `HITL_WHATS_NEW` set (`1` for the live changelog, or a URL or directory holding `entries.json`), `vite build` puts it in `dist/whats-new/`, where the offline set includes it. A build without the variable has no card.

```
node scripts/tools/whats-new-card.mjs --out public/whats-new     # a card for a local dev server; do not commit it
node scripts/tools/whats-new-card.mjs --check dist               # what the deploy runs after the build
```

`card.json` is `{ version, id, items: [{ title, line, image }] }`: `id` is the newest changelog day, `items` are the first 2 or 3 entries of that day that have a picture and are not under Fixes or Behind the scenes, `line` is the first sentence of the entry's text, and `image` is a webp at most 480 px wide beside `card.json`.

Writing exits 0 whatever happens: an unreachable site, no ImageMagick, or fewer than 2 such entries writes no card and says why in a `whats-new:` line of the build log. `--check` exits 1 on an empty title or line or a missing picture, 0 on a good card or none, 2 on a directory that is not there.
