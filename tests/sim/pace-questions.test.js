import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { cardChance, eligibleEvents, hasStakes, raiseDecision } from '../../src/sim/events.js';
import { askKey, askRank, dropStale, expirable, headAsk, queueDecision, queueStaffPrompt, unseen } from '../../src/sim/asks.js';
import { sensibleValue } from '../../src/sim/value.js';
import { botAsks } from '../../src/sim/bots.js';
import { attentionSizes, dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { game } from './helpers.js';

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

// A company that opened a new everyday question this week.
const state = (week = 60) => { const s = game(1); s.week = s.flags.lastDrawWeek = week; s.cash = 5e6; return s; };
const ask = (...effects) => ({ id: 'x', kind: 'misc', choices: effects.map((e) => ({ label: 'x', effects: e })) });
// Brand worth `n` to a careful player.
const worth = (s, n) => ({ brand: n / sensibleValue(s, { brand: 1 }) });

describe('issue #3192: which questions reach the player', () => {
  it('every question whose answers are worth clearly different amounts, and none where they are not', () => {
    const s = state();
    const { stakes } = B.pace;
    expect(cardChance(s, ask(worth(s, stakes + 0.1), {}))).toBe(1);
    expect(cardChance(s, ask(worth(s, stakes - 0.1), {}))).toBe(0);
    // Two answers that are both good, and about equally so, are not a choice worth stopping for.
    const alike = ask(worth(s, 8), worth(s, 7));
    expect(hasStakes(s, alike)).toBe(true);
    expect(cardChance(s, alike)).toBe(0);
  });

  it('a decision only the founder should make, whatever it is worth', () => {
    const s = state();
    expect(cardChance(s, ask({ cash: -s.cash / 2 }, { cash: -s.cash / 2 }))).toBe(1);
  });

  it('leaves the chances alone with the switch off', () => {
    B.pace.enabled = false;
    const s = state();
    expect(cardChance(s, ask(worth(s, 8), {}))).toBeCloseTo(B.askRates.cardChance * B.askRates.stakesCardMult);
    expect(cardChance(s, ask({}, {}))).toBeCloseTo(B.askRates.cardChance);
  });
});

describe('issue #3192: the time between two questions', () => {
  it('is longer with the switch on, and nothing else about the clock changes', () => {
    const { gap, botGapWeeks, smallTurn, botSmallTurnWeeks } = B.pace.attention;
    expect(gap).toBeGreaterThan(B.attention.gap);
    expect(attentionSizes()).toEqual({ ...B.attention, gap, botGapWeeks, smallTurn, botSmallTurnWeeks });
    B.pace.enabled = false;
    expect(attentionSizes()).toEqual(B.attention);
  });

  it('is what the bots wait too', () => {
    const waits = (since) => {
      const s = state();
      s.flags.lastAskWeek = s.week - since;
      s.asks = [{ id: 'ask1', kind: 'decision', priority: 'normal', week: s.week, expiresWeek: s.week + 50, defaultChoice: 0, ref: { eventId: 'team_offsite', subjectId: null }, attackId: null, rush: false }];
      botAsks(s);
      return s.asks.length === 1;
    };
    const { botGapWeeks } = B.pace.attention;
    expect([waits(botGapWeeks - 1), waits(botGapWeeks)]).toEqual([true, false]);
    B.pace.enabled = false;
    expect([waits(B.attention.botGapWeeks - 1), waits(B.attention.botGapWeeks)]).toEqual([true, false]);
  });
});

let seq = 0;
const SMALL = { kind: 'prompt', priority: 'low' };
// A question waiting in the queue. The later it is made, the younger it is.
const queued = (s, ref, extra = {}) => {
  const a = { id: `ask${++seq}`, kind: 'decision', priority: 'normal', week: s.week, expiresWeek: s.week + B.attention.staleWeeks, defaultChoice: null,
    ref: { subjectId: null, ...(typeof ref === 'string' ? { eventId: ref } : ref) }, attackId: null, rush: false, ...extra };
  s.asks.push(a);
  return a;
};
const SMALL_ONES = [{ eventId: 'pet_request' }, { promptTemplate: 'strain_vent' }, { template: 'conference_invite' }];
const YIELDING = ['hackathon', 'team_offsite', 'hackathon_week', 'alumni_reunion'];

describe('issue #3192: what the player has seen', () => {
  it('is every question that opened, by kind: an event, a letter or a staff chat', () => {
    const s = state();
    s.asks = [];
    for (const ref of ['remote_debate', { promptTemplate: 'strain_vent', posterId: s.staff[0].id }]) dispatch(s, { type: 'presentAsk', askId: queued(s, ref, typeof ref === 'string' ? {} : SMALL).id });
    expect(s.asksSeen).toEqual(['remote_debate', 'chat:strain_vent']);
    expect(askKey({ ref: { template: 'conference_invite' } })).toBe('mail:conference_invite');
    s.pendingDecision = null;
    dispatch(s, { type: 'presentAsk', askId: queued(s, 'remote_debate').id });
    expect(s.asksSeen).toEqual(['remote_debate', 'chat:strain_vent']);
  });

  it('is not one that opened nothing, went stale or was settled by the office', () => {
    const s = state();
    s.asks = [];
    dispatch(s, { type: 'presentAsk', askId: queued(s, { promptTemplate: 'strain_vent', posterId: 'gone' }, SMALL).id });
    queued(s, 'remote_debate', { expiresWeek: s.week });
    dropStale(makeCtx(s));
    raiseDecision(makeCtx(s), 'senior_grumble', s.staff[0].id, { quiet: true });
    expect(s.asks).toEqual([]);
    expect(s.asksSeen).toEqual([]);
  });

  it('is kept in the save, and a save without it starts with none', () => {
    const map = new Map();
    const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
    const s = state();
    s.asksSeen = ['remote_debate'];
    saveGame(s, storage);
    expect(loadGame(storage).state.asksSeen).toEqual(['remote_debate']);
    delete s.asksSeen;
    saveGame(s, storage);
    expect(loadGame(storage).state.asksSeen).toEqual([]);
  });
});

describe('issue #3192: a question the player has never seen', () => {
  it.each([['an ordinary one', 'remote_debate', {}], ...SMALL_ONES.map((r) => [`a small one (${Object.values(r)[0]})`, r, SMALL])])('%s does not run out', (_, ref, extra) => {
    const s = state();
    s.asks = [];
    const a = queued(s, ref, extra);
    expect(expirable(s, a)).toBe(false);
    expect(dispatch(s, { type: 'expireAsk', askId: a.id })).toMatchObject({ ok: false, reason: 'Nobody has seen this one yet' });
    s.asksSeen = [askKey(a)];
    expect(expirable(s, a)).toBe(true);
    expect(dispatch(s, { type: 'expireAsk', askId: a.id }).ok).toBe(true);
  });

  it('runs out as before with the switch off', () => {
    B.pace.enabled = false;
    const s = state();
    s.asks = [];
    const a = queued(s, 'remote_debate');
    expect(unseen(s, a)).toBe(false);
    expect(dispatch(s, { type: 'expireAsk', askId: a.id }).ok).toBe(true);
  });

  it('goes after staleWeeks all the same', () => {
    const s = state();
    s.asks = [];
    queued(s, 'remote_debate');
    s.week += B.attention.staleWeeks - 1;
    dropStale(makeCtx(s));
    expect(s.asks).toHaveLength(1);
    s.week += 1;
    dropStale(makeCtx(s));
    expect(s.asks).toEqual([]);
  });

  it('neither fills the queue nor is dropped from a full one', () => {
    const s = state();
    s.asks = [];
    s.asksSeen = ['remote_debate'];
    const fresh = queued(s, 'rebrand');
    const old = Array.from({ length: B.attention.queueCap }, () => queued(s, 'remote_debate'));
    s.week += 1;
    queueStaffPrompt(makeCtx(s), 'strain_vent', { posterId: s.staff[0].id });
    expect(s.asks).toHaveLength(B.attention.queueCap + 2);
    queueDecision(makeCtx(s), 'remote_debate', null);
    expect(s.asks).toHaveLength(B.attention.queueCap + 2);
    expect(s.asks).toContain(fresh);
    expect(s.asks).not.toContain(old[0]);
  });

  it('is not raised again while one like it waits, seen or not', () => {
    const s = state();
    s.asks = [];
    const { id } = eligibleEvents(s).find((ev) => ev.choices && !ev.paceWaits);
    const can = () => eligibleEvents(s).some((ev) => ev.id === id);
    queued(s, id);
    expect(can()).toBe(false);
    s.asksSeen = [id];
    expect(can()).toBe(false);
    B.pace.enabled = false;
    expect(can()).toBe(true);
  });
});

describe('issue #3192: which waiting question goes first', () => {
  // Every kind there is, oldest first, in the opposite order to the one they should open in.
  const all = (s) => {
    s.asks = [];
    s.asksSeen = ['remote_debate', 'hackathon', 'chat:strain_vent'];
    queued(s, { promptTemplate: 'strain_vent' }, SMALL);
    queued(s, 'pet_request', SMALL);
    queued(s, 'hackathon', { expiresWeek: null });
    queued(s, 'remote_debate');
    queued(s, 'rebrand');
    queued(s, 'team_offsite', { expiresWeek: null });
    queued(s, 'resignation_letter', { expiresWeek: null });
    queued(s, 'ransomware', { priority: 'emergency', expiresWeek: null });
    return s;
  };
  const order = (s) => { const out = []; while (s.asks.length) { const a = headAsk(s); out.push(askKey(a)); s.asks = s.asks.filter((x) => x !== a); } return out; };
  const rest = ['ransomware', 'resignation_letter', 'team_offsite', 'rebrand', 'hackathon', 'remote_debate'];

  it('a danger, the ones that wait for the player, then the unseen, then the rest, small ones last', () => {
    const s = all(state());
    s.flags.lastSmallAskWeek = s.week;
    expect(order(s)).toEqual([...rest, 'chat:strain_vent', 'pet_request']);
  });

  it('a small one goes ahead of the everyday ones once its turn has come, an unseen one before the others', () => {
    const s = all(state(500));
    s.asks = s.asks.filter((a) => a.ref.eventId !== 'resignation_letter');
    s.flags.lastSmallAskWeek = s.week - B.pace.attention.botSmallTurnWeeks + 1;
    expect(headAsk({ ...s, asks: s.asks.slice(0, -1) }).ref.eventId).toBe('team_offsite');
    s.flags.lastSmallAskWeek -= 1;
    expect(order(s)).toEqual(['ransomware', 'pet_request', 'chat:strain_vent', ...rest.slice(2)]);
  });

  it('its turn ends once one has opened', () => {
    const s = state(500);
    s.asks = [];
    const small = queued(s, { promptTemplate: 'strain_vent', posterId: s.staff[0].id }, SMALL);
    const other = queued(s, 'remote_debate');
    expect(headAsk(s)).toBe(small);
    dispatch(s, { type: 'presentAsk' });
    queued(s, { promptTemplate: 'launch_hype', posterId: s.staff[0].id }, SMALL);
    expect(headAsk(s)).toBe(other);
  });

  it('a dated one goes behind the unseen and ahead of the seen', () => {
    const s = state();
    const a = { priority: 'normal', kind: 'decision', expiresWeek: 99, ref: { eventId: 'rival_merge' } };
    s.asksSeen = ['rival_merge'];
    const [seen, fresh] = ['remote_debate', 'rebrand'].map((eventId) => ({ ...a, ref: { eventId } }));
    s.asksSeen.push('remote_debate');
    expect(askRank(s, fresh, false)).toBeLessThan(askRank(s, a, false));
    expect(askRank(s, a, false)).toBeLessThan(askRank(s, seen, false));
  });

  it.each(YIELDING)('%s waits for its answer, but goes behind the others once it has been seen', (eventId) => {
    const s = state();
    s.asks = [];
    const a = queued(s, eventId, { expiresWeek: null });
    const other = queued(s, 'rebrand');
    expect(headAsk(s)).toBe(a);
    s.asksSeen = [eventId];
    expect(headAsk(s)).toBe(other);
    expect(expirable(s, a)).toBe(false);
  });

  it('no other question gives way once it has been seen', () => {
    expect(Object.values(EVENTS).filter((ev) => ev.yieldsOnceSeen).map((ev) => ev.id).sort()).toEqual([...YIELDING].sort());
  });

  it.each(YIELDING)('%s goes quietly after staleWeeks once it has been seen', (eventId) => {
    const s = state();
    s.asks = [];
    s.asksSeen = [eventId];
    queued(s, eventId, { expiresWeek: null });
    const before = JSON.stringify({ ...s, week: 0, asks: [] });
    const ctx = makeCtx(s);
    s.week += B.attention.staleWeeks - 1;
    dropStale(ctx);
    expect(s.asks).toHaveLength(1);
    s.week += 1;
    dropStale(ctx);
    expect(s.asks).toEqual([]);
    expect(JSON.stringify({ ...s, week: 0, asks: [] })).toBe(before);
  });

  it.each(YIELDING)('%s keeps waiting for a player who has never seen it', (eventId) => {
    const s = state();
    s.asks = [];
    queued(s, eventId, { expiresWeek: null });
    s.week += 10 * B.attention.staleWeeks;
    dropStale(makeCtx(s));
    expect(s.asks).toHaveLength(1);
  });

  it('nothing else that waits for the player goes, and with the switch off neither do these', () => {
    const s = state();
    s.asks = [];
    s.asksSeen = ['renewal_release', 'resignation_letter', 'hackathon'];
    queued(s, 'renewal_release', { expiresWeek: null });
    queued(s, 'resignation_letter', { expiresWeek: null });
    s.week += 10 * B.attention.staleWeeks;
    dropStale(makeCtx(s));
    expect(s.asks).toHaveLength(2);
    B.pace.enabled = false;
    queued(s, 'hackathon', { expiresWeek: null });
    s.week += 10 * B.attention.staleWeeks;
    dropStale(makeCtx(s));
    expect(s.asks).toHaveLength(3);
  });

  it.each(['renewal_release', 'moonshot_checkin'])('%s goes before a small one whose turn it is: the work stands still until it is answered', (eventId) => {
    const s = all(state(500));
    const a = queued(s, eventId, { expiresWeek: null });
    expect(order(s).slice(0, 3)).toEqual(['ransomware', eventId, 'pet_request']);
    s.asksSeen.push(eventId);
    expect(askRank(s, a, true)).toBeLessThan(askRank(s, { ...a, priority: 'low', kind: 'prompt', ref: { eventId: 'pet_request' } }, true));
  });

  it('no other question holds up work', () => {
    expect(Object.values(EVENTS).filter((ev) => ev.holdsWork).map((ev) => ev.id).sort()).toEqual(['moonshot_checkin', 'renewal_release']);
  });

  it('is up to the usual order with the switch off', () => {
    B.pace.enabled = false;
    const s = all(state());
    s.week = 500;
    expect(s.asks.map((a) => askRank(s, a, true))).toEqual(s.asks.map(() => null));
    expect(order(s)).toEqual(['ransomware', 'hackathon', 'remote_debate', 'rebrand', 'team_offsite', 'resignation_letter', 'chat:strain_vent', 'pet_request']);
  });
});
