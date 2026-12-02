// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createHud } from './hud.js';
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

it('no scheduled cash adds no rows', () => {
  const s = game(1);
  s.scheduled = [];
  const { root } = mount(s);
  expect(rows(root)).toEqual([]);
});
