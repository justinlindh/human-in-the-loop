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
    expect(B.needsYou).toEqual({ runwayWeeks: 8, health: 40, uptime: 0.9 });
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

  it('weak products: live products under B.needsYou.health health or under B.needsYou.uptime uptime, worst first', () => {
    const s = burning();
    const fine = addProduct(s, { health: 90, uptime: 0.95 });
    const sick = addProduct(s, { health: 39, uptime: 0.7 });
    const flaky = addProduct(s, { health: 70, uptime: 0.85 });
    addProduct(s, { health: 10, uptime: 0.1, killed: true });
    const weak = needsSignals(s).weakProducts;
    expect(weak).toEqual([
      { productId: sick.id, health: 39, uptime: 0.7, lowHealth: true, lowUptime: true },
      { productId: flaky.id, health: 70, uptime: 0.85, lowHealth: false, lowUptime: true },
    ]);
    expect(weak.some((w) => w.productId === fine.id)).toBe(false);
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
