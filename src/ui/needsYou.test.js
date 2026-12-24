import { describe, it, expect } from 'vitest';
import { needsYou } from './hud.js';
import { standing, comesBack } from './needs.js';
import { needRows } from './next/model.js';
import { game, addProduct } from '../../tests/sim/helpers.js';
import { B } from '../sim/balance.js';
import { weeklyRevenue, weeklyCosts } from '../sim/economy.js';

const burn = (s) => Object.values(weeklyCosts(s)).reduce((a, v) => a + v, 0) - weeklyRevenue(s);
// A company burning cash with nothing built, so only the money lines can show.
function burning() {
  const s = game(1);
  s.products = [];
  s.projects = [];
  s.cash = 1e6;
  return s;
}
const keys = (s) => needsYou(s).map((n) => n.key);
const row = (s, key) => needsYou(s).find((n) => n.key === key);

describe('NEEDS YOU business warnings', () => {
  it('warns on a short runway, in weeks, on an urgent row', () => {
    const s = burning();
    expect(keys(s)).not.toContain('runway');
    s.cash = burn(s) * 6 + 1;
    expect(row(s, 'runway')).toMatchObject({ text: 'Your money runs out in 6 weeks', urgent: true, go: ['money'] });
    s.cash = burn(s) + 1;
    expect(row(s, 'runway').text).toBe('Your money runs out in 1 week');
    s.cash = 1;
    expect(row(s, 'runway').text).toBe('Your money runs out this week');
  });

  it('counts down the weeks left once cash is below zero, in place of the runway line', () => {
    const s = burning();
    s.cash = -500;
    s.lowCashWeeks = 3;
    expect(row(s, 'cash')).toMatchObject({ text: "You're out of money", note: `${B.runwayLoseWeeks - 3} more losing weeks and the company closes.`, urgent: true });
    expect(keys(s)).not.toContain('runway');
    s.lowCashWeeks = B.runwayLoseWeeks - 1;
    expect(row(s, 'cash').note).toBe('One more losing week and the company closes.');
  });

  it('says how much of the week a failing product is broken, and what mends it', () => {
    const s = burning();
    const p = addProduct(s, { name: 'Planio', health: 22, mrr: 4000 });
    s.ops.maintenanceShortfall = 0.5;
    expect(row(s, `weak:${p.id}`)).toMatchObject({ text: expect.stringMatching(/^Planio is broken /), verb: 'Pick someone', go: ['pick', 'maintenance'] });
    p.migrationDueWeek = s.week - 1;
    expect(row(s, `weak:${p.id}`)).toMatchObject({ verb: 'Plan the move', go: ['models'] });
    expect(keys(s)).not.toContain(`mig:${p.id}`);
  });

  it('has no row for a failing product that is mending by itself', () => {
    const s = burning();
    const p = addProduct(s, { name: 'Planio', health: 22, mrr: 4000 });
    s.ops.maintenanceShortfall = 0;
    expect(keys(s)).not.toContain(`weak:${p.id}`);
  });

  it('folds several failing products into one row', () => {
    const s = burning();
    addProduct(s, { name: 'Planio', health: 22, mrr: 4000 });
    addProduct(s, { name: 'Inboxio', health: 9, mrr: 4000 });
    s.ops.maintenanceShortfall = 0.5;
    const weak = needsYou(s).filter((n) => n.key.startsWith('weak:'));
    expect(weak).toHaveLength(1);
    expect(weak[0]).toMatchObject({ key: 'weak:2', text: '2 products keep breaking', verb: 'Pick someone' });
  });

  it('names whoever is burnt out, unhappy or without a desk, and leads to them or to a desk', () => {
    const s = burning();
    const [a, b] = s.staff;
    a.mood = 'burnout';
    b.mood = 'coasting';
    b.deskId = null;
    const mine = () => needRows(s).filter((r) => /^(burnout|coasting|deskless):/.test(r.key));
    expect(mine()).toMatchObject([
      { key: `burnout:${a.id}`, go: ['staff', { staffId: a.id }], quick: { action: { type: 'timeOff', staffId: a.id } } },
      { key: `coasting:${b.id}`, go: ['staff', { staffId: b.id }] },
      { key: `deskless:${b.id}`, verb: 'Get a desk', go: ['office', { focus: 'desk' }] },
    ]);
    // The older screens' list leaves these to the people panel.
    expect(keys(s).some((k) => k.startsWith('burnout:'))).toBe(false);
  });

  it('folds several people in the same trouble into one row, and drops it when left', () => {
    const s = burning();
    for (const p of s.staff) p.mood = 'burnout';
    const [row] = needRows(s).filter((r) => r.key.startsWith('burnout:'));
    expect(row).toMatchObject({ title: `${s.staff.length} people are burnt out`, go: ['staff'], leave: s.staff.map((p) => `burnout:${p.id}`) });
    expect(row.quick).toBeUndefined();
    expect(needRows(s, [], (k) => k.startsWith('burnout:')).some((r) => r.key.startsWith('burnout:'))).toBe(false);
  });

  it('owes a left person row again only once their trouble is over', () => {
    const s = burning();
    const [a] = s.staff;
    a.mood = 'coasting';
    const key = `coasting:${a.id}`;
    expect(comesBack(key)).toBe(true);
    expect(standing(s).has(key)).toBe(true);
    a.mood = 'content';
    expect(standing(s).has(key)).toBe(false);
  });

  it('ranks money, upkeep and failing products above the project nags', () => {
    const s = burning();
    s.cash = burn(s) * 2 + 1;
    addProduct(s, { health: 10, uptime: 0.5, mrr: 1 });
    s.ops.maintenanceShortfall = 0.5;
    for (const p of s.staff) p.assignment = { type: 'idle' };
    s.projects = [{ id: 'j1', kind: 'new', name: 'Ledger', progress: 0, pointsNeeded: 10 }];
    s.cash = burn(s) * 2 + 1;
    const got = keys(s).map((k) => k.split(':')[0]);
    // The product failing for lack of maintenance speaks for the maintenance too.
    expect(got.slice(0, 3)).toEqual(['runway', 'weak', 'proj']);
  });
});
