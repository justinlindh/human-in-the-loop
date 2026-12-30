// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from './index.js';
import { pReset, pTick } from './pclock.js';
import { createGame } from '../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); pReset(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

it('takes the office\'s own loop off the floor while the camera films, keeps the one asked for, and puts it back after', () => {
  const s = createGame({ seed: 11 });
  const root = document.createElement('div');
  document.body.append(root);
  let spot = null;
  const renderer = { spotlight: () => spot, setLoops: vi.fn(), screenRectOf: () => null };
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: { renderer } });
  const run = () => { for (let i = 0; i < 3; i++) { ui.update(s); pTick(100); vi.advanceTimersByTime(100); } };
  const looped = () => renderer.setLoops.mock.calls.at(-1)?.[0] ?? [];
  run();
  expect(looped().length).toBeGreaterThan(0);
  spot = { key: 'back', kind: 'training_return' };
  run();
  expect(looped()).toEqual([]);
  // Somebody picked in a form is still ringed: that loop answers what the player is looking at.
  const form = root.querySelector('.hitl').appendChild(document.createElement('div'));
  form.dataset.picked = String(s.staff[0].id);
  run();
  expect(looped()).toEqual([s.staff[0].id]);
  form.remove();
  spot = null;
  run();
  expect(looped().length).toBeGreaterThan(0);
});
