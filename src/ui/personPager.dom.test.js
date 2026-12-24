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

const open = (next, staffId) => {
  const ctx = { next, getState: () => state, act: vi.fn(() => ({ ok: true })), sfx: vi.fn(), toast: vi.fn(), open: vi.fn(), growth: { hasUnseen: () => false, unseen: () => null, markSeen: () => {}, timeline: () => [] } };
  const panel = staffPanel(ctx, staffId ? { staffId } : {});
  document.body.append(panel.el);
  panel.update(state, true);
  return panel;
};
const shown = (next) => document.querySelector(next ? '.nx-pp-head h2' : 'h2.dname').textContent;
const key = (panel, name) => panel.onKey({ key: name });

describe('a person page', () => {
  for (const next of [false, true]) {
    it(`steps through the team and wraps (${next ? 'new' : 'today\'s'} interface)`, () => {
      expect(state.staff.length).toBeGreaterThan(1);
      const first = state.staff[0];
      const panel = open(next, first.id);
      const seen = [shown(next)];
      for (let i = 1; i < state.staff.length; i++) {
        document.querySelectorAll('.pager .pnav')[1].click();
        seen.push(shown(next));
      }
      expect([...seen].sort()).toEqual(state.staff.map((p) => p.name).sort());
      expect(key(panel, 'ArrowRight')).toBe(true);
      expect(shown(next)).toBe(first.name);
      if (next) {
        const order = groupsOf(state).flatMap((g) => g.people).map((p) => p.name);
        expect(seen).toEqual([...order.slice(order.indexOf(first.name)), ...order.slice(0, order.indexOf(first.name))]);
      }
    });
  }

  it('leaves the arrows alone on the list', () => {
    expect(key(open(false), 'ArrowRight')).toBe(false);
  });

  it('gives one Energy number and no stamina or strain', () => {
    state.staff[0].strain = 30;
    open(false, state.staff[0].id);
    const text = document.body.textContent;
    expect(text).toContain('Energy');
    expect(text).not.toMatch(/stamina|strain/i);
    const row = [...document.querySelectorAll('.dstat')].find((d) => d.textContent.startsWith('Energy'));
    expect(row.querySelector('b.num').textContent).toBe('70');
  });
});
