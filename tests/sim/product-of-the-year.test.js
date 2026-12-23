import { describe, it, expect } from 'vitest';
import { annualSystem } from '../../src/sim/calendar.js';
import { noteRelease, projectsSystem } from '../../src/sim/projects.js';
import { B } from '../../src/sim/balance.js';
import { incumbentFor } from '../../src/data/incumbents.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, classicGame, addProduct, addStaff, dispatch, makeCtx } from './helpers.js';

const ceremony = (year) => year * 52 + 49;
const run = (s, year) => { s.week = ceremony(year); const c = makeCtx(s); annualSystem(c); return c.events; };
const title = (ev) => ev.filter((e) => e.type === 'award' && e.text.startsWith('Product of the Year')).map((e) => e.text);
const posts = (ev) => ev.filter((e) => e.type === 'chat' && e.from === '@saasies' && e.text.includes('Product of the Year')).map((e) => e.text);
const release = (s, p, week) => { noteRelease(s, p, week); return p; };
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

describe('issue #2815: Product of the Year is for something launched or updated since the last ceremony', () => {
  it('a product left alone since the last ceremony cannot win, however good it is', () => {
    const s = classicGame();
    const p = addProduct(s, { name: 'Planio', score: 9.5 });
    release(s, p, ceremony(1) - 10);
    expect(title(run(s, 1))).toEqual(['Product of the Year: Planio']);
    expect(title(run(s, 2))).toEqual([]);
    release(s, p, ceremony(3) - 1);
    expect(title(run(s, 3))).toEqual(['Product of the Year again: Planio']);
  });

  it('counts from one ceremony to the next: the week of the last one is judged there, the week after it here', () => {
    const s = classicGame();
    const p = release(s, addProduct(s, { name: 'Planio', score: 9 }), ceremony(1));
    expect(title(run(s, 1))).toHaveLength(1);
    expect(title(run(s, 2))).toEqual([]);
    release(s, p, ceremony(2) + 1);
    expect(title(run(s, 3))).toHaveLength(1);
  });

  it('passes over an untouched favourite for a lower score that shipped', () => {
    const s = classicGame();
    release(s, addProduct(s, { name: 'Old Faithful', score: 9.9 }), 3);
    release(s, addProduct(s, { name: 'Deskhub', score: 8.1 }), ceremony(4) - 20);
    expect(title(run(s, 4))).toEqual(['Product of the Year: Deskhub']);
  });

  it('a year without a win gives no brand, meaning, award or party, and one post', () => {
    const s = classicGame();
    addStaff(s, 'engineer', 'mid');
    release(s, addProduct(s, { name: 'Planio', score: 7.4 }), ceremony(1) - 5);
    release(s, addProduct(s, { name: 'Meh', score: 5 }), ceremony(1) - 4);
    s.brand = 20;
    const before = { brand: s.brand, meaning: s.staff.map((p) => p.meaning), awards: s.stats.awards };
    const ev = run(s, 1);
    expect({ brand: s.brand, meaning: s.staff.map((p) => p.meaning), awards: s.stats.awards }).toEqual(before);
    expect(ev.some((e) => e.type === 'award' || e.type === 'celebrate' || e.type === 'toast')).toBe(false);
    expect(posts(ev)).toEqual([`And the Saasie for Product of the Year goes to... ${incumbentFor('email', s).name}. Planio was your best this year at 7.4. The judges wanted an ${B.awardProductScore}.`]);
  });

  it('says so when nothing new shipped, and says nothing with no product on sale', () => {
    const s = classicGame();
    const p = release(s, addProduct(s, { name: 'Planio', score: 9 }), 5);
    expect(posts(run(s, 2))).toEqual([`And the Saasie for Product of the Year goes to... ${incumbentFor('email', s).name}. You didn't ship anything new this year, so there was nothing to judge.`]);
    p.killed = true;
    expect(posts(run(s, 3))).toEqual([]);
  });

  it('says nothing when the only thing shipped this year is already off sale', () => {
    const s = classicGame();
    release(s, addProduct(s, { name: 'Planio', score: 9 }), 5);
    release(s, addProduct(s, { name: 'Oops', score: 4, killed: true }), ceremony(2) - 5);
    expect(posts(run(s, 2))).toEqual([]);
  });

  it('the rival takes the trophy while it is around, and the big company once it is gone', () => {
    const s = classicGame();
    release(s, addProduct(s, { name: 'Planio', score: 6 }), ceremony(1) - 5);
    s.rival = { name: 'Copyly', founderName: 'Max Pivot', logoColor: 1, categoryId: 'crm', strength: 40, status: 'rising' };
    expect(posts(run(s, 1))[0]).toContain('goes to... Copyly.');
    s.rival.status = 'dead';
    expect(posts(run(s, 1))[0]).toContain(`goes to... ${incumbentFor('email', s).name}.`);
  });
});

describe('issue #2815: what counts as shipping', () => {
  // Lands the project just started, in the current week.
  const land = (s, action) => {
    expect(dispatch(s, action)).toMatchObject({ ok: true });
    const j = s.projects.at(-1);
    j.progress = j.pointsNeeded;
    projectsSystem(makeCtx(s));
    expect(s.projects).not.toContain(j);
  };

  it('a launch and a new version count from the week they land, whatever the score did', () => {
    const s = game(3);
    s.cash = 1e7;
    s.week = 60;
    land(s, { type: 'startProject', kind: 'new', name: 'Planio', category: 'notes', angle: 'web', size: 'small' });
    const p = s.products.at(-1);
    expect(s.flags.releasedWeek).toEqual({ [p.id]: 60 });
    s.week = 130;
    land(s, { type: 'startProject', kind: 'update', productId: p.id });
    expect(p.version).toBe(2);
    expect(s.flags.releasedWeek).toEqual({ [p.id]: 130 });
  });

  it('a migration does not count, and neither does a product bought from someone else', () => {
    const s = game(3);
    s.cash = 1e8;
    s.week = 60;
    const p = addProduct(s, { name: 'Summarizzle', migrationDueWeek: 70 });
    land(s, { type: 'startProject', kind: 'migration', productId: p.id, model: 'clod' });
    s.market.forSale = [{ id: 'x1', name: 'Bargain CRM', categoryId: 'crm', arr: 120000, staff: 1, price: 1000, expiresWeek: 99 }];
    expect(dispatch(s, { type: 'acquire', targetId: 'x1' })).toMatchObject({ ok: true });
    expect(s.flags.releasedWeek).toEqual({});
    // A save and a load leave it that way.
    const storage = memory();
    saveGame(s, storage);
    expect(loadGame(storage).state.flags.releasedWeek).toEqual({});
  });

  it('an older save counts a product from its launch, and gives an updated one the benefit of the doubt', () => {
    const s = classicGame();
    const fresh = addProduct(s, { name: 'Planio', launchedWeek: 7 });
    const updated = addProduct(s, { name: 'Deskhub', launchedWeek: 7, version: 3 });
    s.week = 90;
    delete s.flags.releasedWeek;
    const storage = memory();
    saveGame(s, storage);
    const back = loadGame(storage).state;
    expect(back.flags.releasedWeek).toEqual({ [fresh.id]: 7, [updated.id]: 90 });
  });
});
