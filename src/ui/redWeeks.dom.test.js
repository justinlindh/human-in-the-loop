// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen } from './next/screen.testkit.js';
import { game } from '../../tests/sim/helpers.js';
import { B } from '../sim/balance.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const weeksIn = (text) => Number(/(\d+)\s*(?:more )?(?:losing )?(?:wk|weeks?)\b/.exec(text)?.[1]);

it('the runway and the needs row count the same weeks left in the red, even right after the week turns', () => {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const s = game(1);
  s.cash = -5000;
  s.lowCashWeeks = 2;
  const screen = mountScreen(s);
  const left = () => {
    const row = screen.rows().find((n) => /out of money/.test(n.textContent));
    return { top: weeksIn(screen.runway()), row: weeksIn(row?.textContent ?? '') };
  };
  expect(left()).toEqual({ top: B.runwayLoseWeeks - 2, row: B.runwayLoseWeeks - 2 });
  // The sim counts another losing week shortly after the last frame.
  s.lowCashWeeks = 3;
  now = 1100;
  screen.update();
  const mid = left();
  expect(mid.top).toBe(mid.row);
  now = 2400;
  screen.update();
  expect(left()).toEqual({ top: B.runwayLoseWeeks - 3, row: B.runwayLoseWeeks - 3 });
});
