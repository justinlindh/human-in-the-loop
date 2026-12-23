// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { hireView, HIRE_SETTLE_MS } from './hire.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

it('a double click hires one person: the next card ignores clicks for a moment', () => {
  let now = 10_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const state = createGame({ seed: 11 });
  // Desks to spare, so Hire needs no desk first.
  for (let i = 0; i < 8; i++) state.office.placed.push({ id: `spare${i}`, itemId: 'desk', level: 1, x: i, y: 14, rot: 0 });
  state.officeStage = 2;
  state.cash = 1e7;
  const act = vi.fn((a) => { state.candidates = state.candidates.filter((c) => c.id !== a.candidateId); return { ok: true }; });
  const ctx = { getState: () => state, act, sfx: vi.fn(), toast: vi.fn(), open: vi.fn() };
  const v = hireView(ctx);
  document.body.append(v.el);
  v.update(state, true);
  const first = () => document.querySelector('.cand .btn.go');
  expect(state.candidates.length).toBeGreaterThan(1);

  first().click();
  v.update(state, false);
  now += 120;
  first().click();
  expect(act).toHaveBeenCalledTimes(1);

  now += HIRE_SETTLE_MS;
  first().click();
  expect(act).toHaveBeenCalledTimes(2);
});
