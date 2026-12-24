import { describe, it, expect, beforeAll } from 'vitest';
import { Worker } from 'node:worker_threads';
import { BOTS, CELLS, CHECKS, SEEDS, STARTS, check, partLine, partOf } from './era-exits-judge.mjs';

// The limits are in era-exits-judge.mjs. ERA_EXITS_PART=i/n plays every start and bot on part i's share
// of the seeds and leaves the judging to that file, over all the parts' counts; unset plays and judges
// them all. Either way the counts are printed.
const PART = process.env.ERA_EXITS_PART === undefined ? null : partOf(process.env.ERA_EXITS_PART);
const seeds = PART ? PART.seeds : SEEDS;
const exits = {};

beforeAll(() => Promise.all(STARTS.flatMap((startEra) => BOTS.map((name) => new Promise((resolve, reject) => {
  const w = new Worker(new URL('./balance-worker.js', import.meta.url), { workerData: { name, seeds, founding: { startEra }, summary: true } });
  w.once('message', (runs) => { exits[`${startEra}:${name}`] = runs.filter((r) => r.exited).length; resolve(); });
  w.once('error', reject);
  w.once('exit', (code) => { if (exits[`${startEra}:${name}`] === undefined) reject(new Error(`worker ${startEra}:${name} exited with ${code}`)); });
})))), 6000000);

describe.runIf(!PART)('era start exit rates stay near Classic (400 seeds per bot)', () => {
  it.each(CHECKS)('%s %s', (startEra, name) => {
    const c = check(exits, startEra, name);
    expect(c.below, c.label).toBeLessThanOrEqual(c.mayBeBelow);
    expect(c.above, c.label).toBeLessThanOrEqual(c.mayBeAbove);
  });
});

describe('era start exit games', () => {
  it('plays every start and bot, and prints the counts', () => {
    expect(Object.keys(exits)).toHaveLength(CELLS.length);
    process.stdout.write(`\n${CELLS.map((cell) => partLine(PART ?? { i: 1, n: 1 }, cell, exits[cell], seeds.length)).join('\n')}\n`);
  });
});
