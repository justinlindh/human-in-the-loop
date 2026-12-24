// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createLaunchNote, notedLaunches } from './launchNote.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => document.body.replaceChildren());

const product = (id, over = {}) => ({ id, name: id, score: 7.2, launchedWeek: 10, launchNote: true, scoreReason: { text: 'Weaker work than last time' }, ...over });

function mount(opens = true) {
  const calls = [];
  const note = createLaunchNote({ open: (id) => { calls.push(['open', id]); return opens; }, dismiss: (id) => calls.push(['dismiss', id]) });
  document.body.append(note.el);
  return { note, calls, text: () => note.el.textContent, press: (c) => note.el.querySelector(c).click() };
}

describe('the note a launch leaves', () => {
  it('shows the newest, with a count of the others', () => {
    const s = { products: [product('Old', { launchedWeek: 4 }), product('New'), product('Seen', { launchNote: false }), product('Gone', { killed: true })] };
    expect(notedLaunches(s).map((p) => p.id)).toEqual(['New', 'Old']);
    const m = mount();
    m.note.update(s);
    expect(m.text()).toContain('New launched7.2Weaker work than last time');
    expect(m.note.el.querySelector('.hud-lnmore').textContent).toBe('+1');
  });

  it('is away when there is none', () => {
    const m = mount();
    m.note.update({ products: [] });
    expect(m.note.el.hidden).toBe(true);
  });

  it('is put away by its own button, or once its card has opened', () => {
    const m = mount();
    m.note.update({ products: [product('A')] });
    m.press('.hud-lnclose');
    expect(m.calls).toEqual([['dismiss', 'A']]);
    m.press('.hud-lnbody');
    expect(m.calls.slice(1)).toEqual([['open', 'A'], ['dismiss', 'A']]);
  });

  it('stays when the card could not open', () => {
    const m = mount(false);
    m.note.update({ products: [product('A')] });
    m.press('.hud-lnbody');
    expect(m.calls).toEqual([['open', 'A']]);
  });
});
