// How the bots handle updates (#3457), with the "Falling" marks and without them.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dispatch } from '../../src/sim/index.js';
import { assertFinite, runBot } from '../../src/sim/bots.js';
import { UPDATE_STYLES, handleUpdates, skilledCrew, suggestedCrew } from '../../src/sim/bots-updates.js';
import { suggestCrew } from '../../src/ui/crew.js';
import { B } from '../../src/sim/balance.js';
import { planWork } from '../../src/sim/work.js';
import { game, addStaff, addProduct } from './helpers.js';

const F = B.falling;
let keep, training;
beforeEach(() => { keep = structuredClone(F); training = B.bigTraining.enabled; });
afterEach(() => { Object.assign(F, keep); B.bigTraining.enabled = training; });

function play(updates, enabled, { seed = 3, weeks = 420, bot = 'balanced', startEra = 'classic', more = {}, onWeek } = {}) {
  F.enabled = enabled;
  const started = [], events = [];
  const r = runBot(bot, seed, weeks, { founding: { startEra }, options: { ...(updates ? { updates } : {}), ...more },
    onEvents: (_, a) => { if (a.type === 'startProject' && a.kind === 'update') started.push(a.productId); },
    onWeek: (s, ev) => { events.push(...ev.map((e) => ({ ...e, week: s.week }))); if (s.week % 50 === 0) assertFinite(s); onWeek?.(s); } });
  return { r, s: r.state, started, events, hash: [r.reason, r.weeks, r.score, r.state.cash, r.state.rng.s].join('|') };
}

describe('switched off', () => {
  it.each([['preinternet', 'sensible', 1], ['classic', 'balanced', 2], ['classic', 'follower', 1], ['agents', 'automateAll', 2]])(
    'none of its numbers reach a game from %s by %s (seed %i), which has none of its fields', (startEra, bot, seed) => {
      const plain = play(null, false, { startEra, bot, seed, weeks: 700 });
      const wild = (o) => { for (const [k, v] of Object.entries(o)) { if (typeof v === 'number') o[k] = v * 7 + 1; else if (v && typeof v === 'object') wild(v); } };
      wild(F);
      const other = play('usual', false, { startEra, bot, seed, weeks: 700 });
      expect(other.hash).toBe(plain.hash);
      expect(JSON.stringify(other.s)).toBe(JSON.stringify(plain.s));
      for (const x of [...plain.s.products, ...plain.s.projects, plain.s.flags]) expect(['falling', 'recent', 'fix', 'fadeFrom', 'lastDown', 'turning'].filter((k) => k in x)).toEqual([]);
      expect(plain.events.filter((e) => /^product(Falling|Turned)$/.test(e.type))).toEqual([]);
    }, 60000);

  it('the other styles work too, from the same products that the bots update today', () => {
    const count = Object.fromEntries(UPDATE_STYLES.map((x) => [x, play(x, false).started.length]));
    expect(count.never).toBe(0);
    for (const x of ['usual', 'well', 'badly']) expect(count[x]).toBeGreaterThan(10);
    expect(count.always).toBeGreaterThan(count.usual);
  }, 60000);
});

describe('with the marks', () => {
  it('as usual, well and badly update only marked products, once for each mark', () => {
    for (const style of ['usual', 'well', 'badly']) {
      const seen = [];
      const x = play(style, true, { onWeek: (s) => { for (const p of s.products) if (p.falling && !seen.some((m) => m.id === p.id && m.since === p.falling.since)) seen.push({ id: p.id, since: p.falling.since }); } });
      expect(seen.length, style).toBeGreaterThan(5);
      expect(x.started.length, style).toBeGreaterThan(3);
      for (const id of x.started) expect(seen.map((m) => m.id)).toContain(id);
      expect(x.started.length, style).toBeLessThanOrEqual(seen.length * 1.5);
    }
  }, 60000);

  it('never and always do what they say, and a bot that never updates keeps to that', () => {
    expect(play('never', true).started).toEqual([]);
    expect(play('usual', true, { bot: 'recklessHumans' }).started).toEqual([]);
    expect(play('always', true).started.length).toBeGreaterThan(play('usual', true).started.length * 2);
  }, 60000);

  it('goes together with the new training', () => {
    B.bigTraining.enabled = true;
    const x = play('well', true, { more: { training: 'lot' }, startEra: 'agents' });
    expect(x.s.learning.level).toBe('lot');
    expect(x.started.length).toBeGreaterThan(0);
  }, 60000);
});

describe('who works on an update', () => {
  const job = (type, targetId = null) => ({ type, targetId });
  function company() {
    const s = game(1);
    s.staff = [];
    const add = (id, polish, type, more = {}) => Object.assign(addStaff(s, 'engineer', 'mid', { mood: 'ok', traits: [], assignment: job(type), skills: { features: 50, polish, reliability: 50, novelty: 50 }, ...more }), { id });
    return { s, add };
  }

  it('the two best maintenance can spare, or the two worst, off whatever they do', () => {
    const { s, add } = company();
    add('keeper', 99, 'maintenance');
    add('away', 98, 'idle', { mood: 'away' });
    add('burnt', 97, 'idle', { mood: 'burnout' });
    add('seller', 96, 'sales', { role: 'sales' });
    add('best', 90, 'project');
    add('second', 80, 'idle');
    add('low', 20, 'idle');
    add('lowest', 10, 'project');
    // A product that takes nine tenths of what one of them can do.
    s.automation.engineering.level = s.automation.ops.level = 0;
    addProduct(s, { customers: (0.9 * planWork(s).maintenance - B.maintenancePerProduct) / B.maintenancePerCustomer });
    expect(skilledCrew(s, 'polish')).toEqual(['best', 'second']);
    expect(skilledCrew(s, 'polish', true)).toEqual(['lowest', 'low']);
    add('keeper 2', 95, 'maintenance');
    expect(skilledCrew(s, 'polish')).toEqual(['keeper', 'best']);
    // The worst go even when that leaves maintenance short, but not without anybody.
    s.products[0].customers *= 3;
    for (const id of ['keeper', 'keeper 2']) s.staff.find((p) => p.id === id).skills.polish = 1;
    expect(skilledCrew(s, 'polish', true)).toEqual(['keeper', 'lowest']);
    s.staff.find((p) => p.id === 'keeper').skills.polish = 99;
    s.staff.find((p) => p.id === 'keeper 2').skills.polish = 98;
    expect(skilledCrew(s, 'polish')).toEqual(['best', 'second']);
  });

  it('without the marks, whoever the window "Who works on it" suggests', () => {
    let compared = 0;
    for (const [bot, startEra] of [['sensible', 'classic'], ['squads', 'classic'], ['allHumans', 'preinternet']]) {
      play('usual', false, { bot, startEra, onWeek: (s) => {
        if (s.week % 15) return;
        for (const p of s.products.filter((x) => !x.killed && !s.projects.some((j) => j.productId === x.id)).slice(0, 3)) {
          const window = suggestCrew(s, { type: 'startProject', kind: 'update', productId: p.id });
          expect(suggestedCrew(s, p), `${bot} week ${s.week}`).toEqual(window);
          compared += window.length > 0;
        }
      } });
    }
    expect(compared).toBeGreaterThan(40);
  }, 120000);

  it('an update that lost its whole crew gets a new one', () => {
    F.enabled = true;
    const { s, add } = company();
    Object.assign(s, { cash: 1e6, week: 300 });
    addProduct(s, { name: 'Old', customers: 900, mrr: 9000, launchedWeek: 200, novelty: 0, releaseFreshness: 5, falling: { since: 299, reason: 'age' }, recent: Array(5).fill(1000) });
    for (const [id, x] of [['a', 90], ['b', 80], ['c', 70]]) add(id, x, 'idle', { skills: { features: x, polish: x, reliability: x, novelty: x } });
    const turn = () => handleUpdates(s, 'balanced', 'badly', dispatch);
    const crew = () => s.staff.filter((p) => p.assignment.type === 'project').map((p) => p.id);
    turn();
    expect([s.projects.length, crew()]).toEqual([1, ['b', 'c']]);
    for (const p of s.staff) p.assignment = job('idle');
    s.staff.find((p) => p.id === 'c').mood = 'away';
    turn();
    expect([s.projects.length, crew()]).toEqual([1, ['a', 'b']]);
  });
});
