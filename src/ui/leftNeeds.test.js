// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { game, addProduct } from '../../tests/sim/helpers.js';
import { createLeftNeeds } from './leftNeeds.js';
import { needRows, numberOn } from './next/model.js';
import { IDLE_LEFT_WEEKS } from './needs.js';

// A saved company with one thing of the kind wrong, and how that thing gets solved.
const company = () => {
  const s = game(1);
  Object.assign(s, { products: [], projects: [], cash: 1e6, chatPrompts: [] });
  s.flags.saveSlot = 1;
  for (const p of s.staff) p.assignment = { type: 'sales', targetId: null };
  return s;
};
const KINDS = {
  'nobody on maintenance': {
    break: (s) => { addProduct(s, { health: 90, mrr: 4000 }); s.ops.maintenanceShortfall = 0.5; },
    solve: (s) => { s.ops.maintenanceShortfall = 0; },
  },
  'a failing product': {
    break: (s) => { addProduct(s, { health: 20, mrr: 4000 }); s.ops.maintenanceShortfall = 0.5; s.flags.keep = true; },
    solve: (s) => { s.products[0].health = 90; s.ops.maintenanceShortfall = 0; },
  },
  'a move to a new model': {
    break: (s) => { addProduct(s, { health: 90, mrr: 4000, migrationDueWeek: s.week + 500 }); },
    solve: (s) => { s.products[0].migrationDueWeek = null; },
  },
  'a project nobody is on': {
    break: (s) => { s.projects = [{ id: 'j1', kind: 'new', name: 'Ledger', progress: 0, pointsNeeded: 10 }]; },
    solve: (s) => { s.projects = []; },
  },
  'an exhausted person': {
    break: (s) => { s.staff[0].strain = 90; },
    solve: (s) => { s.staff[0].strain = 0; },
  },
  'an idle person': {
    break: (s) => { s.staff[0].assignment = { type: 'idle', targetId: null }; },
    solve: (s) => { s.staff[0].assignment = { type: 'sales', targetId: null }; },
  },
};
// The yellow rows, with what was left taken out.
const asks = (s, left) => needRows(s, [], left.for(s)).filter((r) => r.tone !== 'danger');
const leaveAll = (s, left) => { for (const r of asks(s, left)) left.leave(s, r.leave); };

beforeEach(() => localStorage.clear());

describe('leaving a row', () => {
  for (const [name, kind] of Object.entries(KINDS)) {
    it(`${name}: stays away after loading and much later, and returns once it was solved and starts again`, () => {
      const s = company();
      kind.break(s);
      const left = createLeftNeeds();
      expect(asks(s, left).length).toBeGreaterThan(0);
      leaveAll(s, left);
      expect(asks(s, left)).toEqual([]);

      // Loaded again, with fresh objects, and played on.
      const loaded = createLeftNeeds();
      const later = structuredClone(s);
      later.week += name === 'an idle person' ? IDLE_LEFT_WEEKS - 1 : 100;
      expect(asks(later, loaded)).toEqual([]);

      kind.solve(later);
      expect(asks(later, loaded)).toEqual([]);
      kind.break(later);
      if (name === 'a failing product') later.products.length = 1;
      expect(asks(later, loaded).length).toBeGreaterThan(0);
    });
  }

  it('brings an idle person back after a year', () => {
    const s = company();
    KINDS['an idle person'].break(s);
    const left = createLeftNeeds();
    leaveAll(s, left);
    s.week += IDLE_LEFT_WEEKS;
    expect(asks(s, left).map((r) => r.key)).toEqual(['idle']);
  });

  it('brings a move back once, when its date has passed', () => {
    const s = company();
    addProduct(s, { health: 90, mrr: 4000, migrationDueWeek: s.week + 4 });
    const left = createLeftNeeds();
    leaveAll(s, left);
    s.week += 5;
    expect(asks(s, left).map((r) => r.title)).toEqual([expect.stringMatching(/missed its move/)]);
    leaveAll(s, left);
    s.week += 100;
    expect(asks(s, left)).toEqual([]);
  });

  it('keeps one company\'s rows apart from another in the same slot', () => {
    const a = company();
    KINDS['an idle person'].break(a);
    const left = createLeftNeeds();
    leaveAll(a, left);
    const b = company();
    b.seed = a.seed + 1;
    KINDS['an idle person'].break(b);
    expect(asks(b, left).map((r) => r.key)).toContain('idle');
  });
});

describe('where a row\'s number sits', () => {
  it('is somewhere for every row the game can put up, but the outage, which has its own card', () => {
    const s = company();
    for (const kind of Object.values(KINDS)) kind.break(s);
    s.staff[1].pathPending = true;
    s.chatPrompts = [{ id: 'p1' }];
    s.cash = -100;
    const extra = [{ key: 'office-move-0', icon: 'office', text: 'You can move', go: ['office'] }];
    for (const r of needRows(s, extra)) expect(numberOn(r), r.key).not.toBeNull();
  });
});
