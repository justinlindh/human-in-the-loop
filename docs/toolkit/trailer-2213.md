---
tool: `bash scripts/reels/trailer-2213/render.sh <out> <shot ids>`, then `bash scripts/reels/trailer-2213/cut.sh <a|b> <shot dir> <audio cuts dir> <out.mp4>`
section: run
who: video
covers: scripts/reels/trailer-2213/shots.js scripts/reels/trailer-2213/render.sh scripts/reels/trailer-2213/cut.sh
---
The two trailer cuts for #2213: `a` is Human Resources, `b` is One Desk. `shots.js` is a capture manifest that takes items from the two main manifests, puts the same two founders into each save and hides the interface the story does not need. `render.sh` records one shot at a time, so a failing shot does not lose the rest; its log is `<out>/<id>.log`, and only the changed shots need filming again. Run it from a checkout of the release being filmed, holding a GPU render slot.

The shots of the finished cut `a`, and the commit on `main` each was filmed on. A build changes what a shot shows, so filming it again elsewhere can give a different take.

| Shots | Commit |
| --- | --- |
| `1-3-garage-opening`, `hire-garage`, `moment-user-test-clean`, `site-loop-move`, `goodbye-hq`, `site-loop-incident-clean` | `22c0b8169` |
| `5-1-first-launch` | `19ee8c4c7` |
| `million-hq` | `69e70deb1` |
| `printer-try1`, `printer-try2`, `printer-try3`, `printer-smash` | `3e544dab8` |
| `agents-arrive`, `agents-alone` | `200eb159d` |

To film one there, check out that commit and put this directory's current files over it. Before `200eb159d` the decision card's class is `.nx-card`, so change `.hud-card` to that in `shots.js`, or the cards show. `22c0b8169` also lacks the `NO_LOOPS` export that `shots.js` imports: copy its line from `scripts/capture-manifest.js`.

`cut.sh` holds the beat timings, the narrator's line starts and where the music bed drops out for the printer. The audio folder is audio's delivery: `A_human_resources/` and `B_one_desk/`, each with `line_NN.wav` and its music bed (`a` takes `music_resources_s42102_97.wav`, `b` takes `music_1_onedesk_s42000.wav`). `A_human_resources/` also holds `agents_at_70.wav` and `outage_at_33.wav`, each named for the second it plays at. Cut `a` also reads the printer lines from `vo2/picks/` beside the audio folder, and the failing printer's sound from `printer_2213/cut/` two levels up (`FAIL_FX` overrides it). `MILLION_FROM` sets where the million-dollar shot starts in `b`.
