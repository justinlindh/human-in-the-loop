import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { DANGER, LAPSING, MEMORABLE } from '../../src/data/pace-asks.js';
import { raiseDecision } from '../../src/sim/events.js';
import { askKey, askRank, dropStale, headAsk, needsAnswer, queueDecision } from '../../src/sim/asks.js';
import { dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { next, sideRng } from '../../src/sim/rng.js';
import { game } from './helpers.js';

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

const T = B.pace.turns;
const WEEK = 600;
// A question that has waited `waited` weeks, in a company whose last new everyday question opened `since` weeks ago.
function put(eventId, { waited = 0, since = 0, known = false, must = false, small = false, seed = 1 } = {}) {
  const s = game(seed);
  s.week = WEEK;
  s.flags.lastDrawWeek = WEEK - since;
  const ref = typeof eventId === 'string' ? { eventId, subjectId: null } : eventId;
  const ask = { id: 'ask1', kind: small ? 'prompt' : 'decision', priority: small ? 'low' : 'normal', week: WEEK - waited,
    expiresWeek: must ? null : WEEK + 1, defaultChoice: null, ref, attackId: null, rush: false };
  s.asks = [ask];
  if (known) s.asksSeen = [askKey(ask)];
  return { s, ask };
}
const rank = (eventId, over = {}, smallDue = false) => { const { s, ask } = put(eventId, over); return askRank(s, ask, smallDue); };
const draw = (eventId, seed = 1) => next(sideRng(seed, `ask:${eventId}`));

describe('issue #3192: where a question stands in the line', () => {
  it.each([
    // name, question, how it stands, rank
    ['1 a small one before its turn', 'pet_request', { small: true }, 2],
    ['2 a lapsing one', 'big_customer_threat', {}, 0.466],
    ['2 a lapsing one', 'poached_by_bigco', {}, 0.466],
    ['2 a lapsing one', 'acquisition_offer', {}, 0.466],
    ['2 a known lapsing one', 'acquisition_offer', { known: true }, 0.525],
    ['3 a known one that gives way', 'hackathon', { known: true, must: true }, 1],
    ['4 the renewal, before its weeks', 'renewal_offer', { waited: T.renewal - 1 }, 0.525],
    ['4 a known renewal, before its weeks', 'renewal_offer', { waited: T.renewal - 1, known: true }, 0.525],
    ['4 the first renewal, after them', 'renewal_offer', { waited: T.renewal }, 0.4645],
    ['4 a known renewal, after them', 'renewal_offer', { waited: T.renewal, known: true }, 0.468],
    ['5 one that holds work', 'renewal_release', {}, 0.45],
    ['5 one that holds work, known', 'moonshot_checkin', { known: true, waited: 100 }, 0.45],
    ['6 a new era', 'era_agents', {}, 0.46],
    ['6 a new dot-com one, memorable or not', 'dotcom_y2k_oncall', { must: true }, 0.46],
    ['6 the lockdown', 'lockdown_start', { must: true }, 0.46],
    ['6 the work policy', 'work_policy', {}, 0.46],
    ['7 a new offer', 'vc_offer', {}, 0.463],
    ['7 the mission', 'mission_statement', {}, 0.463],
    ['9 replacing support, after a dry year', 'ceo_replace_support', { since: T.draw }, 0.4695],
    ['10 a result, new', 'four_day_week_review', {}, 0.464],
    ['10 a result, known', 'moonshot_result', { known: true, waited: 100 }, 0.464],
    ['11 a memorable one of an era', 'the_box', { must: true }, 0.465],
    ['11 a memorable one with a date', 'rival_appears', { must: true }, 0.465],
    ['13 the panel, before half a year', 'ai_summit_panel', { must: true, waited: T.must - 1 }, 0.52],
    ['13 the panel, after half a year', 'ai_summit_panel', { must: true, waited: T.must }, 0.4665],
    ['12 a new dated one, after half a year', 'rival_merge', { since: T.dated }, 0.4655],
    ['13 a memorable one of every era, after half a year', 'printer_jam', { must: true, waited: T.must }, 0.4665],
    ['13 a big plan, after half a year', 'moonshot_pitch', { must: true, waited: T.must }, 0.467],
    ['13 a big plan, before it', 'moonshot_pitch', { must: true, waited: T.must - 1 }, 0.6],
    ['14 a danger, new', 'resignation_letter', {}, 0.5],
    ['14 a danger, new and old', 'resignation_letter', { waited: T.long }, 0.5],
    ['14 a danger, known and old', 'resignation_letter', { known: true, waited: 100 }, 0.5],
    ['15 a new must, after a year', 'remote_debate', { must: true, waited: T.long }, 0.4675],
    ['15 a new must, after half a year', 'remote_debate', { must: true, waited: T.long - 1 }, 0.51],
    ['15 a new must, after half a year', 'remote_debate', { must: true, waited: T.must }, 0.51],
    ['16 a known must, after a year and a half', 'remote_debate', { must: true, known: true, waited: T.known[1] }, 0.51],
    ['16 a known must, after a year', 'remote_debate', { must: true, known: true, waited: T.known[0] }, 0.53],
    ['17 a memorable one of every era', 'printer_jam', { must: true }, 0.52],
    ['18 a new everyday one', 'rebrand', { since: T.draw - 1 }, 0.7 + T.spread * draw('rebrand')],
    ['18 the same after a dry year', 'rebrand', { since: T.draw }, 0.47 + T.spread * draw('rebrand')],
    ['19 a new dated must', 'rival_merge', { must: true }, 0.58],
    ['20 a known must', 'remote_debate', { must: true, known: true, waited: T.must - 1 }, 0.75],
    ['21 a new must', 'remote_debate', { must: true, waited: T.must - 1 }, 0.6],
    ['21 a known must between the steps', 'remote_debate', { must: true, known: true, waited: T.must }, 0.6],
    ['22 a known dated one', 'rival_merge', { known: true }, 0.8],
    ['22 everything else', 'remote_debate', { known: true }, 1],
  ])('%s (%s)', (_, eventId, how, expected) => expect(rank(eventId, how)).toBeCloseTo(expected, 9));

  it('a small one has its turn, a new one first; a letter and a staff chat count as small too', () => {
    for (const ref of ['pet_request', { promptTemplate: 'strain_vent' }, { template: 'conference_invite' }]) {
      expect([rank(ref, { small: true }, true), rank(ref, { small: true, known: true }, true)]).toEqual([0.5, 0.55]);
    }
  });

  it('a new everyday question keeps its place in one company and has another in the next', () => {
    const places = [1, 2, 3, 4].map((seed) => rank('rebrand', { seed }));
    expect(new Set(places).size).toBe(4);
    expect(rank('rebrand', { seed: 1, waited: 20 })).toBe(places[0]);
  });

  it('emergencies and the game with the switch off keep the usual order', () => {
    const { s, ask } = put('ransomware');
    expect(askRank(s, { ...ask, priority: 'emergency' }, false)).toBe(null);
    B.pace.enabled = false;
    expect(rank('rebrand')).toBe(null);
  });

  it('counts from the founding while no new everyday question has opened', () => {
    const { s, ask } = put('rebrand');
    delete s.flags.lastDrawWeek;
    s.week = ask.week = T.draw - 1;
    expect(askRank(s, ask, false)).toBeGreaterThanOrEqual(0.7);
    s.week = ask.week = T.draw;
    expect(askRank(s, ask, false)).toBeLessThan(0.5);
  });
});

describe('issue #3192: when the last new everyday question opened', () => {
  const opens = (eventId, over) => {
    const { s } = put(eventId, { since: 40, ...over });
    s.asks[0].ref.subjectId = s.staff[0].id;
    expect(dispatch(s, { type: 'presentAsk' })).toMatchObject({ ok: true, opened: true });
    return s.week - s.flags.lastDrawWeek;
  };

  it('is noted for a new one that can be left alone', () => {
    expect(opens('remote_debate')).toBe(0);
  });

  it.each([['a known one', 'remote_debate', { known: true }], ['one that needs an answer', 'remote_debate', { must: true }],
    ['a memorable one', 'printer_jam', { must: true }], ['a small one', 'pet_request', { small: true }]])('is not for %s', (_, eventId, over) => {
    expect(opens(eventId, over)).toBe(40);
  });

  it('is not kept with the switch off', () => {
    B.pace.enabled = false;
    const { s } = put('remote_debate');
    delete s.flags.lastDrawWeek;
    dispatch(s, { type: 'presentAsk' });
    expect(s.flags).not.toHaveProperty('lastDrawWeek');
  });
});

describe('issue #3192: the memorable questions', () => {
  it('are fifteen that exist', () => {
    expect(MEMORABLE.size).toBe(15);
    for (const id of [...MEMORABLE, ...LAPSING]) expect(EVENTS, id).toHaveProperty(id);
    for (const id of DANGER) if (!id.startsWith('mail:')) expect(EVENTS, id).toHaveProperty(id);
  });

  it.each([...MEMORABLE].filter((id) => !EVENTS[id].eras))('%s waits until the player has seen it, one copy at a time', (id) => {
    const s = game(1);
    s.asks = [];
    raiseDecision(makeCtx(s), id, s.staff[0].id);
    raiseDecision(makeCtx(s), id, s.staff[0].id);
    expect(s.asks.map((a) => [a.ref.eventId, a.expiresWeek, needsAnswer(a)])).toEqual([[id, null, true]]);
    s.week += 10 * B.attention.staleWeeks;
    dropStale(makeCtx(s));
    expect(s.asks).toHaveLength(1);
  });

  it('wait one copy at a time after they have been seen, too', () => {
    const s = game(1);
    s.asks = [];
    s.firstAsksSeen = s.asksSeen = ['rival_appears'];
    raiseDecision(makeCtx(s), 'rival_appears', null);
    raiseDecision(makeCtx(s), 'rival_appears', null);
    expect(s.asks).toHaveLength(1);
  });

  it('are the office\'s again once seen', () => {
    const s = game(1);
    s.asks = [];
    s.firstAsksSeen = ['printer_jam'];
    raiseDecision(makeCtx(s), 'printer_jam', null);
    expect(s.asks).toEqual([]);
  });

  it('are as before with the switch off', () => {
    B.pace.enabled = false;
    const s = game(1);
    s.asks = [];
    queueDecision(makeCtx(s), 'rival_appears', null);
    queueDecision(makeCtx(s), 'printer_jam', null);
    expect(s.asks.map((a) => a.expiresWeek)).toEqual([s.week + B.attention.staleWeeks, s.week + B.attention.staleWeeks]);
  });
});

describe('issue #3192: the questions that lapse', () => {
  it.each([...LAPSING].flatMap((id) => [[id, false], [id, true]]))('%s goes after its weeks and changes nothing (known: %s)', (id, known) => {
    const { s } = put(id, { must: true, known });
    s.firstAsksSeen = known ? [id] : [];
    const rest = () => JSON.stringify({ ...s, week: 0, asks: [] });
    const before = rest();
    s.week = WEEK + T.lapse - 1;
    dropStale(makeCtx(s));
    expect(s.asks).toHaveLength(1);
    s.week++;
    dropStale(makeCtx(s));
    expect(s.asks).toEqual([]);
    expect(rest()).toBe(before);
  });

  it('wait for the player with the switch off', () => {
    B.pace.enabled = false;
    const { s } = put('acquisition_offer', { must: true });
    s.week += 10 * B.attention.staleWeeks;
    dropStale(makeCtx(s));
    expect(s.asks).toHaveLength(1);
  });
});

it('issue #3192: the line opens in that order, the oldest first on a tie', () => {
  const s = game(1);
  s.week = WEEK;
  s.asks = [];
  s.flags.lastSmallAskWeek = s.flags.lastDrawWeek = WEEK;
  s.asksSeen = ['remote_debate'];
  const add = (eventId, week, over = {}) => s.asks.push({ id: `ask${s.asks.length + 1}`, kind: 'decision', priority: 'normal', week, expiresWeek: WEEK + 9, defaultChoice: null,
    ref: { eventId, subjectId: null }, attackId: null, rush: false, ...over });
  add('remote_debate', WEEK - 5);
  add('pet_request', WEEK - 4, { kind: 'prompt', priority: 'low' });
  add('rebrand', WEEK - 4);
  add('printer_jam', WEEK - 1, { expiresWeek: null });
  add('tabs_or_spaces', WEEK - 3, { expiresWeek: null });
  add('vc_offer', WEEK, { expiresWeek: null });
  add('ransomware', WEEK, { priority: 'emergency', expiresWeek: null });
  const order = [];
  while (s.asks.length) {
    const a = headAsk(s);
    order.push(a.ref.eventId);
    s.asks = s.asks.filter((x) => x !== a);
  }
  expect(order).toEqual(['ransomware', 'vc_offer', 'tabs_or_spaces', 'printer_jam', 'rebrand', 'remote_debate', 'pet_request']);
});
