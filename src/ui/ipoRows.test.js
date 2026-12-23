import { expect, it } from 'vitest';
import { ipoRows } from './retire.js';
import { ipoBlocker, exitMrr } from '../sim/endgame.js';
import { B } from '../sim/balance.js';

const bar = exitMrr({}, B.ipoMrr);
const game = (o) => ({ week: B.retireFromWeek, brand: B.ipoBrand, officeStage: 2, products: [{ id: 'a', mrr: bar, status: 'live' }], ...o });

it('has every need met exactly when the sim allows an IPO', () => {
  const cases = [game(), game({ week: B.retireFromWeek - 1 }), game({ brand: B.ipoBrand - 1 }), game({ officeStage: 1 }), game({ products: [] })];
  for (const s of cases) expect(ipoRows(s).every((r) => r.met)).toBe(!ipoBlocker(s));
});

it('rounds the MRR need up, so a company just short never reads as there', () => {
  const s = game({ founding: { startEra: 'plateau' }, products: [] });
  expect(exitMrr(s, B.ipoMrr)).toBe(1852500);
  expect(ipoRows(s)[0].label).toBe('$1.86M monthly income');
});

it('lists all four needs with where the company stands', () => {
  const rows = ipoRows(game({ week: B.retireFromWeek - 10, brand: 20, officeStage: 1, products: [] }));
  expect(rows.map((r) => r.id)).toEqual(['mrr', 'brand', 'hq', 'year']);
  expect(rows.map((r) => r.met)).toEqual([false, false, false, false]);
  expect(rows[1].now).toBe(`20 of ${B.ipoBrand}`);
  expect(rows[2].now).toBe('now: Office Floor');
  expect(rows[3].now).toBe('in 10 weeks');
});
