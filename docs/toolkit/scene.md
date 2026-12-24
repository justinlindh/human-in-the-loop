---
tool: `node blender/checks/scene.mjs --out <png|mp4> ...`
section: run
who: art, reviewer
covers: blender/checks/scene.mjs blender/checks/patch-js.js blender/checks/week-gate.mjs tests/tools/week-gate.test.js tests/tools/week-gate-browser.full.test.js
---
One scene with one state change, as stills or a clip, from a mock or a seeded week, with `--patch` or `--patch-js` to set it up. The quickest way to show a specific moment. `--timeout` (300 s) bounds the run once it holds the render lock (the queue has its own limit, `RENDER_LOCK_WAIT`, exit 75); a caller's own time limit has to allow for both.

`--seed N --week W` plays W weeks with each open decision answered by its first choice and nobody else running the company, so many seeded games end early. `scene.mjs`, `dump.mjs` and `pose.mjs --scene` share one rule (`week-gate.mjs`): a game that ends before week W exits 2 and stderr names the asked and the staged week (`scene: seed 62 ends at week N (runway), before week 40; ...`). `--accept-last-week` stages the week the game ended at instead, with a warning. A `--week` that is not a whole number exits 2. For a late week with a living company, use `dump.mjs --week W` (a bot plays it) or an indexed moment (`--moment`).

Before the first frame and after the patch, the tool waits for the models the state's era and radio need, so a busy machine can't give a picture of an office that isn't built or dressed yet. A harness script that changes the state itself calls `await window.__assets()` before stepping.

`--patch-js` (here, in `dump.mjs` and `onscreen.mjs`, and the stage scenarios' `setup` and step bodies, all through `blender/checks/patch-js.js`) is the body of an async function with `S` and `R`: it can `await import('/src/render/checks.js')` (a setup helper), and the still, `--focus-on`, `--crop-around` and `--report` wait for it to finish; `window.__advance(n)` steps the world without drawing, as the setup helpers expect.

The harness holds `performance.now()` still between frames. A busy-wait on it inside `--patch-js` never ends. To test code that reads the wall clock, shift it instead: `const f = performance.now.bind(performance); let off = 0; performance.now = () => f() + off;`, then `off += 2000` between the steps. `R` in `--patch-js` is the page's renderer; `--report` doesn't see it, so store what you need on `window` first (`window.__R = R`).
