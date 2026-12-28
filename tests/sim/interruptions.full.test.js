import { describe, it, expect, beforeAll } from 'vitest';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { B } from '../../src/sim/balance.js';

// How often the game interrupts the player: questions, letters and prompts put forward in a whole modelled game
// (scripts/pace.js), per minute of running play, with ones close together counted once. designer owns LIMITS.
// ROOM is three standard errors of a row's rate over these seeds, so a game sitting on its limit doesn't fail by chance.
const SEEDS = 200;
// INTERRUPTIONS_START=<start> plays that start alone, so two machines can share the work; unset plays both.
const ALL = ['classic', 'preinternet'], ONLY = process.env.INTERRUPTIONS_START;
if (ONLY !== undefined && !ALL.includes(ONLY)) throw new Error(`INTERRUPTIONS_START=${ONLY} is not a start this check plays: give ${ALL.join(' or ')}`);
const STARTS = ONLY === undefined ? ALL : [ONLY];
// The calmer pace has one speed, so only 1x is played with it.
const LIMITS = B.pace.enabled ? { 1: 0.48 } : { 1: 0.48, 2: 0.43 };
const ROOM = 0.006;
const NAMED = 5;

const rows = STARTS.flatMap((startEra) => Object.keys(LIMITS).map((speed) => ({ startEra, speed: Number(speed) })));
const key = (r) => `${r.startEra} ${r.speed}x`;
const totals = Object.fromEntries(rows.map((r) => [key(r), { games: 0, interruptions: 0, minutes: 0, byKind: {} }]));

function add(game) {
  const t = totals[key(game)];
  t.games++;
  t.interruptions += game.interruptions;
  t.minutes += game.minutes;
  for (const [kind, n] of Object.entries(game.byKind)) t.byKind[kind] = (t.byKind[kind] ?? 0) + n;
}

beforeAll(() => {
  const jobs = rows.flatMap((r) => Array.from({ length: SEEDS }, (_, i) => ({ ...r, seed: i + 1 })));
  return Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, () => new Promise((resolve, reject) => {
    const w = new Worker(new URL('./interruptions-worker.js', import.meta.url));
    const next = () => { const job = jobs.pop(); if (job) w.postMessage(job); else w.terminate().then(resolve, reject); };
    w.on('message', (game) => { try { add(game); next(); } catch (e) { w.terminate(); reject(e); } });
    w.once('error', reject);
    next();
  })));
}, 5000000);

describe(`interruptions per minute of play (${SEEDS} seeds a row)`, () => {
  it.each(rows.map((r) => [key(r), LIMITS[r.speed]]))('%s stays within %s', (name, limit) => {
    const { games, interruptions, minutes, byKind } = totals[name];
    const rate = interruptions / minutes;
    const top = Object.entries(byKind).sort((a, b) => b[1] - a[1]).slice(0, NAMED)
      .map(([kind, n]) => `${kind} ${(n / games).toFixed(1)} a game`).join(', ');
    const label = `${name}: ${rate.toFixed(3)} interruptions a minute, limit ${limit}. Most often: ${top}`;
    console.log(label);
    expect(games).toBe(SEEDS);
    expect(rate, label).toBeLessThanOrEqual(limit + ROOM);
  });
});
