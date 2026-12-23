// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from '../index.js';
import { createGame } from '../../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); window.happyDOM.setURL('http://localhost/?ui=next'); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

function screen() {
  const s = createGame({ seed: 11 });
  s.products.push({ id: 'p1', name: 'Inboxer', health: 40, mrr: 100, customers: 10, features: [] });
  s.outage = { productId: 'p1', kind: 'deploy', severity: 3, weeks: 1, etaWeeks: 2, cost: {}, responderIds: [] };
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: {} });
  // A full desktop screen, where the needs list is open.
  window.happyDOM.setViewport({ width: 1920, height: 1080 });
  const tick = () => { vi.advanceTimersByTime(1000); ui.update(s, []); };
  tick();
  const card = () => root.querySelector('.inccard');
  const button = (text) => [...root.querySelectorAll('.nx-needs button, .inccard button')].find((b) => b.textContent === text);
  return { tick, card, button };
}

it('brings a hidden outage card back from the outage row', () => {
  const { tick, card, button } = screen();
  expect(card().style.display).toBe('');
  expect(button('Show the card')).toBeUndefined();
  button('Hide').click();
  tick();
  expect(card().style.display).toBe('none');
  button('Show the card').click();
  tick();
  expect(card().style.display).toBe('');
  expect(button('Show the card')).toBeUndefined();
});
