---
tool: `node blender/props/printer-left.mjs [--check]`
section: models
who: art
covers: blender/props/printer-left.mjs src/render/printer-left.js src/render/printer.test.js
---
Works out the wreck of the office printer for when nobody saw it smashed (Low, reduced motion, a loaded game). It plays the game's own four blows on a bare floor, on the studio engine, and writes where each part ends up to `src/render/printer-left.js`. It takes a second or two and draws nothing.

Run it after changing `blender/props/printer.py`, the parts list or the blows (`src/render/printer.js`), or how parts come loose (`src/render/parts.js`, `src/render/physics.js`). `--check` writes nothing and exits 1 when the file is out of date; `src/render/printer.test.js` runs it. Any other argument exits 2.
