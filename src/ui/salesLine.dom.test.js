// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from './index.js';
import { pReset } from './pclock.js';
import { createGame } from '../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); pReset(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

it('holds one sales line, updated where it stands, and adds it once a quarter', () => {
  const s = createGame({ seed: 11 });
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: {} });
  const sell = (mrr) => ui.handleEvents([{ type: 'deal', productId: 'p1', customer: `Buyer ${mrr}`, customers: 1, mrr, week: s.week, sellerId: null, first: false }], s);
  const lines = () => [...root.querySelectorAll('.hud-lines:not(.hud-hush) .hud-sales b + span')].map((x) => x.textContent);

  sell(100);
  const button = root.querySelector('.hud-lines:not(.hud-hush) .hud-sales .hud-show');
  sell(200);
  expect(lines()).toEqual(['Closed 2 deals this quarter, +$300/mo. The biggest: Buyer 200.']);
  // The button under a finger is still the line's button after a deal comes in.
  expect(root.querySelector('.hud-lines:not(.hud-hush) .hud-sales .hud-show')).toBe(button);
  for (let i = 0; i < 4; i++) ui.handleEvents([{ type: 'toast', text: `News ${i}`, tone: 'info' }], s);
  expect(lines()).toEqual([]);
  sell(300);
  expect(lines()).toEqual([]);
  s.week += 13;
  sell(400);
  expect(lines()).toEqual(['Closed Buyer 400 on a product: +$400/mo.']);
});
