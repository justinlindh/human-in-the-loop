import { describe, it, expect } from 'vitest';
import { strainSystem, strainDelta } from '../../src/sim/strain.js';
import { meaningSystem } from '../../src/sim/meaning.js';
import { purposeSystem, purposeLift } from '../../src/sim/purpose.js';
import { incentivesSystem, rewardFor } from '../../src/sim/incentives.js';
import { checkUnlocks } from '../../src/sim/unlocks.js';
import { raiseDecision } from '../../src/sim/events.js';
import { productAppeal } from '../../src/sim/products.js';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { INCENTIVES } from '../../src/data/incentives.js';
import { game, classicGame, addStaff, addProduct, addDesks, expectFail, dispatch, tick, makeCtx } from './helpers.js';

const run = (s, sys) => { const c = makeCtx(s); sys(c); return c.events; };
const choose = (s, label) => {
  const i = EVENTS[s.pendingDecision.eventId].choices.findIndex((c) => c.label === label);
  return dispatch(s, { type: 'resolveDecision', choice: i });
};

describe('strain (issue #12)', () => {
  it('builds under real load, warns once, and burns people out even when meaning is fine', () => {
    const s = game(2);
    const p = addStaff(s, 'engineer', 'mid', { stamina: 10, meaning: 80, assignment: { type: 'maintenance', targetId: null } });
    const q = addProduct(s);
    s.outage = { productId: q.id, kind: 'ransomware', severity: 3, weeks: 1, unrecoverable: false };
    const rested = strainDelta(s, { ...p, stamina: 90 }, 0);
    expect(strainDelta(s, p, 0)).toBeGreaterThan(rested);
    let warned = 0;
    for (let w = 0; w < 40 && p.mood !== 'burnout'; w++) {
      warned += run(s, strainSystem).filter((e) => e.type === 'toast' && e.text === `${p.name} looks exhausted.`).length;
      run(s, meaningSystem);
    }
    expect(warned).toBe(1);
    expect(p.strain).toBeGreaterThanOrEqual(B.strainBurnout);
    expect(p.meaning).toBeGreaterThan(B.burnoutBelow);
    expect(p.mood).toBe('burnout');
  });

  it('time off takes someone away for two weeks and strain falls fast', () => {
    const s = game(3);
    const p = addStaff(s, 'engineer', 'mid', { strain: 90 });
    expectFail(expect, dispatch, s, { type: 'timeOff', staffId: 'nope' }, 'No such staff member');
    expect(dispatch(s, { type: 'timeOff', staffId: p.id }).ok).toBe(true);
    expectFail(expect, dispatch, s, { type: 'timeOff', staffId: p.id }, 'They are away');
    for (let w = 0; w < 3; w++) tick(s);
    expect(p.mood).not.toBe('away');
    expect(p.strain).toBeLessThanOrEqual(90 - 2 * B.strainRecoverAway + 10);
  });

  it('No Crunch halves how fast strain builds', () => {
    const s = game(4);
    const p = addStaff(s, 'engineer', 'mid', { stamina: 10, assignment: { type: 'maintenance', targetId: null } });
    const plain = strainDelta(s, p, 0);
    s.policies.no_crunch = true;
    expect(strainDelta(s, p, 0)).toBeCloseTo(plain * B.noCrunchStrainMult + (plain < 0 ? plain * (1 - B.noCrunchStrainMult) : 0));
  });
});

describe('meaning and purpose (issue #7)', () => {
  it('meaning unlocks with the ChatGBT moment', () => {
    const s = classicGame(2);
    s.stats.launches = 1;
    run(s, checkUnlocks);
    expect(s.unlocks.meaning).toBeUndefined();
    s.era = { id: 'chatgbt', since: s.week };
    const ev = run(s, checkUnlocks);
    expect(ev).toContainEqual({ type: 'unlock', key: 'meaning' });
  });

  it('the mission decision arrives a couple of months into Agents, and later decisions test it', () => {
    const s = game(5);
    s.era = { id: 'agents', since: 100 };
    s.week = 100 + B.missionAfterWeeks - 1;
    run(s, purposeSystem);
    expect(s.pendingDecision).toBe(null);
    s.week++;
    run(s, purposeSystem);
    expect(s.pendingDecision.eventId).toBe('mission_statement');
    choose(s, 'A place where people grow');
    expect(s.purpose).toEqual({ value: B.purposeStart.people, mission: 'people', tests: [] });
    s.week += 10;
    delete s.flags.lastDecisionWeek; delete s.flags.lastPauseWeek;
    addStaff(s, 'support', 'mid');
    raiseDecision(makeCtx(s), 'mission_test_support');
    choose(s, 'Hand support to the agents');
    expect(s.purpose.value).toBe(B.purposeStart.people - 10);
    expect(s.purpose.tests).toEqual([{ week: s.week, text: 'Humans on the phones?', delta: -10 }]);
    expect(purposeLift(s)).toBeLessThan(0);
  });

  it('high Purpose helps meaning recovery, and in the Plateau it lifts appeal', () => {
    const s = game(6);
    const p = addProduct(s);
    s.era = { id: 'plateau', since: 0 };
    const flat = productAppeal(s, p);
    s.purpose = { value: 90, mission: 'craft', tests: [] };
    expect(productAppeal(s, p)).toBeGreaterThan(flat);
    s.purpose.value = 10;
    expect(productAppeal(s, p)).toBeLessThan(flat);
  });
});

describe('the Incentives Program (issue #11)', () => {
  function program(seed = 7) {
    const s = game(seed);
    addDesks(s, 4);
    for (let i = 0; i < 6; i++) addStaff(s, 'engineer', 'mid');
    s.policies.incentives = true;
    s.purpose = { value: 60, mission: 'people', tests: [] };
    return s;
  }

  it('issue #87: a reward boost never ends with a toast that reads like the program was cancelled', async () => {
    const s = program(8);
    s.cash = 1e8;
    const ended = [];
    let awards = 0;
    for (let w = 0; w < B.incentiveEveryWeeks * 4; w++) {
      const ev = tick(s);
      s.pendingDecision = null;
      awards += ev.filter((e) => e.type === 'incentive').length;
      ended.push(...ev.filter((e) => e.type === 'toast' && /has ended/.test(e.text)).map((e) => e.text));
    }
    expect(awards).toBeGreaterThanOrEqual(3);
    expect(ended.filter((t) => /Incentive|glow/i.test(t))).toEqual([]);
    expect(s.modifiers.filter((m) => m.source === 'incentives').length).toBeLessThanOrEqual(1);
    s.policies.incentives = false;
    const last = [];
    for (let w = 0; w < B.incentiveEveryWeeks + 2; w++) { last.push(...tick(s).filter((e) => e.type === 'toast').map((e) => e.text)); s.pendingDecision = null; }
    expect(last.some((t) => /^The glow of .+ has ended\.$/.test(t))).toBe(true);
  });

  it('climbs the reward ladder with staged talk, and each reward buys less', () => {
    const s = program();
    const rewards = [];
    const boosts = [];
    for (let w = 0; w < B.incentiveEveryWeeks * 7; w++) {
      const ev = run(s, incentivesSystem);
      // Music night waits for the winner to pick a genre.
      if (s.pendingDecision?.eventId === 'music_night_genre') ev.push(...dispatch(s, { type: 'resolveDecision', choice: 1 }).events);
      s.pendingDecision = null;
      const inc = ev.find((e) => e.type === 'incentive');
      if (inc) {
        rewards.push(inc.reward);
        boosts.push(s.modifiers.filter((m) => m.source === 'incentives').at(-1)?.value ?? 0);
        const says = ev.filter((e) => e.type === 'say');
        expect(says.length).toBeGreaterThanOrEqual(3);
        expect(says.some((e) => e.staffId === inc.staffId)).toBe(true);
        expect(says.filter((e) => e.staffId !== inc.staffId).every((e) => e.toId && e.toId !== inc.staffId)).toBe(true);
        expect(ev.some((e) => e.type === 'chat' && e.channel === 'random')).toBe(true);
        for (const e of ev) if (e.text) expect(e.text).not.toMatch(/[{}]/);
      }
      s.week++;
    }
    // The timed ladder tops out at music night; past it, the next awards come from the lower rungs. The
    // Waffle Party is earned by a milestone instead.
    expect(rewards.slice(0, 5)).toEqual(['finger_traps', 'balloons', 'caricature', 'melon_bar', 'music_night']);
    for (const r of rewards.slice(5)) expect(['finger_traps', 'balloons', 'caricature', 'melon_bar']).toContain(r);
    for (let i = 1; i < boosts.length; i++) expect(boosts[i]).toBeLessThanOrEqual(boosts[i - 1]);
    expect(s.purpose.value).toBeLessThan(60);
  });

  it('is off unless the policy is on, and the policy unlocks with a real team', () => {
    const s = program();
    s.policies = {};
    for (let w = 0; w < 30; w++) { expect(run(s, incentivesSystem).some((e) => e.type === 'incentive')).toBe(false); s.week++; }
    const t = classicGame(8);
    for (let i = 0; i < 6; i++) addStaff(t, 'engineer', 'mid');
    t.stats.launches = 3;
    for (let w = 0; w < 80; w++) { t.week = w; run(t, checkUnlocks); }
    expect(t.unlocks['policy.incentives']).toBeDefined();
  });

  it('a long run with everything on stays JSON-safe', () => {
    const s = program(9);
    s.policies.no_crunch = true;
    for (let w = 0; w < 120; w++) {
      for (let c = 0; c < 4 && s.pendingDecision; c++) dispatch(s, { type: 'resolveDecision', choice: c });
      tick(s);
      s.cash = Math.max(s.cash, 1e6);
    }
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    for (const p of s.staff) expect(Number.isFinite(p.strain)).toBe(true);
  });
});

describe('issue #912: music night stays special once the ladder is climbed', () => {
  const ladder = INCENTIVES.filter((r) => r.id !== 'waffle_party').map((r) => r.id);
  const top = ladder.length - 1;

  it('climbs the ladder in order, then music night returns only every few awards past the top', () => {
    const s = game(21);
    const seq = Array.from({ length: 40 }, (_, count) => rewardFor(s, count).id);
    expect(seq.slice(0, top + 1)).toEqual(ladder);
    for (let count = top + 1; count < 40; count++) {
      const music = (count - top) % B.incentiveMusicEvery === 0;
      expect(seq[count] === 'music_night', `award ${count}`).toBe(music);
      if (!music) expect(ladder.slice(0, top)).toContain(seq[count]);
    }
    expect(new Set(seq.slice(top + 1).filter((id) => id !== 'music_night')).size).toBeGreaterThan(1);
  });

  it('is the same for the same game and draws nothing from the game RNG', () => {
    const a = game(22), b = game(22);
    const rng = JSON.stringify(a.rng);
    const seq = (s) => Array.from({ length: 30 }, (_, i) => rewardFor(s, i).id);
    expect(seq(a)).toEqual(seq(b));
    expect(JSON.stringify(a.rng)).toBe(rng);
  });
});

describe('natural vacations', () => {
  it('everyone takes about two weeks a year, staggered, and a crunch or outage postpones it with strain', async () => {
    const { runBot } = await import('../../src/sim/bots.js');
    const { vacationSystem } = await import('../../src/sim/strain.js');
    const awayWeeks = {};
    let worst = 0;
    runBot('sensible', 3, 260, { onWeek: (st) => {
      const onVacation = st.staff.filter((p) => st.flags[`awayFor_${p.id}`] === 'Vacation');
      for (const p of onVacation) awayWeeks[p.id] = (awayWeeks[p.id] ?? 0) + 1;
      if (st.staff.length >= 8) worst = Math.max(worst, onVacation.length / st.staff.length);
    } });
    const counts = Object.values(awayWeeks);
    expect(counts.length).toBeGreaterThan(5);
    expect(worst).toBeLessThanOrEqual(B.vacationMaxShare + 0.1);
    const s = game(4);
    const p = addStaff(s, 'engineer', 'mid', { hiredWeek: -200, strain: 10 });
    const q = addProduct(s);
    s.outage = { productId: q.id, kind: 'ransomware', severity: 3, weeks: 1, unrecoverable: false };
    run(s, vacationSystem);
    expect(p.mood).not.toBe('away');
    expect(p.strain).toBe(10 + B.vacationPostponeStrain);
    s.outage = null;
    s.week = s.flags.vacationDue[p.id];
    run(s, vacationSystem);
    expect(p.mood).toBe('away');
  });

  it('issue #867: only a real crunch or push postpones a vacation, and the toast names it', async () => {
    const { vacationSystem } = await import('../../src/sim/strain.js');
    const due = (seed, setup) => {
      const s = game(seed);
      const p = addStaff(s, 'engineer', 'mid', { hiredWeek: -200, strain: 0 });
      setup(s);
      const ev = run(s, vacationSystem);
      return { p, note: ev.find((e) => e.type === 'toast' && /postponed/.test(e.text)) };
    };
    const mod = (s, label, value) => s.modifiers.push({ id: 'm1', key: 'output', value, label, untilWeek: s.week + 10, source: null });
    const banner = due(7, (s) => mod(s, 'The banner', 0.02));
    expect(banner.p.mood).toBe('away');
    expect(banner.note).toBeUndefined();
    const hustle = due(8, (s) => mod(s, 'Founder hustle', 0.1));
    expect(hustle.p.mood).not.toBe('away');
    expect(hustle.note.text).toMatch(/because of the founder hustle/);
    const crunch = due(9, (s) => { s.policies.crunch = true; });
    expect(crunch.p.mood).not.toBe('away');
    expect(crunch.note.text).toMatch(/because of the crunch/);
  });

  it('every push that postpones vacations names a real modifier from the events', async () => {
    const { VACATION_PUSHES } = await import('../../src/data/modifiers.js');
    const { EVENTS } = await import('../../src/data/events.js');
    const labels = new Set();
    const walk = (fx) => { if (!fx || typeof fx !== 'object') return; for (const [k, v] of Object.entries(fx)) { if (k === 'modifier') for (const m of [v].flat()) labels.add(m.label); else walk(v); } };
    // The first user test pushes only with its switch off.
    const { firstTest } = B.pacing;
    for (const on of [true, false]) {
      B.pacing.firstTest = on;
      for (const ev of Object.values(EVENTS)) for (const c of ev.choices ?? []) walk(c.effects);
    }
    B.pacing.firstTest = firstTest;
    for (const label of Object.keys(VACATION_PUSHES)) expect(labels, label).toContain(label);
  });

  it('understaffing alone never postpones a vacation', async () => {
    const { vacationSystem } = await import('../../src/sim/strain.js');
    const s = game(5);
    const p = addStaff(s, 'engineer', 'mid', { hiredWeek: -200, strain: 10 });
    s.ops.supportShortfall = 0.9;
    s.ops.maintenanceShortfall = 0.9;
    run(s, vacationSystem);
    expect(p.mood).toBe('away');
    expect(p.strain).toBe(10);
  });

  it('tells the player why, and stops postponing after a few times', async () => {
    const { vacationSystem } = await import('../../src/sim/strain.js');
    const s = game(6);
    const p = addStaff(s, 'engineer', 'mid', { hiredWeek: -200, strain: 0 });
    const q = addProduct(s);
    s.outage = { productId: q.id, kind: 'ransomware', severity: 3, weeks: 1, unrecoverable: false };
    const ev = run(s, vacationSystem);
    const note = ev.find((e) => e.type === 'toast' && e.text.includes(p.name.split(' ')[0]));
    expect(note?.text).toMatch(/postponed/i);
    expect(note?.text).toMatch(/outage/i);
    let postponed = 1;
    for (let i = 0; i < 20 && p.mood !== 'away'; i++) {
      s.week = s.flags.vacationDue[p.id];
      run(s, vacationSystem);
      if (p.mood !== 'away') postponed++;
    }
    expect(p.mood).toBe('away');
    expect(postponed).toBe(B.vacationMaxPostpones);
    expect(p.strain).toBe(B.vacationMaxPostpones * B.vacationPostponeStrain);
  });
});
