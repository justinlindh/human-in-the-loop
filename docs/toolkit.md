# Toolkit

Every tool the team uses, what it's for, and who reaches for it: `npm run toolkit` prints them as tables by section, from one file per tool in `docs/toolkit/` (`npm run toolkit -- --grep <word>` prints one short line per match with the path of its entry, `--full` with it prints the whole entries, `--section <s>` one section). Each script's header comment has the full usage; the toolkit is the map. A PR that adds, removes or changes a tool adds or edits that tool's own file, `docs/toolkit/<name>.md`, in the same PR: a header of `tool`, `section`, optional `who` and `covers` (the files it documents), then what it does. Local CI's `toolkit` step fails when a script or check has no entry. This page has the guidance around the tools, which changes rarely.

## When you need to...

| Task | Reach for | Page |
|---|---|---|
| Know what a shot will show (cards, pending decision, clock, prop and people boxes, camera) before recording it | `onscreen.mjs --moment '<query>' --frames 0,60` | [onscreen](toolkit/onscreen.md) |
| Know where a person will stand or walk, or what blocks a tile | `dump.mjs --moment '<query>'`, then `dump-query path <id>` or `nav <x,z>` | [dump](toolkit/dump.md) |
| Know whether a face, prop or person reads on screen, and what hides it | `R.probe(id)` (a staff id, `'visitor:0'`, or a prop; reports `occluder`), `R.probeViews(id)`, `dump.mjs --views 0,1,2,3` then `dump-query visible <thing>` | [probe](toolkit/probe.md), [dump](toolkit/dump.md) |
| Know why a moment didn't start or was cut short | `dump.mjs --trace`, `dump-query trace <id>`; a failing `loop.mjs` or `clip.mjs` case prints the worst actor and their trace on its own | [dump](toolkit/dump.md), [loop](toolkit/loop.md), [clip](toolkit/clip.md) |
| Say who owns a PR and what is asked of it now, or see it for every PR | `scripts/pr-owner.sh <pr> --owner <name> --ask "..."`, `scripts/pr-status.sh` | [pr-owner](toolkit/pr-owner.md), [pr-status](toolkit/pr-status.md) |
| See who used how many tokens in the current window | `npm run usage` (`--hours`, `--since`, `--json`) | [usage](toolkit/usage.md) |
| Jump to any event or moment in a real game | `node scripts/events/find.js <event>`, then `--moment '<query>'` or `--snapshot <path>` on a tool | [events](toolkit/events.md) |
| Check a moment plays through the real game loop, or the spotlight hold | `blender/checks/loop.mjs` (queries, `party:<decision>`) | [loop](toolkit/loop.md) |
| Tune a pose or gesture on numbers, without rendering (a hand reaching an eye or brow, the face's angle to the camera) | `node blender/checks/pose.mjs --gesture <name> --under <anim> --expect '...'`, `--root <worktree>` | [pose](toolkit/pose.md) |
| Check a bubble or emote doesn't cover a face, and who hides whom, in a staged scene | `node blender/checks/pose.mjs --scene --moment '<query>' --who <ids> --expect 's3:faceCovered<=0.1'` | [pose](toolkit/pose.md) |
| Estimate the extra time spent watching spotlights | `node scripts/pace.js --weeks 1040 --speed 1` | [pace](toolkit/pace.md) |
| Measure visible cards, toasts, prompts and pushed panels on the real browser clock | `node scripts/pace.js --browser --seed 1 --speed 1 --weeks 156 --out shots/pace-browser` | [pace](toolkit/pace.md) |
| Check a moment reads on screen | `stage.mjs --only=<moment>`: every staged role needs a spec; `known: <issue>` excuses a failure only while the issue is open | [stage](toolkit/stage.md) |
| Check nothing overlaps, floats, leaves the room or clutters the screen | `sweep.mjs`, `clip.mjs --only=<pattern>` | [sweep](toolkit/sweep.md), [clip](toolkit/clip.md) |
| Iterate on one moment without half-edited runs | `npm run gates -- --moment <kind>` | [gates](toolkit/gates.md) |
| Record a clip or still through the real game | `npm run capture` (camera keyframes, per-item size and fps) | [capture](toolkit/capture.md) |
| Make reels and landing page media | `scripts/reels/` (the kit and `docs/reels.md`), `npm run feature-media` | [reels guide](reels.md), [feature-media](toolkit/feature-media.md) |
| Shoot and check a landing page change before a site PR (full pages at 1440 and 390, each loop's card, posters that match their loop's first frame, console errors, sideways scroll) | in the site repo, `npm run preview` (`scripts/preview.mjs`); run it under `scripts/with-render-lock.sh` from this repo | site repo README |
| Keep the feature inventory in step with the data | `docs/features/`, `node scripts/features-ids.mjs` | [features-ids](toolkit/features-ids.md) |
| Change a golden image or the sweep baseline | commit it, then `scripts/baseline-media.sh <pr>` posts before/after media, which the reviewer judges the change from | [baseline-media](toolkit/baseline-media.md) |
| Gate, review and merge a PR | `npm run smoke` before pushing; GitHub runs `smoke` and `commits`, the reviewer posts `review` (`scripts/review-verdict.sh`), `scripts/pr-status.sh` shows where PRs stand; the full suite runs at release | [smoke](toolkit/smoke.md), [auto-ci](toolkit/auto-ci.md), [pr-status](toolkit/pr-status.md), [review-verdict](toolkit/review-verdict.md), [release](toolkit/release.md) |
| Know what the Claude Code hooks refuse, and record an agreed cross-lane edit | the bash and lane guards; an exception goes in `$(git rev-parse --git-dir)/hitl-lane-allow` | [bash-guard](toolkit/bash-guard.md), [lane-guard](toolkit/lane-guard.md) |

The machine is shared by every lane's CI. Wrap long runs in `timeout`, `nice -n 10` heavy ones, and run any headless browser work under a render lock. For a command that takes a render lock, give the limit to the lock (`scripts/with-render-lock.sh --gpu --timeout <s> <command>`): a `timeout` around it counts the queue for a slot as run time. Stop processes by PID, never with `pkill -f` or `pgrep -f`.

Scene pose checks measure `faceVisible` at seven named facial surface landmarks on each requested frame, with its own occluder; `bodyVisible` retains the separately cached whole-character probe. `faceCovered` and `facePx` describe the projected drawn-head rectangle. See [pose metric definitions and limitations](toolkit/pose/measures-scene.md). Scene JSON also exposes canvas-relative drawn-head and anatomical left/right hand bounds, plus identified label/emote rectangles and explicit clipping/null semantics; see [projected scene JSON](toolkit/pose/scene-json.md). `pose.mjs --scene` plays on the studio engine, about a second with no browser or render slot, and draws nothing. A request that reads label rectangles (a `faceCovered` rule, a bubble cover), loads a snapshot or moment, or passes `--browser` or `--render-reference` runs in a harness page instead; the engine's `faceCovered` and `coveredBy` are null. Scene pose checks require every selected subject at every requested frame. Run `pose.mjs --scene` from the checkout being measured; it rejects a differing `--root`.

For held-prop contact and penetration, use scene pose rules `heldGap`, `heldHeadDepth` and `heldTorsoDepth` with `--every 1` through the entire carry and hold. See [pose](toolkit/pose/scene-held.md) for units and missing-prop behavior.

## GPU or software GL

Headless browsers render on the GPU by default: `scripts/lib/gl.js` picks the mode (`--software` or `--gpu`, else `HITL_GL=software|gpu`, else the GPU) and every launcher prints it as `<tool>: GL <mode> (<renderer>)`. A run that asked for the GPU and got software GL fails instead of silently burning CPU; set `HITL_GL=software` on a machine without one.

Software GL (SwiftShader) renders on the CPU, often at many times the CPU cost. Use it only where it's needed: the GitHub runners, which have no GPU (the workflow sets `HITL_GL=software`); and runs that stand in for a weak device. The render locks (`scripts/with-render-lock.sh`, in the toolkit's CI internals) keep heavy browser work queued instead of piled onto the machine.

## Claude Code hooks

The repo's `.claude/settings.json` runs the hooks in `scripts/hooks/claude/` for every session here (their entries are in the toolkit's hooks section). Each matches cheaply before doing any work, takes a few milliseconds, and lets the action through if the hook itself fails, so a broken hook never blocks work.

## Render checks

All run through `blender/checks/harness.mjs`: a seeded page with a frozen clock, stepped frame by frame, so results depend only on the code. Two traps when writing a check: three.js takes a UUID from `Math.random` for every object it makes, and the page's `Math.random` is the game's seeded stream, so tool code that makes three.js objects mid-run (a crop, an overlay, a camera copy) runs inside `window.__tool(fn)`, which gives it a stream of its own; and `window.__sample(n)` runs complete render updates with no final draw after the caller initializes draw resources via `__settle`; `R.advance()` never refreshes world matrices, so step without drawing through `window.__advance(n)`, which does. The game's own frame (sim clock, UI) never runs by itself: its animation-frame callbacks queue in `window.__rafQ`, and a check that needs the UI calls them (as `onscreen.mjs` does). They render on the GPU, golden included. Local CI, which a release runs, runs clip (with and without the rig), standup, loop and the sweep (fast mode) side by side as `render-checks` on one GPU slot, and golden as `golden` on a GPU slot of its own.

### Writing a readability spec

Every new character moment ships with one. Three places change:

1. **Tag the actors (`src/render/moments.js`).** Give the moment's `r.temp` a `stage` record: `{ beat, role, target, held, source }`.
   - `beat` names the part of the moment playing now (`'read'`, `'fan'`); update it from the temp's `tick` as the moment moves on. While the actor walks, `staging()` reports `'walk'` on its own.
   - `target` is what they deal with: a `Vector3` or an `Object3D` (its box centre is used).
   - `held` is a prop in their hand (an `Object3D`).
   - `source` is an effect whose sprites should sit between them and the target (smoke).
   - `role` tells actors of one moment apart (the printer's `'carrier'` and `'bat'`). Every actor is sampled each frame, and a spec with a `role` reads only that role's samples.
   - Add the moment's name to `KINDS`, so the check knows the build plays it.
   - Actors who aren't staff (the visitors) are listed by the moments module's `extras()` as `{ id: 'visitor:0', char, stage }`; `staging(id)` and `R.probe(id)` take those ids, and the check samples them too.
   - The office robot as the actor (it serves at a waffle party, plays DJ at a music night): a scenario with `robot: true` samples it as role `'robot'`, its beat the party role (`'serve'`, `'dj'`) once at its post, with `robotVisible`, `robotFaceCam` and `robotFaceTarget`.
   - Every role the moment stages needs a spec; `stage.mjs` fails a role with none.
2. **Set it up (`SCENARIOS` in `blender/checks/stage.mjs`).** A mock query, a state `patch` that starts the moment (usually a `pendingDecision` with a `stage` prop), and how many seconds to watch. `steps: [{ at, js }]` runs a script with `S` and `R` at frame `at`, for a moment that starts on a later event (the printer's `decisionResolved`).
3. **Say what reading means (`SPECS` in the same file).** A spec that fails because of a staging bug nobody has fixed yet lands with `known: <issue>` on the failing rules (`{ ...share(...), known: 601 }`) and an issue naming the numbers; the fix removes the marker. One entry per beat, `'<moment>.<beat>': { moment, beat, role?, rules }`. Most rules are shares: `share(metric, want, sample => condition, minShare)` passes when enough of the beat's frames meet the condition. Custom rules are `{ metric, want, test(beatSamples, allSamples) -> value, pass(value) }`.

What `R.probe(id)` measures per frame (`src/render/probe.js` has the full list):
- `gaze.hit`: what the line of sight from the eyes meets first: `'held'`, a staged prop id, a placed item id, `'furniture'`, `'floor'`, `'wall'` or `'none'`.
- `targetAngle`: degrees between the face's direction and the target.
- `faceCam`: degrees between the face's direction and the camera. The face reads within about 60 to 70.
- `visible`: the share of the body the camera sees unblocked, walls and wall stubs included; `occluder` names what hides most of the rest (a staff id, `'prop <kind>'`, `'<id> <item>'`, `'column'` or `'wall'`).
- `fadeOver`: faded columns in front of the character whose screen box meets theirs.
- `held.dist`, `held.ahead`: the held prop's distance from the eyes, and its angle off the face.
- `handsRel`: the hands relative to the eyes in the face's heading. `stage.mjs`'s `motion()` turns them into a gesture's frequency and amplitude (fanning is fast and small; a wave is slow and wide).
- `lean`: metres the head sits ahead of the feet toward the target (negative means away).
- `between`: `source` sprites near the line from the eyes to the target.
- `headY`, `eyes`, `forward`, `anim`.

`stage.mjs` turns the moment camera off (`hitl:cameraSettings`), so every spec reads the default and the turned view as a player would set them; a moment that should follow its actors does so through `momentcam.js`, which players can switch off.

Run `node blender/checks/stage.mjs --only=<moment>` while staging (under the render lock), and fix the staging until the table passes before recording clips. A turned view matters: staging that picks a spot relative to the room rather than the camera usually fails there.

## Performance

The machine and the GPU are shared, so single numbers are noisy. Trust relative numbers from one interleaved run, and treat renderer counts (calls, triangles, programs) as exact.

## Team process

| What | Where |
|---|---|
| Lanes, owned paths, and who to message | `CLAUDE.md`, Team |
| State shape, events and actions | `src/contract/contract.md` (team-lead edits it) |
| Game design and the build plan | `docs/superpowers/specs/` and `docs/superpowers/plans/` |
| Voice and humor | `docs/superpowers/specs/2026-09-24-humor-notes.md` |
| Role briefs and skills | `.claude/agents/` and `.claude/skills/` |
| Ideas and priorities | GitHub issues labelled `idea` with `when:*`, ranked in #6. `tooling` marks toolkit work, and `fork-idea` marks separate projects. |
| Anything the user must see or decide | Send it to team-lead with the media; team-lead puts it on the user's review desk. |

For a staged actor or prop that keeps landing at the same fallback, inspect `R.debug.spots[moment][search]`. `src/render/spots.js` supplies the shared `pickSpot(center, { ring, needs, checks, score, fallback })` search: caller-owned geometry checks return true or a rejection reason, ordered rings or explicit candidates define the search, and the lowest finite score wins when supplied. Moment searches provide `clear`, `chairClear`, `inView`, `noColumn`, and `bothViews` checks; `bothViews` tests the current camera direction and one quarter turn. Existing scenes choose the requirements they need. The dump records the candidates and prints rejection summaries; staging failures print those summaries too.
