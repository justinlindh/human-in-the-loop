// The answers that change in four of the big questions, and brand that doesn't fit (#3459), behind B.bigQuestions.enabled.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { choiceEffects, dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { answersOf } from '../../src/sim/big-answers.js';
import { applyEffects, processScheduled } from '../../src/sim/effects.js';
import { raiseDecision, resolveSubjects } from '../../src/sim/events.js';
import { checkOpenCard } from '../../src/sim/asks.js';
import { EVENTS, EFFECT_KEYS } from '../../src/data/events.js';
import { BIG_ANSWERS } from '../../src/data/big-questions.js';
import { B } from '../../src/sim/balance.js';
import { game, addStaff, addProduct, addDesks, expectFail, pinPacing } from './helpers.js';

const Q = B.bigQuestions;
let keep;
const switches = (on) => { for (const k of ['bigQuestions', 'falling', 'squadLeads']) B[k].enabled = on; };
beforeEach(() => { keep = structuredClone({ bigQuestions: Q, falling: B.falling, squadLeads: B.squadLeads }); switches(true); });
afterEach(() => { for (const [k, v] of Object.entries(keep)) Object.assign(B[k], v); });
pinPacing({ askQueue: true, askExpiry: true, askRates: true, quietEvents: true, smallDecisions: true });

function open(s, id, subjectId = null) {
  expect(raiseDecision(makeCtx(s), id, subjectId), `${id} is raised`).toBe(true);
  if (!s.pendingDecision) expect(dispatch(s, { type: 'presentAsk' }).ok, `${id} opens`).toBe(true);
  expect(s.pendingDecision?.eventId).toBe(id);
  return s.pendingDecision;
}
const answer = (s, choice) => { const r = dispatch(s, { type: 'resolveDecision', choice }); expect(r.ok).toBe(true); return r; };
const parts = (s, i, key) => choiceEffects(s, s.pendingDecision)[i].filter((p) => p.key === key);

// A company at week 300 with one online product, at today's prices unless it earns more.
function company({ income = 90000, ...product } = {}) {
  const s = game(1);
  Object.assign(s, { week: 300, candidatesWeek: 300, cash: 5e6, brand: 50, rival: null, officeStage: 1, asks: [], scheduled: [], pendingDecision: null });
  addDesks(s, 4);
  s.history = Array.from({ length: 20 }, (_, i) => ({ week: 280 + i, mrr: income }));
  const p = addProduct(s, { name: 'Inboxhub', model: null, mrr: income, customers: 1000, launchedWeek: 100, score: 7, ...product });
  return { s, p };
}

describe('which answers change', () => {
  it('only while the question is a big one, and always as many as before, in the same order', () => {
    const { s, p } = company();
    for (const id of Object.keys(BIG_ANSWERS)) {
      const ev = EVENTS[id];
      expect(answersOf(s, ev, p.id, null), id).toBe(ev.choices);
      const now = answersOf(s, ev, p.id, { big: true });
      expect(now.map((c) => c.label), id).toEqual(ev.choices.map((c) => c.label));
      expect(now.some((c, i) => c !== ev.choices[i]), id).toBe(true);
      for (const c of now) {
        expect(c.hint, id).not.toMatch(/undefined|NaN|\d+% chance/);
        for (const k of Object.keys(c.effects)) expect(EFFECT_KEYS, `${id}.${k}`).toContain(k);
      }
    }
    expect(answersOf(s, EVENTS.rebrand, null, { big: true })).toBe(EVENTS.rebrand.choices);
  });

  it('with the switch off a card and its answer are as today', () => {
    const play = () => {
      const { s } = company({ launchedWeek: 295 });
      const who = addStaff(s, 'engineer', 'senior');
      for (const [id, on, i] of [['conference_expo', null, 2], ['poached_by_bigco', who.id, 2], ['big_customer_threat', s.products[0].id, 0], ['ai_summit', null, 2]]) {
        s.pendingDecision = null;
        s.asks = [];
        raiseDecision(makeCtx(s), id, on, { asked: true });
        answer(s, i);
      }
      return JSON.stringify(s);
    };
    switches(false);
    const before = play();
    Object.assign(Q, { brandCustomers: 9, freshWeeks: 1, summitChance: { none: 0, perScore: 0 }, counter: { leaves: 1, weeks: 1, match: 9 } });
    expect(play()).toBe(before);
    expect(before).not.toMatch(/recruiterBack|"big":/);
  });
});

describe('SaaSCon', () => {
  const gained = (launchedWeek, choice) => {
    const { s, p } = company({ launchedWeek });
    open(s, 'conference_expo');
    answer(s, choice);
    return p.customers;
  };
  it('brings customers for the newest product, most of them in its first 13 weeks', () => {
    expect([gained(287, 2), gained(286, 2)]).toEqual([1150, 1030]);
    expect([gained(287, 1), gained(286, 1), gained(287, 0)]).toEqual([1050, 1010, 1000]);
  });
  it('counts from the launch, not from an update', () => {
    const { s, p } = company({ launchedWeek: 100, version: 4 });
    s.flags.releasedWeek = { [p.id]: 299 };
    open(s, 'conference_expo');
    answer(s, 2);
    expect(p.customers).toBe(1030);
  });
  it('says so: how old the product is, and how many customers', () => {
    const { s, p } = company({ launchedWeek: 295 });
    addProduct(s, { name: 'Older', model: null, customers: 500, mrr: 10, launchedWeek: 90 });
    s.products.reverse();
    const d = open(s, 'conference_expo');
    expect(d.choices[2].hint).toContain('customers +15%');
    expect(d.choices[2].hint).toContain('Inboxhub launched 5 weeks ago');
    expect(parts(s, 2, 'customers')).toEqual([expect.objectContaining({ amount: 15, unit: 'pct', whoIds: [p.id] })]);
  });
  it('keeps today\'s answers with nothing to show', () => {
    const { s } = company();
    s.products = [];
    expect(open(s, 'conference_expo').choices[2].hint).toBe('-$40k, brand +5, hype +25. Needs the Office Floor');
  });
});

describe('the AI Summit\'s big part', () => {
  it('goes well more often with a better AI product, in all three', () => {
    for (const id of ['ai_summit', 'ai_summit_panel', 'ai_summit_hackathon']) {
      const p = (product) => answersOf(company(product).s, EVENTS[id], null, { big: true })[2].effects.gamble.p;
      expect(p({ model: null, score: 10 }), id).toBeCloseTo(0.3, 9);
      expect(p({ model: 'claudius', score: 4 }), id).toBeCloseTo(0.5, 9);
      expect(p({ model: 'claudius', score: 10 }), id).toBeCloseTo(0.8, 9);
    }
  });
  it('names the product\'s score and never the odds', () => {
    const hint = (product) => open(company(product).s, 'ai_summit').choices[2].hint;
    expect(hint({ model: 'claudius', score: 8.4 })).toMatch(/Inboxhub scores 8\.4.*probably go well/);
    expect(hint({ model: null })).toMatch(/no AI product.*probably go wrong/);
    expect(hint({ model: 'claudius', score: 8.4 })).not.toMatch(/\d%/);
  });
});

describe('a recruiter', () => {
  const asked = (choice, income) => {
    const { s } = company({ income });
    const who = addStaff(s, 'engineer', 'senior');
    who.salary = 2000;
    open(s, 'poached_by_bigco', who.id);
    const cash = s.cash;
    answer(s, choice);
    return { s, who, paid: cash - s.cash };
  };
  const later = (s) => s.scheduled.filter((x) => x.payload.effects?.recruiterBack);

  it('a match costs the raise and a bonus that grows, and settles it', () => {
    const small = asked(0), big = asked(0, 470000);
    expect([small.paid, big.paid]).toEqual([10000, 47000]);
    expect(small.who.salary).toBe(2400);
    expect(later(small.s)).toEqual([]);
  });

  it('a small raise loses them half the time, within 13 weeks', () => {
    Q.counter.leaves = 0;
    expect(later(asked(2).s)).toEqual([]);
    Q.counter.leaves = 1;
    const { s, who } = asked(2);
    expect(later(s)).toHaveLength(1);
    const [x] = later(s);
    expect(x.week).toBeGreaterThanOrEqual(301);
    expect(x.week).toBeLessThanOrEqual(313);
    expect(x.payload.effects.recruiterBack).toBe(2400);
    const back = JSON.parse(JSON.stringify(s));
    back.week = x.week;
    const ctx = makeCtx(back);
    processScheduled(ctx);
    expect(back.staff.some((p) => p.id === who.id)).toBe(false);
    expect(ctx.events).toContainEqual(expect.objectContaining({ type: 'resign', staffId: who.id, reason: 'poached' }));
    expect(back.chatLog.at(-1).text).toContain(who.name.split(' ')[0]);
  });

  it('they stay when their pay has caught up, and nothing happens once they are gone', () => {
    Q.counter.leaves = 1;
    for (const change of [(s, who) => { who.salary = 2400; }, (s, who) => { s.staff = s.staff.filter((p) => p !== who); }]) {
      const { s, who } = asked(2);
      change(s, who);
      const count = s.staff.length;
      s.week = 313;
      const ctx = makeCtx(s);
      processScheduled(ctx);
      expect(s.staff).toHaveLength(count);
      expect(ctx.events.some((e) => e.type === 'resign')).toBe(false);
    }
  });

  it('the small raise shows that they may still leave, with no odds', () => {
    const { s } = company();
    const who = addStaff(s, 'engineer', 'senior');
    const d = open(s, 'poached_by_bigco', who.id);
    expect(d.choices[2].hint).toContain('13 weeks');
    expect(parts(s, 2, 'resign')).toEqual([expect.objectContaining({ vague: true, whoIds: [who.id], good: false })]);
    expect(parts(s, 0, 'resign')).toEqual([]);
    expect(parts(s, 0, 'cash')[0].amount).toBe(-10000);
  });
});

describe('the biggest customer', () => {
  it('is one of the three online products that earn the most', () => {
    const { s } = company({ income: 100 });
    const ids = [500, 400, 300].map((mrr) => addProduct(s, { model: null, customers: 900, mrr }).id);
    addProduct(s, { model: null, customers: 900, mrr: 9000, boxed: { stock: 1, salesHistory: [] } });
    expect(resolveSubjects(s, EVENTS.big_customer_threat).map((p) => p.id).sort()).toEqual([...ids].sort());
    s.products = s.products.filter((p) => p.boxed);
    expect(resolveSubjects(s, EVENTS.big_customer_threat)).toEqual([]);
  });

  it('a discount costs what they pay in 6 months, once, whatever the company earns', () => {
    const { s, p } = company({ income: 470000 });
    const d = open(s, 'big_customer_threat', p.id);
    expect(parts(s, 0, 'cash')[0].amount).toBe(-420000);
    expect(d.choices[0].hint).toContain('$420k');
    const cash = s.cash;
    answer(s, 0);
    expect(cash - s.cash).toBe(420000);
    expect(p.customers).toBe(1000);
  });

  it('a bluff goes by the product\'s score, and costs 15% of its customers', () => {
    const bluff = (score) => { const { s, p } = company({ score }); return answersOf(s, EVENTS.big_customer_threat, p.id, { big: true })[1]; };
    expect([1, 6, 10].map((x) => bluff(x).effects.gamble.p)).toEqual([0.9, 0.5, 0.1]);
    expect(bluff(9).hint).toMatch(/scores 9.*probably stay/);
    expect(bluff(3).hint).toMatch(/probably leave/);
    Object.assign(Q.customer.bluff, { least: 1, most: 1 });
    const { s, p } = company();
    open(s, 'big_customer_threat', p.id);
    expect(parts(s, 1, 'customers')).toEqual([expect.objectContaining({ vague: true })]);
    answer(s, 1);
    expect(p.customers).toBe(850);
  });
});

describe('a card whose subject goes while it is open', () => {
  const listing = (id, name) => ({ id, name, categoryId: 'crm', price: 50000, arr: 60000, staff: 0, expiresWeek: 400 });
  const closed = (s, id, on, action) => {
    open(s, id, on);
    const cash = s.cash;
    const r = dispatch(s, action);
    expect(r.ok, `${id}: ${r.reason}`).toBe(true);
    expect(r.events.some((e) => ['decisionResolved', 'askExpired'].includes(e.type)), id).toBe(false);
    expect(s.pendingDecision, id).toBe(null);
    return cash - s.cash;
  };

  it('closes with no answer when the product is retired', () => {
    for (const id of ['big_customer_threat', 'enterprise_rfp', 'alumni_competitor']) {
      const { s, p } = company();
      const other = addProduct(s, { name: 'Other', model: null, customers: 800, mrr: 40000, launchedWeek: 200 });
      expect(closed(s, id, p.id, { type: 'killProduct', productId: p.id }), id).toBe(0);
      expect(other.customers, id).toBe(800);
    }
  });

  it('closes when the person is let go, and its kind rests as after an answer', () => {
    for (const id of ['poached_by_bigco', 'pay_equity_question']) {
      const { s } = company();
      const who = addStaff(s, 'engineer', 'senior');
      closed(s, id, who.id, { type: 'fire', staffId: who.id });
      expect(s.bigAsked[id], id).toBe(300);
    }
  });

  it('closes when the company it offers has been bought another way', () => {
    const { s } = company();
    s.market.forSale = [listing('a', 'Acme Sync'), listing('b', 'Bettermint')];
    const { vars } = open(s, 'deals_open');
    const named = s.market.forSale.find((c) => c.name === vars.deal);
    expect(dispatch(s, { type: 'acquire', targetId: named.id }).ok).toBe(true);
    expect(s.pendingDecision).toBe(null);
    expect(s.market.forSale).toHaveLength(1);
  });

  it('offers only for the company it names, and says why that one is out of reach', () => {
    const offerFor = (dear) => {
      const { s } = company();
      s.market.forSale = [{ ...listing('a', 'Acme Sync'), price: 60000, arr: 200000, ...dear }, listing('b', 'Bettermint')];
      expect(open(s, 'deals_open').vars.deal).toBe('Acme Sync');
      expect(s.pendingDecision.choices[0]).toMatchObject({ available: true, reason: null });
      return s;
    };
    const poor = offerFor();
    const card = poor.pendingDecision;
    poor.cash = 55000;
    // The refusal holds even before the card has caught up with the cash.
    expectFail(expect, dispatch, poor, { type: 'resolveDecision', choice: 0 }, 'Not enough cash');
    checkOpenCard(poor);
    expect(poor.pendingDecision).not.toBe(card);
    expect(poor.pendingDecision.choices[0]).toMatchObject({ available: false, reason: 'Not enough cash' });
    expect(poor.pendingDecision.choices[1]).toEqual(card.choices[1]);
    expect(poor.market.forSale).toHaveLength(2);
    const same = poor.pendingDecision;
    checkOpenCard(poor);
    expect(poor.pendingDecision).toBe(same);
    poor.cash = 1e6;
    checkOpenCard(poor);
    expect(poor.pendingDecision.choices[0]).toMatchObject({ available: true, reason: null });

    const full = offerFor({ staff: 3 });
    full.office.placed = full.office.placed.filter((x) => x.itemId !== 'desk');
    addDesks(full, full.staff.length + 1);
    expectFail(expect, dispatch, full, { type: 'resolveDecision', choice: 0 }, 'No desks for their team');

    const bought = offerFor();
    // A better deal that comes up meanwhile is not what the card is about.
    bought.market.forSale.push({ ...listing('c', 'Cloudmint'), arr: 900000 });
    answer(bought, 0);
    expect(bought.market.forSale.map((c) => c.name)).toEqual(['Bettermint', 'Cloudmint']);  });

  it('stays when something else goes', () => {
    const { s, p } = company();
    const other = addProduct(s, { model: null, customers: 800, mrr: 40000 });
    const [who, leaves] = [addStaff(s, 'engineer', 'senior'), addStaff(s, 'engineer', 'senior')];
    open(s, 'big_customer_threat', p.id);
    expect(dispatch(s, { type: 'killProduct', productId: other.id }).ok).toBe(true);
    expect(dispatch(s, { type: 'fire', staffId: leaves.id }).ok).toBe(true);
    expect(s.pendingDecision?.eventId).toBe('big_customer_threat');
    s.pendingDecision = null;
    open(s, 'poached_by_bigco', who.id);
    expect(dispatch(s, { type: 'killProduct', productId: p.id }).ok).toBe(true);
    expect(s.pendingDecision?.eventId).toBe('poached_by_bigco');
  });

  it('stays as today with the switch off', () => {
    switches(false);
    const { s, p } = company();
    raiseDecision(makeCtx(s), 'big_customer_threat', p.id, { asked: true });
    expect(dispatch(s, { type: 'killProduct', productId: p.id }).ok).toBe(true);
    expect(s.pendingDecision?.eventId).toBe('big_customer_threat');
  });
});

describe('brand that does not fit', () => {
  const full = (brand) => { const { s, p } = company({ launchedWeek: 100 }); s.brand = brand; return { s, p, other: addProduct(s, { model: null, customers: 2000, mrr: 5, launchedWeek: 100 }) }; };

  it('becomes customers of every live product, half a percent for each point', () => {
    const { s, p, other } = full(97);
    applyEffects(makeCtx(s), { brand: 5 }, null, 'rebrand', { big: true });
    expect([s.brand, p.customers, other.customers]).toEqual([100, 1010, 2020]);
    applyEffects(makeCtx(s), { gamble: { p: 1, effects: { brand: 4 } } }, null, 'rebrand', { big: true });
    expect(p.customers).toBe(1030);
  });

  it('also when it lands later', () => {
    const { s, p } = full(100);
    applyEffects(makeCtx(s), { later: [{ inWeeks: 2, effects: { brand: 2 } }] }, null, 'rebrand', { big: true });
    s.week = 302;
    processScheduled(makeCtx(s));
    expect(p.customers).toBe(1010);
  });

  it('only from a big question', () => {
    const { s, p } = full(100);
    applyEffects(makeCtx(s), { brand: 5, later: [{ inWeeks: 1, effects: { brand: 5 } }] }, null, 'x', { priceScale: 1 });
    s.week = 301;
    processScheduled(makeCtx(s));
    expect(p.customers).toBe(1000);
  });

  it('shows on the card next to the brand', () => {
    const { s, p, other } = full(98);
    open(s, 'conference_expo');
    expect(parts(s, 2, 'brand')[0].amount).toBe(2);
    expect(parts(s, 2, 'customers')[0]).toMatchObject({ label: 'Customers', amount: 1.5, unit: 'pct', whoIds: [p.id, other.id] });
  });
});
