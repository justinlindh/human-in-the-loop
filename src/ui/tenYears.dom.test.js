// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from './index.js';
import { pTick, pReset } from './pclock.js';
import { createGame } from '../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); pReset(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

// The finish is the 20th anniversary, after any chapters that come before the Classic era.
it.each([['classic', 20], ['chatgbt', 20], ['agents', 20], ['preinternet', 31], ['dotcom', 28], ['web2', 24]])(
  'says at ten years where the finish line is (%s start)', (startEra, year) => {
    const s = createGame({ seed: 11, startEra });
    s.week = 520;
    const root = document.createElement('div');
    document.body.append(root);
    const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: {} });
    ui.handleEvents([{ type: 'goal', goalId: 'ten_years' }], s);
    for (let i = 0; i < 20; i++) pTick(1000);
    expect(root.textContent).toContain(`Or keep building: the finish line is year ${year}.`);
  });
