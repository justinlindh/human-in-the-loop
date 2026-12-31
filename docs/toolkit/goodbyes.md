---
tool: `blender/checks/goodbyes.mjs [--office=2.3] [--view=0] [--staff=<id>] [--people=2] [--jobs=N]`
section: render
covers: blender/checks/goodbyes.mjs
---
Whether the player sees someone wave goodbye before a course, and sees them in the scene when they are back. art runs it after a change to the goodbye spot (`wavingSpot` in `moments.js`), the training scene, who waits for whom while walking, or furniture placement.

It plays the `sensible` bot from seed 1 on until some game has reached every office size (`<stage>.<expansions>`, so `0.0` is the garage and `2.3` the biggest HQ), and fails when twelve games don't. It takes each size as it was in its last weeks, fully furnished, and in each one sends `--people` staff on a course from each of the four sides. Every fifth frame of the wave and of the scene it measures how much of the person the camera sees (`R.probeViews`) and keeps the worst. It runs on the studio engine, one Node process per office and side, `--jobs` at once (default half the cores the run may use, 8 at most), with no browser or render slot.

An office passes when at least 75% of its goodbyes and returns are clearly seen (90% or more of the person at the worst moment) and nobody is hidden (under 50%, or a wave or scene that never played). `--view` and `--staff` leave out the 75% rule, since one side or one person is too few for a share. Everyone below 90% is listed with what stands in front. People on a sabbatical or working from home are left out: they have no goodbye to wave.

A script of your own that measures what the camera sees must call `R.render(dt, { draw: false })` every step: only `render()` tilts the camera overhead and turns it, and the game picks its spots with the same camera.

Exit 0 is a pass, 1 a failure, 2 a bad argument.
