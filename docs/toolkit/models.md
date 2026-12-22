---
tool: `npm run models` (`scripts/build-models.sh`)
section: models
who: art
covers: scripts/build-models.sh
---
Rebuilds `public/models/*.glb` from the Blender scripts, headless. Reports z-fighting and renders five-view contact sheets into `shots/sheets/` for review.

One model at a time, while working on it: `blender -b --factory-startup -P blender/props/<name>.py -- --out public/models/<name>.glb` (an item script writes its three levels from `<item>.glb`), then `blender -b --factory-startup -P blender/sheets/contact_sheets.py -- --models public/models --out <dir> --only <name>`.

Shared pieces live in `blender/lib/`: `soft.py` has the office's rounded furniture (boards, leaves, bent tubes, monitors, plants, coffee gear), `sculpt.py` the blended solids it is built with, and `kit.py` the plainer pieces the other props still use. A newer Blender rewrites every `.glb` it exports, even ones whose script did not change, so commit only the models you meant to change.
