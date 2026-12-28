import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { needsSignals } from '../../src/sim/index.js';
import { choresSystem } from '../../src/sim/chores.js';
import { today } from '../../src/sim/causes.js';
import { maintenanceNeed, supportLoad } from '../../src/sim/products.js';
import { makeCtx } from '../../src/sim/registry.js';
import { newInventory } from '../../src/sim/boxed.js';
import { game, addDesks, addProduct, addStaff } from './helpers.js';

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

const IDLE = { type: 'idle', targetId: null };
// A company with nothing left for the office to do: everybody has a job and automation covers the products.
function company({ people = 8 } = {}) {
  const s = game(1);
  Object.assign(s, { week: 60, cash: 5e6, projects: [] });
  addDesks(s, people);
  while (s.staff.length < people) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  for (const p of s.staff) Object.assign(p, { mood: 'ok', strain: 0, meaning: 60, assignment: { type: 'sales', targetId: null } });
  addProduct(s, { name: 'Ledgerly', customers: 900, mrr: 18000 });
  cover(s);
  return s;
}
function cover(s, { support = 1.01, upkeep = 1.01 } = {}) {
  s.automation.support.level = support * supportLoad(s).need / B.autoSupportHours;
  s.automation.ops.level = upkeep * maintenanceNeed(s) / (B.autoOpsMaintenance * s.models[s.automation.ops.model].capability / 100);
}
const chores = (s) => { const ctx = makeCtx(s); choresSystem(ctx); return ctx.events; };
const away = (s) => s.staff.filter((p) => p.mood === 'away');
const project = (s, over = {}) => { const j = { id: 'j1', kind: 'new', name: 'Inboxer', size: 'small', productId: null, progress: 0, pointsNeeded: 100, startedWeek: s.week, ...over }; s.projects.push(j); return j; };

describe('issue #3192: the office sends worn out people home', () => {
  it('the most tired first, for two weeks, and at most its share of the company at once', () => {
    const s = company({ people: 8 });
    s.staff.slice(1, 5).forEach((p, i) => { p.strain = B.pace.chores.tiredFrom + i; });
    chores(s);
    const most = Math.floor(8 * B.pace.chores.awayShare);
    expect(away(s).map((p) => p.strain).sort()).toEqual([B.pace.chores.tiredFrom + 2, B.pace.chores.tiredFrom + 3]);
    expect(away(s)).toHaveLength(most);
    expect(away(s).every((p) => p.sabbaticalWeeksLeft === B.timeOffWeeks)).toBe(true);
    chores(s);
    expect(away(s)).toHaveLength(most);
  });

  it('one at a time in a small company, and nobody who is still fine', () => {
    const s = company({ people: 3 });
    s.staff[1].strain = B.pace.chores.tiredFrom - 1;
    chores(s);
    expect(away(s)).toEqual([]);
    for (const p of s.staff) p.strain = B.pace.chores.tiredFrom;
    chores(s);
    expect(away(s)).toHaveLength(1);
  });

  it('never anyone who is on an outage', () => {
    const s = company();
    s.staff[1].strain = 80;
    s.outage = { productId: s.products[0].id, weeks: 1, responderIds: [s.staff[1].id] };
    chores(s);
    expect(away(s)).toEqual([]);
  });

  it('only once they are burnt out while Crunch Mode is on, and people low on Meaning as ever', () => {
    const s = company({ people: 12 });
    const [, tired, burnt, low] = s.staff;
    tired.strain = B.strainBurnout + 10;
    Object.assign(burnt, { strain: B.strainBurnout, mood: 'burnout' });
    low.meaning = B.pace.chores.lowMeaning - 1;
    s.policies.crunch = true;
    chores(s);
    expect(away(s).map((p) => p.id).sort()).toEqual([burnt.id, low.id].sort());
    delete s.policies.crunch;
    chores(s);
    expect(away(s).map((p) => p.id)).toContain(tired.id);
  });
});

describe('issue #3192: the office sends people home who are low on Meaning', () => {
  const low = () => B.pace.chores.lowMeaning;

  it('the lowest first, in the same line in Yak, and nobody who is at the limit', () => {
    const s = company({ people: 8 });
    const [, a, b, c, d] = s.staff;
    a.meaning = low(); b.meaning = low() - 1; c.meaning = low() - 9; d.meaning = low() - 5;
    const events = chores(s);
    expect(away(s).map((p) => p.id).sort()).toEqual([c.id, d.id].sort());
    expect(away(s).every((p) => p.sabbaticalWeeksLeft === B.timeOffWeeks)).toBe(true);
    const lines = events.filter((e) => e.type === 'chat' && e.text.includes('off for two weeks'));
    expect(lines).toHaveLength(1);
    for (const p of [c, d]) expect(lines[0].text).toContain(p.name.split(' ')[0]);
  });

  it('after the tired, within the same share of the company', () => {
    const s = company({ people: 8 });
    const [, a, b, c] = s.staff;
    a.meaning = low() - 20; b.meaning = low() - 10; c.strain = B.pace.chores.tiredFrom;
    chores(s);
    expect(away(s).map((p) => p.id).sort()).toEqual([a.id, c.id].sort());
  });

  it('never anyone who is on an outage, and somebody in a workshop only once', () => {
    const s = company({ people: 8 });
    const [, a, b] = s.staff;
    a.meaning = 10; b.meaning = 10; b.strain = B.pace.chores.tiredFrom;
    b.training = { program: 'workshop', weeksLeft: 3 };
    s.outage = { productId: s.products[0].id, weeks: 1, responderIds: [a.id] };
    const text = chores(s).find((e) => e.type === 'chat').text;
    expect(away(s)).toEqual([]);
    expect(Object.keys(s.flags.leaveBooked)).toEqual([b.id]);
    expect(text).toContain('is off for two weeks');
    expect(chores(s).filter((e) => e.type === 'chat')).toEqual([]);
  });

  it('does nothing with the switch off', () => {
    B.pace.enabled = false;
    const s = company();
    s.staff[1].meaning = 10;
    chores(s);
    expect(away(s)).toEqual([]);
  });
});

describe('issue #3192: people with nothing to do help where somebody is short', () => {
  it('maintenance first, and only as many as it takes', () => {
    const s = company();
    for (const p of s.staff.slice(1)) p.assignment = { ...IDLE };
    cover(s, { upkeep: 0.9 });
    expect(today(s).ops.maintenanceShortfall).toBeGreaterThan(0);
    chores(s);
    expect(today(s).ops.maintenanceShortfall).toBe(0);
    expect(s.staff.filter((p) => p.assignment.type === 'maintenance')).toHaveLength(1);
    expect(s.staff.filter((p) => p.assignment.type === 'idle')).toHaveLength(6);
  });

  it('then support, by people whose job it can be', () => {
    const s = company();
    const p = addStaff(s, 'support', 'mid', { hiredWeek: 0 });
    Object.assign(p, { mood: 'ok', assignment: { ...IDLE } });
    cover(s, { support: 0.95 });
    chores(s);
    expect(p.assignment.type).toBe('support');
  });

  it('then a project nobody works on, up to a usual crew', () => {
    const s = company();
    for (const p of s.staff.slice(1)) p.assignment = { ...IDLE };
    const j = project(s);
    chores(s);
    const crew = s.staff.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id);
    expect(crew).toHaveLength(B.jobs.crew.small);
    chores(s);
    expect(s.staff.filter((p) => p.assignment.type === 'project')).toHaveLength(B.jobs.crew.small);
  });

  it('leaves everybody who has a job, is away or is burnt out where they are', () => {
    const s = company();
    s.staff[1].assignment = { ...IDLE };
    s.staff[1].mood = 'burnout';
    project(s);
    const before = s.staff.map((p) => p.assignment.type);
    chores(s);
    expect(s.staff.map((p) => p.assignment.type)).toEqual(before);
  });

  it('nobody moves when nothing is short', () => {
    const s = company();
    s.staff[1].assignment = { ...IDLE };
    expect(chores(s)).toEqual([]);
    expect(s.staff[1].assignment.type).toBe('idle');
  });
});

describe('issue #3192: one line a week says what the office did', () => {
  it('names everybody in a single message', () => {
    const s = company();
    s.staff[1].strain = 80;
    s.staff[2].assignment = { ...IDLE };
    s.staff[3].assignment = { ...IDLE };
    project(s);
    const said = chores(s).filter((e) => e.type === 'chat');
    expect(said).toHaveLength(1);
    for (const p of s.staff.slice(1, 4)) expect(said[0].text).toContain(p.name.split(' ')[0]);
    expect(said[0].text).toContain('Inboxer');
  });
});

describe('issue #3192: the maintenance warning', () => {
  const weak = (s, over = {}) => Object.assign(s.products[0], { health: B.needsYou.health - 5, ...over });

  it('needs both a weak product and too little maintenance for it to recover', () => {
    const level = 1 - B.pace.healthRecovery / (B.pace.healthRecovery + B.healthDecay);
    const warned = (upkeep, over) => {
      const s = company();
      weak(s, over);
      cover(s, { upkeep });
      chores(s);
      return needsSignals(s).upkeepShort;
    };
    expect(warned(level - 0.03)).toBe(true);
    expect(warned(level + 0.03)).toBe(false);
    expect(warned(level - 0.03, { health: B.needsYou.health })).toBe(false);
    // The same line holds for copies already sold.
    const boxed = () => ({ boxed: { ...newInventory(), installed: 400 } });
    expect(warned(level - 0.03, boxed())).toBe(true);
    expect(warned(level + 0.03, boxed())).toBe(false);
  });

  it('never comes for a weak side product that earns next to nothing', () => {
    const s = company();
    const side = addProduct(s, { name: 'Sidecar', customers: 5, mrr: 100, health: B.needsYou.health - 20 });
    cover(s, { upkeep: 0.5 });
    chores(s);
    expect(needsSignals(s).upkeepShort).toBe(false);
    side.mrr = s.products[0].mrr;
    chores(s);
    expect(needsSignals(s).upkeepShort).toBe(true);
  });

  describe('small products count together', () => {
    const SICK = B.needsYou.health - 20;
    // Ledgerly, healthy, next to small products with these shares of all revenue.
    const line = (shares, over = {}) => {
      const s = company();
      const rest = 1 - shares.reduce((a, x) => a + x, 0);
      for (const [i, x] of shares.entries()) addProduct(s, { name: `Side ${i}`, customers: 5, mrr: s.products[0].mrr * x / rest, health: SICK, ...over });
      return s;
    };
    const signals = (s, upkeep = 0.5) => { cover(s, { upkeep }); chores(s); return needsSignals(s); };

    it('comes once those that break down bring in a tenth of the revenue together', () => {
      expect(signals(line([0.04, 0.05]))).toMatchObject({ upkeepShort: false, smallWeak: 2, weakProducts: [] });
      expect(signals(line([0.05, 0.06]))).toMatchObject({ upkeepShort: true, smallWeak: 2, weakProducts: [] });
      expect(signals(line([0.05, 0.06]), 1.01).upkeepShort).toBe(false);
    });

    it('comes once enough of them break down, however little they earn', () => {
      const n = B.pace.chores.weakCount;
      const sick = (count, fine) => {
        const s = line(Array(count).fill(0.001));
        for (let i = 0; i < fine; i++) addProduct(s, { name: `Fine ${i}`, mrr: 10 });
        return signals(s);
      };
      expect(sick(n - 1, 0)).toMatchObject({ upkeepShort: false, smallWeak: n - 1 });
      expect(sick(n, 0)).toMatchObject({ upkeepShort: true, smallWeak: n });
      // Ledgerly is one of the healthy ones.
      const most = Math.round(n / B.pace.chores.weakShare);
      expect(sick(n, most - n - 1).upkeepShort).toBe(true);
      expect(sick(n, most - n).upkeepShort).toBe(false);
    });

    it('leaves out the one in an outage, boxed products and those with a row of their own', () => {
      const n = B.pace.chores.weakCount;
      const s = line(Array(n).fill(0.001));
      s.outage = { productId: s.products.at(-1).id, weeks: 1, responderIds: [] };
      expect(signals(s)).toMatchObject({ upkeepShort: false, smallWeak: n - 1 });
      const two = line([0.05, 0.06]);
      two.outage = { productId: two.products.at(-1).id, weeks: 1, responderIds: [] };
      expect(signals(two)).toMatchObject({ upkeepShort: false, smallWeak: 1 });
      const boxed = line(Array(n).fill(0.001));
      boxed.products.at(-1).boxed = { ...newInventory(), installed: 400 };
      boxed.products.at(-1).mrr = 0;
      expect(signals(boxed).smallWeak).toBe(n - 1);
      expect(signals(line([0.2, 0.01]))).toMatchObject({ upkeepShort: true, smallWeak: 1, weakProducts: [{ share: expect.closeTo(0.2, 6) }] });
    });
  });

  it('comes when nobody is free, and stays until it has been solved for a while', () => {
    const s = company();
    weak(s);
    cover(s, { upkeep: 0.5 });
    chores(s);
    expect(needsSignals(s).upkeepShort).toBe(true);
    cover(s);
    for (let i = 1; i < B.pace.chores.solvedWeeks; i++) {
      s.week++;
      chores(s);
      expect(needsSignals(s).upkeepShort, `week ${i}`).toBe(true);
    }
    s.week++;
    chores(s);
    expect(needsSignals(s).upkeepShort).toBe(false);
  });

  it('never comes while free people solve it, or once nothing is on sale', () => {
    const s = company();
    weak(s);
    s.staff.at(-1).assignment = { ...IDLE };
    cover(s, { upkeep: 0.6 });
    chores(s);
    expect(needsSignals(s).upkeepShort).toBe(false);
    // A designer with nothing to do can't help here.
    s.staff.at(-1).assignment = { type: 'sales', targetId: null };
    s.staff[1].assignment = { ...IDLE };
    chores(s);
    expect(needsSignals(s).upkeepShort).toBe(true);
    s.products = [];
    expect(needsSignals(s).upkeepShort).toBe(false);
  });
});

describe('issue #3192: switched off', () => {
  it('the office does none of it', () => {
    B.pace.enabled = false;
    const s = company();
    s.staff[1].strain = 80;
    s.staff[2].assignment = { ...IDLE };
    project(s);
    cover(s, { upkeep: 0.5 });
    const before = JSON.stringify(s);
    expect(chores(s)).toEqual([]);
    expect(JSON.stringify(s)).toBe(before);
    expect(needsSignals(s).upkeepShort).toBe(false);
  });
});
