// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createHud, weeklyNet } from './hud.js';
import { openRecap } from './recap.js';
import { needsSignals } from '../sim/needs.js';
import { game } from '../../tests/sim/helpers.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterEach(() => { document.body.replaceChildren(); });

function mount(s) {
  const root = document.createElement('div');
  document.body.append(root);
  const hud = createHud({ root, controls: { getSpeed: () => 1 }, ui: { open() {}, setSpeed() {} } });
  root.append(hud.el);
  hud.update(s);
  return { root, hud };
}

const rows = (root) => [...root.querySelectorAll('.effect.committed')].map((r) => r.textContent);

it('a pending loan repayment shows on the Active effects card with its amount and weeks', () => {
  const s = game(1);
  s.scheduled.push({ week: s.week + 26, kind: 'effects', payload: { effects: { cash: -72000 }, note: 'Bridge loan repaid' } });
  const { root } = mount(s);
  const [row] = rows(root);
  expect(row).toContain('Bridge loan repaid');
  expect(row).toContain('$72K due in 26 weeks');
  expect(row).toContain('26w');
});

it('a delayed saving reads as arriving, and a due-now entry says this week', () => {
  const s = game(1);
  s.scheduled.push({ week: s.week, kind: 'effects', payload: { effects: { cash: 8000 }, note: 'Hosting savings arrived' } });
  const { root } = mount(s);
  expect(rows(root)[0]).toContain('$8,000 arrives this week');
});

it('the cash tile and the welcome-back recap count a repayment the cash cannot cover, like the sim does', () => {
  const s = game(1);
  const net = weeklyNet(s);
  expect(net).toBeLessThan(0);
  s.cash = Math.round(-net * 60) + 72000;
  s.scheduled.push({ week: s.week + 26, kind: 'effects', payload: { effects: { cash: -72000 }, note: 'Bridge loan repaid' } });
  const want = needsSignals(s).runwayWeeks;
  expect(want).toBeLessThan(Math.floor(s.cash / -net));
  const { root } = mount(s);
  expect(root.querySelector('.chip.cash .sub').textContent).toBe(`${want} wk runway`);
  let body;
  openRecap({ getState: () => s, openModal: (o) => { body = o.body; return () => {}; } });
  expect(body.textContent).toContain(`${want} wk runway`);
});

it('a repayment due inside the window cuts every runway figure to the weeks before it', () => {
  const s = game(1);
  s.cash = Math.round(-weeklyNet(s) * 12);
  s.scheduled.push({ week: s.week + 3, kind: 'effects', payload: { effects: { cash: -72000 }, note: 'Bridge loan repayment' } });
  expect(needsSignals(s).runwayWeeks).toBe(3);
  const { root } = mount(s);
  expect(root.querySelector('.chip.cash .sub').textContent).toBe('3 wk runway');
  let body;
  openRecap({ getState: () => s, openModal: (o) => { body = o.body; return () => {}; } });
  expect(body.textContent).toContain('3 wk runway');
});

it('a cash-positive company still sees a runway when a repayment would sink it', () => {
  const s = game(1);
  s.staff.length = 1;
  s.cash = 20000;
  s.scheduled.push({ week: s.week + 5, kind: 'effects', payload: { effects: { cash: -72000 }, note: 'Bridge loan repaid' } });
  const want = needsSignals(s).runwayWeeks;
  const { root } = mount(s);
  expect(want).not.toBeNull();
  expect(root.querySelector('.chip.cash .sub').textContent).toBe(`${want} wk runway`);
});

it('the runway row on NEEDS YOU opens the money breakdown, not Reports', () => {
  const s = game(1);
  s.cash = Math.round(-weeklyNet(s) * 3);
  const opened = { money: 0, menu: [] };
  const root = document.createElement('div');
  document.body.append(root);
  const hud = createHud({ root, controls: { getSpeed: () => 1 }, ui: { open: (...a) => opened.menu.push(a), openMoney: () => { opened.money++; }, setSpeed() {} } });
  root.append(hud.el);
  hud.update(s);
  const row = [...root.querySelectorAll('.need')].find((n) => n.textContent.includes('of cash left'));
  row.click();
  expect(opened).toEqual({ money: 1, menu: [] });
});

it('no scheduled cash adds no rows', () => {
  const s = game(1);
  s.scheduled = [];
  const { root } = mount(s);
  expect(rows(root)).toEqual([]);
});
