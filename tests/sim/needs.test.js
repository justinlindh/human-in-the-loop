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
    expect(B.needsYou).toEqual({ runwayWeeks: 8, health: 30, mrrShare: 0.1 });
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

  it('weak products: live products under B.needsYou.health health carrying at least B.needsYou.mrrShare of MRR, worst first', () => {
    const s = burning();
    const fine = addProduct(s, { health: 90, uptime: 0.95, mrr: 5000 });
    const sick = addProduct(s, { health: 29, uptime: 0.7, mrr: 2000 });
    const sicker = addProduct(s, { health: 12, uptime: 0.4, mrr: 1000 });
    const borderline = addProduct(s, { health: 30, uptime: 0.75, mrr: 1000 });
    const tiny = addProduct(s, { health: 5, uptime: 0.2, mrr: 900 });
    addProduct(s, { health: 10, uptime: 0.1, mrr: 5000, killed: true });
    // Live MRR is 9900, so 990 is the floor: the 900 one is too small to bring the founder over.
    expect(needsSignals(s).weakProducts).toEqual([
      { productId: sicker.id, health: 12, mrr: 1000 },
      { productId: sick.id, health: 29, mrr: 2000 },
    ]);
    for (const p of [fine, borderline, tiny]) expect(needsSignals(s).weakProducts.some((w) => w.productId === p.id)).toBe(false);
  });

  it('a lone product with no revenue yet still counts when it is sick', () => {
    const s = burning();
    const p = addProduct(s, { health: 20, mrr: 0 });
    expect(needsSignals(s).weakProducts).toEqual([{ productId: p.id, health: 20, mrr: 0 }]);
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
