---
tool: `node src/audio/loop-seams.mjs [name filter]`
section: run
who: audio
covers: src/audio/loop-seams.mjs
---
Measures where every looping asset in `src/audio/assets.json` wraps, in the `.ogg` and the `.m4a`, with the same seam smoothing the game applies to the decoded buffer (`src/audio/seam.js`). Run it after adding or re-cutting a loop; a test runs it over every loop.

Each line gives the step from the last sample to the first as the file decodes, the step as the game plays it, and the largest ordinary step within 5 ms of the seam. A loop fails when a decode is longer or shorter than its loop end (encoder padding left in) or the played step is out of scale with its surroundings (`BARS` in the file). Exit 1 is a failure, 2 a filter that matches nothing. It needs `ffmpeg` on the path, and decodes as ffmpeg does, not as a particular browser does.
