// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { alreadyKnown, createUnlockNote, dueNotes, hasNote, unlooked } from './unlockNote.js';
import { UNLOCKS } from '../../data/unlocks.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => document.body.replaceChildren());

const state = (unlocks, tipsSeen = {}) => ({ unlocks, tipsSeen });

function mount(s) {
  const calls = [];
  const note = createUnlockNote({ show: (key) => calls.push(['show', key]), seen: (key) => { calls.push(['seen', key]); s.tipsSeen[key] = 1; } });
  document.body.append(note.el);
  note.update(s);
  return { note, calls, el: note.el, press: (c, i = 0) => { note.el.querySelectorAll(c)[i].click(); note.update(s); } };
}

describe('the note a newly opened system leaves', () => {
  it('names it, says what it does, and goes there on "Show me"', () => {
    const m = mount(state({ research: 40 }));
    expect(m.el.textContent).toContain('Internal tools');
    expect(m.el.textContent).toContain('every later project goes better');
    m.press('.hud-unshow');
    expect(m.calls).toEqual([['seen', 'new.research'], ['show', 'research']]);
    expect(m.el.hidden).toBe(true);
  });

  it('is put away without going anywhere', () => {
    const m = mount(state({ marketing: 12 }));
    m.press('.hud-unclose');
    expect(m.calls).toEqual([['seen', 'new.marketing']]);
    expect(m.el.hidden).toBe(true);
  });

  it('lists several in one note, newest first, and keeps the rest when one is opened', () => {
    const s = state({ marketing: 12, ops: 20, standups: 30 });
    const m = mount(s);
    expect([...m.el.querySelectorAll('.hud-unrow')].map((r) => r.dataset.unlock)).toEqual(['standups', 'ops', 'marketing']);
    expect(m.el.querySelector('.hud-untitle').textContent).toBe('3 things opened');
    m.press('.hud-unshow', 1);
    expect(dueNotes(s)).toEqual(['standups', 'marketing']);
    m.press('.hud-unclose');
    expect(dueNotes(s)).toEqual([]);
  });

  it('leaves out what a company started with, what an era brings, and a company with no record of what was seen', () => {
    const eras = UNLOCKS.filter((u) => u.era).map((u) => u.key);
    expect(dueNotes(state(Object.fromEntries(eras.map((k) => [k, 50]))))).toEqual([]);
    expect(eras.some((k) => hasNote(state({}), k))).toBe(false);
    expect(dueNotes(state({ marketing: 0 }))).toEqual([]);
    expect(dueNotes({ unlocks: { marketing: 9 }, tipsSeen: null })).toEqual([]);
    expect(hasNote({ unlocks: {}, tipsSeen: null }, 'marketing')).toBe(false);
  });

  it('has words for every system that does not arrive with an era', () => {
    for (const u of UNLOCKS.filter((x) => !x.era)) expect(hasNote(state({}), u.key), u.key).toBe(true);
  });

  it('takes what an older save had already opened as known, once', () => {
    const s = state({ marketing: 12, ops: 0 });
    const keys = alreadyKnown(s);
    for (const k of keys) s.tipsSeen[k] = 20;
    expect(dueNotes(s)).toEqual([]);
    expect(unlooked(s, 'marketing')).toBe(false);
    expect(alreadyKnown(s)).toEqual([]);
    s.unlocks.research = 25;
    expect(dueNotes(s)).toEqual(['research']);
    expect(unlooked(s, 'research')).toBe(true);
  });
});
