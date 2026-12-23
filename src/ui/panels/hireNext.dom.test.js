// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { hireView, emptyDesk, HIRE_SETTLE_MS } from './hire.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const addDesk = (state, id) => state.office.placed.push({ id, itemId: 'desk', level: 1, x: 0, y: 14, rot: 0 });

function view() {
  const state = createGame({ seed: 11 });
  for (let i = 0; i < 8; i++) addDesk(state, `spare${i}`);
  state.officeStage = 2;
  state.cash = 1e7;
  const ctx = { next: true, getState: () => state, act: vi.fn(() => ({ ok: true })), sfx: vi.fn(), toast: vi.fn(), open: vi.fn() };
  const v = hireView(ctx);
  document.body.append(v.el);
  v.update(state, true);
  return { state, ctx, v };
}

it('opens one candidate with their cost, and lists the rest as rows until asked for all', () => {
  const t = view();
  const n = t.state.candidates.length;
  expect(n).toBeGreaterThan(3);
  expect(document.querySelectorAll('.nx-h-card')).toHaveLength(1);
  expect(document.querySelectorAll('.nx-h-row')).toHaveLength(1);
  expect(document.querySelector('.nx-h-money').textContent).toContain('To hire');
  expect(document.querySelector('.nx-h-more').textContent).toBe(`${n - 2} more people`);
  document.querySelector('.nx-h-more').click();
  t.v.update(t.state, false);
  expect(document.querySelectorAll('.nx-h-row')).toHaveLength(n - 1);
});

it('a row opens that person, and their button hires them once it has settled', () => {
  let now = 10_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const t = view();
  const second = t.state.candidates[1];
  document.querySelector('.nx-h-row').click();
  t.v.update(t.state, false);
  expect(document.querySelector('.nx-h-card .cname').textContent).toBe(second.name);
  const hire = () => document.querySelector('.nx-h-card .btn.go');
  hire().click();
  expect(t.ctx.act).not.toHaveBeenCalled();
  now += HIRE_SETTLE_MS;
  hire().click();
  expect(t.ctx.act).toHaveBeenCalledWith({ type: 'hire', candidateId: second.id });
});

it('says it is for the empty desk when opened from one', () => {
  const t = view();
  expect(emptyDesk(t.state)).not.toBeNull();
  t.v.focus(undefined, true);
  t.v.update(t.state, false);
  expect(document.querySelector('.nx-h-head b').textContent).toBe('For the empty desk');
});
