// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as sim from '../../sim/index.js';
import { createGame } from '../../sim/index.js';
import { createQuestion } from './question.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => document.body.replaceChildren());

describe('the question card', () => {
  it('writes no "null" when no choice moves a figure and nobody is asking', () => {
    const s = createGame({ seed: 11 });
    s.staff = [];
    const card = createQuestion({ root: document.body, choose: () => {}, onPreview: () => {} });
    card.update(s, { eventId: 'none', title: 'A rival appears', text: 'Someone else makes this now.', choices: [{ label: 'Watch them' }, { label: 'Ignore them' }] });
    expect(document.querySelector('.nx-have')).toBe(null);
    expect(document.querySelector('.nx-asker')).toBe(null);
    expect(document.querySelectorAll('.nx-choice')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('null');
  });

  it('asks for Agree on every choice of a company-changing question', () => {
    const s = createGame({ seed: 11 });
    const taken = [];
    const card = createQuestion({ root: document.body, choose: (i) => taken.push(i), onPreview: () => {} });
    const d = { eventId: 'none', size: 'company', title: 'Sell up?', text: 'Somebody is buying.', choices: [{ label: 'Sell', agree: true }, { label: 'Stay', agree: false }] };
    s.pendingDecision = d;
    card.update(s, d);
    const rows = [...document.querySelectorAll('.nx-choice')];
    const agree = document.querySelector('.nx-agree');
    expect(card.big).toBe(true);
    expect(agree.disabled).toBe(true);
    rows[0].click();
    expect(taken).toEqual([]);
    expect(agree.textContent).toBe('Agree to 1');
    agree.click();
    expect(taken).toEqual([0]);
    expect(card.onKey({ key: '2' })).toBe(true);
    expect(taken).toEqual([0]);
    expect(agree.textContent).toBe('Agree to 2');
    card.onKey({ key: 'Enter' });
    expect(taken).toEqual([0, 1]);
  });

  it('marks the choices that change the company only where some do and others do not', () => {
    const s = createGame({ seed: 11 });
    const marks = (choices) => {
      document.body.replaceChildren();
      const card = createQuestion({ root: document.body, choose: () => {}, onPreview: () => {} });
      card.update(s, { eventId: 'none', size: 'company', title: 'Sell up?', text: 'Somebody is buying.', choices });
      return [...document.querySelectorAll('.nx-choice')].map((b) => !!b.querySelector('.nx-changes'));
    };
    expect(marks([{ label: 'Sell', agree: true }, { label: 'Stay', agree: false }])).toEqual([true, false]);
    expect(marks([{ label: 'Sell', agree: true }, { label: 'Merge', agree: true }])).toEqual([false, false]);
    expect(marks([{ label: 'Watch' }, { label: 'Ignore' }])).toEqual([false, false]);
  });

  it('tries the focused choice on Enter, and never takes the one picked before it', () => {
    const s = createGame({ seed: 11 });
    const taken = [];
    const card = createQuestion({ root: document.body, choose: (i) => taken.push(i), onPreview: () => {} });
    const d = { eventId: 'none', size: 'company', title: 'Sell up?', text: 'Somebody is buying.', choices: [{ label: 'Sell', agree: true }, { label: 'Stay', agree: false }] };
    s.pendingDecision = d;
    card.update(s, d);
    const rows = [...document.querySelectorAll('.nx-choice')];
    card.onKey({ key: '1' });
    rows[1].focus();
    expect(card.onKey({ key: 'Enter', target: rows[1] })).toBe(true);
    expect(taken).toEqual([]);
    expect(document.querySelector('.nx-agree').textContent).toBe('Agree to 2');
    expect(rows[1].getAttribute('aria-pressed')).toBe('true');
    card.onKey({ key: 'Enter', target: document.body });
    expect(taken).toEqual([1]);
  });

  it('says it is the price when that is why the game asks twice', () => {
    const s = createGame({ seed: 11 });
    s.cash = 10000;
    const d = { eventId: 'none', size: 'company', title: 'Big order', text: 'It costs.', choices: [{ label: 'Buy' }, { label: 'Leave' }] };
    s.pendingDecision = d;
    const parts = [[{ key: 'cash', label: 'Cash', amount: -8000, good: false }], []];
    const spy = vi.spyOn(sim, 'choiceEffects').mockReturnValue(parts);
    const card = createQuestion({ root: document.body, choose: () => {}, onPreview: () => {} });
    card.update(s, d);
    const note = () => document.querySelector('.nx-foot .nx-sub').textContent;
    card.onKey({ key: '1' });
    expect(note()).toBe('This costs more than half your cash. Press again to agree.');
    card.onKey({ key: '2' });
    expect(note()).toBe('Nothing happens until you agree.');
    spy.mockRestore();
  });

  it('lights the picked choice again once the focus moves on to Agree', () => {
    const s = createGame({ seed: 11 });
    const card = createQuestion({ root: document.body, choose: () => {}, onPreview: () => {} });
    const d = { eventId: 'none', size: 'company', title: 'Sell up?', text: 'Somebody is buying.', choices: [{ label: 'Sell' }, { label: 'Stay' }] };
    s.pendingDecision = d;
    card.update(s, d);
    const rows = [...document.querySelectorAll('.nx-choice')];
    card.onKey({ key: '1' });
    rows[1].focus();
    expect(rows[1].classList.contains('nx-on')).toBe(true);
    document.querySelector('.nx-agree').focus();
    expect(rows.map((r) => r.classList.contains('nx-on'))).toEqual([true, false]);
  });
});
