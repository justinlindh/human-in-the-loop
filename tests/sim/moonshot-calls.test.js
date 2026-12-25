import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dispatch, tick, moonshotStatus, opensEarly, choiceEffects } from '../../src/sim/index.js';
import { moonshotSystem, moonshotEffect } from '../../src/sim/moonshot.js';
import { raiseDecision } from '../../src/sim/events.js';
import { dropStale } from '../../src/sim/asks.js';
import { weeklyCosts, weeklyRevenue } from '../../src/sim/economy.js';
import { runway } from '../../src/sim/needs.js';
import { makeCtx } from '../../src/sim/registry.js';
import { B } from '../../src/sim/balance.js';
import { game, addStaff, addDesks, addProduct, expectFail } from './helpers.js';

const HALF = B.moonshotCheckinWeeks;
const KEEP = 0;
const STOP = 1;

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

function company() {
  const s = game(1);
  s.week = 60;
  s.cash = 5e6;
  addDesks(s, 6);
  for (let i = 0; i < 3; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  addProduct(s, { name: 'Ledgerly', customers: 300, mrr: 6000 });
  s.asks = [];
  return s;
}
function funded() {
  const s = company();
  moonshotEffect(makeCtx(s), 'start');
  return s;
}
const run = (s) => moonshotSystem(makeCtx(s));
const weeks = (s, n) => { for (let i = 0; i < n; i++) { run(s); s.week++; } };
const waiting = (s, id = 'moonshot_checkin') => s.asks.filter((a) => a.ref.eventId === id);
const present = (s, id = 'moonshot_checkin') => dispatch(s, { type: 'presentAsk', askId: waiting(s, id)[0].id });
const answer = (s, choice) => dispatch(s, { type: 'resolveDecision', choice });
// The company at its first check-in, with the card waiting.
function atCheckin() {
  const s = funded();
  weeks(s, HALF + 1);
  return s;
}

describe('issue #3212: every check-in waits for the player', () => {
  it('asks at each of the three, never settles one by itself, and stops the bill until it is answered', () => {
    const s = funded();
    for (let i = 1; i < B.moonshotCheckins; i++) {
      weeks(s, HALF + 1);
      expect(waiting(s)).toHaveLength(1);
      const [ask] = waiting(s);
      expect(ask.expiresWeek).toBe(null);
      expect(opensEarly(ask)).toBe(true);
      expectFail(expect, dispatch, s, { type: 'expireAsk', askId: ask.id }, 'This one needs an answer');
      expect(weeklyCosts(s).moonshot).toBe(0);
      weeks(s, 60);
      expect(waiting(s)).toHaveLength(1);
      expect(s.flags.moonshot.checkins).toBe(i - 1);
      present(s);
      answer(s, KEEP);
      expect(s.flags.moonshot.checkins).toBe(i);
      expect(weeklyCosts(s).moonshot).toBe(s.flags.moonshot.weekly);
      expect(moonshotStatus(s).nextWeek).toBe(s.week + HALF);
    }
    weeks(s, HALF + 1);
    expect(waiting(s)).toEqual([]);
    expect(waiting(s, 'moonshot_result')).toHaveLength(1);
  });

  it('a card that was already waiting with a date to run out waits too', () => {
    const s = atCheckin();
    waiting(s)[0].expiresWeek = s.week - 1;
    dropStale(makeCtx(s));
    expect(waiting(s)).toHaveLength(1);
    expect(s.flags.moonshot.checkins).toBe(0);
  });

  it('shows what it has cost, the next half year, and how long the cash lasts with it and without it', () => {
    const s = atCheckin();
    const { weekly } = s.flags.moonshot;
    present(s);
    const d = s.pendingDecision;
    expect(d.moonshot).toEqual({ name: s.flags.moonshot.name, spent: weekly * HALF, weekly, halfYear: weekly * HALF, total: weekly * HALF * B.moonshotCheckins,
      waiting: true, next: 'checkin', nextWeek: null, weeksWith: expect.any(Number), weeksWithout: runway(s).weeks });
    const net = weeklyRevenue(s) - Object.values(weeklyCosts(s)).reduce((a, v) => a + v, 0);
    expect(d.moonshot.weeksWith).toBe(Math.floor(s.cash / (weekly - net)));
    expect(d.text).toContain('$1.3M so far');
    expect(d.text).toContain(`${d.moonshot.weeksWith} weeks with the lab`);
    expect(d.choices[KEEP].hint).toContain('$1.3M in all');
    expect(choiceEffects(s, d)[KEEP]).toContainEqual(expect.objectContaining({ key: 'moonshot', amount: -weekly, weeks: HALF }));
    expect(JSON.stringify(d)).not.toMatch(/[{][a-zA-Z]+[}]/);
  });

  it('counts exactly what the lab took from the bank', () => {
    const s = funded();
    const { weekly } = s.flags.moonshot;
    let paid = 0;
    for (let i = 0; i < HALF + 9; i++) {
      const wait = s.asks.length;
      tick(s);
      s.pendingDecision = null;
      s.asks = s.asks.filter((a) => a.ref.eventId === 'moonshot_checkin');
      if (!wait && !s.asks.length) paid += weekly;
    }
    expect(waiting(s)).toHaveLength(1);
    expect(moonshotStatus(s).spent).toBe(paid);
    expect(paid).toBe(weekly * HALF);
  });

  it('a lab funded before it was counted starts from the weeks it has run', () => {
    const s = funded();
    delete s.flags.moonshot.spent;
    s.week += 10;
    expect(moonshotStatus(s).spent).toBe(s.flags.moonshot.weekly * 10);
    run(s);
    expect(s.flags.moonshot.spent).toBe(s.flags.moonshot.weekly * 11);
  });

  it('in the red both figures are 0, and with cash that never runs out they are null', () => {
    const s = funded();
    s.cash = -1;
    expect(moonshotStatus(s)).toMatchObject({ weeksWith: 0, weeksWithout: 0 });
    s.cash = 5e6;
    s.products[0].mrr = 5e7;
    expect(moonshotStatus(s)).toMatchObject({ weeksWith: null, weeksWithout: null });
  });
});

describe('issue #3212: the curtain opens the card at any time', () => {
  it('shows the next check-in, and keeping going changes nothing', () => {
    const s = funded();
    weeks(s, 10);
    const lab = JSON.stringify(s.flags.moonshot);
    expect(dispatch(s, { type: 'openMoonshot' }).ok).toBe(true);
    const d = s.pendingDecision;
    expect(d.eventId).toBe('moonshot_checkin');
    expect(d.moonshot).toMatchObject({ waiting: false, next: 'checkin', nextWeek: 60 + HALF, spent: s.flags.moonshot.weekly * 10 });
    expect(d.text).toContain('16 weeks');
    expect(choiceEffects(s, d)[KEEP]).toEqual([]);
    expect(choiceEffects(s, d)[STOP]).not.toEqual([]);
    answer(s, KEEP);
    expect(JSON.stringify(s.flags.moonshot)).toBe(lab);
    expect(weeklyCosts(s).moonshot).toBe(s.flags.moonshot.weekly);
  });

  it('stopping ends it for good: a little fame, no brand lost', () => {
    const s = funded();
    weeks(s, 10);
    const { fame = 0, brand } = s;
    dispatch(s, { type: 'openMoonshot' });
    answer(s, STOP);
    expect(s.flags.moonshot).toMatchObject({ active: false, outcome: 'stopped' });
    expect(weeklyCosts(s).moonshot).toBe(0);
    expect(s.fame).toBe(fame + B.moonshotStopFame);
    expect(s.brand).toBe(brand);
    expect(moonshotStatus(s)).toBe(null);
    expectFail(expect, dispatch, s, { type: 'openMoonshot' }, 'No moonshot is running');
  });

  it.each([['moonshot_checkin', 0], ['moonshot_result', B.moonshotCheckins - 1]])('opens a waiting %s instead of a second one', (id, checkins) => {
    const s = funded();
    s.flags.moonshot.checkins = checkins;
    s.week = 60 + (checkins + 1) * HALF;
    run(s);
    expect(dispatch(s, { type: 'openMoonshot' }).ok).toBe(true);
    expect(s.pendingDecision).toMatchObject({ eventId: id, moonshot: { waiting: true } });
    expect(waiting(s, id)).toEqual([]);
  });

  it('is refused while another card is open, and with the switch off', () => {
    const s = funded();
    dispatch(s, { type: 'openMoonshot' });
    expectFail(expect, dispatch, s, { type: 'openMoonshot' }, 'Finish the open decision first');
    s.pendingDecision = null;
    B.pace.enabled = false;
    expectFail(expect, dispatch, s, { type: 'openMoonshot' }, 'No moonshot is running');
    expect(moonshotStatus(s)).toBe(null);
  });
});

describe('issue #3212: the pitch names the whole price', () => {
  it('against the cash in the bank', () => {
    const s = company();
    raiseDecision(makeCtx(s), 'moonshot_pitch', null, { asked: true });
    const d = s.pendingDecision;
    expect(d.moonshot).toMatchObject({ spent: 0, weekly: B.moonshotMinWeekly, total: B.moonshotMinWeekly * HALF * B.moonshotCheckins, nextWeek: null });
    expect(d.moonshot.weeksWith).toBeLessThan(d.moonshot.weeksWithout);
    expect(d.choices[0].hint).toContain('$5.2M in all');
    expect(d.text).toContain('$5.0M in the bank');
    expect(JSON.stringify(d)).not.toMatch(/[{][a-zA-Z]+[}]/);
  });

  it('with the switch off the cards and the lab are as they were', () => {
    B.pace.enabled = false;
    const s = company();
    raiseDecision(makeCtx(s), 'moonshot_pitch', null, { asked: true });
    expect(s.pendingDecision.moonshot).toBe(undefined);
    expect(s.pendingDecision.choices[0].hint).toBe('-$50k a week for up to two years; you can pull the plug every 26 weeks');
    answer(s, 0);
    expect(s.flags.moonshot).not.toHaveProperty('spent');
    weeks(s, HALF + 1);
    expect(s.flags.moonshot).not.toHaveProperty('spent');
    expect(weeklyCosts(s).moonshot).toBe(s.flags.moonshot.weekly);
    present(s);
    expect(s.pendingDecision.text).toBe('The moonshot team presents. There is a demo. The demo works, mostly. They need more time and, it turns out, more money.');
  });
});
