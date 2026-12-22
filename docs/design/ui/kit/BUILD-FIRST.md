# The first playable screen: an ordinary week and a question

**Look at:** `ordinary-week`, `question`, `small-question` and `phone-week-and-question` in `../screens/`. Parts and their states are in `../sheets/`, 02 to 06; the board is `../boards/kit.figcraft`.
**Take from:** `tokens.css` (every value), `objects/` (12 pictures, 37 KB, each at twice its shown size; `objects.json` has the sizes). Fonts: Baloo 2 and Barlow Semi Condensed Bold, both SIL Open Font License, in `fonts/`.

## How a raised part is made
```css
.raised { background: var(--gloss), var(--paper); border-radius: var(--radius-button);
  height: calc(var(--size-hit) - var(--edge-button)); margin-bottom: var(--edge-button);
  box-shadow: var(--rim), 0 var(--edge-button) 0 var(--paper-edge), var(--cast-s); transition: transform var(--move-release), box-shadow var(--move-release); }
.raised:active { transform: translateY(calc(var(--edge-button) - 1px)); box-shadow: 0 1px 0 var(--paper-edge); transition-duration: 80ms; }
```
Low quality and weak phones need no second rule: `data-quality="low"` turns the gloss and soft shadows off and leaves the ledge.

## Where things go
| Part | Desktop 1920x1080 | Small 1024x640 | Phone 390x844 |
|---|---|---|---|
| Top bar | 16, 14, 1500x134 | 8, 6, 790x80 | 6, 8, 378x98 |
| Time and settings | 1532, 14, 372x78 | 806, 6, 210x58 | in the top bar |
| Needs you, open | 16, 168, 372x428 | folds | folds |
| Needs you, folded | 16, 168, 372x68 | 8, 96, 360x60 | 6, 154, 378x64 |
| Menu: Products, People, Office, Company, AI | 644, 962 | 8, 556 | 5, 762 |
| Yak | 16, 850, 372x206 | 8, 506, 44 high | 6, 704, 44 high |
| Question | right 16, bottom 16, 496 wide | right 8, bottom 8, 424 wide | bottom, 382 wide |

The menu always has that order. AI arrives last in a game, so nothing already there moves when it does. The counts on the menu add up to the "needs you" list: here Products 2 (the outage and the missing designer) and People 1 (Bo). A count is red if any of it is danger. "Upkeep needs 2 more" (or however many) is also a row in the list, at every size, and counts towards "N things need you" and the People count; the pictures were drawn without it. Until a menu opens, its place at the right end is simply not there.

The beads in the top bar slide when a value changes: see "Moving" in `KIT-RULES.md`.

## What happens in a question
1. The clock stops, "Stopped for your answer" appears, the list and Yak fold, the camera moves the office left (up on a phone).
2. Pointer over a choice, or a finger down on it: its loop, "With choice 1", the loops and "-15" in the office, "+$40K" by the cash. If it would change brand, know-how or tech debt, those beads go halfway and wait.
3. Slide off: all of it goes back. Let go, or press 1 to 4: agreed. Coins fly to the counter, the "-15" drop into the people, everything unfolds.

On a phone the menu, the folded list and Yak are hidden while a question is open. If something is in danger, one slim red line stays under the top bar: 6, 111, 378x30, flat, 14.5 px words. "Stopped for your answer" then sits below it, at 147. A pulled-up sheet stops at 147 too.

## Needed from art and sim
- **art:** the floor loop (yellow ring with dark edges, hidden by desks), the camera shift, faces at 34 to 54 px, and a standing figure of whoever asks at 104 and 150 px.
- **sim:** effects as numbers per choice, how many people it touches and which ones, and "hard to say" where a number would be a lie.
