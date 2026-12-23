import { expect, it } from 'vitest';
import { gateRows } from './officeGate.js';
import { OFFICE_STAGES } from '../data/office.js';

const floor = OFFICE_STAGES[1];
const game = (o) => ({ week: 104, cash: 0, stats: { launches: 9 }, staff: new Array(9).fill({}), brand: 50, products: [{ id: 'a', mrr: 210000 }], ...o });
const row = (s, id, cost) => gateRows(s, floor, cost).find((r) => r.id === id);

it('lists every need, what can be worked on first and the date last', () => {
  const rows = gateRows(game({ week: 80, stats: { launches: 1 }, staff: [{}, {}], brand: 9, products: [], cash: 34500 }), floor, floor.upgradeCost);
  expect(rows.map((r) => [r.id, r.met])).toEqual([['staff', false], ['launches', false], ['brand', false], ['mrr', false], ['cost', false], ['week', false]]);
  expect(rows[0]).toMatchObject({ label: '6 people', now: '2 of 6', beads: { have: 2, of: 6 } });
  expect(rows[1]).toMatchObject({ label: '2 launches', beads: { have: 1, of: 2 } });
  expect(rows[2]).toMatchObject({ label: 'Brand 15', now: '9 of 15' });
  expect(rows[2].beads).toBeUndefined();
  expect(rows[4].now).toBe('you have $34.5K');
  expect(rows[5]).toMatchObject({ label: 'Opens 2021 Q1', now: 'in 24 weeks' });
});

it('shows no more of a count than is asked, and no beads past a dozen', () => {
  expect(row(game(), 'launches').now).toBe('2 of 2');
  const terrace = OFFICE_STAGES[2].expansions[1];
  expect(gateRows(game(), terrace).find((r) => r.id === 'staff').beads).toBeUndefined();
});

it('keeps revenue or savings as one row that either way ticks', () => {
  expect(row(game(), 'mrr').ways.map((w) => w.label)).toEqual(['$250K monthly income','$450K in the bank, from 2021 Q3']);
  expect(row(game({ products: [{ id: 'a', mrr: 300000 }] }), 'mrr').met).toBe(true);
  expect(row(game({ week: 135, cash: 450000 }), 'mrr').met).toBe(true);
});

it('names the week inside the quarter savings open in, and drops it once they count', () => {
  const r = row(game({ week: 130, cash: 709000 }), 'mrr');
  expect(r.met).toBe(false);
  expect(r.ways[1].label).toBe('$450K in the bank, from 2021 Q3 Wk 32');
  expect(row(game({ week: 140 }), 'mrr').ways[1].label).toBe('$450K in the bank');
});

it('words an era start by company week', () => {
  expect(row(game({ week: 80, founding: { startEra: 'agents' } }), 'week').label).toBe('Opens company week 104');
});

it('has no cost row without a price', () => {
  expect(row(game(), 'cost')).toBeUndefined();
});

it('counts live products for the HQ move', () => {
  const rows = gateRows(game({ week: 300, products: [{ id: 'a', mrr: 1, status: 'live' }] }), OFFICE_STAGES[2]);
  expect(rows.find((r) => r.id === 'liveProducts')).toMatchObject({ label: '3 live products', met: false, beads: { have: 1, of: 3 } });
});
