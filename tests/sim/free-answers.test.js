import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { raiseDecision, unansweredChoice, cardChance, eligibleEvents, choiceBlocker } from '../../src/sim/events.js';
import { costsMoney, founderCall, playedQuietly } from '../../src/sim/value.js';
import { defaultChoiceOf, mustAsk, isEmergency } from '../../src/sim/asks.js';
import { dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { game, addStaff, addDesks, addProduct } from './helpers.js';

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

function company() {
  const s = game(1);
  s.week = 60;
  s.cash = 5e6;
  addDesks(s, 6);
  for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  for (const p of s.staff) { p.mood = 'ok'; p.strain = 0; p.meaning = 60; }
  addProduct(s, { name: 'Ledgerly', customers: 900, mrr: 18000 });
  s.asks = [];
  return s;
}
const pays = (ev, i) => costsMoney(playedQuietly(ev.choices[i]));
const settle = (id) => {
  const s = company();
  const ctx = makeCtx(s);
  raiseDecision(ctx, id, s.staff.at(-1).id, { quiet: true });
  return { s, ctx, choice: ctx.events.find((e) => e.type === 'quietEvent')?.choice };
};
const withEvent = (ev, fn) => {
  EVENTS[ev.id] = ev;
  try { return fn(ev); } finally { delete EVENTS[ev.id]; }
};
const test = (choices, more = {}) => ({ id: 'test_free', kind: 'misc', weight: 0, cooldownWeeks: 0, random: false, subject: null, when: () => true, title: 'Test', text: 'Test', choices, ...more });
const PAY = { label: 'Pay', effects: { cash: -3000, brand: 20 } };
const SKIP = { label: 'Skip', effects: {} };
const GOOD = { label: 'Good and free', effects: { brand: 1 } };

describe('issue #3192: the office does not spend your money by itself', () => {
  it('takes the best answer that costs nothing, however much the paid one brings', () => {
    withEvent(test([PAY, SKIP, GOOD]), () => {
      const { s, choice } = settle('test_free');
      expect(choice).toBe(2);
      expect(s.cash).toBe(5e6);
      B.pace.enabled = false;
      expect(settle('test_free').choice).toBe(0);
    });
  });

  it.each([
    ['a gamble that can cost money', { gamble: { p: 0.1, effects: { cash: -100 } }, brand: 5 }],
    ['a payment later', { brand: 5, later: [{ inWeeks: 10, effects: { cash: -100 } }] }],
    ['consultants', { consultants: true }],
    ['a raise', { salaryPct: 5 }],
  ])('counts %s as a cost', (_, effects) => {
    expect(costsMoney(effects)).toBe(true);
    withEvent(test([{ label: 'Pay', effects }, SKIP]), () => expect(settle('test_free').choice).toBe(1));
  });

  it('pays when every answer costs money', () => {
    withEvent(test([PAY, { label: 'Pay more', effects: { cash: -9000 } }]), () => expect(settle('test_free').choice).toBe(0));
  });

  it('never makes the founder\'s call to save money', () => {
    withEvent(test([PAY, { label: 'Pivot', effects: { pivot: true } }]), () => expect(settle('test_free').choice).toBe(0));
  });

  it('a gag that picks for itself picks a free answer too', () => {
    for (let i = 0; i < 20; i++) withEvent(test([PAY, SKIP], { quiet: 'pick' }), () => expect(settle('test_free').choice).toBe(1));
  });

  it('a question left open ends in a free answer, and with doing nothing where that is its way out', () => {
    withEvent(test([PAY, SKIP]), (ev) => {
      const s = company();
      expect(unansweredChoice(s, ev, 0, null)).toBe(1);
      expect(unansweredChoice(s, ev, null, null)).toBe(null);
      B.pace.enabled = false;
      expect(unansweredChoice(s, ev, 0, null)).toBe(0);
    });
  });

  it('no real event is settled with a bill while a free answer is not the founder\'s call', () => {
    for (const ev of Object.values(EVENTS)) {
      if (!ev.choices || ev.eras || mustAsk(ev) || isEmergency(ev)) continue;
      const { s, choice } = settle(ev.id);
      if (choice === undefined || !pays(ev, choice)) continue;
      const free = ev.choices.map((c, i) => i).filter((i) => !pays(ev, i) && !choiceBlocker(s, ev.choices[i], null) && !founderCall(s, ev.choices[i], s.staff.at(-1).id));
      expect(free, ev.id).toEqual([]);
    }
  });

  it('a big customer who threatens to leave always comes to the player, and waits', () => {
    const ev = EVENTS.big_customer_threat;
    const s = company();
    expect(cardChance(s, ev)).toBe(1);
    raiseDecision(makeCtx(s), ev.id, s.products[0].id);
    expect(s.asks[0].expiresWeek).toBe(null);
    expect(dispatch(s, { type: 'expireAsk', askId: s.asks[0].id })).toMatchObject({ ok: false, reason: 'This one needs an answer' });
    expect(eligibleEvents(s).some((x) => x.id === ev.id)).toBe(false);
    s.asks = [];
    expect(eligibleEvents(s).some((x) => x.id === ev.id)).toBe(true);
    B.pace.enabled = false;
    s.flags.firstAsks = { ...s.flags.firstAsks };
    raiseDecision(makeCtx(s), ev.id, s.products[0].id);
    expect(s.asks.every((a) => a.expiresWeek !== null)).toBe(true);
    expect(defaultChoiceOf(ev)).toBe(0);
  });
});
