import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { makeCtx } from '../../src/sim/registry.js';
import { dispatch, tick } from '../../src/sim/index.js';
import { eventsSystem } from '../../src/sim/events.js';
import { incidentsSystem, openCyberKinds } from '../../src/sim/incidents.js';
import { botAsks } from '../../src/sim/bots.js';
import { EVENTS, INCIDENT_EVENT } from '../../src/data/events.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addDesks, addProduct, expectFail } from './helpers.js';

const CYBER = ['credential_stuffing', 'ransomware', 'supply_chain', 'data_exfiltration', 'phishing'];

function company(seed = 1) {
  const s = game(seed);
  s.week = 60;
  addDesks(s, 8);
  for (let i = 0; i < 6; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  for (const p of s.staff) { p.mood = 'ok'; p.strain = 0; p.meaning = 60; }
  addProduct(s, { name: 'Ledgerly', customers: 300, mrr: 6000, launchedWeek: 0 });
  return s;
}

// Only `id` can roll: every other event is cooling down.
function onlyEvent(s, id) {
  for (const k of Object.keys(EVENTS)) if (k !== id) s.flags[`cd_${k}`] = 1e9;
}

const TEST = (over = {}) => ({
  id: '__test_drought', kind: 'staff', title: 'Coffee machine vote', text: 'The team wants a vote.', random: true, weight: 1,
  cooldownWeeks: 0, subject: null, when: () => true, defaultChoice: 1,
  choices: [{ label: 'Hold the vote', hint: 'Brand up', effects: { brand: 1 } }, { label: 'Ignore it', hint: 'Nothing', effects: {} }], ...over,
});

let keep;
beforeEach(() => {
  keep = { pacing: { ...B.pacing }, rates: { ...B.askRates }, chance: B.randomEventChance, cyberBase: B.cyberBase, cyberMax: B.cyberMax };
  B.askRates.cardChance = 0;
  B.askRates.stakesCardMult = 1;
  B.randomEventChance = 1;
});
afterEach(() => {
  Object.assign(B.pacing, keep.pacing);
  Object.assign(B.askRates, keep.rates);
  Object.assign(B, { randomEventChance: keep.chance, cyberBase: keep.cyberBase, cyberMax: keep.cyberMax });
  delete EVENTS.__test_drought;
});

describe('issue #2035: drought rule', () => {
  it('the tunables live in balance.js', () => {
    expect(B.pacing.droughtRule).toBe(true);
    expect(B.attention).toMatchObject({ drought: 240, botDroughtWeeks: 30, emergencyGapShare: 0.5 });
    expect(B.cyberCooldownWeeks).toBe(104);
  });

  it('a new game has no drought pending, and a save without the field loads false', () => {
    const s = company();
    expect(s.droughtPending).toBe(false);
    const m = new Map();
    const store = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
    delete s.droughtPending;
    saveGame(s, store);
    const res = loadGame(store);
    expect(res.ok).toBe(true);
    expect(res.state.droughtPending).toBe(false);
  });

  it('the drought action sets the flag, even with a decision open, and refuses a second one or when the rule is off', () => {
    const s = company();
    s.pendingDecision = { eventId: 'poached_by_bigco', subjectId: null };
    expect(dispatch(s, { type: 'drought' }).ok).toBe(true);
    expect(s.droughtPending).toBe(true);
    expectFail(expect, dispatch, s, { type: 'drought' }, 'Already pending');
    s.droughtPending = false;
    B.pacing.droughtRule = false;
    expectFail(expect, dispatch, s, { type: 'drought' }, 'Drought rule is off');
    expect(s.droughtPending).toBe(false);
  });

  it('with a drought pending, a rolled event that would play out quietly becomes an ask, and the flag clears', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    onlyEvent(s, '__test_drought');
    s.droughtPending = true;
    const ctx = makeCtx(s);
    eventsSystem(ctx);
    expect(ctx.events.some((e) => e.type === 'quietEvent')).toBe(false);
    expect(s.asks.some((a) => a.ref?.eventId === '__test_drought') || s.pendingDecision?.eventId === '__test_drought').toBe(true);
    expect(s.droughtPending).toBe(false);
  });

  it('without a drought pending, the same event plays out quietly', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    onlyEvent(s, '__test_drought');
    const ctx = makeCtx(s);
    eventsSystem(ctx);
    expect(ctx.events).toContainEqual(expect.objectContaining({ type: 'quietEvent', eventId: '__test_drought' }));
    expect(s.asks.some((a) => a.ref?.eventId === '__test_drought')).toBe(false);
  });

  it('with the rule off, a pending flag changes nothing', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    onlyEvent(s, '__test_drought');
    s.droughtPending = true;
    B.pacing.droughtRule = false;
    const ctx = makeCtx(s);
    eventsSystem(ctx);
    expect(ctx.events.some((e) => e.type === 'quietEvent')).toBe(true);
    expect(s.droughtPending).toBe(true);
  });

  it('an event with no choices, or a gag marked quiet, still plays out quietly and leaves the flag for the next one', () => {
    for (const over of [{ choices: undefined, auto: { brand: 1 } }, { quiet: true }]) {
      const s = company();
      EVENTS.__test_drought = TEST(over);
      onlyEvent(s, '__test_drought');
      s.droughtPending = true;
      const ctx = makeCtx(s);
      eventsSystem(ctx);
      expect(s.asks.some((a) => a.ref?.eventId === '__test_drought')).toBe(false);
      expect(s.pendingDecision).toBeNull();
      expect(s.droughtPending).toBe(true);
    }
  });

  it('bots stand in for the clock: botDroughtWeeks with no ask presented sets the flag', () => {
    const s = company();
    s.asks = [];
    s.flags.lastAskWeek = s.week - B.attention.botDroughtWeeks + 1;
    botAsks(s);
    expect(s.droughtPending).toBe(false);
    s.flags.lastAskWeek = s.week - B.attention.botDroughtWeeks;
    botAsks(s);
    expect(s.droughtPending).toBe(true);
    s.droughtPending = false;
    B.pacing.droughtRule = false;
    botAsks(s);
    expect(s.droughtPending).toBe(false);
  });

  it('a company that has never been asked anything counts from week 0', () => {
    const s = company();
    s.asks = [];
    delete s.flags.lastAskWeek;
    s.week = B.attention.botDroughtWeeks - 1;
    botAsks(s);
    expect(s.droughtPending).toBe(false);
    s.week = B.attention.botDroughtWeeks;
    botAsks(s);
    expect(s.droughtPending).toBe(true);
  });

  it('a drought flag pending in a bot game is spent by the next quiet event, over real weeks', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    onlyEvent(s, '__test_drought');
    s.droughtPending = true;
    tick(s);
    expect(s.droughtPending).toBe(false);
  });

  it('any ask presented ends the drought, including one that was a card on its own', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    onlyEvent(s, '__test_drought');
    B.askRates.cardChance = 1;
    const ctx = makeCtx(s);
    eventsSystem(ctx);
    const ask = s.asks.find((a) => a.ref?.eventId === '__test_drought');
    expect(ask).toBeTruthy();
    s.droughtPending = true;
    const res = dispatch(s, { type: 'presentAsk', askId: ask.id });
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'askPresented', askId: ask.id }));
    expect(s.droughtPending).toBe(false);
  });
});

describe('issue #2035: cyber cooldown', () => {
  it('every cyber attack event cools down for B.cyberCooldownWeeks', () => {
    for (const kind of CYBER) expect(EVENTS[INCIDENT_EVENT[kind]].cooldownWeeks, kind).toBe(B.cyberCooldownWeeks);
  });

  it('the attack roll picks only kinds whose event is not cooling down', () => {
    const s = company();
    expect(openCyberKinds(s)).toEqual(CYBER);
    s.flags.cd_ransomware = s.week + 1;
    s.flags.cd_phishing_ceo = s.week;
    expect(openCyberKinds(s)).toEqual(['credential_stuffing', 'supply_chain', 'data_exfiltration', 'phishing']);
  });

  it('with every kind cooling down, the roll takes the one whose cooldown ends soonest, never a quiet week', () => {
    const s = company();
    CYBER.forEach((k, i) => { s.flags[`cd_${INCIDENT_EVENT[k]}`] = s.week + 50 - i; });
    expect(openCyberKinds(s)).toEqual(['phishing']);
  });

  it('a breach starts its kind\'s cooldown, so the same attack lands again only after all five have', () => {
    const s = company();
    B.cyberBase = 1;
    B.cyberMax = 1;
    // Nobody on security and deep tech debt: no posture, so every attack lands.
    s.comprehensionDebt = 100;
    const landed = [];
    let rolls = 0;
    for (; rolls < 300 && landed.length < 6; rolls++) {
      const ctx = makeCtx(s);
      incidentsSystem(ctx);
      for (const e of ctx.events) if (e.type === 'incident' && CYBER.includes(e.kind)) landed.push(e.kind);
      s.outage = null;
    }
    expect(landed.length).toBe(6);
    expect(new Set(landed.slice(0, 5)).size).toBe(5);
    for (const kind of landed) expect(s.flags[`cd_${INCIDENT_EVENT[kind]}`]).toBe(s.week + B.cyberCooldownWeeks);
  });

  it('a blocked attempt starts no cooldown', () => {
    const s = company();
    B.cyberBase = 1;
    B.cyberMax = 1;
    s.comprehensionDebt = 0;
    s.security.auditBoost = 1000;
    for (let i = 0; i < 50; i++) incidentsSystem(makeCtx(s));
    for (const kind of CYBER) expect(s.flags[`cd_${INCIDENT_EVENT[kind]}`]).toBeUndefined();
  });
});
