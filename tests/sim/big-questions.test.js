// The big questions always come to the player (#3459), all behind B.bigQuestions.enabled.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { attentionSizes, createGame, dispatch } from '../../src/sim/index.js';
import { getSystems, makeCtx } from '../../src/sim/registry.js';
import { bigOf, held, kindOf } from '../../src/sim/big-questions.js';
import { askRank, askTurn, headAsk, mustAsk, opensEarly } from '../../src/sim/asks.js';
import { botAsks } from '../../src/sim/bots.js';
import { cardChance, eventsSystem, fireEvent, money, raiseDecision } from '../../src/sim/events.js';
import { weeklyCosts } from '../../src/sim/economy.js';
import { moonshotEffect } from '../../src/sim/moonshot.js';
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

let askSeq = 0;
const ask = (eventId, week, over = {}) => ({ id: `ask${++askSeq}`, kind: 'decision', priority: 'normal', week, expiresWeek: null, defaultChoice: 0, ref: { eventId, subjectId: null }, attackId: null, rush: false, ...over });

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
    const push = (...args) => s.asks.push(ask(...args));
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

  it('askRank gives the page the same line, and nothing for an emergency or with the switch off', () => {
    const s = company();
    const must = Object.values(EVENTS).find((e) => e.noExpire && !e.big);
    const dated = Object.values(EVENTS).find((e) => e.dated && !e.big && !e.waits && !e.noExpire);
    const line = [must.id, 'deals_open', 'rebrand', dated.id, 'coffee_wanted'].map((id) => ask(id, 295, { expiresWeek: [dated.id, 'coffee_wanted'].includes(id) ? 400 : null }));
    line.push(ask('coffee_wanted', 295, { priority: 'low', expiresWeek: 400 }));
    const ranks = line.map((a) => askRank(s, a, false));
    expect(ranks.every(Number.isFinite)).toBe(true);
    expect(ranks).toEqual([...new Set(ranks)].sort((a, b) => a - b));
    expect(askRank(s, ask('ransomware', 200, { priority: 'emergency' }), false)).toBe(null);
    switches(false);
    expect(line.map((a) => askRank(s, a, false))).toEqual(line.map(() => null));
  });

  describe('a turn after 26 weeks', () => {
    const attack = (id = 'ransomware', over = {}) => ask(id, 299, { priority: 'emergency', ...over });
    // The bots' turn: a week goes by, and they open what is due.
    const shown = (s) => { s.pendingDecision = null; const had = s.asks; botAsks(s); s.pendingDecision = null; return had.filter((a) => !s.asks.includes(a)).map((a) => a.ref.eventId); };

    it('askTurn: only a question that needs an answer, once it has waited that long', () => {
      const s = company();
      const at = (id, waited, over) => askTurn(s, ask(id, 300 - waited, over));
      const must = Object.values(EVENTS).find((e) => e.noExpire && !e.big);
      expect(Q.turnAfter).toBe(26);
      expect([at('rebrand', 25), at('rebrand', 26), at('rebrand', 90)]).toEqual([false, true, true]);
      expect(at(must.id, 26)).toBe(true);
      expect(at('coffee_wanted', 90, { expiresWeek: 400 })).toBe(false);
      expect(at('ransomware', 90, { priority: 'emergency' })).toBe(false);
      switches(false);
      expect(at(must.id, 90)).toBe(false);
    });

    it('goes ahead of a waiting emergency when the gap is over, the oldest first, then the emergency', () => {
      const s = company();
      const product = s.products[0].id;
      s.flags.lastAskWeek = s.flags.lastCalmAskWeek = 300 - Q.attention.botGapWeeks + 1;
      s.asks = [attack(), attack('supply_chain'), ask('pivot_pitch', 272), ask('rebrand', 271), ask('enterprise_rfp', 290, { ref: { eventId: 'enterprise_rfp', subjectId: product } })];
      expect(headAsk(s).ref.eventId).toBe('ransomware');
      s.flags.lastCalmAskWeek -= 1;
      expect(headAsk(s).ref.eventId).toBe('rebrand');
      expect(shown(s)).toEqual(['rebrand']);
      expect(shown(s)).toEqual(['ransomware']);
      expect(shown(s)).toEqual(['supply_chain']);
      expect(shown(s)).toEqual([]);
      s.week += Q.attention.botGapWeeks;
      s.asks.push(attack());
      expect(shown(s)).toEqual(['pivot_pitch']);
    });

    it('still comes round for the test players while there is an emergency every week', () => {
      const s = company();
      s.asks = [ask('rebrand', 271), ask('pivot_pitch', 272)];
      const seen = [];
      for (let i = 0; i <= Q.attention.botGapWeeks; i++) { s.asks.push(attack()); seen.push(...shown(s)); s.week += 1; }
      expect(seen).toEqual(['rebrand', ...Array(Q.attention.botGapWeeks - 1).fill('ransomware'), 'pivot_pitch']);
    });

    it('never ahead of the same attack\'s next card, a rush question, or one a launch waits for', () => {
      const s = company();
      s.flags.lastAskWeek = 200;
      const old = ask('rebrand', 200);
      s.flags.lastAskAttackId = 'inc9';
      s.asks = [old, attack('ransomware', { attackId: 'inc9' })];
      expect(headAsk(s).ref.eventId).toBe('ransomware');
      s.asks = [old, ask('coffee_wanted', 299, { rush: true })];
      expect(headAsk(s).ref.eventId).toBe('coffee_wanted');
      const test = ask('first_user_test', 299);
      s.asks = [old, test];
      expect(headAsk(s)).toBe(old);
      s.projects = [{ id: 'j1', progress: 10, pointsNeeded: 10, userTest: { problem: 'signup', fixed: null } }];
      expect(headAsk(s)).toBe(test);
    });

    it('is not there with the switch off', () => {
      const s = company();
      s.flags.lastAskWeek = 200;
      s.asks = [ask('rebrand', 200), attack()];
      switches(false);
      expect(headAsk(s).ref.eventId).toBe('ransomware');
    });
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

describe('letters that are big questions', () => {
  // One turn of the inbox with this letter the only one there is to send.
  function letter(s, id) {
    s.flags.replyAllNext = 1e9;
    s.stats.launches = 1;
    for (const t of MAIL_TEMPLATES) if (t.id !== id) s.flags[`mcd_${t.id}`] = 1e9;
    const { letterChance, actionChance } = B.mail;
    Object.assign(B.mail, { letterChance: 1, actionChance: 1 });
    try { return run(s, 'mail'); } finally { Object.assign(B.mail, { letterChance, actionChance }); }
  }
  const CARD = 'mail:partnership_offer';

  it('a partnership offer waits as a question, and opens as a card with the letter\'s words and sender', () => {
    const s = company();
    letter(s, 'partnership_offer');
    expect(waiting(s)).toEqual([CARD]);
    expect(s.asks[0]).toMatchObject({ kind: 'decision', big: 'chance', expiresWeek: null });
    expect(s.flags.mcd_partnership_offer).toBe(s.week + B.mail.templateCooldown);
    present(s);
    const d = s.pendingDecision;
    const t = MAIL_TEMPLATES.find((x) => x.id === 'partnership_offer');
    expect(t.from).toContainEqual({ name: d.from.name, org: d.from.org });
    expect(d.from.staffId).toBe(null);
    expect(d).toMatchObject({ eventId: CARD, subjectId: s.products[0].id, big: 'chance' });
    expect(d.text).toContain(s.products[0].name);
    expect(`${d.title} ${d.text}`).not.toMatch(/[{}]/);
    expect(d.choices.map((c) => c.label)).toEqual(t.options.map((o) => o.label));
    expect(s.mail ?? []).toEqual([]);
  });

  it.each([0, 1])('answer %i of it works', (choice) => {
    const s = company();
    letter(s, 'partnership_offer');
    present(s);
    const { hype } = s.products[0];
    expect(dispatch(s, { type: 'resolveDecision', choice }).ok).toBe(true);
    expect(s.pendingDecision).toBe(null);
    expect(s.products[0].hype > hype).toBe(choice === 0);
    expect(s.modifiers.some((m) => m.source === CARD)).toBe(choice === 0);
  });

  it('its card closes when the product is retired', () => {
    const s = company();
    letter(s, 'partnership_offer');
    present(s);
    expect(dispatch(s, { type: 'killProduct', productId: s.products[0].id }).ok).toBe(true);
    expect(s.pendingDecision).toBe(null);
  });

  it('rests like any other, and a full line only puts it off', () => {
    const s = company();
    letter(s, 'partnership_offer');
    present(s);
    answer(s);
    delete s.flags.mcd_partnership_offer;
    s.week += Q.rests - 1;
    letter(s, 'partnership_offer');
    expect(waiting(s)).toEqual([]);
    expect(s.flags.mcd_partnership_offer).toBe(s.week + B.mail.templateCooldown);
    delete s.flags.mcd_partnership_offer;
    s.week++;
    raise(s, 'enterprise_rfp', s.products[0].id); raise(s, 'rebrand', s.staff[0].id); raise(s, 'alumni_referral');
    letter(s, 'partnership_offer');
    expect(waiting(s)).not.toContain(CARD);
    expect(s.flags.mcd_partnership_offer).toBe(undefined);
    s.asks.pop();
    letter(s, 'partnership_offer');
    expect(waiting(s)).toContain(CARD);
  });

  it('goes away when the product it is about has gone', () => {
    const s = company();
    letter(s, 'partnership_offer');
    s.products[0].killed = true;
    present(s);
    expect(s.pendingDecision).toBe(null);
    expect(s.asks).toEqual([]);
  });

  it('a recruiter\'s letter is the question about them, for somebody it can be asked about', () => {
    const s = company();
    s.staff = s.staff.filter((p) => p.founder);
    const who = addStaff(s, 'engineer', 'senior');
    letter(s, 'recruiter_poach');
    expect(s.asks.map((a) => a.ref)).toMatchObject([{ eventId: 'poached_by_bigco', subjectId: who.id }]);
    expect(s.mail ?? []).toEqual([]);
    // The same person is never asked about twice.
    Object.assign(s, { asks: [], week: s.week + 200 });
    delete s.flags.mcd_recruiter_poach;
    letter(s, 'recruiter_poach');
    expect(s.asks).toEqual([]);
    expect(s.flags.mcd_recruiter_poach).toBe(s.week + B.mail.templateCooldown);
  });

  it('and nothing at all for a mid-level person', () => {
    const s = company();
    s.staff = s.staff.filter((p) => p.founder);
    addStaff(s, 'engineer', 'mid');
    letter(s, 'recruiter_poach');
    expect(s.asks).toEqual([]);
    expect(s.mail ?? []).toEqual([]);
  });

  it('a card says who wrote it, and nobody when nobody did', () => {
    const s = company();
    s.flags.alumni = [{ name: 'Mira Okafor', week: 200 }];
    raise(s, 'alumni_referral');
    present(s);
    expect(s.pendingDecision.from).toEqual({ name: 'Mira', org: null, staffId: null });
    const c = company();
    raise(c, 'enterprise_rfp', c.products[0].id);
    present(c);
    expect(c.pendingDecision.from).toBe(null);
  });

  it('with the switch off both arrive as letters, and no card names a sender', () => {
    switches(false);
    for (const id of ['partnership_offer', 'recruiter_poach']) {
      const s = company();
      letter(s, id);
      expect(s.asks.map((a) => a.ref.template)).toEqual([id]);
      present(s);
      expect(s.mail.map((m) => m.kind)).toEqual([id]);
    }
    const s = company();
    raise(s, 'enterprise_rfp', s.products[0].id);
    present(s);
    expect('from' in s.pendingDecision).toBe(false);
  });
});

describe('the moonshot\'s check-ins', () => {
  const HALF = B.moonshotCheckinWeeks;
  function lab() {
    const s = company();
    s.cash = 5e6;
    moonshotEffect(makeCtx(s), 'start');
    return s;
  }
  const weeks = (s, n) => { for (let i = 0; i < n; i++) { run(s, 'moonshot'); s.week++; } };

  it('every one asks and waits, costs nothing meanwhile, and the lab still gets to its unveiling', () => {
    const s = lab();
    const { weekly } = s.flags.moonshot;
    for (let i = 1; i < B.moonshotCheckins; i++) {
      weeks(s, HALF + 1);
      expect(waiting(s)).toEqual(['moonshot_checkin']);
      expect(weeklyCosts(s).moonshot).toBe(0);
      const { spent } = s.flags.moonshot;
      expect(spent).toBe(weekly * HALF * i);
      weeks(s, 40);
      expect(waiting(s)).toEqual(['moonshot_checkin']);
      expect(s.flags.moonshot.spent).toBe(spent);
      present(s);
      dispatch(s, { type: 'resolveDecision', choice: 0 });
      expect(s.flags.moonshot).toMatchObject({ checkins: i, unveiling: false, nextWeek: s.week + HALF });
      expect(weeklyCosts(s).moonshot).toBe(weekly);
    }
    weeks(s, HALF + 1);
    expect(waiting(s)).toEqual(['moonshot_result']);
  });

  it('the card says what it has cost and what half a year more costs', () => {
    const s = lab();
    const { weekly } = s.flags.moonshot;
    weeks(s, HALF + 1);
    present(s);
    const d = s.pendingDecision;
    expect(d.text).toContain(`It has cost ${money(weekly * HALF)} so far.`);
    expect(d.text).toContain('The lab waits for your answer');
    expect(d.choices[0].hint).toContain(`${money(weekly * HALF)} in all`);
    expect('moonshot' in d).toBe(false);
  });

  it('stands still while three others wait, and asks when there is room', () => {
    const s = lab();
    raise(s, 'enterprise_rfp', s.products[0].id); raise(s, 'rebrand', s.staff[0].id); raise(s, 'alumni_referral');
    weeks(s, HALF + 5);
    expect(waiting(s)).not.toContain('moonshot_checkin');
    expect(weeklyCosts(s).moonshot).toBe(0);
    s.asks.pop();
    weeks(s, 1);
    expect(waiting(s)).toContain('moonshot_checkin');
  });

  it('with the switch off only the first asks', () => {
    switches(false);
    const s = lab();
    expect('spent' in s.flags.moonshot).toBe(false);
    weeks(s, HALF + 1);
    expect(s.flags.moonshot.unveiling).toBeFalsy();
    expect(weeklyCosts(s).moonshot).toBe(s.flags.moonshot.weekly);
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

describe('older saves', () => {
  // A company played with the switch off, saved, and loaded with it on.
  function older(before) {
    switches(false);
    const s = company();
    s.stats.launches = 1;
    before(s);
    switches(true);
    return reload(s);
  }

  it('a kind rests from when the player last saw it, where the save tells', () => {
    const s = older((o) => {
      o.asksSeen = ['enterprise_rfp', 'rebrand', 'pivot_pitch', 'mail:partnership_offer', 'mail:recruiter_poach', 'quiet_quitter'];
      const came = (id, week) => { o.flags[`cd_${id}`] = week + EVENTS[id].cooldownWeeks; };
      came('enterprise_rfp', 280);
      came('rebrand', 120);
      // Came up, and was never on screen.
      came('big_customer_threat', 290);
      // Seen once, and the last time the office settled it.
      came('pivot_pitch', 270);
      o.officeLog = [{ id: 'ol1', by: 'office', how: 'settled', week: 270, eventId: 'pivot_pitch', subjectId: null, title: '', choice: '', parts: [] }];
      // Seen once, and waiting again.
      came('quiet_quitter', 298);
      raise(o, 'quiet_quitter', o.staff[0].id);
      expect(waiting(o)).toEqual(['quiet_quitter']);
      o.flags.mcd_partnership_offer = 285 + B.mail.templateCooldown;
      o.flags.mcd_recruiter_poach = 260 + B.mail.templateCooldown;
    });
    expect(s.bigAsked).toEqual({ enterprise_rfp: 280, rebrand: 120, partnership_offer: 285, poached_by_bigco: 260 });
    expect(held(s, EVENTS.enterprise_rfp)).toBe('rests');
    expect(held(s, EVENTS.big_customer_threat)).toBe(null);
  });

  it('nothing rests in a save that does not tell, and loading again changes nothing', () => {
    const s = older((o) => { delete o.asksSeen; o.flags.cd_enterprise_rfp = 310; });
    expect(s.bigAsked).toEqual({});
    s.asksSeen = ['enterprise_rfp'];
    expect(reload(s).bigAsked).toEqual({});
  });

  it('a question that waits stays, stops running out, and gets its price as it opens', () => {
    const s = older((o) => {
      raise(o, 'big_customer_threat', o.products[0].id);
      raise(o, 'enterprise_rfp', o.products[0].id);
      o.asks[1].expiresWeek = 305;
    });
    expect(s.asks.map((a) => [a.ref.eventId, a.big, a.expiresWeek])).toEqual([['big_customer_threat', 'money', null], ['enterprise_rfp', 'chance', null]]);
    s.week += 60;
    s.products[0].mrr = 5e5;
    s.history = [];
    present(s, s.asks[1].id);
    expect(s.pendingDecision).toMatchObject({ eventId: 'enterprise_rfp', big: 'chance' });
    expect(s.pendingDecision.priceScale).toBeGreaterThan(1);
  });

  it('a card that is open keeps its answers and its price', () => {
    let labels;
    const s = older((o) => {
      o.products[0].mrr = 5e5;
      raise(o, 'big_customer_threat', o.products[0].id);
      present(o);
      labels = o.pendingDecision.choices.map((c) => [c.label, c.hint]);
    });
    const d = s.pendingDecision;
    expect(d).toMatchObject({ big: 'money', priceScale: 1, from: null });
    expect(d.choices.map((c) => [c.label, c.hint])).toEqual(labels);
    expect(d.choices.every((c) => 'cost' in c)).toBe(true);
    expect(s.bigAsked).toEqual({ big_customer_threat: 300 });
    expect(answer(s).ok).toBe(true);
    expect(reload(s).bigAsked).toEqual({ big_customer_threat: 300 });
  });

  it('a waiting letter becomes the question it stands for', () => {
    let who;
    const s = older((o) => {
      who = o.staff.find((p) => !p.founder && p.seniority === 'senior').id;
      o.flags.askSeq = 2;
      const letter = (id, template, mc) => ({ id, kind: 'letter', priority: 'low', week: 299, expiresWeek: 310, defaultChoice: null, ref: { template, mc }, attackId: null, rush: false });
      o.asks = [letter('ask1', 'partnership_offer', { productId: o.products[0].id, staffId: null, model: null }), letter('ask2', 'recruiter_poach', { productId: null, staffId: who, model: null })];
    });
    expect(s.asks).toMatchObject([
      { id: 'ask1', kind: 'decision', week: 299, expiresWeek: null, big: 'chance', ref: { eventId: 'mail:partnership_offer', subjectId: s.products[0].id } },
      { id: 'ask2', kind: 'decision', week: 299, expiresWeek: null, big: 'people', ref: { eventId: 'poached_by_bigco', subjectId: who } },
    ]);
    present(s, 'ask1');
    expect(s.pendingDecision.eventId).toBe('mail:partnership_offer');
    answer(s);
    present(s, 'ask2');
    expect(s.pendingDecision).toMatchObject({ eventId: 'poached_by_bigco', subjectId: who });
  });

  it('so does an event that waited as a letter', () => {
    const s = older((o) => {
      o.flags.alumni = [{ name: 'Mira Okafor', week: 200 }];
      o.asks = [{ id: 'ask1', kind: 'letter', priority: 'low', week: 299, expiresWeek: 310, defaultChoice: 0, ref: { eventId: 'alumni_referral', subjectId: null }, attackId: null, rush: false }];
      o.flags.askSeq = 1;
    });
    expect(s.asks).toMatchObject([{ kind: 'decision', expiresWeek: null, big: 'people' }]);
    present(s);
    expect(s.pendingDecision.eventId).toBe('alumni_referral');
  });

  it('a letter that is open ends as it does with the switch off', () => {
    const s = older((o) => {
      o.products[0].mrr = 5e5;
      o.asks = [{ id: 'ask1', kind: 'letter', priority: 'low', week: 299, expiresWeek: 310, defaultChoice: null, ref: { template: 'partnership_offer', mc: { productId: o.products[0].id, staffId: null, model: null } }, attackId: null, rush: false }];
      present(o);
    });
    expect(s.mail[0]).toMatchObject({ kind: 'partnership_offer', resolved: null });
    const { hype } = s.products[0];
    expect(dispatch(s, { type: 'answerMail', mailId: s.mail[0].id, choice: 0 }).ok).toBe(true);
    expect(s.products[0].hype).toBeGreaterThan(hype);
  });

  it('the four notices stay in the line, and so does the NOC\'s choice', () => {
    const s = company();
    for (const id of ['agent_invoice', 'floor_next_door', 'noc_bet']) raise(s, id);
    s.flags.nocBetAsked = s.week;
    const r = reload(s);
    expect(waiting(r)).toEqual(['agent_invoice', 'floor_next_door', 'noc_bet']);
    expect(r.scheduled).toEqual([]);
    expect(r.ops.noc).toBe(null);
  });

  it('a lab that was funded before asks at its next check-in', () => {
    const s = older((o) => { o.cash = 5e6; moonshotEffect(makeCtx(o), 'start'); });
    const { weekly } = s.flags.moonshot;
    for (let i = 0; i <= B.moonshotCheckinWeeks; i++) { run(s, 'moonshot'); s.week++; }
    expect(waiting(s)).toEqual(['moonshot_checkin']);
    expect(s.flags.moonshot.spent).toBe(weekly * B.moonshotCheckinWeeks);
  });

  it('with the switch off none of this happens', () => {
    switches(false);
    const s = company();
    s.asksSeen = ['enterprise_rfp'];
    s.flags.cd_enterprise_rfp = 310;
    raise(s, 'big_customer_threat', s.products[0].id);
    const before = structuredClone(s.asks);
    const r = reload(s);
    expect(r.asks).toEqual(before);
    expect('bigAsked' in r).toBe(false);
  });
});
