// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from './index.js';
import { pTick, pReset } from './pclock.js';
import { createGame } from '../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); pReset(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

// The notice for a tick's growth, through the same handler the game calls with its events.
function noticed({ program, due }) {
  const s = createGame({ seed: 11 });
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: {} });
  const p = s.staff[0];
  if (due) window.dispatchEvent(new CustomEvent('hitl:trainingCard', { detail: { phase: 'due', ids: [p.id] } }));
  // A week's events reach the interface a few at a time.
  ui.handleEvents([{ type: 'trainingLanded', staffId: p.id, program, first: false, stats: [], level: { from: 1, to: 2 }, promoted: 'senior' }], s);
  ui.handleEvents([{ type: 'promoted', staffId: p.id, seniority: 'senior' }], s);
  for (let i = 0; i < 20; i++) pTick(1000);
  return root.textContent.includes(`${p.name} is now a Senior`);
}

it('raises the usual notice for a return no card will tell', () => {
  expect(noticed({ program: 'course' })).toBe(true);
  expect(noticed({ program: 'workshop' })).toBe(true);
});

it('raises nothing beside a card that is due', () => {
  expect(noticed({ program: 'course', due: true })).toBe(false);
});
