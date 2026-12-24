// @vitest-environment happy-dom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { fillInProduct } from '../../sim/fill-in.js';
import { buildPanel } from './build.js';
import { pickedIn } from './newSentence.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
beforeAll(() => window.history.replaceState(null, '', '?newproduct=pictures'));
afterAll(() => { window.history.replaceState(null, '', '/'); vi.unstubAllGlobals(); });
afterEach(() => { document.body.replaceChildren(); });

function mount(state) {
  const act = vi.fn(() => ({ ok: false, reason: 'no' }));
  const panel = buildPanel({ getState: () => state, act, closeDrawer: vi.fn(), toast: vi.fn(), sfx: vi.fn(), open: vi.fn() });
  const root = document.createElement('div');
  root.append(panel.el);
  document.body.append(root);
  panel.update(state, true);
  return { root, act };
}
const shown = (root) => [...root.querySelectorAll('.nx-options')].filter((g) => !g.hidden).map((g) => g.dataset.options);

describe('the new product chosen by picture', () => {
  it('arrives filled in with what the sim suggests, and starts exactly that', () => {
    const s = createGame({ seed: 11 });
    const fill = fillInProduct(s);
    const { root, act } = mount(s);
    expect(root.querySelector('.nx-sentence')).toBeNull();
    expect(pickedIn(root).length).toBeGreaterThan(0);
    root.querySelector('.nx-startfoot .btn.go').click();
    expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'startProject', category: fill.category, angle: fill.angle, size: fill.size }));
  });

  it('opens the pictures for the slot that is pressed, and keeps what is chosen', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    expect(shown(root)).toEqual(['category']);
    const other = [...root.querySelectorAll('[data-options="category"] .nx-tile')].find((o) => o.getAttribute('aria-pressed') === 'false');
    const name = other.querySelector('b').textContent;
    other.click();
    expect(root.querySelector('.nx-slot-category').textContent).toContain(name);
    root.querySelector('.nx-slot-size').click();
    expect(shown(root)).toEqual(['size']);
  });
});
