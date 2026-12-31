// The big questions always come to the player (#3459), all behind B.bigQuestions.enabled.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { attentionSizes, createGame, dispatch } from '../../src/sim/index.js';
import { getSystems, makeCtx } from '../../src/sim/registry.js';
import { bigOf, held, kindOf } from '../../src/sim/big-questions.js';
import { headAsk, mustAsk, opensEarly } from '../../src/sim/asks.js';
import { cardChance, eventsSystem, fireEvent, raiseDecision } from '../../src/sim/events.js';
import { processScheduled } from '../../src/sim/effects.js';
import { EVENTS } from '../../src/data/events.js';
import { MAIL_TEMPLATES } from '../../src/data/mail.js';
import { B } from '../../src/sim/balance.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addProduct, addDesks, expectFail, pinPacing } from './helpers.js';

const Q = B.bigQuestions;
let keep;
const switches = (on) => { for (const k of ['bigQuestions', 'falling', 'squadLeads']) B[k].enabled = on; };
beforeEach(() => { keep = structuredClone({ bigQuestions: Q, falling: B.falling, squadLeads: B.squadLeads }); switches(true); });
afterEach(() => { for (const [k, v] of Object.entries(keep)) Object.assign(B[k], v); });
pinPacing({ askQueue: true, askExpiry: true, askRates: true, quietEvents: true, smallDecisions: true });

const run = (s, name) => { const ctx = makeCtx(s); getSystems().find((x) => x.name === name).fn(ctx); return ctx.events; };
const waiting = (s) => s.asks.map((a) => a.ref.eventId);
const raise = (s, id, subjectId = null) => raiseDecision(makeCtx(s), id, subjectId);
const present = (s, askId) => dispatch(s, { type: 'presentAsk', ...(askId ? { askId } : {}) });
const answer = (s) => dispatch(s, { type: 'resolveDecision', choice: s.pendingDecision.choices.findIndex((c) => c.available) });

function reload(s) {
  const kept = {};
  const store = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { delete kept[k]; } };
  saveGame(s, store);
  return loadGame(store).state;
}

// A company at week 300 with a floor, four people, one product, and nothing waiting.
function company() {
  const s = game(1);
  Object.assign(s, { week: 300, candidatesWeek: 300, cash: 1e6, rival: null, officeStage: 1, asks: [], scheduled: [], pendingDecision: null });
  addDesks(s, 4);
  addStaff(s, 'engineer', 'senior');
  addStaff(s, 'designer', 'senior');
  addProduct(s, { mrr: 40000, customers: 400 });
  return s;
}

// One turn of the weekly draw, with this event the only one there is to pick.
function draw(s, id) {
  const others = Object.values(EVENTS).filter((e) => e.random && e.id !== id);
  const ev = EVENTS[id];
  const { when } = ev;
  const chanceBefore = B.randomEventChance;
  for (const e of others) e.random = false;
  ev.when = () => true;
  B.randomEventChance = 1;
  try { eventsSystem(makeCtx(s)); } finally {
    for (const e of others) e.random = true;
    ev.when = when;
    B.randomEventChance = chanceBefore;
  }
}

describe('which questions are big', () => {
  it('reads it from the data, and only with all three switches on', () => {
    expect(bigOf(EVENTS.enterprise_rfp)).toBe('chance');
    expect(bigOf(EVENTS.poached_by_bigco)).toBe('people');
    expect(bigOf(EVENTS.big_customer_threat)).toBe('money');
    expect(bigOf(EVENTS.coffee_wanted)).toBe(null);
    for (const k of ['bigQuestions', 'falling', 'squadLeads']) {
      B[k].enabled = false;
      expect(bigOf(EVENTS.enterprise_rfp)).toBe(null);
      B[k].enabled = true;
    }
  });

  it('counts the ones that share a kind as one', () => {
    expect(kindOf(EVENTS.pre_trade_show)).toBe(kindOf(EVENTS.conference_expo));
    expect(kindOf(EVENTS.ai_summit_panel)).toBe(kindOf(EVENTS.ai_summit));
    expect(kindOf(MAIL_TEMPLATES.find((t) => t.id === 'recruiter_poach'))).toBe('poached_by_bigco');
    expect(kindOf(EVENTS.rebrand)).toBe('rebrand');
  });

  it('every big question has a choice to make and is about money, people or a chance', () => {
    const big = Object.values(EVENTS).filter((e) => e.big);
    expect(big.length).toBeGreaterThan(30);
    for (const e of big) {
      expect(['money', 'people', 'chance'], e.id).toContain(e.big);
      expect(e.choices?.length, e.id).toBeGreaterThan(1);
    }
  });
});

describe('it always reaches the player', () => {
  it('becomes a card for certain, and leaves small ones as they were', () => {
    const s = company();
    s.firstAsksSeen = Object.keys(EVENTS);
    expect(cardChance(s, EVENTS.enterprise_rfp)).toBe(1);
    expect(mustAsk(EVENTS.enterprise_rfp)).toBe(true);
    switches(false);
    expect(cardChance(s, EVENTS.enterprise_rfp)).toBeLessThan(1);
    expect(mustAsk(EVENTS.enterprise_rfp)).toBe(false);
  });

  it.each(['conference_expo', 'pre_trade_show', 'floor_next_door', 'agent_invoice', 'noc_bet', 'deals_open'])('%s waits for an answer where the office settled it', (id) => {
    const s = company();
    s.firstAsksSeen = Object.keys(EVENTS);
    const { eras } = EVENTS[id];
    if (eras) s.era = { ...s.era, id: eras[0] };
    const ctx = makeCtx(s);
    raiseDecision(ctx, id, null, { quiet: true });
    expect(ctx.events.filter((e) => e.type === 'quietEvent')).toEqual([]);
    expect(waiting(s)).toEqual([id]);
    expect(s.asks[0]).toMatchObject({ kind: 'decision', expiresWeek: null });
    expect(s.asks[0].big).toBe(EVENTS[id].big);
  });

  it('opens as a card, never as a Yak prompt', () => {
    const s = company();
    const subject = s.staff.find((p) => !p.founder);
    raise(s, 'quiet_quitter', subject.id);
    expect(present(s).opened).toBe(true);
    expect(s.pendingDecision).toMatchObject({ eventId: 'quiet_quitter', big: 'people' });
    expect(s.chatPrompts.filter((p) => !p.resolved)).toEqual([]);
  });

  it('says nothing about size on a small card', () => {
    const s = company();
    raiseDecision(makeCtx(s), 'coffee_wanted', null, { asked: true });
    expect(s.pendingDecision.big).toBe(null);
  });
});

describe('a kind rests after it was seen', () => {
  it('from the week the card opens, not the week it came up', () => {
    const s = company();
    raise(s, 'rebrand', s.staff[0].id);
    raise(s, 'enterprise_rfp', s.products[0].id);
    expect(s.bigAsked).toEqual({});
    s.week += 9;
    present(s, s.asks.find((a) => a.ref.eventId === 'enterprise_rfp').id);
    expect(s.bigAsked).toEqual({ enterprise_rfp: 309 });
  });

  it('SaaSCon and the Summit rest from the week they came up, so next year is never missed', () => {
    const s = company();
    raise(s, 'conference_expo');
    s.week += 20;
    present(s);
    expect(s.bigAsked).toEqual({ saascon: 300 });
    s.pendingDecision = null;
    s.week = 352;
    expect(held(s, EVENTS.conference_expo)).toBe(null);
  });

  it('is not drawn while it rests, and nothing takes its place', () => {
    const s = company();
    s.bigAsked = { enterprise_rfp: 250 };
    draw(s, 'enterprise_rfp');
    expect(s.asks).toEqual([]);
    expect(s.flags.cd_enterprise_rfp).toBe(300 + EVENTS.enterprise_rfp.cooldownWeeks);
    s.week = 250 + Q.rests;
    draw(s, 'enterprise_rfp');
    expect(waiting(s)).toEqual(['enterprise_rfp']);
  });

  it('is not drawn while one of its kind waits, is open or is on its way', () => {
    const s = company();
    raise(s, 'ai_summit');
    expect(held(s, EVENTS.ai_summit_panel)).toBe('waits');
    s.asks = [];
    expect(held(s, EVENTS.ai_summit_panel)).toBe(null);
    s.pendingDecision = { eventId: 'ai_summit' };
    expect(held(s, EVENTS.ai_summit_panel)).toBe('waits');
    s.pendingDecision = null;
    s.scheduled = [{ id: 'x', week: 310, kind: 'event', payload: { eventId: 'ai_summit', subjectId: null } }];
    expect(held(s, EVENTS.ai_summit_panel)).toBe('waits');
  });

  it('does not hold back a small question', () => {
    const s = company();
    s.bigAsked = { coffee_wanted: 299 };
    expect(held(s, EVENTS.coffee_wanted)).toBe(null);
  });

  it('SaaSCon and the Summit pass while their kind rests, and the Summit keeps its turn', () => {
    const s = company();
    s.era = { ...s.era, id: 'chatgbt' };
    s.stats.launches = 1;
    const at = (week) => { while (s.week % 52 !== (week - 1) % 52) s.week += 1; };
    at(40);
    s.bigAsked = { saascon: s.week - 5 };
    run(s, 'annual');
    expect(waiting(s)).toEqual([]);
    s.bigAsked = {};
    run(s, 'annual');
    expect(waiting(s)).toEqual(['conference_expo']);
  });
});

describe('no more than three wait at a time', () => {
  const three = (s) => { raise(s, 'enterprise_rfp', s.products[0].id); raise(s, 'rebrand', s.staff[0].id); raise(s, 'alumni_referral'); };

  it('a fourth is not drawn, and may come the very next week', () => {
    const s = company();
    three(s);
    draw(s, 'pay_equity_question');
    expect(s.asks).toHaveLength(Q.waiting);
    expect(s.flags.cd_pay_equity_question).toBe(undefined);
    s.asks.pop();
    draw(s, 'pay_equity_question');
    expect(waiting(s)).toContain('pay_equity_question');
  });

  it('one that comes once a game neither counts nor is held back', () => {
    const s = company();
    raise(s, 'agent_bill');
    raise(s, 'rival_megaround');
    raise(s, 'enterprise_rfp', s.products[0].id);
    expect(held(s, EVENTS.rebrand)).toBe(null);
    three(s);
    expect(held(s, EVENTS.rebrand)).not.toBe(null);
    expect(held(s, EVENTS.four_day_week)).toBe(null);
  });

  it('small ones waiting do not count', () => {
    const s = company();
    for (let i = 0; i < 3; i++) raise(s, 'coffee_wanted');
    expect(held(s, EVENTS.rebrand)).toBe(null);
  });
});

describe('while it waits', () => {
  it('never runs out, is never pushed out, and waits for the normal gap', () => {
    const s = company();
    raise(s, 'enterprise_rfp', s.products[0].id);
    const [ask] = s.asks;
    expectFail(expect, dispatch, s, { type: 'expireAsk', askId: ask.id }, 'This one needs an answer');
    expect(opensEarly(ask)).toBe(false);
    s.week += 400;
    run(s, 'asks');
    expect(waiting(s)).toEqual(['enterprise_rfp']);
    for (let i = 0; i < B.attention.queueCap + 3; i++) fireEvent(makeCtx(s), EVENTS.coffee_wanted, null);
    expect(waiting(s)).toContain('enterprise_rfp');
  });

  it('the line: what must be answered, then sales, SaaSCon and the Summit, then the other big ones, then the rest', () => {
    const s = company();
    const push = (eventId, week, over = {}) => s.asks.push({ id: `ask${s.asks.length + 1}`, kind: 'decision', priority: 'normal', week, expiresWeek: null, defaultChoice: 0, ref: { eventId, subjectId: null }, attackId: null, rush: false, ...over });
    push('coffee_wanted', 280, { expiresWeek: 400 });
    push('rebrand', 281);
    push('enterprise_rfp', 282);
    push('conference_expo', 290);
    push('deals_open', 291);
    const must = Object.values(EVENTS).find((e) => e.noExpire && !e.big);
    push(must.id, 299);
    push('ransomware', 299, { priority: 'emergency' });
    const order = [];
    while (s.asks.length) { const a = headAsk(s); order.push(a.ref.eventId); s.asks = s.asks.filter((x) => x !== a); }
    expect(order).toEqual(['ransomware', must.id, 'conference_expo', 'deals_open', 'rebrand', 'enterprise_rfp', 'coffee_wanted']);
  });

  it('goes away unseen when the person has left, and starts no rest', () => {
    const s = company();
    const who = s.staff.find((p) => !p.founder);
    raise(s, 'poached_by_bigco', who.id);
    s.staff = s.staff.filter((p) => p !== who);
    const r = present(s);
    expect(r.opened).toBe(false);
    expect(r.events?.some((e) => e.type === 'askExpired') ?? false).toBe(false);
    expect(s.pendingDecision).toBe(null);
    expect(s.bigAsked).toEqual({});
  });

  it('a follow-up is never held back', () => {
    const s = company();
    s.flags.moonshot = { name: 'Project Teapot', weekly: 1000 };
    s.bigAsked = { moonshot_checkin: 299 };
    s.scheduled = [{ id: 'x', week: 300, kind: 'event', payload: { eventId: 'moonshot_checkin', subjectId: null } }];
    processScheduled(makeCtx(s));
    expect(waiting(s)).toEqual(['moonshot_checkin']);
  });
});

describe('companies for sale', () => {
  const listing = () => ({ id: 'fs1', name: 'Tidybox', categoryId: 'crm', arr: 120000, price: 50000, staff: 0, expiresWeek: 340 });
  function market() {
    const s = company();
    s.era = { ...s.era, id: 'consolidation' };
    s.eraSchedule = { ...s.eraSchedule, agents: 0, consolidation: 0 };
    s.flags.beats = { agent_bill: 0, rival_megaround: 0, floor_next_door: 0, deals_open: 0, moonshot_pitch: 0, last_bet: 0 };
    s.market.forSale = [listing()];
    return s;
  }

  it('comes again after its rest while there is one to buy', () => {
    const s = market();
    s.bigAsked = { deals_open: 299 };
    run(s, 'beats');
    expect(waiting(s)).toEqual([]);
    s.bigAsked = { deals_open: 300 - Q.rests };
    run(s, 'beats');
    expect(waiting(s)).toEqual(['deals_open']);
  });

  it('does not come when the company can buy none of them', () => {
    const s = market();
    s.cash = 100;
    run(s, 'beats');
    expect(waiting(s)).toEqual([]);
  });

  it('goes away when none is left as the card is due to open', () => {
    const s = market();
    run(s, 'beats');
    s.market.forSale = [];
    expect(present(s).opened).toBe(false);
    expect(s.bigAsked).toEqual({});
  });
});

describe('the attention clock', () => {
  it('gets this feature\'s values, and the emergency gap only with it on', () => {
    expect(attentionSizes()).toEqual({ ...B.attention, ...Q.attention });
    expect(attentionSizes().emergencyGap).toBe(B.attention.gapFast);
    switches(false);
    expect(attentionSizes()).toEqual(B.attention);
  });
});

describe('the state', () => {
  it('starts empty, and is saved', () => {
    const s = createGame({ seed: 3 });
    expect(s.bigAsked).toEqual({});
    s.bigAsked.rebrand = 12;
    expect(reload(s).bigAsked).toEqual({ rebrand: 12 });
  });

  it('has none of the fields with the switch off', () => {
    switches(false);
    const s = createGame({ seed: 3 });
    expect('bigAsked' in s).toBe(false);
    expect('bigAsked' in reload(s)).toBe(false);
    const c = company();
    raise(c, 'enterprise_rfp', c.products[0].id);
    expect('big' in c.asks[0]).toBe(false);
    present(c);
    expect('big' in c.pendingDecision).toBe(false);
    answer(c);
  });
});
