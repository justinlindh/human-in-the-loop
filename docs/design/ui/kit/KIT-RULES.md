# Kit rules

The look: cream, softly moulded pieces in a deep green frame, lit like the office. The office is the star. If a player wouldn't miss something, take it out; if they need it sometimes, put it one press away. Never hide a cost, a danger or a reason.

## The rules that never bend
1. **Raised means press. Sunken or flat means read.** What is on sits down in its slot, mint.
2. **Yellow means your turn:** the main button, the loop, a question's title and keys. Only coins, the bell and small prop details are excused.
3. **The loop goes round whoever is waiting on you, everyone a choice would cost, and the people picked for the work you're setting up.** Nothing else.
4. **Red is danger only:** losing money now, or something you cannot take back. Never for "no". A small minus is amber.
5. **One message, one place.** An outage is one row, and its label on the rack. **On a phone danger never leaves sight:** when a question or a tall sheet hides the red strip, one slim red line takes its place, straight under the top bar. The strip or the line, never both.
6. **Costs are numbers, always money, people, company.** If nobody knows, write "hard to say". Never invent a number. A team's stamina is always the average, and says so; what each person pays goes on the choice ("6 people, -15 each") and over their heads.
7. **Anything pressed is 44 px or more for a finger,** ledge included. Office labels are drawn 38 px high, so extend their touch area to 44.
8. **Nothing under 12 px. Nothing cut.** A long name takes two smaller lines.

## Which part to use

| You want to | Use | Not |
|---|---|---|
| Offer the thing most people will do | Main button, one to a card | two yellow buttons side by side |
| Offer anything else | Second button | a text link |
| Show why something is failing | Cause rows, biggest first, each fix a second button | a yellow button on every row |
| Say a button cannot be pressed | Off, with what is missing written on it | a tip as the only reason |
| Tell of danger | Alert, danger: beacon, words, a fix | a red number alone |
| Ask one person's small question | Question, small, beside them | stopping the clock |
| Ask an everyday question | Question, everyday, right side | the middle of the screen |
| Ask one that changes the company | Question, company-changing, with Agree | a hold |
| Tell news | A line in Yak | a pop-up |
| Open a menu, a person, a product | Drawer; a sheet from below on a phone | a second box on top |
| Show a level out of 100 | Beads and the number | a bar with no number |
| Show a level over time | Line chart, in a well | a bar with no dates |
| Compare many people | Table, from Compare; on a phone, "Sorted by" above the list | a wider drawer |
| Keep danger in sight on a phone | The red line: 30 px high, flat, for reading | a button that small |
| Show cash | The counter, in the top bar only | drums anywhere else |
| Show a person in a list | Face, name, job, stamina | the whole figure |
| Show who is asking | The standing figure, on questions only | a figure in a list |
| Explain more | Tip, dark | anything the player must know |
| Ask what the company is for | The ambition card: four picture columns and Agree; on an upright phone, four picture tabs (`../sheets/13-what-the-company-is-for.webp`). Step names, rules, their order and the line saying when they start counting come from the game's data; the sheet's are examples | the four-picture card for any other question |
| Follow a goal of several steps over years | A checklist in Reports, with the stages above it; the next step on the top bar's strip | a pop-up, or a second tracker |
| Close a long goal | The ambition ending: the scene's last picture, one card, everything else hidden and the clock waiting | a card over the busy screen |

## Moulded pictures
Only on menus, alerts, costs, empty states and the person asking. One kind of message, one picture, always the same. Everything else is a flat icon, and an icon stands alone only for pause, the advisors' lightbulb, mail, menu and close.

## The upright phone
One bar at the top (name and date, cash, the week, then pause, one speed key and the menu), a thin line for what is being built, and one row above the menu: what needs you, chat, camera. Everything between is the office. What is used rarely goes behind a key, at most two presses away, and the key carries a dot when it holds something new. The keys keep their place in every state, and from 360px wide the bar keeps one height: a runway replaces the week's label, and messy code or a fallen number end the name's row in its colours. Narrower, the week's figure has a line of its own. A figure or a danger is never cut: the company's name is. A danger opens the list by itself, except over an incident card and its costs. Every key is at least 44px.

## Words
Say what pressing does: "Give Bo work", not "Bo is idle". Two or three words on a button. One job, one name: "Send help" on an alert, a label or a product; "Send" beside a person. Company or lab, never "startup".

## Sizes
Desktop from 1400 px wide, small below that, phone below 600. The display size (92, 64, 44) is for the game's own name on the title screen and nothing else. Two larger main buttons are for the title and founding only: Play and Continue (96 high, 40 px words; 80 and 30 on a phone), and Open and Start (64 high, 26 px words; 80 and 26 on a phone). On small and phone the "needs you" list and Yak are always folded; on desktop both fold while a question or a drawer is open. The menu never moves. On a phone it stays under a drawer's sheet and hides only for a question. The drawer scrolls under what waits on you: from 16 people in the small window. From 24, groups fold.

## Moving
Press 80 ms, open 200, close 120, cash drums 600. One thing moves at a time. With reduced motion, things change at once. A card with buttons on it fades in; it never grows or slides, so a button can be pressed from its first frame.

**Energy is liquid in a glass, not beads** (`src/ui/hud/tube.js`), so it is the one spotted at once: an upright vial with a thin brown edge (`--paper-edge`), large on a person's page, medium for a team, small in a list. The level stands as high as the value, the number is beside it, and marks on the glass show where people slow down and where the game warns. Green, then amber, then dark amber, never the red of danger. It moves only when the value changes: the level runs over 700 ms and the surface sloshes. Still with reduced motion.

**Meter beads slide, like an abacus** (`../sheets/04-the-beads-move.webp`, values under `beads` in `tokens.json`):
- **How many:** ten beads, ten points each. The number of beads that count is the value divided by ten, rounded. The rest of it is a lean: the bead next to the gap leans up to 4 px towards where it is heading, so slow drift shows.
- **One bead:** 250 ms, `--move-bead`, a hair past and home. Its neighbour gives 1.5 px for 60 ms.
- **Several:** the one nearest the gap goes first, the next 90 ms later. Never longer than 700 ms in all, so with many the starts are (700 - 250) / (beads - 1) apart.
- **Four or more down:** all at once, 350 ms, `--move-bead-drop`, one knock at the end.
- **The number** counts over the same time as the beads. If no bead moves, it ticks over in 250 ms.
- **Trying a choice:** the beads it would move go halfway in 180 ms and wait; the number holds still. Slide off: back in 140 ms. Agree: home in 160 ms, 40 ms apart.
- **A new value mid-slide** carries on from where the beads are. Never queue.
- **At 4x and with reduced motion** they jump. On weak phones they slide without the knock.
- **Where:** the top bar, and a person's or product's own page. In long lists they jump.
- **How:** move with `transform: translateX()` only. A bead takes its colour as it passes the middle.
- **Sound:** a quiet wooden knock as each bead arrives, each a semitone above the one before, so a change is a rising run; four or more down is one thunk. A run starts at least 400 ms after the last one ends. None at 4x, and none for a try or a lean.

## Weak phones
`data-quality="low"`: gradients and soft shadows go, the ledge and the loop stay. Never design a part that needs its shadow to be understood.

## Eras
Set `data-era`. Only the frame, the counter and the roundness change. Layout, words, yellow and red never do. Chat keeps the period skins it has.

## Adding to the kit
First try to build it from what is here. A new colour or size goes in `tokens.json`, `tokens.css` and the variables of `../boards/kit.figcraft` together, under the same name. A new part goes on the board as a component, on the sheet of its group. Test it with 14 people, four long choices, "Pre-internet: Boxed Software", 1024x640 and 390x844.
