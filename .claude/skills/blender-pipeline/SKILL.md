---
name: blender-pipeline
description: How to script Blender headlessly to build furniture, props, characters and interface pictures for Human in the Loop, and export them to glTF. Use when creating or changing anything under blender/ or public/models/, or when a .glb looks wrong in the game.
---

# Blender pipeline

Everything is scripted and headless; nobody opens the Blender UI. Blender 5.2 or newer, on the PATH as `blender`. The look comes from the `art-direction` skill: few, fat, rounded parts in matt palette colours.

## Layout

| Path | What it holds |
|---|---|
| `blender/items/<id>.py` | Shop furniture. One script writes levels 1 to 3 as `<id>_l1.glb` to `<id>_l3.glb`. |
| `blender/props/<name>.py` | Everything else that stands or is held: chairs, moment props, era pieces. One script may write several models. |
| `blender/characters/` | `chibi.py` (the kit of body parts, hair and clothes), `chibi_rig.py`, `pets.py`. |
| `blender/lib/` | Shared helpers, below. |
| `blender/surfaces.py` | Tiling textures for floors, walls and desk mats. Plain Python with numpy and Pillow, not Blender. |
| `blender/icons/` | Pictures for the interface: furniture from the game's own models, and the small things in `topics.py`. |
| `blender/sheets/contact_sheets.py` | Contact sheets for looking at a model. |
| `public/models/*.glb` | The output, committed, so the game runs without Blender. |

## Helpers in `blender/lib`

Scripts start with `sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))`.

- **`common.py`:** `reset`, `box`, `cyl`, `lathe`, `prism`, `torus`, `uvsphere`, `plane`, `mat`, `soften` (bevel), `place`, `join`, `parent`, `require_parts`, `export`, `tier_path`.
- **`soft.py`:** the furniture's look. Shapes: `slab`, `front`, `pad` (stuffed cushion), `pipe` (bent tube), `leaf`, `outline`, `crisp`. Whole pieces to reuse: `desk`, `couch`, `armchair`, `bookshelf`, `rack`, `monitor`, `laptop`, `framed_board`, `counter`, `mug`, plants. Look here before modelling something again.
- **`sculpt.py`:** soft organic shapes as blended solids. Make a `Field(lo, hi, voxel)`, `add` and `cut` shapes with a blend width, then `mesh(name, triangles, material)`.
- **`body.py`:** the character's measurements, for clothes, hair and glasses that must fit.
- **`era.py`** and **`kit.py`:** lettering and period pieces, and the plainer furniture builders.

Builders take a name prefix and a placement, and return the static parts for `join`. Screens and LEDs are named objects of their own and are not returned.

## Build one model

```bash
blender -b --factory-startup -P blender/items/nap_pod.py -- --out <scratch>/nap_pod.glb
```

An item script turns that path into `nap_pod_l1.glb` to `_l3.glb`. Build into a scratch folder and copy in only the levels you changed, so untouched models stay byte for byte the same.

`npm run models` (`scripts/build-models.sh`) builds everything and stops at the first failure. Scripts that use `sculpt.py` take minutes, so it skips one whose script and `blender/lib` haven't changed since the hash in `blender/sculpted.sha256`. `FORCE=1` builds them all.

## Conventions

- **Units and axes:** 1 unit is 1 metre. Z is up and the front faces -Y. The exporter converts to Y up; don't rotate by hand. A desk is about 1.3 x 0.7 x 0.62 m, a person about 1 m tall.
- **Origin:** the centre of the footprint, at floor height. Levels of one item share a footprint, with the back edge near y = +0.5 so it can stand against a wall.
- **Colours:** name a palette colour from `src/render/palette.js`, as in `box(..., 'wood_honey')`. The material is exported as `pal_wood_honey` and the game swaps in its shared material by that name (`paletteMaterial` in `src/render/materials.js`). Other Blender material settings never reach the game. Glowing and see-through slots such as `screen`, `led`, `lamp` and `glass` are listed there too.
- **Names:** the renderer finds screens, LEDs, lids and moving parts by object name, so keep them stable. `require_parts([...])` fails the build when one is missing.
- **One draw:** `join` all static parts into one object named after the model. Only parts that move, glow or change stay separate, because each one can cost a draw call.
- **Tall items:** `split_tall` in `soft.py` makes a `<model>_tall` part that the office takes down when its back is to the camera. A `<model>_legs` part shows only when no wall is right behind.
- **UVs:** `export` removes them, except on objects it knows need them (`UV_SUFFIX` and `UV_EXACT` in `common.py`). Add the name there if a new screen or label shows a texture.
- **Randomness:** always seeded, so a rebuild gives the same file.

## Triangle budgets

`export(budget=...)` prints `MODEL <name>: <count> tris` and exits 2 when over. `HITL_TRIS=1` lists the count of each part.

- Props: 3,000 unless the script says otherwise. Shop items have a `BUDGET` for each level, usually 3,000, 4,000 and 6,000.
- Characters: the budget in `chibi.py` covers the whole kit, and a person wears only a few of its parts.
- Low quality loads lighter character kits: an `--out` ending in `_low.glb` cuts every sculpted part to about two thirds. `--detail <share>` sets the share by hand.

A model within its budget can still push a crowded office over the scene's limits, so check those too (below).

## Check it

1. The script exits 0. Read its `ZFIGHT` lines: two faces in one plane flicker in the game.
2. Look at it from five sides: `blender -b --factory-startup -P blender/sheets/contact_sheets.py -- --models <folder> --out <scratch> --only nap_pod`, then Read the PNG.
3. Look at it in the game with `npm run snap`, from the turned camera too, in day and night light, and judge it with the art-direction checklist.
4. If people sit, lie, stand at or hold it, run its cases: `node scripts/studio/clip.mjs --group <name>`. For a held prop, use `pose.mjs`.
5. **Retake its picture:** `node blender/icons/items.mjs --check` lists furniture whose shop picture is out of date, and `--only <id>` retakes it. A push that changes only a `.glb` runs no tests, so run the check yourself.
6. Golden images change with the model: `golden.mjs`, then post the before and after with `scripts/baseline-media.sh`.
7. Draw calls and triangles for whole scenes: `scripts/perf/bench.js`, then `budget.js --counts-only`.

`npm run toolkit -- --grep <word>` has the details of each tool.

## Interface pictures

`blender/icons/items.mjs` renders furniture from the game's own build of the item. Things that exist only as pictures, such as product categories and training programs, are one short function each in `blender/icons/topics.py`. See `docs/toolkit/item-pictures.md`.

## Gotchas

- Always pass `--factory-startup`, so a personal setup can't leak into a build.
- Apply scale before a bevel, or the edges come out uneven. `box` and `cyl` do.
- A big flat face without a bevel looks smudged, because its shading blends round the corners. Use `crisp`, or give it a bevel.
- See-through parts sort badly inside each other. Keep glass to one simple shell, and check that nothing solid pokes through it.
- Black faces in the game mean flipped normals: `bmesh.ops.recalc_face_normals` before export.
- Using a palette colour on a new model can change the order in which surfaces are drawn, since materials draw in the order they were made. If a scene gets slower without more triangles, look there first.
- A Blender version other than the one the committed models came from rewrites every `.glb`. Commit only the models you meant to change and restore the rest.
