// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/index.js';
import { EVENTS } from '../../data/events.js';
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
    expect(document.querySelector('.hud-have')).toBe(null);
    expect(document.querySelector('.hud-asker')).toBe(null);
    expect(document.querySelectorAll('.hud-choice')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('null');
  });

  it('never says "nothing else" about a choice whose Meaning figure has no name yet', () => {
    const s = createGame({ seed: 11 });
    const d = { eventId: 'four_day_week_review', size: 'company', title: 'Review', text: 'How did it go?', choices: EVENTS.four_day_week_review.choices };
    const also = () => {
      document.body.replaceChildren();
      createQuestion({ root: document.body, choose: () => {}, onPreview: () => {} }).update(s, d);
      return [...document.querySelectorAll('.hud-also')].map((n) => n.textContent);
    };
    expect(also()[1]).toBe('people are unhappier');
    s.unlocks = { ...s.unlocks, meaning: s.week };
    expect(also()[1]).toContain('Team Meaning');
  });

  it('says what the incident behind a postmortem took, and takes a later summary', () => {
    const s = createGame({ seed: 11 });
    let res = { productId: 'p1', severity: 4, wentDown: true, weeks: 3, cost: { cash: 4200, brand: 3, customers: 120 } };
    s.products = [{ id: 'p1', name: 'Chatly' }];
    const d = { eventId: 'none', title: 'Postmortem', text: 'What now?', choices: [{ label: 'Write it up' }] };
    const card = createQuestion({ root: document.body, choose: () => {}, onPreview: () => {}, resolutionFor: () => res });
    card.update(s, d);
    const lines = () => document.querySelector('.hud-after').textContent;
    expect(lines()).toContain('Chatly is back up · SEV2');
    expect(lines()).toContain('Took 3 weeks');
    expect(lines()).toContain('Lost $4,200 cash, 3 brand, 120 customers');
    res = { ...res, weeks: 1, cost: {} };
    card.update(s, d);
    expect(document.querySelectorAll('.hud-after')).toHaveLength(1);
    expect(lines()).toContain('Took 1 week · Lost nothing');
  });

  it('asks for Agree on every choice of a company-changing question', () => {
    const s = createGame({ seed: 11 });
    const taken = [];
    const card = createQuestion({ root: document.body, choose: (i) => taken.push(i), onPreview: () => {} });
    const d = { eventId: 'none', size: 'company', title: 'Sell up?', text: 'Somebody is buying.', choices: [{ label: 'Sell', agree: true }, { label: 'Stay', agree: false }] };
    s.pendingDecision = d;
    card.update(s, d);
    const rows = [...document.querySelectorAll('.hud-choice')];
    const agree = document.querySelector('.hud-agree');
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
      return [...document.querySelectorAll('.hud-choice')].map((b) => !!b.querySelector('.hud-changes'));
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
    const rows = [...document.querySelectorAll('.hud-choice')];
    card.onKey({ key: '1' });
    rows[1].focus();
    expect(card.onKey({ key: 'Enter', target: rows[1] })).toBe(true);
    expect(taken).toEqual([]);
    expect(document.querySelector('.hud-agree').textContent).toBe('Agree to 2');
    expect(rows[1].getAttribute('aria-pressed')).toBe('true');
    card.onKey({ key: 'Enter', target: document.body });
    expect(taken).toEqual([1]);
  });

  // What trying each choice of a company-sized card says under it.
  const reasons = (eventId, cash) => {
    document.body.replaceChildren();
    const s = createGame({ seed: 11 });
    s.cash = cash;
    const d = { eventId, size: 'company', title: 'A question', text: 'Well?', choices: EVENTS[eventId].choices.map((c) => ({ label: c.label })) };
    s.pendingDecision = d;
    const card = createQuestion({ root: document.body, choose: () => {}, onPreview: () => {} });
    card.update(s, d);
    return d.choices.map((_, i) => {
      card.onKey({ key: String(i + 1) });
      return document.querySelector('.hud-foot .hud-sub').textContent;
    });
  };
  const PRICE = 'This costs more than half your cash. Press Agree if you\'re sure.';
  const PLAIN = 'Nothing happens until you agree.';

  it('gives the price as the reason only on a choice that costs that much', () => {
    expect(reasons('team_offsite', 13000).slice(0, 2)).toEqual([PRICE, PLAIN]);
  });

  it('gives no price for a free choice when the cash is gone', () => {
    expect(reasons('team_offsite', -9000)[1]).toBe(PLAIN);
  });

  it('counts a cost that comes later', () => {
    expect(reasons('bridge_loan', 5000)[0]).toBe(PRICE);
  });

  it('lights the picked choice again once the focus moves on to Agree', () => {
    const s = createGame({ seed: 11 });
    const card = createQuestion({ root: document.body, choose: () => {}, onPreview: () => {} });
    const d = { eventId: 'none', size: 'company', title: 'Sell up?', text: 'Somebody is buying.', choices: [{ label: 'Sell' }, { label: 'Stay' }] };
    s.pendingDecision = d;
    card.update(s, d);
    const rows = [...document.querySelectorAll('.hud-choice')];
    card.onKey({ key: '1' });
    rows[1].focus();
    expect(rows[1].classList.contains('hud-on')).toBe(true);
    document.querySelector('.hud-agree').focus();
    expect(rows.map((r) => r.classList.contains('hud-on'))).toEqual([true, false]);
  });
});
