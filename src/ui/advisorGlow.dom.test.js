// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { advice } from '../sim/advisors.js';
import { createAdvisors } from './advisor.js';
import { pReset } from './pclock.js';

vi.mock('../sim/advisors.js', async (load) => ({ ...(await load()), advice: vi.fn() }));
vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());

const line = { key: 'runway', advisor: 'cfo', severity: 2, tier: 2, since: 1, text: 'Runway is short.' };
let listeners;
beforeEach(() => { pReset(); listeners = vi.spyOn(globalThis, 'addEventListener'); advice.mockReturnValue([line]); });
afterEach(() => {
  for (const args of listeners.mock.calls) removeEventListener(...args);
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const run = () => {
  const adv = createAdvisors({ ctx: { getState: () => ({ week: 10 }) } });
  adv.onEvent(line);
  adv.update({ week: 10 });
  return adv;
};

it('new advice makes the button glow and pulse', () => {
  const adv = run();
  expect(adv.button.classList.contains('glow')).toBe(true);
  expect(adv.button.classList.contains('pulse')).toBe(true);
});
