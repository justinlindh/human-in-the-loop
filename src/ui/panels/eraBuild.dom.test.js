// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { categoryOutlook } from '../../sim/market.js';
import { buildPanel } from './build.js';
import { createTutorial } from '../tutorial.js';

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

describe('the New Product category grid in an early chapter', () => {
  it('shows what the sim outlook lists, and dates a locked tile by the chapter that opens it', () => {
    const s = createGame({ seed: 11, startEra: 'preinternet' });
    const outlook = categoryOutlook(s);
    const root = mount(s);
    const tiles = [...root.querySelectorAll('.tiles.cats .tile')];
    expect(tiles).toHaveLength(outlook.length);
    const locked = outlook.filter((o) => !o.unlocked);
    expect(locked.length).toBeGreaterThan(0);
    for (const o of locked) {
      const tile = tiles.find((t) => t.classList.contains('locked') && t.querySelector('.ts').textContent === o.arrives);
      expect(tile, o.id).toBeTruthy();
      expect(tile.disabled).toBe(true);
    }
    expect(root.querySelector('.tiles.cats').textContent).not.toMatch(/\b(19|20)\d\d\b/);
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

describe('the tour names the era chat app', () => {
  it('says DeskNet pre-internet and Yak otherwise', () => {
    const run = (state) => {
      const layer = document.createElement('div');
      layer.innerHTML = '<div class="chat"></div>';
      document.body.append(layer);
      const tour = createTutorial({ layer, sfx: vi.fn(), controls: null, ui: {}, getState: () => state });
      // Only the chat step has a visible target in this fixture.
      layer.querySelector('.chat').getClientRects = () => [{}];
      tour.start(true);
      return layer.querySelector('.coach b')?.textContent;
    };
    expect(run(createGame({ seed: 11, startEra: 'preinternet' }))).toBe('DeskNet');
    document.body.replaceChildren();
    expect(run(createGame({ seed: 11 }))).toBe('Yak');
  });
});
