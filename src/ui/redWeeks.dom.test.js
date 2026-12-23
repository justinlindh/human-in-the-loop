// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createHud } from './hud.js';
import { game } from '../../tests/sim/helpers.js';
import { B } from '../sim/balance.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
vi.mock('./pclock.js', () => {
  let t = 0;
  return { pnow: () => t, __set: (v) => { t = v; } };
});
const { __set } = await import('./pclock.js');

afterEach(() => { document.body.replaceChildren(); });

const weeksIn = (text) => Number(/(\d+)\s*(?:more )?(?:losing )?(?:wk|weeks?)\b/.exec(text)?.[1]);

it('the Cash tile and the NEEDS YOU row count the same weeks left in the red, even right after the week turns', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const hud = createHud({ root, controls: { getSpeed: () => 1 }, ui: { open() {}, setSpeed() {} } });
  root.append(hud.el);
  const s = game(1);
  s.cash = -5000;
  s.lowCashWeeks = 2;
  __set(1000);
  hud.update(s);
  const left = () => ({
    tile: weeksIn(hud.el.querySelector('.chip.cash .sub').textContent),
    row: weeksIn([...root.querySelectorAll('.need')].find((n) => /out of money/.test(n.textContent))?.dataset.tip ?? ''),
  });
  expect(left()).toEqual({ tile: B.runwayLoseWeeks - 2, row: B.runwayLoseWeeks - 2 });
  // The sim counts another losing week 100 ms later, between tray beats.
  s.lowCashWeeks = 3;
  __set(1100);
  hud.update(s);
  const mid = left();
  expect(mid.tile).toBe(mid.row);
  __set(1400);
  hud.update(s);
  expect(left()).toEqual({ tile: B.runwayLoseWeeks - 3, row: B.runwayLoseWeeks - 3 });
});
