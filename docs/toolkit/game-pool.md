---
tool: `node scripts/tools/game-pool.mjs run [--games N] [--label <text>] -- <command...>`, `node scripts/tools/game-pool.mjs status`
section: run
who: all
covers: scripts/tools/game-pool.mjs tests/tools/game-pool.test.js
---
One pool of at most 12 simulated games for the whole machine, over every lane and worktree. Games that share a core only take longer, so more at once finish no sooner. **Anything that plays bot games here runs under it**: a tool that starts its own games takes its places itself, and a hand-written probe goes through the wrapper.

    node scripts/tools/game-pool.mjs run -- node probe.mjs 7                 # one game, one place
    node scripts/tools/game-pool.mjs run --games 6 -- node probe.mjs --jobs {games}
    node scripts/tools/game-pool.mjs status                                  # who plays, who waits, GitHub's free places

`run` waits in a first-come line, holds `--games` places (default 1) while the command runs, and exits with the command's code. `{games}` in an argument is the number granted: with fewer free than asked, a run starts once three are (or all it asked, if fewer), and with others in line it takes a share rather than all of them. It says when it waits and what number it is in line. No place within `HITL_GAME_WAIT_MAX` seconds (7200) exits 75. A command running under a place takes no second one, so a tool that uses the pool can run inside `run`. A stopped run gives its places back; if the wrapper is killed and its command lives on, the places stay taken until that ends.

**Don't nest the pool and the heavy queue** ([heavy](heavy.md)). A run that holds a heavy slot while it waits for places spends that slot's time limit playing nothing and keeps others out, and a pool run whose command wants a heavy slot can wait on it the same way. The pool is the only limit a game run needs.

`scripts/events/pair.js` takes its places by itself, two sides sharing them (with one place they take turns), as does a finder scan (`find.js` with a predicate the index can't answer). What a check or a gate starts takes no place, since those don't wait: replaying a seed to reach a scene (`dump`, `sweep`), a check's own scan (`loop`), and the finder's index build (`scripts/events/build.js`), which any of them may run, once per version of the sim. a `balance.js` run goes through `run --games 3 -- node scripts/balance.js --jobs {games}`. A long bot run belongs on GitHub ([remote-balance](remote-balance.md)). Renders, captures and tests take no place: under vitest and on GitHub nothing waits (`HITL_GAME_POOL=on` overrides, `off` turns the pool off).
