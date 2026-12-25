import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { raiseDecision, unansweredChoice, cardChance, eligibleEvents } from '../../src/sim/events.js';
import { applyEffects } from '../../src/sim/effects.js';
import { costsMoney, letsGo } from '../../src/sim/value.js';
import { defaultChoiceOf, mustAsk } from '../../src/sim/asks.js';
import { dispatch, opensEarly } from '../../src/sim/index.js';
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
const test = (choices, more = {}) => ({ id: 'test_free', kind: 'misc', weight: 0, cooldownWeeks: 0, random: false, subject: null, when: () => true, title: 'Test', text: 'Test', choices: choices.map((c) => ({ hint: '', ...c })), ...more });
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

  it.each([
    ['costs money', [PAY, { label: 'Pay more', effects: { cash: -9000 } }]],
    ['costs money or lets somebody go', [PAY, { label: 'Goodbye', effects: { resign: true } }]],
    ['costs money or may let somebody go later', [PAY, { label: 'Wait and see', effects: { later: [{ inWeeks: 4, effects: { gamble: { p: 0.5, effects: { resign: true } } } }] } }]],
    ['costs money or is closed', [PAY, { label: 'Closed', requires: 'sabbaticalPolicy', effects: {} }]],
    ['costs money, for a small one too', [PAY, { label: 'Pay less', effects: { cash: -10 } }], { size: 'small', quiet: true }],
  ])('a question where every answer %s waits for the player', (_, choices, more = {}) => {
    withEvent(test(choices, more), () => {
      const { s, choice } = settle('test_free');
      expect(choice).toBe(undefined);
      expect(s.cash).toBe(5e6);
      expect(s.asks).toHaveLength(1);
      expect(s.asks[0].expiresWeek).toBe(null);
      expect(opensEarly(s.asks[0])).toBe(false);
      s.week += 200;
      expect(dispatch(s, { type: 'expireAsk', askId: s.asks[0].id }).reason).toBe('This one needs an answer');
      expect(dispatch(s, { type: 'presentAsk' })).toMatchObject({ ok: true, opened: true });
      expect(s.pendingDecision.eventId).toBe('test_free');
      expect(s.chatPrompts ?? []).toEqual([]);
    });
  });

  it('with every free answer the founder\'s call, it takes the usual one if that is free, else the most valued', () => {
    const calls = [PAY, { label: 'Move everyone home', effects: { workPolicy: 'remote' } }, { label: 'Move everyone home, kindly', effects: { workPolicy: 'remote', brand: 2 } }];
    withEvent(test(calls, { defaultChoice: 1 }), () => expect(settle('test_free').choice).toBe(1));
    withEvent(test(calls, { defaultChoice: 0 }), () => expect(settle('test_free').choice).toBe(2));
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

  describe.each([['a rich company', 5e6], ['a company with $20K', 20000]])('with every real question, in %s', (_, cash) => {
    const asked = Object.values(EVENTS).filter((ev) => ev.choices);
    const at = (ev) => {
      const s = company();
      s.week = 300;
      s.cash = cash;
      if (ev.eras) s.era = { ...s.era, id: ev.eras[0] };
      return s;
    };
    const standing = (s) => ({ cash: s.cash, payroll: s.staff.reduce((a, p) => a + p.salary, 0), people: s.staff.map((p) => p.id) });
    // What an answer does now and what it brings later, whoever took it.
    const harmless = (s, before, ev) => {
      const now = standing(s);
      expect(now.cash, `${ev.id} pays`).toBeGreaterThanOrEqual(before.cash);
      expect(now.payroll, `${ev.id} raises pay`).toBeLessThanOrEqual(before.payroll);
      expect(now.people, `${ev.id} lets somebody go`).toEqual(expect.arrayContaining(before.people));
      for (const x of s.scheduled) if (x.kind === 'effects') expect(costsMoney(x.payload.effects) || letsGo(x.payload.effects), `${ev.id} later`).toBe(false);
    };

    it('the office never pays, raises pay or lets somebody go, and a question it can\'t settle waits', () => {
      const bills = [];
      const waits = [];
      for (const ev of asked) {
        const s = at(ev);
        const before = standing(s);
        const ctx = makeCtx(s);
        raiseDecision(ctx, ev.id, s.staff.at(-1).id, { quiet: true });
        if (ev.quiet === 'notice') { if (s.cash < before.cash) bills.push(ev.id); continue; }
        harmless(s, before, ev);
        for (const ask of s.asks) {
          expect(ask.expiresWeek, ev.id).toBe(null);
          if (!ev.noExpire && !ev.waits) waits.push(ev.id);
        }
      }
      // The agents' invoice is for work the player already agreed to.
      expect(bills).toEqual(['agent_invoice']);
      expect(waits.sort()).toEqual(['alumni_reunion', 'big_customer_threat', 'data_exfiltration', 'hackathon', 'hackathon_week', 'moonshot_checkin', 'no_show_again', 'phishing_ceo', 'poached_by_bigco', 'resignation_letter', 'team_offsite']);
    });

    it('nor does a question the player left open', () => {
      for (const ev of asked) {
        if (ev.quiet === 'notice' || mustAsk(ev)) continue;
        const s = at(ev);
        const id = s.staff.at(-1).id;
        const choice = unansweredChoice(s, ev, ev.yak ? ev.yak.ignore : defaultChoiceOf(ev), id);
        if (choice === null) continue;
        const before = standing(s);
        applyEffects(makeCtx(s), ev.choices[choice].effects, id, ev.id, null);
        harmless(s, before, ev);
      }
    });
  });

  it.each([['hearing_report', 1], ['alumni_referral', 0], ['cloud_bill', 0], ['coffee_machine_broke', 2]])('%s is settled with its free answer', (id, choice) => {
    for (const cash of [5e6, 20000]) {
      const s = company();
      s.cash = cash;
      if (EVENTS[id].eras) s.era = { ...s.era, id: EVENTS[id].eras[0] };
      expect(unansweredChoice(s, EVENTS[id], defaultChoiceOf(EVENTS[id]), null)).toBe(choice);
      const ctx = makeCtx(s);
      raiseDecision(ctx, id, null, { quiet: true });
      expect(ctx.events.find((e) => e.type === 'quietEvent')?.choice).toBe(choice);
    }
  });

  it('someone who resigns always comes to the player, one at a time, and the card is gone once they are', () => {
    const s = company();
    const ev = EVENTS.resignation_letter;
    const [a, b] = s.staff.slice(-2);
    a.mood = 'burnout'; b.mood = 'burnout';
    s.policies = { ...s.policies, sabbatical: true };
    expect(cardChance(s, ev)).toBe(1);
    raiseDecision(makeCtx(s), ev.id, a.id, { quiet: true });
    expect(s.asks[0].expiresWeek).toBe(null);
    expect(opensEarly(s.asks[0])).toBe(false);
    expect(eligibleEvents(s).some((x) => x.id === ev.id)).toBe(false);
    s.staff = s.staff.filter((p) => p !== a);
    expect(dispatch(s, { type: 'presentAsk' })).toMatchObject({ ok: true, opened: false });
    expect(s.pendingDecision).toBe(null);
    expect(eligibleEvents(s).some((x) => x.id === ev.id)).toBe(true);
  });

  it.each(['hackathon', 'team_offsite', 'hackathon_week', 'alumni_reunion'])('%s always comes to the player and waits, in its turn', (id) => {
    const s = company();
    const ev = EVENTS[id];
    expect(cardChance(s, ev)).toBe(1);
    raiseDecision(makeCtx(s), id, s.staff[0].id, { quiet: true });
    expect(s.asks).toHaveLength(1);
    expect(s.asks[0].expiresWeek).toBe(null);
    expect(opensEarly(s.asks[0])).toBe(false);
    expect(s.cash).toBe(5e6);
    B.pace.enabled = false;
    expect(mustAsk(ev)).toBe(false);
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
