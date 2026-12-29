import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { needsSignals, productCauses } from '../../src/sim/index.js';
import { maintenanceNeed, productsSystem, supportLoad } from '../../src/sim/products.js';
import { makeCtx } from '../../src/sim/registry.js';
import { newInventory } from '../../src/sim/boxed.js';
import { game, addProduct } from './helpers.js';

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

// The share missing at which an online product neither gains nor loses health, with no perks.
const level = () => B.pace.healthRecovery / (B.pace.healthRecovery + B.healthDecay);

function company(over = {}) {
  const s = game(1);
  Object.assign(s, { week: 60, cash: 500000, staff: [], rival: null });
  const p = addProduct(s, { name: 'Ledgerly', customers: 1000, mrr: 6000, health: 50, baseHealth: 90, uptime: 0.8, ...over });
  return { s, p };
}
const boxedOver = () => ({ boxed: { ...newInventory(), installed: 400 } });

// What one week does to the health of a product while `missing` of the maintenance is.
function week(missing, over = {}, setup = () => {}) {
  const { s, p } = company(over);
  setup(s);
  s.ops.maintenanceCapacity = (1 - missing) * maintenanceNeed(s);
  const before = p.health;
  productsSystem(makeCtx(s));
  return p.health - before;
}
const upkeepAt = (missing, over = {}) => {
  const { s, p } = company(over);
  s.automation.support.level = 1.01 * supportLoad(s).need / B.autoSupportHours;
  s.automation.ops.level = (missing ? 1 - missing : 1.01) * maintenanceNeed(s) / (B.autoOpsMaintenance * s.models[s.automation.ops.model].capability / 100);
  return productCauses(s, p.id).find((c) => c.key === 'upkeep');
};

describe('issue #3192: an online product recovers by the share of maintenance that is covered', () => {
  it('gains the covered share of a full recovery and loses the missing share of a full decay', () => {
    for (const missing of [0, 0.05, 0.3, 1]) {
      expect(week(missing), `${missing}`).toBeCloseTo(B.pace.healthRecovery * (1 - missing) - B.healthDecay * missing, 6);
    }
    expect(week(level() - 0.02)).toBeGreaterThan(0);
    expect(week(level() + 0.02)).toBeLessThan(0);
  });

  it('never goes above the health it launched with', () => {
    expect(week(0.05, { health: 89.9 })).toBeCloseTo(0.1, 6);
  });

  it('loses less with the perks that slow wear', () => {
    const perked = week(0.3, {}, (s) => { s.research.done.push('ci_cd'); });
    expect(perked).toBeGreaterThan(week(0.3));
  });

  it('any shortage still stops the recovery with the switch off', () => {
    B.pace.enabled = false;
    expect(week(0.05)).toBeCloseTo(-B.healthDecay * 0.05, 6);
    expect(week(0)).toBeCloseTo(B.healthRecovery, 6);
  });
});

describe('issue #3192: the tray hears whether maintenance is what holds online products back', () => {
  it('only while they lose health to it, and at any shortage with the switch off', () => {
    const losing = (missing) => {
      const { s } = company();
      s.ops.maintenanceShortfall = missing;
      return needsSignals(s).upkeepLosing;
    };
    expect([0, level() - 0.02, level() + 0.02].map(losing)).toEqual([false, false, true]);
    B.pace.enabled = false;
    expect([0, level() - 0.02, level() + 0.02].map(losing)).toEqual([false, true, true]);
  });

  it('never with nothing on sale', () => {
    const { s } = company({ killed: true });
    s.ops.maintenanceShortfall = 1;
    expect(needsSignals(s).upkeepLosing).toBe(false);
  });
});

describe('issue #3192: a product page blames maintenance only while the product is losing health', () => {
  it('names maintenance without a fix while the product recovers', () => {
    expect(upkeepAt(level() - 0.04).fix).toBe(null);
    expect(upkeepAt(level() + 0.04).fix).toBe('staff');
    B.pace.enabled = false;
    expect(upkeepAt(level() - 0.04).fix).toBe('staff');
  });

  it('blames a missed migration alone for a product that would recover without it', () => {
    const { s, p } = company({ migrationDueWeek: 50, health: 5, uptime: 0.5 });
    const keys = () => {
      s.automation.support.level = 1.01 * supportLoad(s).need / B.autoSupportHours;
      s.automation.ops.level = (1 - level() + 0.02) * maintenanceNeed(s) / (B.autoOpsMaintenance * s.models[s.automation.ops.model].capability / 100);
      return productCauses(s, p.id).map((c) => c.key);
    };
    expect(keys()).toContain('migration');
    expect(keys()).not.toContain('upkeep');
    B.pace.enabled = false;
    expect(keys()).toContain('upkeep');
  });
});

describe('issue #3192: copies already sold', () => {
  it('wear as before', () => {
    const on = [0, 0.05, 0.5].map((m) => week(m, boxedOver()));
    expect(on[0]).toBe(0);
    expect(on[1]).toBeCloseTo(-B.healthDecay * 0.05, 6);
    expect(on[2]).toBeCloseTo(-B.healthDecay * 0.5, 6);
  });
});
