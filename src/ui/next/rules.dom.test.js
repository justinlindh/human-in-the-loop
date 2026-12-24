// @vitest-environment happy-dom
// Money and outage wording the new interface has to get right.
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from '../index.js';
import { companySheet } from './companySheet.js';
import { needsSignals } from '../../sim/needs.js';
import { weeklyNet } from '../money.js';
import { B } from '../../sim/balance.js';
import { game, addProduct } from '../../../tests/sim/helpers.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
// A desktop window, where the needs list shows its rows without unfolding.
beforeEach(() => { localStorage.clear(); window.happyDOM.setURL('http://localhost/?ui=next'); window.happyDOM.setViewport({ width: 1440, height: 900 }); });
afterEach(() => { document.body.replaceChildren(); });

function screen(s) {
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: {} });
  ui.update(s);
  const update = () => ui.update(s);
  const runway = () => root.querySelector('.nx-runway').textContent;
  const row = (re) => [...root.querySelectorAll('.nx-needs .nx-row')].find((r) => re.test(r.textContent));
  return { root, update, runway, row, list: () => root.querySelector('.nx-needs').textContent };
}

const owe = (s, inWeeks, cash, note = 'Bridge loan repayment') => s.scheduled.push({ week: s.week + inWeeks, kind: 'effects', payload: { effects: { cash }, note } });

it('counts a repayment the cash cannot cover in the weeks left on the bar', () => {
  const s = game(1);
  s.cash = Math.round(-weeklyNet(s) * 12);
  owe(s, 3, -72000);
  expect(needsSignals(s).runwayWeeks).toBe(3);
  expect(screen(s).runway()).toBe('3 wk left');
});

it('says a saving arrives, and this week for one that is due now', () => {
  const s = game(1);
  owe(s, 0, 8000, 'Hosting savings arrived');
  expect(companySheet(s).textContent).toContain('$8,000 arrives this week');
});

it('opens the money breakdown from the row about money running out', () => {
  const s = game(1);
  s.cash = Math.round(-weeklyNet(s) * 3);
  const { root, row } = screen(s);
  row(/money runs out/).querySelector('.nx-acts button').click();
  expect(root.textContent).toContain('Where a week of cash goes');
});

it('counts the same weeks left in the red on the bar and the needs row, also just after a week turns', () => {
  const s = game(1);
  s.cash = -5000;
  s.lowCashWeeks = 2;
  const { update, runway, list } = screen(s);
  const both = () => [Number(/^(\d+) losing wk left$/.exec(runway())?.[1]), Number(/(\d+) more losing weeks/.exec(list())?.[1])];
  expect(both()).toEqual([B.runwayLoseWeeks - 2, B.runwayLoseWeeks - 2]);
  s.lowCashWeeks = 3;
  update();
  const [bar, row] = both();
  expect(bar).toBe(row);
});

it('gives a company that has shipped a way to the market trend with nothing else waiting', () => {
  const s = game(1);
  const p = addProduct(s);
  p.mrr = 500;
  s.market.trend = 'api_economy';
  s.market.trendWeeksLeft = 7;
  const { root } = screen(s);
  const key = root.querySelector('.nx-calendar .nx-about');
  expect(key.textContent).toBe('Market trend');
  key.click();
  expect(root.textContent).toContain('7 weeks left');
});

it('names a boxed product\'s outage by what is wrong with its disks', () => {
  for (const [kind, words] of [['supply_chain', 'ships infected disks'], ['outage', "is broken on customers' machines"]]) {
    const s = game(1);
    const p = addProduct(s);
    p.boxed = { stock: 0 };
    s.outage = { productId: p.id, kind, severity: 3, weeks: 1, unrecoverable: false, responderIds: [], etaWeeks: 2, cost: { cash: 0, brand: 0, customers: 0 }, cause: '', misread: false };
    expect(screen(s).list()).toContain(`${p.name} ${words}`);
    document.body.replaceChildren();
  }
});
