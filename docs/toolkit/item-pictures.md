---
tool: `node blender/icons/items.mjs [--only couch,desk] [--check]`
section: models
who: art
covers: blender/icons/items.mjs blender/icons/item-models.mjs blender/icons/render_items.py blender/icons/items.json src/render/item-pictures.test.js
---
The furniture pictures (`public/icons/items/<itemId>.webp`, 128 px, shown at 64 and 48). Each item is built by the game's own `buildPlacedModel` on the studio engine, then rendered in Blender (Cycles, on the GPU under the render lock) in the interface kit's style: matt moulded plastic, no outline, lit from the upper left, seen a little from above, on a clear background. All 24 take well under a minute. Needs Blender and ImageMagick (`magick`).

Run it with `--only <ids>` after changing a furniture model, and commit the picture and `blender/icons/items.json` with the model. That file keeps a fingerprint of the shape and colours each picture was made from. `--check` renders nothing: it lists the pictures whose model has changed since and exits 1. `src/render/item-pictures.test.js` runs the check, so a changed model without its new picture fails the tests.

`PICTURES` in `item-models.mjs` says which level each picture shows: the simplest one that looks like the item's name. A new shop item needs a line there. `VIEWS` in `render_items.py` turns flat things, such as a whiteboard, nearer to the camera.

The product category, research, training and size icons still come from `blender/icons/render_icons.py`.
