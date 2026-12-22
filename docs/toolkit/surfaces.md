---
tool: `python3 blender/surfaces.py [name ...]`
section: models
who: art
covers: blender/surfaces.py
---
Draws the tiling textures for the office's floors, walls, wainscot and desk mats into `public/models/surfaces/`, from the colours in `src/render/palette.js`. Run it after changing `slab`, `stone*`, `plank_*` or `deck_*`: those colours are baked into the image. The carpet, walls, panels and mats are grey shade maps that take their colour in the game, so changing a `carpet_*`, wall or team colour needs no redraw.

Names redraw just those (`wood deck concrete tile carpet block brick plaster panel mat`); an unknown one exits 1 with the list. Needs numpy and Pillow, not Blender. How many metres each texture covers is in `src/render/surfaces.js`.
