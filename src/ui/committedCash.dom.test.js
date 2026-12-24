// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen } from './next/screen.testkit.js';
import { weeklyNet } from './money.js';
import { needsSignals } from '../sim/needs.js';
import { game } from '../../tests/sim/helpers.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterEach(() => { document.body.replaceChildren(); });

const owe = (s, weeks) => s.scheduled.push({ week: s.week + weeks, kind: 'effects', payload: { effects: { cash: -72000 }, note: 'Bridge loan repaid' } });

it('the runway counts a repayment the cash cannot cover, like the sim does', () => {
  const s = game(1);
  const net = weeklyNet(s);
  expect(net).toBeLessThan(0);
  s.cash = Math.round(-net * 20) + 72000;
  owe(s, 10);
  const want = needsSignals(s).runwayWeeks;
  expect(want).toBeLessThan(Math.floor(s.cash / -net));
  expect(mountScreen(s).runway()).toBe(`${want} wk left`);
});

it('a repayment due inside the window cuts the runway to the weeks before it', () => {
  const s = game(1);
  s.cash = Math.round(-weeklyNet(s) * 12);
  owe(s, 3);
  expect(needsSignals(s).runwayWeeks).toBe(3);
  expect(mountScreen(s).runway()).toBe('3 wk left');
});

it('a cash-positive company still sees a runway when a repayment would sink it', () => {
  const s = game(1);
  s.staff.length = 1;
  s.cash = 20000;
  owe(s, 5);
  const want = needsSignals(s).runwayWeeks;
  expect(want).not.toBeNull();
  expect(mountScreen(s).runway()).toBe(`${want} wk left`);
});

it('the runway row on the needs list opens the money breakdown, not Reports', () => {
  const s = game(1);
  s.cash = Math.round(-weeklyNet(s) * 3);
  const opened = { money: 0, menu: [] };
  const screen = mountScreen(s, { open: (...a) => opened.menu.push(a), openMoney: () => { opened.money++; } });
  const row = screen.rows().find((n) => n.textContent.includes('money runs out'));
  row.querySelector('.nx-acts button').click();
  expect(opened).toEqual({ money: 1, menu: [] });
});
