// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from './index.js';
import { pReset, pTick } from './pclock.js';
import { createGame } from '../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); pReset(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

it('asks the question anyway when the renderer never lets go', () => {
  const s = createGame({ seed: 11 });
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: { renderer: { alarmHold: () => true } } });
  s.pendingDecision = { id: 'd1', kind: 'event', title: 'The attack', text: 'Now?', choices: [{ label: 'Yes' }] };
  const run = (ms) => { for (let t = 0; t < ms; t += 100) { ui.update(s); pTick(100); } };

  run(9000);
  expect(root.textContent).not.toContain('The attack');
  run(2000);
  expect(root.textContent).toContain('The attack');
});

it('keeps a question back while the close-up plays, and asks it the moment the shot ends', () => {
  const s = createGame({ seed: 11 });
  const root = document.createElement('div');
  document.body.append(root);
  let close = true;
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: { renderer: { alarmHold: () => close } } });
  s.pendingDecision = { id: 'd1', kind: 'event', title: 'The attack', text: 'Now?', choices: [{ label: 'Yes' }] };
  const step = () => { ui.update(s); pTick(100); };

  window.dispatchEvent(new CustomEvent('hitl:swoop', { detail: { active: true, kind: 'alarm' } }));
  step();
  expect(root.textContent).not.toContain('The attack');
  // With the card waiting, the interface is out of the shot's way.
  expect(root.querySelector('.swooping') ?? root.closest('.swooping')).toBeTruthy();

  close = false;
  window.dispatchEvent(new CustomEvent('hitl:swoop', { detail: { active: false, kind: 'alarm' } }));
  step();
  expect(root.textContent).toContain('The attack');
});
