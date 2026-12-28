import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { makeCtx } from '../../src/sim/registry.js';
import { dispatch, tick } from '../../src/sim/index.js';
import { eventsSystem } from '../../src/sim/events.js';
import { incidentsSystem, landIncident, openCyberKinds } from '../../src/sim/incidents.js';
import { nocMisread } from '../../src/sim/noc.js';
import { botAsks } from '../../src/sim/bots.js';
import { EVENTS, INCIDENT_EVENT } from '../../src/data/events.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addDesks, addProduct, expectFail, withoutPace } from './helpers.js';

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
  withoutPace();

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

  const raised = (s) => s.asks.some((a) => a.ref?.eventId === '__test_drought') || s.pendingDecision?.eventId === '__test_drought';

  it('with a drought pending, the next week raises an event as a card without the weekly roll, and the flag clears', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    onlyEvent(s, '__test_drought');
    B.randomEventChance = 0;
    s.droughtPending = true;
    const ctx = makeCtx(s);
    eventsSystem(ctx);
    expect(ctx.events.some((e) => e.type === 'quietEvent')).toBe(false);
    expect(raised(s)).toBe(true);
    expect(s.droughtPending).toBe(false);
  });

  it('without a drought pending, the same week raises nothing, and a rolled event still plays out quietly', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    onlyEvent(s, '__test_drought');
    B.randomEventChance = 0;
    eventsSystem(makeCtx(s));
    expect(raised(s)).toBe(false);
    B.randomEventChance = 1;
    const ctx = makeCtx(s);
    eventsSystem(ctx);
    expect(ctx.events).toContainEqual(expect.objectContaining({ type: 'quietEvent', eventId: '__test_drought' }));
    expect(raised(s)).toBe(false);
  });

  it('with the rule off, a pending flag changes nothing', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    onlyEvent(s, '__test_drought');
    s.droughtPending = true;
    B.pacing.droughtRule = false;
    B.randomEventChance = 0;
    eventsSystem(makeCtx(s));
    expect(raised(s)).toBe(false);
    B.randomEventChance = 1;
    const ctx = makeCtx(s);
    eventsSystem(ctx);
    expect(ctx.events.some((e) => e.type === 'quietEvent')).toBe(true);
    expect(s.droughtPending).toBe(true);
  });

  it('an event with no choices, or a gag marked quiet, is never the drought card: the flag stays and nothing plays that week', () => {
    for (const over of [{ choices: undefined, auto: { brand: 1 } }, { quiet: true }]) {
      const s = company();
      EVENTS.__test_drought = TEST(over);
      onlyEvent(s, '__test_drought');
      s.droughtPending = true;
      for (let w = 0; w < 3; w++) {
        const ctx = makeCtx(s);
        eventsSystem(ctx);
        expect(ctx.events.some((e) => e.type === 'quietEvent')).toBe(false);
        s.week += 1;
      }
      expect(raised(s)).toBe(false);
      expect(s.droughtPending).toBe(true);
    }
  });

  it('the drought card picks only from events that ask something', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    EVENTS.__test_gag = TEST({ id: '__test_gag', quiet: true, weight: 1e6 });
    try {
      for (const k of Object.keys(EVENTS)) if (k !== '__test_drought' && k !== '__test_gag') s.flags[`cd_${k}`] = 1e9;
      s.droughtPending = true;
      eventsSystem(makeCtx(s));
      expect(raised(s)).toBe(true);
      expect(s.droughtPending).toBe(false);
    } finally { delete EVENTS.__test_gag; }
  });

  it('an open decision, a launch pause or the decision gap holds the drought card back, and it comes once they clear', () => {
    const holds = [
      (s) => { s.pendingDecision = { eventId: 'poached_by_bigco', subjectId: null }; },
      (s) => { s.flags.lastPauseWeek = s.week; },
      (s) => { s.flags.lastPauseWeek = s.week - 1; s.flags.lastDecisionWeek = s.week - 1; },
    ];
    for (const hold of holds) {
      const s = company();
      EVENTS.__test_drought = TEST();
      onlyEvent(s, '__test_drought');
      B.randomEventChance = 0;
      s.droughtPending = true;
      hold(s);
      eventsSystem(makeCtx(s));
      expect(raised(s)).toBe(false);
      expect(s.droughtPending).toBe(true);
      s.pendingDecision = null;
      s.week += B.decisionGapWeeks;
      eventsSystem(makeCtx(s));
      expect(raised(s)).toBe(true);
      expect(s.droughtPending).toBe(false);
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

  it('a drought flag pending in a bot game is spent on the next week\'s card, over real weeks', () => {
    const s = company();
    EVENTS.__test_drought = TEST();
    onlyEvent(s, '__test_drought');
    B.randomEventChance = 0;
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

  describe('the shared wait after an attack\'s card (#2201)', () => {
    const attack = (s, kind, severity, over = {}) => {
      const ctx = makeCtx(s);
      const asks = s.asks.length;
      const cash = s.cash;
      landIncident(ctx, { kind, severity, caught: false, model: null, ...over });
      return { severity: ctx.events.find((e) => e.type === 'incident').severity, card: s.asks.length > asks, cost: cash - s.cash };
    };

    it('after an attack raises a card, attacks of any kind land at severity 3 at most and raise none, for a year', () => {
      const s = company();
      s.cash = 1e6;
      expect(attack(s, 'data_exfiltration', 5)).toMatchObject({ severity: 5, card: true });
      s.week += B.cyberCalmWeeks - 1;
      const calm = attack(s, 'ransomware', 5);
      expect(calm).toMatchObject({ severity: B.cyberCalmSeverity, card: false });
      // It still costs money and can still take a product down.
      expect(calm.cost).toBeGreaterThan(0);
      expect(s.outage).toMatchObject({ kind: 'ransomware', severity: 3 });
      s.outage = null;
      s.week += 1;
      expect(attack(s, 'phishing', 4)).toMatchObject({ severity: 4, card: true });
    });

    it('starts only with a card: a mild or caught attack leaves the next one free to be a big one', () => {
      const s = company();
      expect(attack(s, 'phishing', 3).card).toBe(false);
      expect(attack(s, 'data_exfiltration', 5, { caught: true }).card).toBe(false);
      expect(attack(s, 'credential_stuffing', 5)).toMatchObject({ severity: 5, card: true });
    });

    it('holds after the NOC\'s agents misread an alert, and never touches the company\'s own agents', () => {
      const s = company();
      s.office.placed.push({ id: 'noc1', itemId: 'noc', level: 2, x: 0, y: 200, rot: 0 });
      s.ops.noc = 'agents';
      attack(s, 'data_exfiltration', 5);
      const chance = B.nocMisreadChance;
      B.nocMisreadChance = 1;
      try {
        expect(nocMisread(s)).toBe(true);
        expect(attack(s, 'supply_chain', 3)).toMatchObject({ severity: 3, card: false });
      } finally { B.nocMisreadChance = chance; }
      s.ops.noc = null;
      s.outage = null;
      expect(attack(s, 'db_wipe', 5, { model: 'grokk', fn: 'engineering' }).severity).toBe(5);
    });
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
