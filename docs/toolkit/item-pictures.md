---
tool: `node blender/icons/items.mjs [--only couch,cat.notes] [--check]`
section: models
who: art
covers: blender/icons/items.mjs blender/icons/item-models.mjs blender/icons/topic-prints.mjs blender/icons/topics.py blender/icons/render_items.py blender/icons/items.json src/render/item-pictures.test.js
---
The pictures the interface shows, 128 px each: the furniture (`public/icons/items/<itemId>.webp`), and the product categories, research, training, product sizes and eras (`public/icons/topics/<kind.id>.webp`, listed in the `manifest.json` beside them). The eras are 256 px, because they are also shown large on the arrival card and framed on the office wall. Furniture is built by the game's own `buildPlacedModel` on the studio engine; the rest are small props that exist only as pictures, one function each in `blender/icons/topics.py`. All are rendered in Blender (Cycles, on the GPU under the render lock) in the interface kit's style: matt moulded plastic, no outline, lit from the upper left, seen a little from above, on a clear background. The whole set takes a minute or two. Needs Blender and ImageMagick (`magick`).

Run it with `--only <ids>` after changing a furniture model or a function in `topics.py`, and commit the picture and `blender/icons/items.json` with the change. That file keeps a fingerprint of what each picture was made from: the shape and colours of a furniture model, or the code and palette colours of a topic. `--check` renders nothing: it lists the pictures that are out of date and exits 1. `src/render/item-pictures.test.js` runs the check at release time and when a related script changes. A push that changes only a `.glb` runs no tests, so run `--check` yourself after rebuilding a furniture model.

`PICTURES` in `item-models.mjs` says which level each furniture picture shows: the simplest one that looks like the item's name. A new shop item needs a line there. A new category, research tool, training option or era needs a function in `topics.py`, named `cat_`, `research_`, `train_` or `era_` and its id. `VIEWS` in `render_items.py` and in `topics.py` turns flat things, such as a whiteboard, nearer to the camera.
