import { describe, it, expect } from 'vitest';
import { createGame } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { checkGoals, goalHelpers, goalText } from '../../src/sim/goals.js';
import { GOALS } from '../../src/data/goals.js';
import { addProduct } from './helpers.js';

const GOAL = GOALS.find((g) => g.id === 'customers_1k');

function boxedCompany(installed) {
  const s = createGame({ seed: 4, startEra: 'preinternet' });
  const p = addProduct(s, { category: 'notes', angle: 'boxed', model: null, customers: 0, mrr: 0 });
  p.boxed = { stock: 0, installed, deliveries: [], delivered: installed };
  return s;
}

describe('issue #2066: the 1,000 goal counts copies in use', () => {
  it('a pre-internet company with 1,000 boxed copies installed completes it', () => {
    const s = boxedCompany(1000);
    expect(goalHelpers(s).customers).toBe(1000);
    const ctx = makeCtx(s);
    checkGoals(ctx);
    expect(s.goals.customers_1k.done).toBe(true);
    expect(ctx.events).toContainEqual({ type: 'goal', goalId: 'customers_1k' });
  });

  it('progress counts installed copies, capped at 1,000', () => {
    expect(GOAL.progress(boxedCompany(420), goalHelpers(boxedCompany(420)))).toEqual({ n: 420, of: 1000 });
    const s = boxedCompany(1400);
    expect(GOAL.progress(s, goalHelpers(s))).toEqual({ n: 1000, of: 1000 });
  });

  it('subscribers and installed copies add up in any era', () => {
    const s = createGame({ seed: 4 });
    addProduct(s, { name: 'Planio', customers: 600 });
    const q = addProduct(s, { name: 'Boxio', customers: 100 });
    q.boxed = { stock: 0, installed: 300, deliveries: [], delivered: 300 };
    expect(goalHelpers(s).customers).toBe(1000);
  });

  it('is named "1,000 copies in use" in the pre-internet era and "1,000 customers" after', () => {
    const s = boxedCompany(0);
    expect(goalText(s, GOAL).name).toBe('1,000 copies in use');
    expect(goalText(s, GOAL).desc).not.toMatch(/every month/);
    for (const era of ['dotcom', 'web2', 'classic']) {
      s.era = { id: era, since: s.week };
      expect(goalText(s, GOAL)).toEqual({ name: GOAL.name, desc: GOAL.desc });
    }
    expect(GOAL.name).toBe('1,000 customers');
  });

  it('a goal with no era text reads its own name and desc', () => {
    const s = boxedCompany(0);
    const g = GOALS.find((x) => x.id === 'first_launch');
    expect(goalText(s, g)).toEqual({ name: g.name, desc: g.desc });
  });
});
