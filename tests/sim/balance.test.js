import { describe, it, expect, beforeAll } from 'vitest';
import { Worker } from 'node:worker_threads';
import { STRATEGIES, runBot } from '../../src/sim/bots.js';
import { B } from '../../src/sim/balance.js';
import { ARCHETYPES, foundingWarning } from '../../src/data/founders.js';

// Every run is 20 years (B.runWeeks) from January 2019 unless it ends sooner.
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
// Exit rates and median scores that are compared between bots swing too much by chance over 40 seeds, so these
// three play more.
const GAP_SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const seedsFor = (name) => (['balanced', 'allHumans', 'recklessHumans'].includes(name) ? GAP_SEEDS : SEEDS);
const runs = {};
const all = (name) => (runs[name] ??= seedsFor(name).map((seed) => runBot(name, seed)));
const get = (name) => all(name).slice(0, SEEDS.length);
// The five bots' runs are independent and take most of the time, so they run at once, one worker
// thread each, before the cases below read them through get().
const BOTS = ['automateAll', 'allHumans', 'balanced', 'sensible', 'recklessHumans'];
beforeAll(() => Promise.all(BOTS.map((name) => new Promise((resolve, reject) => {
  const w = new Worker(new URL('./balance-worker.js', import.meta.url), { workerData: { name, seeds: seedsFor(name) } });
  w.once('message', (r) => { runs[name] = r; resolve(); });
  w.once('error', reject);
  w.once('exit', (code) => { if (!runs[name]) reject(new Error(`balance worker for ${name} exited with ${code}`)); });
}))), 3000000);
const share = (list, pred) => list.filter(pred).length / list.length;
const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

describe('Agents founding five-year runway (200 seeds per strategy)', () => {
  it.each(STRATEGIES)('%s survives five company years in at least 80% of runs', (name) => {
    let survived = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = runBot(name, seed, 260, { founding: { startEra: 'agents' } });
      if (r.weeks === 260 && !r.state.gameOver) survived++;
    }
    expect(survived).toBeGreaterThanOrEqual(160);
  }, 600000);
});

describe('balance thresholds (40 seeds per bot unless a case says otherwise, 20 years each; an exit is retiring by IPO or acquisition)', () => {
  it('runs last 20 years', () => {
    expect(B.runWeeks).toBe(1040);
  });

  it('automate-everything collapses in at least 70% of seeds, after the agents arrive', () => {
    const a = get('automateAll');
    expect(share(a, (r) => r.lostAfterAgents)).toBeGreaterThanOrEqual(0.7);
  }, 600000);

  it('careful all-humans play reaches an exit in at most 50% of seeds (200 seeds)', () => {
    expect(share(all('allHumans'), (r) => r.exited)).toBeLessThanOrEqual(0.5);
  }, 600000);

  it('balanced exits in 30% to 90% of seeds and reaches HQ', () => {
    const b = get('balanced');
    const wins = share(b, (r) => r.exited);
    expect(wins).toBeGreaterThanOrEqual(0.3);
    expect(wins).toBeLessThanOrEqual(0.9);
    expect(b.some((r) => r.maxStage === 2)).toBe(true);
  }, 600000);

  it('balanced exits at least 20 points more often than all-humans (200 seeds each)', () => {
    const exits = (name) => share(all(name), (r) => r.exited);
    expect(exits('balanced') - exits('allHumans')).toBeGreaterThanOrEqual(0.2);
  }, 600000);

  it('a sensible player who hires one early survives the opening', () => {
    expect(share(get('sensible'), (r) => r.weeks > 104 || r.won)).toBeGreaterThanOrEqual(0.9);
  }, 600000);

  it('a sensible player who hires two early also survives the opening', () => {
    const two = SEEDS.slice(0, 20).map((seed) => runBot('sensible', seed, 110, { setup: (s) => { s.flags.botEarlyHires = 2; } }));
    expect(two.every((r) => r.state.stats.hires >= 2)).toBe(true);
    expect(share(two, (r) => r.weeks > 104)).toBeGreaterThanOrEqual(0.9);
  }, 600000);

  it('every founder pair survives the opening for a sensible player; only builder-less pairs get a warning', () => {
    const ids = Object.keys(ARCHETYPES);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const founders = [ids[i], ids[j]];
        const r = [1, 2, 3].map((seed) => runBot('sensible', seed, 110, { founding: { founders } }));
        expect(r.every((x) => x.weeks > 104), founders.join('+')).toBe(true);
        expect(r.every((x) => x.firstLaunch !== null && x.firstLaunch <= 26), founders.join('+')).toBe(true);
        expect(foundingWarning(founders) !== null, founders.join('+')).toBe(founders.every((id) => !ARCHETYPES[id].builder));
      }
    }
  }, 600000);

  it('reckless humans never exit, always get a product out first, and score under 40% of balanced (scores over 200 seeds)', () => {
    const r = get('recklessHumans');
    expect(r.some((x) => x.exited)).toBe(false);
    expect(r.every((x) => x.firstLaunch !== null)).toBe(true);
    const score = (name) => median(all(name).map((x) => x.score));
    expect(score('recklessHumans')).toBeLessThan(0.4 * score('balanced'));
  }, 600000);

  it('turnover: crunch burns reckless teams out; careful teams lose someone every year or two', () => {
    const resign = (name) => median(get(name).map((x) => x.resignations));
    // Reckless runs spread widely: some lose a handful of people, others churn through well over a hundred.
    // The median of that spread jumps with any change to the random stream, so the check is the
    // share of runs that burn people out, plus a loose ceiling on the median.
    const reckless = get('recklessHumans');
    expect(share(reckless, (x) => x.resignations >= 10)).toBeGreaterThanOrEqual(0.5);
    expect(resign('recklessHumans')).toBeLessThanOrEqual(70);
    for (const name of ['allHumans', 'balanced', 'sensible']) {
      expect(resign(name), name).toBeGreaterThanOrEqual(1);
      expect(resign(name), name).toBeLessThanOrEqual(25);
    }
  }, 600000);

  it('every run that lasts ends at the 20th anniversary with a score', () => {
    for (const name of ['allHumans', 'balanced', 'sensible']) {
      for (const r of get(name)) {
        if (r.exited || !r.won) continue;
        expect(r.reason).toBe('anniversary');
        expect(r.weeks).toBe(B.anniversaryWeek);
        expect(r.score).toBeGreaterThan(0);
      }
    }
  }, 600000);

  it('era by era: money still matters at the ChatGBT moment, and the office grows across the run', () => {
    const b = get('balanced');
    const atChat = b.map((r) => r.eras.chatgbt).filter(Boolean);
    expect(atChat.length).toBeGreaterThanOrEqual(0.9 * b.length);
    const cash = median(atChat.map((e) => e.cash));
    expect(cash).toBeGreaterThan(250000);
    expect(cash).toBeLessThan(6000000);
    expect(median(atChat.map((e) => e.staff))).toBeLessThanOrEqual(14);
    const floor = median(b.map((r) => r.stageWeeks[1]).filter((w) => w !== undefined));
    const hq = median(b.map((r) => r.stageWeeks[2]).filter((w) => w !== undefined));
    // A Classic company moves as soon as it can afford to: the floor in its second year, HQ in the middle of its run.
    expect(floor).toBeGreaterThanOrEqual(B.officeWeeks.floor[0]);
    expect(floor).toBeLessThanOrEqual(B.officeWeeks.floor[1]);
    expect(hq).toBeGreaterThanOrEqual(B.officeWeeks.hq[0]);
    expect(hq).toBeLessThanOrEqual(B.officeWeeks.hq[1]);
    // Nobody retires before year 10.
    for (const name of ['balanced', 'sensible']) for (const r of get(name)) if (r.exited) expect(r.weeks).toBeGreaterThanOrEqual(B.retireFromWeek);
  }, 600000);
});
