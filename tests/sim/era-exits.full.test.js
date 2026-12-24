import { describe, it, expect, beforeAll } from 'vitest';
import { Worker } from 'node:worker_threads';

// Exit rates fall off a cliff within a few hundredths of each start's exitMrrMult, so this pins every
// era start's exit rate (IPO or acquisition) near Classic's for the bots that aim to exit. The band is
// 15 points either side of Classic's rate for the same bot: more than four standard deviations of the
// difference between two 400-seed rates, and well inside the swing a step off the cliff causes.
// WIDER_BELOW and WIDER_ABOVE give a start and bot more room on that one side of Classic. Their real gap is
// close to the band, so with the band alone 400 seeds would pass or fail by chance: `sensible` on Dotcom and
// `balanced` on Plateau both exit less often than on Classic (#2572). A real gap wider than the band needs a
// lower exitMrrMult instead of more room here.
const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);
const BOTS = ['balanced', 'sensible'];
const STARTS = ['classic', 'preinternet', 'dotcom', 'web2', 'chatgbt', 'agents', 'consolidation', 'plateau'];
// The bands are in points and compared as whole games, so a gap of exactly the band passes.
const BAND = 15;
const WIDER_BELOW = { 'dotcom:sensible': 20, 'plateau:balanced': 20 };
const WIDER_ABOVE = {};
const gamesIn = (points) => (points * SEEDS.length) / 100;
const exits = {};

// ERA_EXITS_SHARD=i/n (1 to n) plays Classic and that share of the other starts, so n machines can
// share the work; unset plays them all.
function shardStarts(shard) {
  const others = STARTS.slice(1);
  if (shard === undefined) return others;
  const [i, n] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(shard) ?? []).slice(1).map(Number);
  const mine = i <= n ? others.filter((_, k) => k % n === i - 1) : [];
  if (!mine.length) throw new Error(`ERA_EXITS_SHARD=${shard} names no starts: give i/n with i from 1 to n, n at most ${others.length}`);
  return mine;
}
const CHECKED = shardStarts(process.env.ERA_EXITS_SHARD);

beforeAll(() => Promise.all(['classic', ...CHECKED].flatMap((startEra) => BOTS.map((name) => new Promise((resolve, reject) => {
  const w = new Worker(new URL('./balance-worker.js', import.meta.url), { workerData: { name, seeds: SEEDS, founding: { startEra }, summary: true } });
  w.once('message', (runs) => { exits[`${startEra}:${name}`] = runs.filter((r) => r.exited).length; resolve(); });
  w.once('error', reject);
  w.once('exit', (code) => { if (exits[`${startEra}:${name}`] === undefined) reject(new Error(`worker ${startEra}:${name} exited with ${code}`)); });
})))), 6000000);

describe('era start exit rates stay near Classic (400 seeds per bot)', () => {
  it.each(CHECKED.flatMap((s) => BOTS.map((b) => [s, b])))('%s %s', (startEra, name) => {
    const classic = exits[`classic:${name}`];
    const here = exits[`${startEra}:${name}`];
    const label = `${startEra} ${name}: ${here} of ${SEEDS.length} games against Classic's ${classic}`;
    expect(classic - here, label).toBeLessThanOrEqual(gamesIn(WIDER_BELOW[`${startEra}:${name}`] ?? BAND));
    expect(here - classic, label).toBeLessThanOrEqual(gamesIn(WIDER_ABOVE[`${startEra}:${name}`] ?? BAND));
  });
});
