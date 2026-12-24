// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { categoryOutlook } from '../../sim/market.js';
import { buildPanel } from './build.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); document.head.replaceChildren(); });

function mount(state, arg) {
  const panel = buildPanel({ getState: () => state, act: vi.fn(() => ({ ok: true })), toast: vi.fn(), sfx: vi.fn(), open: vi.fn() }, arg);
  const root = document.createElement('div');
  root.className = 'hitl';
  root.append(panel.el);
  document.body.append(root);
  panel.update(state, true);
  return root;
}

describe('the New Product kinds of app in an early chapter', () => {
  it('shows what the sim outlook lists, and dates a later kind by the chapter that opens it', () => {
    const s = createGame({ seed: 11, startEra: 'preinternet' });
    const outlook = categoryOutlook(s);
    const kinds = mount(s).querySelector('[data-options="category"]');
    const locked = outlook.filter((o) => !o.unlocked);
    expect(locked.length).toBeGreaterThan(0);
    expect(kinds.querySelectorAll('.hud-tile')).toHaveLength(outlook.length - locked.length);
    const later = kinds.querySelector('.hud-later').textContent;
    for (const o of locked) expect(later, o.id).toContain(`(${o.arrives.toLowerCase()})`);
    expect(later).not.toMatch(/\b(19|20)\d\d\b/);
  });
});

describe('the Model migration card', () => {
  const find = (root) => [...root.querySelectorAll('.card.other')].find((c) => c.textContent.includes('Model migration'));

  it('is absent while no live product is built on a model', () => {
    const s = createGame({ seed: 11, startEra: 'preinternet' });
    expect(find(mount(s, { projectId: 'none' }))).toBeUndefined();
  });

  it('shows once a live product has a model', () => {
    const s = createGame({ seed: 11 });
    s.products.push({ id: 'p1', name: 'Thing', category: 'notes', angle: 'web', model: 'chatgbt', version: 1, killed: false, score: 7, migrationDueWeek: null, mrr: 0, customers: 0 });
    expect(find(mount(s, { projectId: 'none' }))).toBeTruthy();
  });
});
