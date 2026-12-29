---
tool: `npx vitest run tests/sim/interruptions.full.test.js --silent=false`
section: sim
who: sim, designer, team-lead
covers: tests/sim/interruptions.full.test.js tests/sim/interruptions-worker.js
---
How often the game interrupts the player, checked at each release. It plays whole games through `scripts/pace.js`'s modeled player (the `sensible` bot, 200 seeds a row) from Classic and from 1990, at 1x and 2x (only 1x while `B.pace.enabled` is on: the calmer pace has one speed), and fails when a row has more interruptions per minute of running play than its limit in `LIMITS`. An interruption is a question, letter or prompt put forward 20 s or more of running play after the one before, as in `docs/toolkit/pace.md`.

Each row's line has the start and speed, the rate, the limit, and the five questions, letters or prompts that started the most interruptions with how many a game: `classic 1x: <rate> interruptions a minute, limit <limit>. Most often: <id> <n> a game, ...`. A failure prints the same line. A name is the event's id, or the kind of the prompt or letter, so it can be searched for in `src/data/`. A passing run hides the lines unless `--silent=false` is given.

A release plays it on GitHub, each start in a shard of its own (`scripts/release-remote.sh`); a PR never does. `INTERRUPTIONS_START=classic` or `INTERRUPTIONS_START=preinternet` plays one start, any other name is an error, and without it both are played. To play it for a branch, push the branch and run it there, since 800 games keep four cores busy for a long while:

```
node scripts/remote-balance.mjs exec --shards 1 -- npx vitest run tests/sim/interruptions.full.test.js --silent=false
```

The 1x rows are the ones that catch a new question. At 2x the game spaces questions out, so one more barely moves the rate: those rows guard the spacing itself (`src/pacing.js`, `B.attention`).

designer owns `LIMITS`. When a row fails, look first at what the line names and at what the release added; raise a limit only on designer's word. `ROOM` is three standard errors of a row over these seeds, so it changes with `SEEDS`.
