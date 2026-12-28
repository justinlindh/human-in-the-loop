// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { hireView, emptyDesk, nextDesk, HIRE_SETTLE_MS } from './hire.js';
import { assignSeats } from '../../sim/office.js';
import { canTake } from '../../sim/hire-runway.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

const addDesk = (state, id) => state.office.placed.push({ id, itemId: 'desk', level: 1, x: 0, y: 14, rot: 0 });

function view() {
  const state = createGame({ seed: 11 });
  for (let i = 0; i < 8; i++) addDesk(state, `spare${i}`);
  state.officeStage = 2;
  state.cash = 1e7;
  const ctx = { getState: () => state, act: vi.fn(() => ({ ok: true })), sfx: vi.fn(), toast: vi.fn(), open: vi.fn() };
  const v = hireView(ctx);
  document.body.append(v.el);
  v.update(state, true);
  return { state, ctx, v };
}

const listed = () => [...document.querySelectorAll('.hud-h-card .cname, .hud-h-row b:not(.num)')].map((e) => e.textContent);

it('opens the first candidate with their cost, and lists every other one as a row', () => {
  const t = view();
  while (t.state.candidates.length < 9) t.state.candidates.push({ ...t.state.candidates[0], id: `extra${t.state.candidates.length}`, name: `Extra ${t.state.candidates.length}` });
  t.v.update(t.state, false);
  expect(document.querySelectorAll('.hud-h-card')).toHaveLength(1);
  expect(document.querySelectorAll('.hud-h-row')).toHaveLength(8);
  expect(document.querySelector('.hud-h-money').textContent).toContain('To hire');
  expect(listed()).toEqual(t.state.candidates.map((c) => c.name));
});

it('a card opens in the place its row had, so the list keeps its order', () => {
  const t = view();
  const names = listed();
  document.querySelectorAll('.hud-h-row')[2].click();
  expect(listed()).toEqual(names);
  expect(document.querySelector('.hud-h-card .cname').textContent).toBe(names[3]);
});

it('a row opens that person, and their button hires them once it has settled', () => {
  let now = 10_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const t = view();
  const second = t.state.candidates[1];
  document.querySelector('.hud-h-row').click();
  t.v.update(t.state, false);
  expect(document.querySelector('.hud-h-card .cname').textContent).toBe(second.name);
  const hire = () => document.querySelector('.hud-h-card .btn.go');
  hire().click();
  expect(t.ctx.act).not.toHaveBeenCalled();
  now += HIRE_SETTLE_MS;
  hire().click();
  expect(t.ctx.act).toHaveBeenCalledWith({ type: 'hire', candidateId: second.id });
});

it('opened for a job, shows somebody who can take it and lists the others who can next', () => {
  const t = view();
  t.state.candidates.forEach((c, i) => { c.role = i >= 2 ? 'engineer' : 'support'; });
  const able = t.state.candidates.filter((c) => canTake(c, 'maintenance'));
  expect(able.length).toBeGreaterThan(1);
  t.v.focus('maintenance');
  t.v.update(t.state, false);
  expect(document.querySelector('.hud-h-card .cname').textContent).toBe(able[0].name);
  expect(document.querySelector('.hud-h-row b').textContent).toBe(able[1].name);
});

it('names the desk the next hire will really take', () => {
  const t = view();
  const desk = nextDesk(t.state);
  const before = new Set(t.state.staff.map((p) => p.deskId));
  expect(before.has(desk)).toBe(false);
  t.state.staff.push({ ...t.state.staff[0], id: 'new', deskId: null });
  assignSeats(t.state);
  expect(t.state.staff.at(-1).deskId).toBe(desk);
});

it('says it is for the empty desk when opened from one', () => {
  const t = view();
  expect(emptyDesk(t.state)).not.toBeNull();
  t.v.focus(undefined, true);
  t.v.update(t.state, false);
  expect(document.querySelector('.hud-h-head b').textContent).toBe('For the empty desk');
});
