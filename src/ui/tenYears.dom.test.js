// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from './index.js';
import { pTick, pReset } from './pclock.js';
import { createGame } from '../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); pReset(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

// The finish is the 20th anniversary, after any chapters that come before the Classic era, so a start in an
// earlier year finishes in the same calendar year as a Classic one.
it.each([['classic', 2039], ['chatgbt', 2042], ['agents', 2045], ['preinternet', 2039], ['dotcom', 2039], ['web2', 2039]])(
  'names the year the story ends at ten years (%s start)', (startEra, year) => {
    const s = createGame({ seed: 11, startEra });
    s.week = 520;
    const root = document.createElement('div');
    document.body.append(root);
    const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: {} });
    ui.handleEvents([{ type: 'goal', goalId: 'ten_years' }], s);
    for (let i = 0; i < 20; i++) pTick(1000);
    expect(root.textContent).toContain(`Or keep building: the story ends in ${year}.`);
  });
