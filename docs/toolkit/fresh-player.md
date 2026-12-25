---
tool: `node scripts/tools/fresh-player.mjs sit <name> [--kind first|phone|manager|impatient|critic|past|classic --release <tag>] [--minutes 45] [--model sonnet] [--context 60000] --approved "<yes>" | ask <name> "<question>" --approved "<yes>" | report <name>`
section: run
who: team-lead
covers: scripts/tools/fresh-player.mjs scripts/tools/fresh-game.mjs scripts/tools/fresh-words.mjs scripts/tools/fresh-human.mjs scripts/tools/fresh-critic-prompt.md
---
**Only team-lead starts a sitting, after the owner's yes for that round.** The owner asks for a round, or team-lead suggests one and the owner agrees. Never from CI, a release, a timer or a lane's own checks. `sit` and `ask` take that yes, quoted or linked, as `--approved`, keep it in the player's `approvals.jsonl`, and refuse without it or when `CI` is set. A player is Sonnet unless `--model` says otherwise. `sit` prints its estimate of tokens and list price first, and prints it without `--approved` too, so there is a figure to put to the owner; that run starts nothing.

A player who knows nothing about the project (issue #2249). Start one with this, never as a teammate or helper agent: those read the project's instructions and memory.

`sit` runs one sitting. The first needs `--kind` (which sets the screen and the player's own line) and `--release`; later sittings of the same name are the same player, with the same save, diary and release, who comes back through Continue. The player sees its folder's path, so pick a name that gives nothing away (`p1`, not `impatient`). Start it in the background: it lasts the sitting and ends by itself. When `--minutes` (45) are up the player is told to write and stop, two minutes later only the diary still works, and at five the session is stopped. A two-minute trial is `sit try1 --kind first --release <tag> --minutes 2 --approved "<yes>"`, and needs the yes like any other.

The player is a headless `claude -p` in an empty folder with no settings, instructions, memory, skills or built-in tools. Its only tools are the game's: look, click or tap, scroll, type, key, wait, find (where a button with these words is) and note (the diary). It cannot run a script in the page or read a file. The release is built once per commit and played at Low quality in one window, at low priority, on the GPU, without the render lock. A sitting does not start while a release or main guard run holds the guard, while a quiet window is held or a timed command is running (`timing.lock`; one still waiting for its turn does not count), after 5 hours of play, or while another player sits.

To keep usage down, a picture is sent when what is open or can be pressed has changed, or when the player uses look; otherwise an action answers with the top bar in text. When a session's context passes `--context` tokens (60000), the player is asked to write their diary and stop, and a new session carries on from the diary. The game stands still from the moment the player is asked until the new session's first call, and likewise once their time is up. The launcher's messages reach the player inside a tool's answer, each beginning `From the people running your sitting:`, which the system prompt tells them to trust and to leave out of their diary.

Each player has a folder under `~/.cache/players/<name>/` (`HITL_PLAYERS`): `diary.md` with its pictures in `shots/`, `report.md` (what they said at the end of each sitting), `answers.md`, `recording.jsonl` (every 5 seconds: week, date, speed, whether the game was running, cash, the open question, panel, whether something was open, page errors, seed), `actions.jsonl`, `transcript-<n>.jsonl` (without the pictures) and the browser `profile/`. `player.json` is written as the sitting goes, so a stopped one still counts and can be carried on.

`sit` and `report` print the tokens used and the running game time between two of the player's actions, with what they chose to wait left out (designer changes how they pause if it goes past 10 seconds). `sit` also prints the isolation check: it reads the transcript and fails on any tool, server, skill, plugin or memory besides the game, or a mention of any checkout of the project.

`ask` puts one question to the player, with the game shut, after their report is saved: designer's four questions go in one call each. It reaches their last session, which knows the earlier ones by the diary.

**The critic** (`--kind critic`, issue #2576) is the one player who is not fresh: they know the genre, play one whole game and review it. Their prompt is `scripts/tools/fresh-critic-prompt.md`, sent whole with the link put after "Here is the link."; change the wording there and nowhere else. It differs in these ways, and needs the same yes:

- `--minutes` goes up to 240, and the default `--context` is 100000.
- A session that stops early is followed by another, until the minutes are up, the game is over or a session does nothing. A later session is told more of the diary (80000 characters, not 24000).
- Then one more session, with the game shut, is given the whole diary and writes the review. That is what `report.md` holds, and whom `ask` reaches.
- When the review is missing (a failed session, a machine that restarted), `sit <name> --minutes 1` plays a little more and writes it.

The estimate names a price only for Sonnet, from a measured rate (one for a minute of a sitting, a lower one for a minute of human-time play) scaled to the context asked for, so it is rough.

**Players on human time** (`--kind past` or `classic`, issue #3193) measure the game's pace, one whole game each. The page's clock (timers, frames, the game's own time) stands still while the model thinks. Before each click, key, scroll or typing it runs for as long as a person would take: reading what is new on screen, deciding, reaching the button (every figure is `HUMAN` in `scripts/tools/fresh-human.mjs`). When what they aimed at has changed by then, the action is not done and they are shown what is there. `wait` watches until something opens or is announced. Each action comes with a reason (`told`, `wrong`, `wanted`, `looking`). For them:

- `--minutes` (up to 240) is minutes of play, which the busyness of the machine does not change; a sitting is stopped at three times that in wall time.
- Two may sit at once, only with each other: a player of any other kind sits alone, since a second game's load would slow theirs. One name sits once at a time.
- Time spent watching counts as time spent reading what was on screen.
- The folder also has `human.jsonl` (every half second of play, every action, every toast or bubble that went and whether it was missed) and `pacing.md`, written by `sit` and `report`: per ten minutes of play and per era, actions by reason, time in menus, reading and watching, the longest stretch with no action, what was missed, how often customers showed as being lost, and the speed used.
- A toast or bubble still on screen when a picture is taken counts as shown.

Exit 0, 1 when a sitting failed, was refused or did not pass the isolation check, 2 on bad arguments.
