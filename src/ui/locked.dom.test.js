// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createMenu } from './menu.js';
import { buildPanel } from './panels/build.js';
import { policiesPanel } from './panels/automation.js';
import { sectionsFor } from './hud/model.js';
import { h } from './dom.js';
import { game } from '../../tests/sim/helpers.js';

beforeEach(() => document.body.replaceChildren());

const fresh = () => {
  const s = game(1);
  s.unlocks = {};
  s.tipsSeen = {};
  return s;
};
// The words of an element, without the glyph its icon falls back to where there are no pictures.
const words = (el) => el.textContent.replace(/[^\x20-\x7e]/g, '').trim();
const ctxFor =(s) => ({ getState: () => s, act: vi.fn(() => ({ ok: true })), closeDrawer: vi.fn(), toast: vi.fn(), sfx: vi.fn(), open: vi.fn() });

describe('a feature that has not opened', () => {
  it('is a gray key after the usable tabs, and pressing it only shows its line', () => {
    const s = fresh();
    const built = vi.fn(() => ({ el: h('div') }));
    const root = h('div');
    document.body.append(root);
    const menu = createMenu({ panelRoot: root, ctx: ctxFor(s), sections: (id) => sectionsFor(id, s),
      panels: { build: { title: 'Build', build: built }, marketing: { title: 'Marketing', build: built } } });
    menu.open('build');
    const keys = [...root.querySelectorAll('.panel-sections button')];
    expect(keys.map(words)).toEqual(['Build', 'Marketing', 'Ops']);
    const line = root.querySelector('.lockline');
    expect(line.hidden).toBe(true);
    keys[1].click();
    expect(line.hidden).toBe(false);
    expect(words(line)).toBe('Marketing: Unlocks with your first launch');
    expect(menu.current).toBe('build');
    expect(built).toHaveBeenCalledTimes(1);
  });

  it('stands in for the Internal tools tab', () => {
    const s = fresh();
    const panel = buildPanel(ctxFor(s), {});
    document.body.append(panel.tabs, panel.el);
    const key = panel.tabs.querySelector('.lockkey');
    expect(words(key)).toBe('Internal tools');
    key.click();
    expect(panel.el.querySelector('.lockline').textContent).toContain(': Unlocks with your third');
  });

  it('keeps standups as the last card of Policies', () => {
    const s = fresh();
    s.unlocks = { 'policy.craft_fridays': 3 };
    const panel = policiesPanel(ctxFor(s));
    document.body.append(panel.el);
    expect(words(panel.el.querySelector('.policies').lastElementChild)).toBe('Standups: Unlocks at 5 people');
  });

  it('shows nothing locked once it is all open', () => {
    const s = fresh();
    s.unlocks = { marketing: 1, ops: 1, research: 1, standups: 1 };
    const panel = buildPanel(ctxFor(s), {});
    document.body.append(panel.tabs, panel.el);
    expect(document.querySelector('.lockkey, .lockline')).toBe(null);
    expect(sectionsFor('build', s).tabs.some((t) => t.locked)).toBe(false);
  });
});
