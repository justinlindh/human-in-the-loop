import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { productCauses } from '../../src/sim/index.js';
import { competition, maintenanceNeed, productAppeal, supportLoad } from '../../src/sim/products.js';
import { game, addProduct } from './helpers.js';

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

// One healthy product, covered by automation, against rivals exactly as strong as it is when fresh.
function company(over = {}) {
  const s = game(1);
  Object.assign(s, { week: 60, cash: 500000, staff: [], rival: null });
  const p = addProduct(s, { name: 'Ledgerly', model: 'claudius', customers: 1000, mrr: 6000, health: 90, baseHealth: 90, novelty: 5.3, releaseFreshness: 5.3, hype: 0, uptime: 0.95, ...over });
  const market = Object.assign(s.market.categories[p.category], { clones: 0, incumbentStrength: 1 });
  market.incumbentStrength = 0.999 * productAppeal(s, { ...p, novelty: 5.3, uptime: 0.95 }) / competition(s, p).incumbent;
  s.automation.support.level = 1.01 * supportLoad(s).need / B.autoSupportHours;
  s.automation.ops.level = 1.01 * maintenanceNeed(s) / (B.autoOpsMaintenance * s.models[s.automation.ops.model].capability / 100);
  return { s, p };
}
const cause = (s, p, key) => productCauses(s, p.id).find((c) => c.key === key);

describe('issue #3192: what a product page offers an update for', () => {
  it('only for age: copycats, bigger rivals and too much hype are named without one', () => {
    const cases = {
      copies: () => { const c = company(); c.s.market.categories.email.clones = 3; return c; },
      rivals: () => { const c = company(); c.s.market.categories.email.incumbentStrength = 5000; return c; },
      hype: () => company({ hype: 90, score: 4 }),
    };
    for (const [key, make] of Object.entries(cases)) {
      const { s, p } = make();
      expect(cause(s, p, key), key).toMatchObject({ fix: null, helpers: [] });
      B.pace.enabled = false;
      expect(cause(s, p, key).fix, key).toBe('update');
      B.pace.enabled = true;
    }
    const { s, p } = company({ novelty: 0.5 });
    expect(cause(s, p, 'age').fix).toBe('update');
  });

  it('calls a product old once it has aged as much as the office waits for before it suggests a renewal', () => {
    const lost = (n) => { const { s, p } = company({ novelty: 5.3 - n }); return !!cause(s, p, 'age'); };
    const { offerLost } = B.pace.renewal;
    expect([lost(offerLost - 0.1), lost(offerLost)]).toEqual([false, true]);
    B.pace.enabled = false;
    expect(lost(offerLost - 0.1)).toBe(true);
  });

  it('counts what a renewal gives back, all the freshness of the last release', () => {
    const costs = () => { const { s, p } = company({ novelty: 5.3 - B.pace.renewal.offerLost }); return cause(s, p, 'age').cost.amount; };
    const was = B.updateFreshness;
    try {
      B.updateFreshness = 1;
      const all = costs();
      B.pace.enabled = false;
      expect(all).toBeGreaterThan(costs());
    } finally { B.updateFreshness = was; }
  });
});
