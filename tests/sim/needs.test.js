import { describe, it, expect } from 'vitest';
import { needsSignals } from '../../src/sim/index.js';
import { B } from '../../src/sim/balance.js';
import { weeklyRevenue, weeklyCosts } from '../../src/sim/economy.js';
import { game, addStaff, addProduct } from './helpers.js';

const net = (s) => weeklyRevenue(s) - Object.values(weeklyCosts(s)).reduce((a, v) => a + v, 0);
// A company burning cash: no revenue, a few salaries.
function burning() {
  const s = game(1);
  s.products = [];
  s.projects = [];
  return s;
}

describe('issue #2034: NEEDS YOU thresholds', () => {
  it('the thresholds are tunables in balance.js', () => {
    expect(B.needsYou).toEqual({ runwayWeeks: 8, health: 40, revenueShare: 0.1, oversightRisk: 0.002, crewBreatherWeeks: 3 });
  });

  it('runway: weeks of cash at this burn, low at B.needsYou.runwayWeeks or fewer', () => {
    const s = burning();
    const burn = -net(s);
    expect(burn).toBeGreaterThan(0);
    s.cash = burn * 8 + 1;
    expect(needsSignals(s)).toMatchObject({ runwayWeeks: 8, lowRunway: true });
    s.cash = burn * 9;
    expect(needsSignals(s)).toMatchObject({ runwayWeeks: 9, lowRunway: false });
  });

  it('no runway figure while cash grows or is already in the red (the red has its own line)', () => {
    const s = burning();
    s.cash = -1000;
    expect(needsSignals(s)).toMatchObject({ runwayWeeks: null, lowRunway: false });
    s.cash = 1e6;
    addProduct(s, { mrr: 1e7 });
    expect(net(s)).toBeGreaterThan(0);
    expect(needsSignals(s)).toMatchObject({ runwayWeeks: null, lowRunway: false });
  });

  it('red countdown: losing weeks left while cash is below zero, null otherwise', () => {
    const s = burning();
    s.cash = 100;
    expect(needsSignals(s).redWeeksLeft).toBeNull();
    s.cash = -1;
    s.lowCashWeeks = 3;
    expect(needsSignals(s).redWeeksLeft).toBe(B.runwayLoseWeeks - 3);
    s.lowCashWeeks = B.runwayLoseWeeks + 2;
    expect(needsSignals(s).redWeeksLeft).toBe(0);
  });

  it('weak products: under B.needsYou.health health and holding at least B.needsYou.revenueShare of MRR, worst first', () => {
    const s = burning();
    const fine = addProduct(s, { health: 90, uptime: 0.95, mrr: 5000 });
    const sick = addProduct(s, { health: 39, uptime: 0.7, mrr: 2000 });
    const sicker = addProduct(s, { health: 12, uptime: 0.4, mrr: 1000 });
    const borderline = addProduct(s, { health: 40, uptime: 0.75, mrr: 1100 });
    const tiny = addProduct(s, { health: 5, uptime: 0.2, mrr: 900 });
    addProduct(s, { health: 10, uptime: 0.1, mrr: 5000, killed: true });
    // Live MRR is 10000, so 1000 is the floor: the 900 one is too small to bring the founder over.
    expect(needsSignals(s).weakProducts).toEqual([
      { productId: sicker.id, health: 12, uptime: 0.4, share: 0.1 },
      { productId: sick.id, health: 39, uptime: 0.7, share: 0.2 },
    ]);
    for (const p of [fine, borderline, tiny]) expect(needsSignals(s).weakProducts.some((w) => w.productId === p.id)).toBe(false);
  });

  it('a boxed product weighs its trailing-year net sales against every live boxed product\'s', () => {
    const s = burning();
    s.week = 200;
    const sale = (weeks) => ({ salesHistory: weeks.map(([week, net]) => ({ week, net })) });
    const big = addProduct(s, { health: 90, mrr: 0, boxed: sale([[190, 9000], [150, 9000]]) });
    const sick = addProduct(s, { health: 20, uptime: 0.6, mrr: 0, boxed: sale([[195, 2000], [140, 50000]]) });
    const small = addProduct(s, { health: 10, uptime: 0.55, mrr: 0, boxed: sale([[199, 1000]]) });
    // Trailing year from week 148: 18000 + 2000 + 1000 = 21000, so the sick one's 2000 is under a tenth.
    // The 50000 at week 140 is too old to count.
    expect(needsSignals(s).weakProducts).toEqual([]);
    sick.boxed.salesHistory.push({ week: 196, net: 2000 });
    expect(needsSignals(s).weakProducts).toEqual([{ productId: sick.id, health: 20, uptime: 0.6, share: 4000 / 23000 }]);
    expect(needsSignals(s).weakProducts.some((w) => w.productId === small.id || w.productId === big.id)).toBe(false);
  });

  it('a lone product with no revenue yet still counts when it is sick', () => {
    const s = burning();
    const p = addProduct(s, { health: 20, uptime: 0.6, mrr: 0 });
    expect(needsSignals(s).weakProducts).toEqual([{ productId: p.id, health: 20, uptime: 0.6, share: 1 }]);
  });

  it('nobody on maintenance: live products, a maintenance shortfall, and nobody present assigned to it', () => {
    const s = burning();
    expect(needsSignals(s).noMaintenance).toBe(false);
    addProduct(s);
    s.ops.maintenanceShortfall = 0.3;
    for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
    expect(needsSignals(s).noMaintenance).toBe(true);
    const eng = addStaff(s, 'engineer', 'mid', { assignment: { type: 'maintenance', targetId: null } });
    expect(needsSignals(s).noMaintenance).toBe(false);
    eng.mood = 'away';
    expect(needsSignals(s).noMaintenance).toBe(true);
    // Automation that covers the whole load needs nobody.
    s.ops.maintenanceShortfall = 0;
    expect(needsSignals(s).noMaintenance).toBe(false);
  });

  it('is pure: reading it changes nothing', () => {
    const s = burning();
    addProduct(s, { health: 20, uptime: 0.6 });
    const before = JSON.stringify(s);
    needsSignals(s);
    expect(JSON.stringify(s)).toBe(before);
  });
});
