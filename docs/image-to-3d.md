# Image to 3D

TRELLIS.2 turns one drawing into a coloured 3D model on a local GPU. It is not part of this repo and no build step needs it. The team's shared notes (`image-to-3d-trellis`) say where it is installed and give the command.

## When to use it

- For a quick 3D reference from a sketch: proportions, the sides the drawing doesn't show, or a few shapes to choose between. Then build the prop as a Blender script, like any other.

## When not to

- For characters or anything that animates. They have to fit our rig, poses and hats.
- For objects with painted detail, such as windows, labels and screens. Colour borders aren't part of the shape, so they go ragged at a game-size triangle count.
- To skip the Blender script. At the same triangle count, our scripted props look cleaner.

## Input

Your own drawing of one object on a transparent background, from a three-quarter view, in flat, clear colours. The model copies the drawing closely, lumps included. No photos, brands or other games' art.

## Licences

- **TRELLIS.2:** MIT, code and weights.
- **DINOv3**, its image encoder: Meta's own licence. It allows commercial use and puts no limit on the output. Anyone who shares the DINOv3 files must pass its licence on, so never commit or upload the weights. Don't use an ungated copy.
- **nvdiffrast and nvdiffrec:** non-commercial. TRELLIS.2's own setup script asks for them; leave them out.
- **RMBG-2.0**, the background remover TRELLIS.2 loads by default: non-commercial. Replace it with a stub that does nothing, and don't download it. That is why the drawing needs a transparent background.
- **TripoSG:** for trials only, never for anything that ships. The project says MIT, but it contains code under licences that don't allow use of the output in some countries.
- **Any other model:** check the licence of the code, the weights and every helper it downloads before trying it. "MIT" on a project page often doesn't cover all three.

A PR that ships a shape generated this way says so, and needs the owner's OK first.
