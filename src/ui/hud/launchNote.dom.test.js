// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createLaunchNote, notedLaunches } from './launchNote.js';
import { B } from '../content.js';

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

  it('keeps the notes of two launches that missed their cards until each is put away', () => {
    const missed = new Set(['A', 'B']);
    const note = createLaunchNote({ open: () => true, dismiss: (id) => missed.delete(id), missed: () => missed });
    document.body.append(note.el);
    const s = { products: [product('A', { launchNote: false }), product('B', { launchNote: false })] };
    for (let week = 0; week < 40; week++) note.update(s);
    expect(note.el.hidden).toBe(false);
    expect(note.el.querySelector('.hud-lnall').textContent).toBe('Clear all 2');
    note.el.querySelector('.hud-lnclose').click();
    note.update(s);
    expect([note.el.hidden, missed.size]).toEqual([false, 1]);
    note.el.querySelector('.hud-lnclose').click();
    note.update(s);
    expect(note.el.hidden).toBe(true);
  });

  it('says how its audience took it, or in red that the campaign never ran', () => {
    const was = B.audience.enabled;
    B.audience.enabled = true;
    const took = (campaign) => product('A', { audience: 'companies', audienceFit: { met: 2, asks: [], campaign, name: 'Trade Show', cost: 5000 } });
    const m = mount();
    const line = () => m.note.el.querySelector('.hud-lnfit');
    m.note.update({ products: [took('ran')] });
    expect([line().textContent, line().classList.contains('hud-low')]).toEqual(['Companies like it: 2 of 3', false]);
    m.note.update({ products: [took('noCash')] });
    expect(line().textContent).toContain('didn\u2019t run: no cash. Nothing charged.');
    expect(line().classList.contains('hud-low')).toBe(true);
    B.audience.enabled = was;
  });

  it('is red for an update only when the score fell, and for a first launch that scored low', () => {
    const update = (before, score) => product('Up', { score, release: { week: 30, version: 2, score, stats: {}, before: { score: before, stats: {} } } });
    const red = (p) => { const m = mount(); m.note.update({ products: [p] }); return m.note.el.querySelector('.hud-low:not([hidden])') !== null; };
    expect([update(4.8, 6.1), update(6, 6), update(9.2, 8)].map(red)).toEqual([false, false, true]);
    expect([product('New', { score: 6.1 }), product('Fine', { score: 7 })].map(red)).toEqual([true, false]);
  });

  it('says what an update changed, and one press puts every note away', () => {
    const stats = (polish, reliability) => ({ features: 100, polish, reliability, novelty: 40 });
    const update = { week: 30, version: 3, score: 7.4, stats: stats(176, 89), before: { score: 6.9, stats: stats(136, 140) } };
    const m = mount();
    m.note.update({ products: [product('A'), product('Notely', { score: 7.4, release: update })] });
    expect(m.text()).toContain('Notely v36.9 \u2192 7.4Weaker work than last time');
    expect(m.text()).not.toContain('Reliability');
    m.press('.hud-lnall');
    expect(m.calls).toEqual([['dismiss', 'Notely'], ['dismiss', 'A']]);
  });
});
