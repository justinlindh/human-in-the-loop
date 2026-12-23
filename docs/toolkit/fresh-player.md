---
tool: `node scripts/tools/fresh-player.mjs sit <name> [--kind first|phone|manager|impatient --release <tag>] [--minutes 45] [--model sonnet] | ask <name> "<question>" | report <name>`
section: play
who: team-lead, designer
covers: scripts/tools/fresh-player.mjs scripts/tools/fresh-game.mjs
---
A player who knows nothing about the project (issue #2249). Start one with this, never as a teammate or helper agent: those read the project's instructions and memory.

`sit` runs one sitting. The first needs `--kind` (which sets the screen and the player's own line) and `--release`; later sittings of the same name are the same player, with the same session, save and release, who comes back through Continue. Start it in the background: it lasts the sitting and ends by itself, and is cut off 15 minutes past `--minutes` (45; the player is told when they are up). A two-minute trial is `sit try1 --kind first --release <tag> --minutes 2`.

The player is a headless `claude -p` in an empty folder with no settings, instructions, memory, skills or built-in tools. Its only tools are the game's: look, click or tap, scroll, type, key, wait, find (where a button with these words is) and note (the diary). It cannot run a script in the page or read a file. The release is built once per commit and played at Low quality in one window, at low priority, on the GPU, without the render lock. A sitting does not start while a release or main guard run holds the guard, while a quiet window or `wait-quiet.sh --timing` run is on, after 5 hours of play, or while another player sits.

Each player has a folder under `~/.cache/players/<name>/` (`HITL_PLAYERS`): `diary.md` with its pictures in `shots/`, `report.md` (what they said at the end of each sitting), `answers.md`, `recording.jsonl` (every 5 seconds: week, date, speed, whether the game was running, cash, the open question, panel, page errors, seed), `actions.jsonl`, `transcript-<n>.jsonl` and the browser `profile/`.

`sit` and `report` print the running game time between two of the player's actions (designer changes how they pause if it goes past 10 seconds), and `sit` prints the isolation check: it reads the transcript and fails on any tool, server, skill, plugin or memory besides the game, or a mention of the project's path.

`ask` puts one question to the player, with the game shut, after their report is saved: designer's four questions go in one call each.

Exit 0, 1 when a sitting failed, was refused or did not pass the isolation check, 2 on bad arguments.
