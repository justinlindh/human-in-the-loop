// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createStepNote } from './stepNote.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
vi.mock('../../sim/index.js', async (load) => ({
  ...(await load()),
  ambitionStatus: () => ({ next: 1, steps: [{ name: 'One' }, { name: 'Two', rule: 'Ship a great app.' }] }),
}));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => document.body.replaceChildren());

const state = (over = {}) => ({ seed: 1, week: 30, ambition: { id: 'craft', stage: 1 }, office: { placed: [{ id: 'p1', itemId: 'ambition_piece' }] }, ...over });
const step = (over = {}) => ({ type: 'ambitionStep', id: 'craft', step: 0, stage: 1, name: 'One', paid: 20000, ...over });

function mount(renderer = null) {
  const opened = vi.fn();
  const note = createStepNote({ open: opened, getRenderer: () => renderer });
  document.body.append(note.el);
  const show = () => note.el.querySelector('.hud-stepshow');
  return { note, opened, show, text: () => note.el.textContent };
}

describe('the note a reached step leaves', () => {
  it('says the step, the pay and what comes next, until it is closed', () => {
    const m = mount();
    const s = state();
    m.note.reached(s, step());
    m.note.update(s);
    expect(m.text()).toContain('Step 1 of 2 done');
    expect(m.text()).toContain('One. Paid $20');
    expect(m.text()).toContain('Next: Two');
    m.note.update(state({ week: 80 }));
    expect(m.note.el.hidden).toBe(false);
    m.note.el.querySelector('.hud-lnclose').click();
    expect(m.note.el.hidden).toBe(true);
  });

  it('adds up two steps of one week', () => {
    const m = mount();
    const s = state({ ambition: { id: 'craft', stage: 2 } });
    m.note.reached(s, step());
    m.note.reached(s, step({ step: 1, stage: 2, name: 'Two', paid: 30000 }));
    m.note.update(s);
    expect(m.text()).toContain('Steps 1 and 2 of 2 done');
    expect(m.text()).toContain('One and Two.');
    expect(m.text()).toContain('$50');
  });

  it('goes with another company, another ambition and the ending', () => {
    for (const over of [{ seed: 2 }, { week: 2 }, { ambition: { id: 'people' } }, { ambition: { id: 'craft', closing: {} } }]) {
      const m = mount();
      m.note.reached(state(), step());
      m.note.update(state(over));
      expect(m.note.el.hidden).toBe(true);
    }
  });

  it('offers to show the piece only while it is too small to read', () => {
    const rect = { left: 10, top: 10, width: 20, height: 20 };
    const renderer = { screenRectOf: () => rect, showAmbitionPiece: vi.fn() };
    const m = mount(renderer);
    const s = state();
    m.note.reached(s, step());
    m.note.update(s);
    m.note.look(s);
    expect(m.show().hidden).toBe(false);
    m.show().click();
    expect(renderer.showAmbitionPiece).toHaveBeenCalledOnce();
    rect.height = 120;
    m.note.look(s);
    expect(m.show().hidden).toBe(true);
    const panel = document.createElement('div');
    panel.setAttribute('data-occludes', '');
    document.elementFromPoint = () => panel;
    m.note.look(s);
    expect(m.show().hidden).toBe(false);
    delete document.elementFromPoint;
  });
});
