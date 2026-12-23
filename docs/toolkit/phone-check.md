---
tool: `node scripts/phone-check.js [--devices ...] [--checks or --only ...] [--failed] [--list] [--jobs 4]`
section: browser
covers: scripts/phone-check.js
---
The `fit` case is the desktop one: at 1000 to 1920 px wide it fills the top bar with the longest values (boxed era, long company name, three-digit meters, a weekly change, paused), saves that company, and fails when any text, icon or bar spills out of a top-bar tile or a title button. Run it on a top bar or title screen change (`--only fit`).

The `next` case opens the new interface (`?ui=next`) with the longest HUD, an open outage and a question, and fails when a menu button, speed key, needs list, outage card button or choice is covered or off screen, or the top bar spills or sits under the keys.

Plays the real game on phone and tablet device descriptors (iPhone 14 portrait and landscape, a 360x800 Android, iPad Mini; also iPhone SE and Android landscape, and desktop for layout) with real multi-touch, and fails on anything that blocks play by finger: pinch zoom and pan, HUD overlaps, panels and decision cards that don't fit or can't be tapped, toasts, tap placement, pinch-safe taps, Yak expanding and maximizing without covering the HUD, and audio unlock under an iOS-like gesture rule. Screenshots go to `--out` (default `shots/phone/`). Run it on any change to the HUD, panels, camera input or audio unlock. `--query mock=hq` exercises all nine panels. Local CI runs it (step `phone-check`, on a GPU slot) when a PR touches `src/ui/`, `src/audio/`, `index.html`, `src/main.js`, `src/quality.js`, or the render code that takes pointer input or picks (`src/render/build.js`, `camera.js`, `index.js`); the main guard runs it hourly on main.

The `founding` case opens the company screen from the title and changes each founder by tap, before and after "Color and more", then picks years on the timeline by tap; it fails when a Swap, Back, a card key or the name field is covered, or a key on the card is cut off. It runs on the touch devices, and a default run adds `iphone-se-land`.

The `saves` case fills every save slot (long names, a finished company, one from another build) and fails when a key on the title or in Save files loses an edge, its lip or its focus ring to the scrolling list around it. A default run adds `iphone-se-land`.

The `score` case shows the end-of-run screen with six ending lines and fails when a button is covered or off screen, the card scrolls with no "More below" mark (or keeps it at the bottom), or the last line stays under the buttons. Run it on a score screen change (`--only score`). A default run adds `iphone-se-land`.

The `yakdecision` case opens the big Yak, raises a decision, checks the card is on top, answers it and checks the clock runs again; it also checks the minimize button is 44 px.

The `yakcard` case opens the small Yak, raises a decision and checks that on a phone the card is as tall as it is with Yak folded, and that Yak is open again once the card is answered.

The `nextskip` case stages a launch, an outage and a training scene in the new interface and fails when Skip is off the screen, under something, or its caption covers a warning. It then puts a long and a short small question in the chat with a product down, at phone, tablet and desktop sizes, and fails when a reply, the unanswered line or the red warning cannot be seen, or a short question's words are cut. The `nextmenu` case (desktop) fails when any of the new interface's five menu buttons lies under something, from 1100 to 1600 wide, with a side panel open or not. The `skip` case also checks caption ownership during overlapping moments, queued warning suppression and release, and ending spotlights when the player opens Staff. The cases that touch a person or an item in the scene (`skip`, `taps`, `placement`) first wait up to 60 s for the renderer to have people in the office, which happens once the models have loaded; if nobody appears they fail with "nobody was in the office after 60 s". A tap on a person that opens nothing reports what was under the finger.

Every check scrolls only boxes a finger can scroll (`overflow: auto` or `scroll`) and taps a point on the screen, so a control cut off inside an `overflow: hidden` box fails. A tap waits until its target is in the page, still between two drawn frames and on top at its middle, for up to 60 s, so a busy machine only slows a case down. A target that stays covered, hidden or disabled for 5 s and 30 frames fails then, and the case's line ends with `taps that failed:` naming each target and why. Pauses of 200 ms or more also wait for three drawn frames.

A game that doesn't load within 90 s gets one retry; if it still doesn't, that check fails with "game didn't load, twice" and the run moves on to the next one. The long-toast case clears any open cards (and keeps the clock stopped) before it taps, and polls for the opened toast instead of waiting a fixed time.

`--jobs <n>` (default 4) runs that many device and check pairs at once, each job in a Chromium of its own against one dev server; every pair still gets a fresh browser context, and the output, `last-run.json` and `--failed` read exactly as a one-job run (`--jobs 1`).

Fix loop: the full run is 40 device and check pairs, so while fixing run one case or the ones that failed. `--only <check[,check]>` is `--checks`; `--devices` narrows the devices; `--failed` reruns only the device and check pairs that failed in the last run (recorded in `<out>/last-run.json`, updated by every run, so a pair that passes drops off and one that isn't rerun keeps its record); `--list` prints the check and device names. A single case on one device takes about three seconds. Run the whole thing once before pushing.

A clean full run is recorded in the check cache (`blender/checks/cache.mjs`) with every file its pages requested (UI, CSS, audio, render, sim, models, fonts, `index.html`) and the script's own imports. The key adds the GL mode, Node, the installed Playwright, Chromium, three and vite, and the page shell. A rerun skips, before taking a GPU slot, while all of those are unchanged. It prints `phone-check: skipped, reusing the clean pass recorded at <commit>` and makes no new screenshots. A narrowed run (`--failed`, `--devices`, `--checks`, `--only`, `--query`) never skips or records. `HITL_NO_CHECK_CACHE=1` forces a run.
