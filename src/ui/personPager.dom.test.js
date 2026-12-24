// @vitest-environment happy-dom
// Previous and Next on a person's page follow the list the player came from, and one Energy number
// stands where stamina and strain were.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../sim/state.js';
import { staffPanel } from './panels/staff.js';
import { groupsOf } from './panels/peopleList.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());

let state;
beforeEach(() => { state = createGame({ seed: 11 }); });
afterEach(() => { document.body.replaceChildren(); });

const open = (staffId) => {
  const ctx = { getState: () => state, act: vi.fn(() => ({ ok: true })), sfx: vi.fn(), toast: vi.fn(), open: vi.fn(), growth: { hasUnseen: () => false, unseen: () => null, markSeen: () => {}, timeline: () => [] } };
  const panel = staffPanel(ctx, staffId ? { staffId } : {});
  document.body.append(panel.el);
  panel.update(state, true);
  return panel;
};
const shown = () => document.querySelector('.hud-pp-head h2').textContent;
const key = (panel, name) => panel.onKey({ key: name });

describe('a person page', () => {
  it('steps through the team in the list\'s order and wraps', () => {
    expect(state.staff.length).toBeGreaterThan(1);
    const first = state.staff[0];
    const panel = open(first.id);
    const seen = [shown()];
    for (let i = 1; i < state.staff.length; i++) {
      document.querySelectorAll('.pager .pnav')[1].click();
      seen.push(shown());
    }
    expect(key(panel, 'ArrowRight')).toBe(true);
    expect(shown()).toBe(first.name);
    const order = groupsOf(state).flatMap((g) => g.people).map((p) => p.name);
    expect(seen).toEqual([...order.slice(order.indexOf(first.name)), ...order.slice(0, order.indexOf(first.name))]);
  });

  it('leaves the arrows alone on the list', () => {
    expect(key(open(), 'ArrowRight')).toBe(false);
  });

  it('gives one Energy number and no stamina or strain', () => {
    state.staff[0].strain = 30;
    open(state.staff[0].id);
    const text = document.body.textContent;
    expect(text).toContain('Energy');
    expect(text).not.toMatch(/stamina|strain/i);
    expect(document.querySelector('.hud-pp-energy').textContent).toBe('70');
  });
});
