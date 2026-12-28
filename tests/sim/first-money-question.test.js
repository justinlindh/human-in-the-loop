// The first question from whoever paid for the company waits until the player has seen it (#2248).
import { describe, it, expect } from 'vitest';
import { dispatch, opensEarly } from '../../src/sim/index.js';
import { raiseDecision, fireEvent, cardChance } from '../../src/sim/events.js';
import { needsAnswer, headAsk } from '../../src/sim/asks.js';
import { decisionSize } from '../../src/sim/sizes.js';
import { botAsks } from '../../src/sim/bots.js';
import { makeCtx } from '../../src/sim/registry.js';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { FIRST_ASKS } from '../../src/data/first-asks.js';
import { FUNDING } from '../../src/data/funding.js';
import { createAttention } from '../../src/pacing.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addDesks, addProduct, expectFail, withoutPace } from './helpers.js';

const CASES = [['family', 'family_dinner'], ['preseed', 'investor_growth_push']];

function company(funding = 'family') {
  const s = game(1);
  s.week = 60;
  s.cash = 5e6;
  s.founding.funding = funding;
  addDesks(s, 6);
  for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  addProduct(s, { name: 'Ledgerly', customers: 300, mrr: 6000 });
  s.asks = [];
  return s;
}
const subject = (s, id) => (EVENTS[id].subject === 'founder' ? s.staff.find((p) => p.founder)?.id ?? s.staff[0].id : null);
const fire = (s, id) => { const ctx = makeCtx(s); return { fired: fireEvent(ctx, EVENTS[id], subject(s, id)), events: ctx.events }; };
const everyday = (s) => raiseDecision(makeCtx(s), 'remote_debate');
const waiting = (s, id) => s.asks.filter((a) => a.ref.eventId === id);
const see = (s, id) => { dispatch(s, { type: 'presentAsk', askId: waiting(s, id)[0].id }); dispatch(s, { type: 'resolveDecision', choice: 0 }); };

describe('the first question from whoever paid', () => {
  withoutPace();

  it('is marked for the dinner and the growth push only', () => {
    expect(Object.keys(FIRST_ASKS).filter((id) => FIRST_ASKS[id] === 'untilSeen').sort()).toEqual(['family_dinner', 'investor_growth_push']);
    expect(EVENTS.investor_automation_push.firstAsk).toBeUndefined();
  });

  it.each(CASES)('%s: %s is always a question, on a card, until it has been seen', (funding, id) => {
    const s = company(funding);
    everyday(s);
    expect(cardChance(s, EVENTS[id])).toBe(1);
    const { fired, events } = fire(s, id);
    expect(fired).toBe(true);
    expect(events.some((e) => e.type === 'quietEvent')).toBe(false);
    expect(fire(s, id).fired).toBe(false);
    expect(waiting(s, id)).toHaveLength(1);
    dispatch(s, { type: 'presentAsk', askId: waiting(s, id)[0].id });
    expect(s.pendingDecision).toMatchObject({ eventId: id, size: 'ordinary' });
    expect(s.firstAsksSeen).toEqual([id]);
    expect(cardChance(s, EVENTS[id])).toBeLessThan(1);
  });

  it.each(CASES)('%s: %s cannot run out, go stale or be pushed out', (funding, id) => {
    const s = company(funding);
    fire(s, id);
    const [ask] = s.asks;
    expect(ask.expiresWeek).toBeNull();
    expect(needsAnswer(ask)).toBe(true);
    expectFail(expect, dispatch, s, { type: 'expireAsk', askId: ask.id }, 'This one needs an answer');
    for (let i = 0; i <= B.attention.queueCap; i++) everyday(s);
    expect(s.asks).toHaveLength(1 + B.attention.queueCap);
    s.week += 3 * B.attention.staleWeeks;
    s.flags.lastAskWeek = s.week;
    botAsks(s);
    expect(waiting(s, id)).toEqual([ask]);
  });

  it('goes ahead of older everyday questions and behind an emergency, and never opens early', () => {
    const s = company();
    everyday(s);
    s.week += 1;
    fire(s, 'family_dinner');
    expect(headAsk(s).ref.eventId).toBe('family_dinner');
    expect(opensEarly(headAsk(s))).toBe(false);
    raiseDecision(makeCtx(s), 'ransomware', s.staff[0].id);
    expect(headAsk(s).ref.eventId).toBe('ransomware');
  });

  it('keeps the usual gap above 1x, where an era choice may open sooner', () => {
    const secondsUntil = (id) => {
      const s = company();
      const clock = createAttention({ ...B.attention, needsAnswer, opensEarly });
      const next = () => { for (let t = 1; t < 2000; t++) if (clock.tick(1, { asks: s.asks, speed: 2 }).present) return t; return null; };
      everyday(s);
      next();
      s.asks = [];
      raiseDecision(makeCtx(s), id, subject(s, id));
      return next();
    };
    expect(secondsUntil('family_dinner')).toBe(secondsUntil('work_policy'));
    expect(secondsUntil('family_dinner')).toBeGreaterThan(secondsUntil('era_agents'));
  });

  it.each(CASES)('%s: once seen, a later %s is an everyday question that can run out', (funding, id) => {
    const s = company(funding);
    fire(s, id);
    see(s, id);
    raiseDecision(makeCtx(s), id, subject(s, id));
    const [ask] = waiting(s, id);
    expect(ask.expiresWeek).toBe(s.week + B.attention.staleWeeks);
    expect(needsAnswer(ask)).toBe(false);
    expect(dispatch(s, { type: 'expireAsk', askId: ask.id }).ok).toBe(true);
    expect(waiting(s, id)).toEqual([]);
  });

  it('is saved while it waits, and an older save\'s unseen one stops running out', () => {
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    const reload = (s) => { saveGame(s, storage); return loadGame(storage).state; };
    const s = company();
    fire(s, 'family_dinner');
    expect(needsAnswer(reload(s).asks[0])).toBe(true);
    s.asks[0].expiresWeek = s.week + 5;
    expect(reload(s).asks[0].expiresWeek).toBeNull();
    s.firstAsksSeen = ['family_dinner'];
    s.asks[0].expiresWeek = s.week + 5;
    expect(reload(s).asks[0].expiresWeek).toBe(s.week + 5);
  });

  it('the cards promise one dinner and a push for growth, nothing about automation', () => {
    expect(FUNDING.family.pressure).toBe('Sooner or later, someone at dinner asks how the company is doing.');
    expect(FUNDING.preseed.pressure).toBe('Investors push for growth. They have a deck about it.');
    const [, family, investor] = EVENTS.founding_funding.choices;
    expect(family.hint).toMatch(/^More time, and questions at dinner\. /);
    expect(investor.hint).toMatch(/^They know people\. They will want growth\. /);
    for (const text of [...Object.values(FUNDING).flatMap((f) => [f.desc, f.pressure]), ...EVENTS.founding_funding.choices.flatMap((c) => [c.hint, c.outcome])]) {
      expect(text).not.toMatch(/automat/i);
    }
  });

  it.each(CASES)('%s: a first %s is never small enough for a Yak prompt', (funding, id) => {
    for (const cash of [2e4, 2e5, 5e7]) {
      const s = company(funding);
      s.cash = cash;
      expect(decisionSize(s, { eventId: id, subjectId: subject(s, id) }).size).toBe('ordinary');
    }
  });
});
