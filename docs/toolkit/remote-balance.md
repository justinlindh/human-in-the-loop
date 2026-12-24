---
tool: `node scripts/remote-balance.mjs <balance|pair|exec|tests --pr N> [their options] [--shards N] [--start] [--fetch <run id>] [--workflow-ref <branch>]`, `.github/workflows/balance.yml`
section: sim
who: sim, designer, integrator, reviewer
covers: scripts/remote-balance.mjs scripts/remote-queue.mjs scripts/remote-queue.test.sh .github/workflows/balance.yml
---
A `npm run balance` or `pair.js` run played on GitHub's runners, so long bot runs don't fill this machine. The seeds are split over a matrix; each shard plays with the ref's own sim, and the join job reports through `balance.js` or `pair.js`, so the table and JSON are the local tools'. Use it for anything of 200 seeds or more. A short screen is quicker locally.

Run it with `run_in_background`: it waits for the run, prints the table and the run's address, and exits 0. `node scripts/remote-balance.mjs pair --seeds 200 --json pair.json` compares origin/main with this checkout's HEAD. `node scripts/remote-balance.mjs balance --seeds 200 --start-era agents --set eraStarts.plateau.exitMrrMult=0.55 --baseline main` is the balance table for HEAD with the paired table against main under it.

`exec` plays anything else that is committed: `node scripts/remote-balance.mjs exec --ref <ref> --shards 6 -- node scripts/probe.mjs . 200 {shard} {shards}` runs the command in the ref's tree on each shard and prints every shard's stdout in shard order. It exits with the highest code any shard's command returned. A command that isn't `node` gets `npm ci` first, so a long test file works: `exec -- npx vitest run tests/sim/balance.test.js`. The era exit test splits by start, one of the seven to a shard (`sh` turns the 0-based `{shard}` into the test's 1-based one): `exec --shards 7 -- sh -c 'ERA_EXITS_SHARD=$(({shard}+1))/{shards} npx vitest run tests/sim/era-exits.full.test.js'`.

**A review's long tests run here, not on this machine.** `node scripts/remote-balance.mjs tests --pr <n>` plays the balance test and the seven era exit starts on eight shards, on the PR's head as GitHub merged it into main (`refs/pull/<n>/merge`), prints each shard's output and exits with the highest code. It refuses a fork, an author outside main's `scripts/ci-trusted`, a PR that is not open and one GitHub has not merged yet (a conflict, or a push moments ago). The runner plays a merge commit only when both its parents are on this repository's branches.

- Only commits pushed to a branch of this repository are played (and such a merge); a checkout with uncommitted changes in `src` or `scripts` is refused. `--ref` (balance) and `--a`/`--b` (pair) take a ref or a checkout directory.
- Options are the local tools'. `--jobs`, `--timeout`, `--screen` and `--expect` are accepted and have no effect: the whole run is played.
- `--baseline` takes `main` or a JSON file from an earlier run.
- `--start` starts the run and exits; `--fetch <id>` (with the same options) waits for it and brings it back. An interrupted wait cancels the run it started, but not a fetched one. An interrupt that lands while the new run's id is still being looked up waits for the id, then cancels it; a second interrupt exits without waiting (once any `gh` call in flight returns) and names the run to cancel by hand.
- `--shards` (default one per 75 games, at most 20) sets the matrix size. At most 14 play at once, so the other 6 of the free plan's 20 runners stay free for `ci` and `release.yml`.
- Runs play side by side while their shards still to finish add up to 14 at most. Before starting, the command waits in a first-come line on this machine (`scripts/remote-queue.mjs`) and prints its place and what it waits for (`waiting for a turn: 2nd in line, wants 7 of 14 shards, 3 free`). A small run passes a big one that does not fit yet, until the big one has waited 15 minutes; then nothing behind it starts until it has. A shard frees its place as soon as it finishes, and a run whose name does not say how many it wants (started by a checkout without this) counts as all 14. `--start` waits its turn too; `--fetch` does not. Killing a waiting command gives up its place.
- A run that cannot start says `not started yet, waiting for a turn` at once, with what it waits for. A `balance` or `pair` run takes the free shards instead when they are at least half what it wants, and says so; `--min-shards <n>` moves that floor. `exec` takes fewer only with `--min-shards`, since its command may split work by the count.
- Fewer shards start sooner: ask for what the run needs, and split a long `exec` so several shards share it.
- `--front` (`exec`, for releases) starts at once, its jobs taking GitHub's runners as they come free, and until it ends no other run starts from this machine (`held while a release plays`). `--start-within <seconds>` gives up, cancelling the run if it was started, when no shard is playing by then. `--finish-within <seconds>` (`exec`) cancels a run still going by then.
- Once a shard has finished, a run says when it expects to end (`expects to end about 14:05`, this machine's time). `node scripts/remote-queue.mjs` lists the runs being waited for and their expected ends.
- GitHub's API limit is the account's, so other work can spend it. A call that hits it waits for the reset and goes on; that wait counts against neither limit, and the queue and the run are polled every 30 seconds.
- `--workflow-ref` runs the workflow and harness from another branch, to try a change to this tool.
- Exit 2 for a bad argument or an unpushed ref, 1 when GitHub fails the run (the failed log's tail is printed).

The workflow has a read-only token and no secrets. The table is also on the run's summary page, and the `result` artifact (`table.txt`, `result.json`, and `base.json` with `--baseline main`) is kept 14 days.
