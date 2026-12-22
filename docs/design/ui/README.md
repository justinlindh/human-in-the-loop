# The interface design

How Human in the Loop's interface should look and work: cream, moulded pieces in a green frame, with a yellow loop round whoever is waiting on you. Everything in `screens/` and `sheets/` is approved.

| Folder | What it holds |
|---|---|
| `screens/` | Finished screens. A name starting with `small-` is a 1024x640 window, `phone-` is a phone, anything else is 1920x1080 or a sheet. |
| `sheets/` | The parts, group by group, with every state and size |
| `kit/KIT-RULES.md` | Which part to use when, and what never to do. Start here. |
| `kit/BUILD-FIRST.md` | How a raised part is made in CSS, and where things go on the main screens |
| `kit/tokens.css`, `kit/tokens.json` | Every colour, size, shadow and timing |
| `kit/icons/`, `kit/objects/`, `kit/OBJECTS.md` | Flat icons, moulded pictures, and what is still to draw |
| `kit/fonts/` | Baloo 2 and Barlow Semi Condensed, each with its licence: `.ttf` for drawing, `.woff2` (Western European letters) for the web |
| `boards/` | The FigCraft sources: `kit` (sheets, components, main screens), `title-and-founding`, `panels` (Products, People, Company) |

**When two files disagree, the higher one wins:** `KIT-RULES.md`, then the tokens, then the board, then a picture. Pictures are examples: names and amounts in them are made up. Fix whichever is wrong in the same change.

## Open and change a design

1. Get [FigCraft](https://getartcraft.com/apps/figcraft). Put it on your PATH as `figcraft`, or set `FIGCRAFT` to the app's file.
2. Run `tools/open.sh 7961 boards/kit.figcraft` in this folder. It loads the fonts, so nothing needs installing. (Tried on Linux only.)
3. Change it and save. If the letters look wrong, the fonts did not load: close the board and open it with `open.sh`.
4. Export the changed frame as PNG, turn it into WebP under 250 KB, and replace the picture of the same name.

Colours are variables, in the collection Colour. The Era collection has one mode for each era: set it on a frame to see that frame in 1990.

## For agents

Start the window in the background, then drive it with `tools/fig.py`. Paths are relative to this folder, and `exports/` is ignored by git.

```sh
F="tools/fig.py 7961"
$F :document.inspect '{"depth":1,"fields":["id","name"]}'   # the frames on the page, with their ids
$F :node.get '{"id":123,"depth":2}'                         # sizes, text, colours; boundVariables shows which token
$F component.list                                           # every part: "Kind=Main, State=Rest, Size=Desktop" is a button
$F variable.list                                            # every token on the board
$F :ui.render '{"path":"exports/name.png","scale":1,"ids":[123]}'
magick exports/name.png -quality 88 screens/name.webp
```

**To start a new design:**
1. Read `KIT-RULES.md`, then look at the nearest screen and the sheet for each part you need.
2. Copy `boards/kit.figcraft` to a new name, open it, and add a page: `$F page.add '{"name":"My screen"}'`.
3. Build it from the kit. Run a list of steps with `$F batch exports/steps.json`; it returns the new ids in order. `component` takes an id from `component.list`:
   ```json
   [{"command":"node.create","as":"screen","params":{"type":"frame","name":"My screen","x":0,"y":0,"width":1920,"height":1080,"props":{"fill":{"$var":"Colour/paper"}}}},
    {"command":"text.create","params":{"text":"Move to a bigger office?","x":32,"y":28,"parent":{"$ref":"screen"},"props":{"fontFamily":"Baloo 2","fontWeight":800,"fontSize":26,"fill":{"$var":"Colour/ink"}}}},
    {"command":"instance.create","params":{"component":123,"x":32,"y":100,"parent":{"$ref":"screen"}}}]
   ```
   Change a button's words on the text layer inside the instance: `$F node.set '{"ids":[124],"characters":"Look round"}'`.
4. Draw it at all three sizes with the hard cases: 14 people, four long choices, and "Pre-internet: Boxed Software" as the company name.
5. Render it, look at it at full size and at a third, and fix what is weak. Then save with `$F file.save`.

If a part is missing, add it to the kit first. Never set a colour or size by hand that a token already has. A new design is approved only when the owner says so; until then, keep it out of `screens/`.

Before committing a board, keep its embedded pictures small (WebP, no larger than they are shown at twice the size). Each board here is about 1 MB.
