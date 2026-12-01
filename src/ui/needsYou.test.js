import { describe, it, expect } from 'vitest';
import { needsYou } from './hud.js';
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
    expect(row(s, 'runway')).toMatchObject({ text: '6 weeks of cash left', urgent: true, go: ['reports'] });
    s.cash = burn(s) + 1;
    expect(row(s, 'runway').text).toBe('1 week of cash left');
    s.cash = 1;
    expect(row(s, 'runway').text).toBe('Under a week of cash left');
  });

  it('counts down the weeks left once cash is below zero, in place of the runway line', () => {
    const s = burning();
    s.cash = -500;
    s.lowCashWeeks = 3;
    expect(row(s, 'cash')).toMatchObject({ text: `${B.runwayLoseWeeks - 3} weeks in the red left`, urgent: true });
    expect(keys(s)).not.toContain('runway');
    s.lowCashWeeks = B.runwayLoseWeeks - 1;
    expect(row(s, 'cash').text).toBe('1 week in the red left');
  });

  it('names a failing product with its health and uptime, and opens it in Reports', () => {
    const s = burning();
    const p = addProduct(s, { name: 'Planio', health: 22, uptime: 0.61, mrr: 4000 });
    expect(row(s, `weak:${p.id}`)).toMatchObject({ text: 'Planio is failing: health 22, uptime 61%', go: ['reports', { productId: p.id }] });
  });

  it('folds several failing products into one line naming the worst', () => {
    const s = burning();
    addProduct(s, { name: 'Planio', health: 22, uptime: 0.61, mrr: 4000 });
    const worst = addProduct(s, { name: 'Inboxio', health: 9, uptime: 0.55, mrr: 4000 });
    const weak = needsYou(s).filter((n) => n.key.startsWith('weak:'));
    expect(weak).toHaveLength(1);
    expect(weak[0]).toMatchObject({ key: 'weak:2', text: '2 products failing, worst Inboxio: health 9, uptime 55%', go: ['reports', { productId: worst.id }] });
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
    expect(got.slice(0, 4)).toEqual(['runway', 'upkeep', 'weak', 'proj']);
  });
});
