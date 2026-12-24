---
tool: `bash scripts/reels/trailer-2213/render.sh <out> <shot ids>`, then `bash scripts/reels/trailer-2213/cut.sh <a|b> <shot dir> <audio cuts dir> <out.mp4>`
section: run
who: video
covers: scripts/reels/trailer-2213/shots.js scripts/reels/trailer-2213/render.sh scripts/reels/trailer-2213/cut.sh
---
The two trailer rough cuts for #2213: `a` is Human Resources, `b` is One Desk. `shots.js` is a capture manifest that takes items from the two main manifests, puts the same two founders into each save and hides the interface the story does not need. `render.sh` records one shot at a time, so a failing shot does not lose the rest; its log is `<out>/<id>.log`, and only the changed shots need filming again. Run it from a checkout of the release being filmed, holding a GPU render slot.

`cut.sh` holds the beat timings, the narrator's line starts and where the music bed drops out for the printer. The audio folder is audio's delivery: `A_human_resources/` and `B_one_desk/`, each with `line_NN.wav` and its music bed. Cut `a` also reads the printer lines from `vo2/picks/` beside the audio folder, and the failing printer's sound from `printer_2213/cut/` two levels up (`FAIL_FX` overrides it). `MILLION_FROM` sets where the million-dollar shot starts in `b`.
