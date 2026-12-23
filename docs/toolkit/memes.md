---
tool: `node scripts/reels/memes.mjs [--only <id>]`
section: run
who: video
covers: scripts/reels/memes.mjs scripts/reels/memes-check.mjs
---
Regenerates five of Yak's picture memes from the game's own renderer, characters, office and palette. Run from the repository root as `scripts/with-render-lock.sh --gpu --timeout 300 nice -n 10 node scripts/reels/memes.mjs`, so the limit starts when the slot is taken. The shared scene harness takes a GPU render slot, seeds the browser clock and randomness, and loads the game's Fredoka font. Staging uses `window.__HITL`, `standAt` and `catchFor`; the scene dump supplies exact subject bounds for native-pixel crops. No source photos or external likenesses are used.

The generator composites captions with Canvas and writes `public/memes/<id>.webp` at 480x360 and `<id>@2x.webp` at 1200x900. It rejects captions wider than their text box. Scene measurements go to `shots/memes/<id>.json`. The IDs must match `src/data/memes.js` from the simulation's image-meme change. It renders this_is_fine, two_buttons, tabs_chart, always_config and yes_no_tests. Retiring a meme removes it from `src/data/memes.js` and the generator, but its image files stay in `public/memes/`: saves that already posted it still show the picture. The styled memes (is_this_agi, distracted_founder, the_bill, the_plan, change_my_mind, galaxy_brain) come from art's `blender/memes/studio.mjs` and are encoded to the same two sizes.

Use `scripts/sheet.sh grid` to make separate sheets of the thumbnails and enlarged files. Inspect both sizes, then exercise Share a meme in a fresh game with the sim and UI image changes combined. Check docked, maximized, enlarged and missing-file fallback at 1440 and 390 pixels, and publish that evidence through `scripts/pr-media.sh`.

`scripts/with-render-lock.sh --gpu --timeout 180 nice -n 10 node scripts/reels/memes-check.mjs` runs the combined sim/UI/assets check and writes Yak screenshots under `shots/memes/`. It clicks Share a meme in a real week-zero game at both widths, checks decoded dimensions for every asset, exercises both missing-file paths, and rejects unexpected browser errors. Run it from a checkout containing the sim and UI image-meme changes.
