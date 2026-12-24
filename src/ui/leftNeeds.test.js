// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { dispatch } from '../sim/index.js';
import { game, addProduct } from '../../tests/sim/helpers.js';
import { createLeftNeeds } from './leftNeeds.js';
import { needRows, numberOn } from './next/model.js';
import { LEFT_WEEKS } from './needs.js';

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
const asks = (s, left) => needRows(s, [], left.for(s)).filter((r) => r.tone !== 'danger' && r.key !== 'firstHire');
const leaveAll = (s, left) => { for (const r of asks(s, left)) left.leave(r.leave, r.level); };
// The store over one game in progress, writing through the sim's own actions.
const storeFor = (s) => createLeftNeeds({ act: (a) => dispatch(s, a), live: () => s });

// These clear and start again with every project, so they wait out their weeks whatever happens.
const QUIET = ['nobody on maintenance', 'an idle person'];

describe('leaving a row', () => {
  for (const name of QUIET) {
    it(`${name}: stays away for ${LEFT_WEEKS} weeks though it was solved and started again in between`, () => {
      const s = company();
      KINDS[name].break(s);
      const left = storeFor(s);
      leaveAll(s, left);
      s.week += 4;
      KINDS[name].solve(s);
      expect(asks(s, left)).toEqual([]);
      s.week += 4;
      s.ops.maintenanceShortfall = name === 'nobody on maintenance' ? 0.5 : s.ops.maintenanceShortfall;
      if (name === 'an idle person') KINDS[name].break(s);
      expect(asks(s, left)).toEqual([]);

      const loaded = JSON.parse(JSON.stringify(s));
      loaded.week += LEFT_WEEKS - 9;
      expect(asks(loaded, storeFor(loaded))).toEqual([]);
      loaded.week += 1;
      expect(asks(loaded, storeFor(loaded)).length).toBeGreaterThan(0);
    });
  }

  for (const [name, kind] of Object.entries(KINDS).filter(([n]) => !QUIET.includes(n))) {
    it(`${name}: stays away after loading and much later, and returns once it was solved and starts again`, () => {
      const s = company();
      kind.break(s);
      const left = storeFor(s);
      expect(asks(s, left).length).toBeGreaterThan(0);
      leaveAll(s, left);
      expect(asks(s, left)).toEqual([]);

      // Saved, loaded again and played on.
      const later = JSON.parse(JSON.stringify(s));
      const loaded = storeFor(later);
      later.week += 100;
      expect(asks(later, loaded)).toEqual([]);

      kind.solve(later);
      expect(asks(later, loaded)).toEqual([]);
      kind.break(later);
      if (name === 'a failing product') later.products.length = 1;
      expect(asks(later, loaded).length).toBeGreaterThan(0);
    });
  }

  it('forgets an answered question and a chosen path', () => {
    const s = company();
    s.staff[0].pathPending = true;
    s.chatPrompts = [{ id: 'p1' }];
    const left = storeFor(s);
    leaveAll(s, left);
    expect(Object.keys(s.needsLeft)).toHaveLength(2);
    s.staff[0].pathPending = false;
    s.chatPrompts[0].resolved = true;
    asks(s, left);
    expect(s.needsLeft).toEqual({});
  });

  it('brings a move back once, when its date has passed', () => {
    const s = company();
    addProduct(s, { health: 90, mrr: 4000, migrationDueWeek: s.week + 4 });
    const left = storeFor(s);
    leaveAll(s, left);
    s.week += 5;
    expect(asks(s, left).map((r) => r.title)).toEqual([expect.stringMatching(/missed its move/)]);
    leaveAll(s, left);
    s.week += 100;
    expect(asks(s, left)).toEqual([]);
  });

  it('writes nothing to a save that is only being looked at', () => {
    const s = company();
    KINDS['an idle person'].break(s);
    leaveAll(s, storeFor(s));
    const card = JSON.parse(JSON.stringify(s));
    KINDS['an idle person'].solve(card);
    const sent = [];
    createLeftNeeds({ act: (a) => sent.push(a), live: () => s }).for(card);
    expect(sent).toEqual([]);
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
