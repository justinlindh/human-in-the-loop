// The "Falling" mark, what an update brings and how old products fade (#3457), all behind B.falling.enabled.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGame, customerChange, dispatch, fallingInfo, productCauses, tick, updatePreview } from '../../src/sim/index.js';
import { getSystems, makeCtx } from '../../src/sim/registry.js';
import { boxDemand, churnRate, salesForce } from '../../src/sim/products.js';
import { newInventory } from '../../src/sim/boxed.js';
import { projectRates } from '../../src/sim/work.js';
import { reviewScore } from '../../src/sim/projects.js';
import { B } from '../../src/sim/balance.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addProduct, snapshot } from './helpers.js';

const F = B.falling;
let keep;
beforeEach(() => { keep = structuredClone(F); F.enabled = true; });
afterEach(() => { Object.assign(F, keep); });

const system = (s, name = 'falling') => { const ctx = makeCtx(s); getSystems().find((x) => x.name === name).fn(ctx); return ctx.events; };
const of = (events, type) => events.filter((e) => e.type === type);
const SKILLS = { features: 40, polish: 40, reliability: 40, novelty: 40 };
const builder = (s, skills = {}, more = {}) => {
  const p = addStaff(s, 'engineer', 'mid', { mood: 'ok', traits: [], level: 7, xp: 0, strain: 0, meaning: 60, remote: false, assignment: { type: 'idle', targetId: null }, skills: { ...SKILLS, ...skills }, ...more });
  (s.flags.vacationDue ??= {})[p.id] = s.week + 500;
  return p;
};
// A company at week 300 whose product last released `since` weeks ago and held these customers in the last five weeks.
function company({ recent = [1000, 990, 980, 965, 950], since = 60, ...over } = {}) {
  const s = game(1);
  Object.assign(s, { week: 300, candidatesWeek: 300, cash: 1e6, staff: [], rival: null });
  const p = addProduct(s, { name: 'Inboxhub', model: null, customers: recent.at(-1), mrr: 5000, novelty: 0.2, releaseFreshness: 5, launchedWeek: 100, falling: null, recent: recent.slice(0, -1), ...over });
  s.flags.releasedWeek[p.id] = s.week - since;
  s.automation.engineering.level = 0;
  Object.assign(s.market.categories[p.category], { clones: 0, incumbentStrength: 1 });
  s.ops.maintenanceShortfall = 0;
  s.automation.support.level = 1;
  s.automation.ops.level = 1;
  return { s, p };
}
const boxed = (s, sales, over = {}) => {
  const p = addProduct(s, { name: 'Boxly', model: null, angle: 'boxed', novelty: 0.2, releaseFreshness: 5, launchedWeek: 100, falling: null, recent: [], ...over });
  p.boxed = { ...newInventory(), stock: 500, delivered: 900, installed: 400, salesHistory: sales.map((net, i) => ({ week: s.week - sales.length + 1 + i, net })), weeklyNet: sales.at(-1) };
  s.flags.releasedWeek[p.id] = s.week - 60;
  return p;
};
const sales = (before, last) => [...Array(13).fill(before), ...Array(13).fill(last)];
// Starting takes a builder on staff, even an idle one.
function start(s, p) {
  if (!s.staff.length) builder(s);
  const { projectId } = dispatch(s, { type: 'startProject', kind: 'update', productId: p.id });
  return s.projects.find((j) => j.id === projectId);
}
const puton = (s, j, ...people) => { for (const x of people) x.assignment = { type: 'project', targetId: j.id }; };
const build = (s) => { const ctx = makeCtx(s); for (const n of ['work', 'projects']) getSystems().find((x) => x.name === n).fn(ctx); return ctx.events; };
function reload(s) {
  const slots = new Map();
  const store = { getItem: (k) => slots.get(k) ?? null, setItem: (k, v) => slots.set(k, String(v)), removeItem: (k) => slots.delete(k) };
  saveGame(s, store);
  return loadGame(store).state;
}

describe('switched off', () => {
  beforeEach(() => { F.enabled = false; });

  it('sets no field, sends no event and answers null', () => {
    const { s, p } = company({ since: 200 });
    delete p.falling;
    delete p.recent;
    const j = start(s, p);
    puton(s, j, builder(s));
    const events = [];
    for (let i = 0; i < 6; i++) events.push(...tick(s));
    expect([...of(events, 'productFalling'), ...of(events, 'productTurned')]).toEqual([]);
    expect([p, j].map((x) => ['falling', 'recent', 'fix'].filter((k) => k in x))).toEqual([[], []]);
    expect(s.flags).not.toHaveProperty('fadeFrom');
    expect(s.flags).not.toHaveProperty('lastDown');
    expect([fallingInfo(s, p.id), updatePreview(s, p.id, [])]).toEqual([null, null]);
  });

  it('an old product loses no more than a young one, and an update gives back 3', () => {
    const { s, p } = company({ since: 400 });
    const force = salesForce(s);
    const old = churnRate(s, p, force);
    s.flags.releasedWeek[p.id] = s.week;
    expect(churnRate(s, p, force)).toBe(old);
    const j = start(s, p);
    puton(s, j, builder(s));
    j.progress = j.pointsNeeded - 0.01;
    build(s);
    expect(p.novelty).toBeCloseTo(0.2 + B.updateFreshness, 9);
  });
});

describe('when the mark comes on and goes off', () => {
  it('on at 5% of the customers lost in 4 weeks, with one event', () => {
    const { s, p } = company();
    expect(of(system(s), 'productFalling')).toEqual([{ type: 'productFalling', productId: p.id, reason: p.falling.reason }]);
    expect(p.falling.since).toBe(300);
    expect(p.recent).toEqual([1000, 990, 980, 965, 950]);
    s.week++;
    p.customers = 930;
    expect(of(system(s), 'productFalling')).toEqual([]);
    expect([p.falling.since, p.recent]).toEqual([300, [990, 980, 965, 950, 930]]);
  });

  it('not at 4.9%, and not before there are five weeks of figures', () => {
    const a = company({ recent: [1000, 990, 980, 965, 951] });
    const b = company({ recent: [1000, 800, 700, 600] });
    for (const { s, p } of [a, b]) { system(s); expect(p.falling).toBeNull(); }
  });

  it('stays until the loss is under 2.5%', () => {
    const { s, p } = company();
    system(s);
    const at = (customers) => { p.recent = Array(5).fill(1000); p.customers = customers; system(s); return p.falling !== null; };
    expect([at(970), at(975), at(976)]).toEqual([true, true, false]);
  });

  it('only for a product that brings in 5% of the income, and gone below 2.5%', () => {
    const { s, p } = company();
    const big = addProduct(s, { name: 'Big', model: null, category: p.category, customers: 0, falling: null, recent: [], releaseFreshness: 5 });
    const shareOf = (share) => { big.customers = p.customers * (1 - share) / share; big.recent = Array(5).fill(big.customers); };
    p.recent = Array(4).fill(1000);
    p.customers = 900;
    shareOf(0.04);
    system(s);
    expect(p.falling).toBeNull();
    p.recent = Array(4).fill(1000);
    shareOf(0.06);
    system(s);
    expect(p.falling).not.toBeNull();
    p.recent = Array(5).fill(1000);
    shareOf(0.02);
    expect(of(system(s), 'productTurned')).toEqual([]);
    expect(p.falling).toBeNull();
  });

  it('not during an outage nor in the 4 weeks after it, while one that is up stays', () => {
    const { s, p } = company();
    const falling = () => { p.recent = [1000, 990, 980, 965]; p.customers = 900; system(s); return p.falling !== null; };
    s.outage = { productId: p.id, weeks: 1, severity: 2, kind: 'outage', responderIds: [], unrecoverable: false };
    expect(falling()).toBe(false);
    s.outage = null;
    const seen = [];
    for (let i = 0; i < 5; i++) { s.week++; seen.push(falling()); }
    expect(seen).toEqual([false, false, false, false, true]);
    s.outage = { productId: p.id, weeks: 1, severity: 2, kind: 'outage', responderIds: [], unrecoverable: false };
    expect(falling()).toBe(true);
  });

  it('a boxed product: 15% fewer sales in 13 weeks than in the 13 before, until the drop is under 7%', () => {
    const { s } = company({ customers: 0, recent: [0, 0, 0, 0, 0] });
    const p = boxed(s, sales(1000, 860));
    const at = (last) => { p.boxed.salesHistory = p.boxed.salesHistory.map((x, i) => ({ ...x, net: i < 13 ? 1000 : last })); system(s); return p.falling !== null; };
    expect([at(860), at(850), at(920), at(929), at(931)]).toEqual([false, true, true, true, false]);
    expect(p.recent).toEqual([]);
  });

  it('a boxed product: not in the 26 weeks after a release, on an empty shelf, or for the weeks it was empty', () => {
    const { s } = company({ customers: 0, recent: [0, 0, 0, 0, 0] });
    const p = boxed(s, sales(1000, 500));
    s.flags.releasedWeek[p.id] = s.week - 25;
    system(s);
    expect(p.falling).toBeNull();
    s.flags.releasedWeek[p.id] = s.week - 26;
    p.boxed.stock = 0;
    system(s);
    expect(p.falling).toBeNull();
    p.boxed.stock = 100;
    p.boxed.salesHistory = p.boxed.salesHistory.map((x, i) => ({ ...x, net: i >= 14 && i < 22 ? 0 : 1000 }));
    system(s);
    expect(p.falling).toBeNull();
    p.boxed.salesHistory = p.boxed.salesHistory.slice(1).map((x) => ({ ...x, net: x.week > s.week - 13 ? 500 : 1000 }));
    system(s);
    expect(p.falling).toBeNull();
  });
});

describe('the reason', () => {
  it('is the biggest cause something can be done about, and names the strength an update needs', () => {
    const { s, p } = company();
    system(s);
    const info = fallingInfo(s, p.id);
    const top = productCauses(s, p.id).find((c) => c.fix);
    expect(info).toEqual({ since: 300, loss: 0.05, share: 1, reason: top.key, detail: top.detail, cost: top.cost, stat: { age: 'polish', copies: 'novelty' }[top.key] ?? 'features', fix: 'update', updating: false });
    s.market.categories[p.category].clones = 40;
    system(s);
    expect(fallingInfo(s, p.id)).toMatchObject({ reason: 'copies', stat: 'novelty', detail: '40 copycats in its market' });
  });

  it('is one no update helps with when support is what costs most', () => {
    const { s, p } = company({ recent: [100000, 99000, 98000, 96500, 95000] });
    s.automation.support.level = 0;
    p.novelty = 5;
    system(s);
    expect(fallingInfo(s, p.id)).toMatchObject({ reason: 'support', stat: null, fix: 'staff' });
  });

  it('an update works on the biggest cause it can put right, even when the mark has another reason', () => {
    const { s, p } = company({ recent: [100000, 99000, 98000, 96500, 95000] });
    s.automation.support.level = 0;
    s.automation.ops.level = 1e6;
    p.novelty = 1;
    Object.assign(s.market.categories[p.category], { clones: 0, incumbentStrength: 0 });
    system(s);
    expect(fallingInfo(s, p.id)).toMatchObject({ reason: 'support', stat: null });
    expect(updatePreview(s, p.id, [])).toMatchObject({ reason: 'age', stat: 'polish' });
    expect(start(s, p).fix).toMatchObject({ reason: 'age', stat: 'polish' });
  });

  it('a product with nothing an update puts right has no strength for a crew to match', () => {
    const { s, p } = company({ novelty: 5, recent: [950, 950, 950, 950, 950] });
    s.market.categories[p.category].incumbentStrength = 0;
    s.automation.support.level = 1e6;
    const best = builder(s, { features: 100, polish: 100, reliability: 100, novelty: 100 });
    expect(updatePreview(s, p.id, [best.id])).toMatchObject({ reason: 'age', stat: null, fit: 0, outlook: 'little' });
  });

  it('stays the same kind while the update is being built, and the mark says so', () => {
    const { s, p } = company();
    system(s);
    const { reason } = p.falling;
    const j = start(s, p);
    expect(j.fix).toEqual({ reason, stat: fallingInfo(s, p.id).stat, effort: 0, skill: 0 });
    system(s);
    expect(fallingInfo(s, p.id)).toMatchObject({ reason, updating: true, fix: null });
  });

  it('falls back on age when no cause is worth a mention', () => {
    const { s, p } = company({ novelty: 5 });
    s.market.categories[p.category].incumbentStrength = 0;
    s.automation.support.level = 1e6;
    system(s);
    expect(productCauses(s, p.id)).toEqual([]);
    expect(fallingInfo(s, p.id)).toMatchObject({ reason: 'age', stat: 'polish', cost: null, fix: 'update' });
  });

  it('nothing to say without the mark, for an unknown product, or for one that is gone', () => {
    const { s, p } = company();
    expect([fallingInfo(s, p.id), fallingInfo(s, 'nope')]).toEqual([null, null]);
    system(s);
    p.killed = true;
    expect(fallingInfo(s, p.id)).toBeNull();
    system(s);
    expect(p.falling).toBeNull();
  });
});

describe('what an update brings', () => {
  // The freshness this crew's update gives back, released `since` weeks before it ships.
  function shipped(skills, { since = 60, novelty = 0, stat = 'polish', reason = 'age', ...over } = {}) {
    const { s, p } = company({ since, novelty, ...over });
    const j = start(s, p);
    Object.assign(j.fix, { reason, stat });
    puton(s, j, ...skills.map((x) => builder(s, { [stat ?? 'polish']: x })));
    j.progress = j.pointsNeeded - 0.01;
    const before = { score: p.score, version: p.version };
    const events = build(s);
    expect(p.version).toBe(before.version + 1);
    return { s, p, j, before, events, gain: p.novelty - novelty };
  }

  it('2 with the wrong people, up to 8 with the best', () => {
    const gains = [40, 60, 77.5, 95, 100].map((x) => +shipped([x, x]).gain.toFixed(6));
    expect(gains).toEqual([2, 2, 5, 8, 8]);
  });

  it('the average skill counts by the work each of them put in', () => {
    const { s, p } = company();
    const j = start(s, p);
    Object.assign(j.fix, { reason: 'age', stat: 'polish' });
    puton(s, j, builder(s, { polish: 90 }, { level: 14 }), builder(s, { polish: 60 }, { level: 1 }));
    build(s);
    const average = j.fix.skill / j.fix.effort;
    expect(average).toBeGreaterThan(75);
    expect(average).toBeLessThan(90);
    expect(j.fix.effort).toBeCloseTo(j.progress, 6);
  });

  it('agents count as 90% of the people they work with, and alone as the wrong crew', () => {
    const { s, p } = company();
    s.automation.engineering.level = 1;
    const j = start(s, p);
    Object.assign(j.fix, { reason: 'age', stat: 'polish' });
    build(s);
    expect(j.fix.effort).toBeGreaterThan(0);
    expect(j.fix.skill / j.fix.effort).toBeLessThan(60);
    Object.assign(j.fix, { effort: 0, skill: 0 });
    puton(s, j, builder(s, { polish: 100 }));
    build(s);
    expect(j.fix.skill / j.fix.effort).toBeGreaterThan(90);
    expect(j.fix.skill / j.fix.effort).toBeLessThan(100);
  });

  it('only 2 when no update helps with the reason', () => {
    expect(shipped([100], { reason: 'support', stat: null }).gain).toBeCloseTo(2, 9);
  });

  it('soon after the last release only that share, and never above 10', () => {
    expect(shipped([95], { since: 13 }).gain).toBeCloseTo(4, 9);
    expect(shipped([95], { since: 26 }).gain).toBeCloseTo(8, 9);
    expect(shipped([95], { since: 60, novelty: 6 }).p.novelty).toBe(10);
  });

  describe('the score', () => {
    const weak = (skills, level = 0) => {
      const { s, p } = company({ novelty: 0, score: 9.4, reviewBase: 9.4, stats: { features: 5, polish: 5, reliability: 5, novelty: 5 } });
      const j = start(s, p);
      Object.assign(j.fix, { reason: 'age', stat: 'polish' });
      s.automation.engineering.level = level;
      puton(s, j, ...skills.map((x) => builder(s, { polish: x })));
      j.progress = j.pointsNeeded - 0.01;
      build(s);
      expect(p.version).toBe(2);
      return p;
    };

    it('never falls, whoever builds the update, and agents alone keep it too', () => {
      for (const p of [weak([78]), weak([70]), weak([5]), weak([], 1)]) {
        expect(p.score).toBeGreaterThanOrEqual(9.4);
        expect(p.score).toBeLessThan(9.6);
        expect(p.score).toBeCloseTo(p.reviews.reduce((n, r) => n + r.score, 0) / p.reviews.length, 1);
        expect(p.reviewBase).toBe(9.4);
      }
    });

    it('keepsScore sets how right a crew has to be for that', () => {
      F.keepsScore = 0.5;
      const good = weak([78]), bad = weak([70]);
      expect(good.score).toBeGreaterThanOrEqual(9.4);
      expect(bad.score).toBeLessThan(9.4);
      expect(bad.reviewBase).toBeLessThan(9.4);
    });
  });

  it('a 10 stays a 10 with a good crew, whatever each outlet makes of it', () => {
    const scores = Array.from({ length: 60 }, (_, i) => shipped([95], { score: 10, reviewBase: 10, launchedWeek: 40 + i }).p.score);
    expect(scores.filter((x) => x !== 10)).toEqual([]);
  });

  it('after a kept score the next version is measured against the work that earned it', () => {
    const parts = { quality: 1.4, bar: 1, combo: 1, trend: 1, low: [], by: null };
    const { s, p } = shipped([95], { score: 7, reviewBase: 7.2, scoreParts: parts });
    expect([p.score, p.reviewBase, p.scoreParts]).toEqual([7, 7.2, parts]);
    s.staff = [];
    // Built with 1.5 points of work for each point it needed, which earns more than the last version did.
    const j = start(s, p);
    for (const st of ['features', 'polish', 'reliability']) j.stats[st] = 0.5 * j.pointsNeeded;
    j.progress = j.pointsNeeded;
    const { base } = reviewScore(structuredClone(s), j);
    build(s);
    expect(p.version).toBe(3);
    expect(Math.abs(p.score - (7 + base - 7.2))).toBeLessThan(0.13);
    expect(p.reviewBase).toBe(base);
    expect(p.scoreParts.quality).toBeCloseTo(1.5, 6);
  });

  describe('productTurned', () => {
    const marked = { since: 290, reason: 'age' };
    // Weeks after the update, with these customers four weeks ago and now.
    const at = (s, p, weeks, then, now) => {
      s.week = s.flags.releasedWeek[p.id] + weeks;
      p.recent = Array(4).fill(then);
      p.recent.unshift(then);
      p.customers = now;
      return of(system(s), 'productTurned');
    };

    it('comes once, in the first week the mark is off and the product has grown', () => {
      const { s, p } = shipped([95], { falling: { ...marked } });
      expect(at(s, p, 3, 1000, 960)).toEqual([]);
      expect(p.falling).not.toBeNull();
      expect(at(s, p, 6, 1000, 990)).toEqual([]);
      expect(p.falling).toBeNull();
      expect(at(s, p, 13, 1000, 1001)).toEqual([{ type: 'productTurned', productId: p.id, version: 2 }]);
      expect(at(s, p, 13, 1000, 1100)).toEqual([]);
    });

    it('not after 13 weeks, nor for an update that came out without the mark', () => {
      const late = shipped([95], { falling: { ...marked } });
      expect([...at(late.s, late.p, 13, 1000, 990), ...at(late.s, late.p, 14, 1000, 1100)]).toEqual([]);
      const plain = shipped([95]);
      expect(at(plain.s, plain.p, 6, 1000, 1100)).toEqual([]);
    });

    it('a box: more copies sold in 13 weeks than in the 13 before, within 26 weeks', () => {
      const { s } = company({ customers: 0, recent: [0, 0, 0, 0, 0] });
      const p = boxed(s, sales(1000, 1100), { version: 2, falling: { ...marked } });
      const turned = (weeks) => { s.flags.turning = { [p.id]: 2 }; s.flags.releasedWeek[p.id] = s.week - weeks; return of(system(s), 'productTurned').length; };
      expect([turned(26), turned(20)]).toEqual([1, 1]);
      p.boxed.salesHistory = p.boxed.salesHistory.map((x) => ({ ...x, net: 1000 }));
      expect(turned(20)).toBe(0);
    });
  });
});

describe('old products', () => {
  const extra = (weeks) => {
    const { s, p } = company({ since: weeks });
    const loss = churnRate(s, p, salesForce(s));
    s.flags.releasedWeek[p.id] = s.week;
    return loss - churnRate(s, p, salesForce(s));
  };

  it('lose 0.4% more a week from a year and a half on, and 0.4% more every 26 weeks up to 1.6%', () => {
    expect([77, 78, 103, 104, 130, 156, 290].map((w) => +extra(w).toFixed(6))).toEqual([0, 0.004, 0.004, 0.008, 0.012, 0.016, 0.016]);
  });

  it('boxes sell 10% less, and 10% more every 26 weeks up to 40%', () => {
    const { s } = company();
    const p = boxed(s, sales(1000, 1000));
    const at = (w) => { s.flags.releasedWeek[p.id] = s.week - w; return boxDemand(s, p, 1000, 0.1); };
    const today = at(0);
    expect([77, 78, 104, 156, 290].map((w) => +(at(w) / today).toFixed(6))).toEqual([1, 0.9, 0.8, 0.6, 0.6]);
  });

  it('age says how long it has been: a year and a half, then whole years', () => {
    const { s, p } = company({ since: 60, recent: [4000, 4000, 4000, 4000, 4000] });
    const says = (w) => { s.flags.releasedWeek[p.id] = s.week - w; return productCauses(s, p.id).find((c) => c.key === 'age').detail; };
    expect([77, 78, 103, 104, 155, 156].map(says)).toEqual(['An update makes it feel newer', ...Array(2).fill('No update for a year and a half'), ...Array(2).fill('No update for 2 years'), 'No update for 3 years']);
  });

  it('it is part of age, which names the years, and the week ahead counts it', () => {
    const { s, p } = company({ since: 60, recent: [4000, 4000, 4000, 4000, 4000] });
    const age = () => productCauses(s, p.id).find((c) => c.key === 'age');
    const young = age(), before = customerChange(s, p.id).net;
    expect(young.detail).toBe('An update makes it feel newer');
    s.flags.releasedWeek[p.id] = s.week - 160;
    expect(age().detail).toBe('No update for 3 years');
    expect(age().cost.amount).toBeGreaterThan(young.cost.amount);
    expect(customerChange(s, p.id).net).toBeLessThan(before);
    p.novelty = p.releaseFreshness = 5;
    expect(age()).toBeDefined();
  });

  it('a product with no release of its own counts from its launch or purchase', () => {
    const { s, p } = company();
    delete s.flags.releasedWeek[p.id];
    p.launchedWeek = s.week - 78;
    const loss = churnRate(s, p, salesForce(s));
    p.launchedWeek = s.week - 77;
    expect(loss - churnRate(s, p, salesForce(s))).toBeCloseTo(0.004, 9);
  });
});

describe('updatePreview', () => {
  const preview = (s, p, ...people) => updatePreview(s, p.id, people.map((x) => x.id));

  it('says how right the crew is, when it ships and what it leaves, and changes nothing', () => {
    const { s, p } = company();
    const other = addProduct(s, { name: 'Other', falling: null, recent: [] });
    const j = start(s, other);
    const good = builder(s, { polish: 95 }), fair = builder(s, { polish: 72 }), poor = builder(s);
    puton(s, j, good);
    system(s);
    p.falling = { ...p.falling };
    const before = snapshot(s);
    const best = preview(s, p, good);
    expect(best).toMatchObject({ reason: 'age', stat: 'polish', fit: 1, outlook: 'good', soon: 0 });
    expect(best.weeks).toBeGreaterThan(0);
    expect(best.worse).toContainEqual(expect.objectContaining({ project: { id: j.id, name: j.name, stops: true } }));
    expect(preview(s, p, fair)).toMatchObject({ outlook: 'some', worse: [] });
    expect(preview(s, p, poor)).toMatchObject({ fit: 0, outlook: 'little' });
    expect(preview(s, p)).toMatchObject({ reason: 'age', fit: 0, outlook: 'little', weeks: null, worse: [] });
    expect(snapshot(s)).toBe(before);
    expect([updatePreview(s, 'nope', []), updatePreview(s, p.id, ['nope']).weeks]).toEqual([null, null]);
  });

  it('is right about how long it takes and how well the crew fits', () => {
    const { s, p } = company();
    const crew = [builder(s, { polish: 88 }), builder(s, { polish: 74 }, { level: 11 })];
    const said = preview(s, p, ...crew);
    const j = start(s, p);
    puton(s, j, ...crew);
    expect(Math.ceil(j.pointsNeeded / projectRates(s)[j.id])).toBe(said.weeks);
    for (let i = 1; i < said.weeks; i++) build(s);
    expect((j.fix.skill / j.fix.effort - 60) / 35).toBeCloseTo(said.fit, 6);
    expect(p.version).toBe(1);
    build(s);
    expect(p.version).toBe(2);
  });

  it('right after a release only what is left to gain counts', () => {
    const { s, p } = company({ since: 0, novelty: 0 });
    const crew = Array.from({ length: 4 }, () => builder(s, { polish: 100 }, { level: 20 }));
    const { weeks, soon, outlook } = preview(s, p, ...crew);
    expect(weeks).toBeLessThan(26);
    // It ships in the last of those weeks.
    expect(soon).toBe(26 - (weeks - 1));
    const gain = 8 * (weeks - 1) / 26;
    expect(outlook).toBe(gain >= 5 ? 'good' : gain >= 3.5 ? 'some' : 'little');
    p.novelty = p.releaseFreshness = 9.5;
    s.flags.releasedWeek[p.id] = s.week - 60;
    expect(preview(s, p, ...crew).outlook).toBe('little');
  });
});

describe('saves', () => {
  it('an older one starts without marks, and its old products get a year before they fade', () => {
    F.enabled = false;
    const { s, p } = company({ since: 280 });
    delete p.falling;
    delete p.recent;
    start(s, p);
    F.enabled = true;
    const x = reload(s);
    const q = x.products[0];
    expect([q.falling, q.recent, x.flags.fadeFrom]).toEqual([null, [], 300]);
    expect(x.projects[0].fix).toMatchObject({ reason: expect.any(String), effort: 0, skill: 0 });
    const churn = () => churnRate(x, q, salesForce(x));
    const now = churn();
    x.week += 51;
    expect(churn()).toBeCloseTo(now, 12);
    x.week += 1;
    expect(churn() - now).toBeCloseTo(F.fade.churn, 9);
  });

  it('one that had the rules keeps its marks and gets no fadeFrom', () => {
    const { s, p } = company();
    system(s);
    const x = reload(s);
    expect(x.products[0]).toMatchObject({ falling: p.falling, recent: p.recent });
    expect(x.flags.fadeFrom).toBeUndefined();
  });

  it('new products and projects have their fields from the start', () => {
    const s = createGame({ seed: 4 });
    s.cash = 1e6;
    const { projectId } = dispatch(s, { type: 'startProject', kind: 'new', name: 'Fresh', category: s.market.unlockedCategories[0], angle: s.market.unlockedAngles[0], size: 'small' });
    const j = s.projects.find((x) => x.id === projectId);
    expect(j.fix).toBeNull();
    j.progress = j.pointsNeeded;
    for (let i = 0; i < 30 && !s.products.length; i++) {
      for (let c = 0; s.pendingDecision && c < 4; c++) dispatch(s, { type: 'resolveDecision', choice: c });
      j.userTest = null;
      for (const x of s.staff) x.assignment = { type: 'project', targetId: j.id };
      tick(s);
    }
    expect(s.products[0]).toMatchObject({ falling: null, recent: [expect.any(Number)] });
  });
});
