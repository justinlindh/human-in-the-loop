import { describe, it, expect } from 'vitest';
import { dispatch, restOptions } from '../../src/sim/index.js';
import { getSystems, makeCtx } from '../../src/sim/registry.js';
import { applyEffects } from '../../src/sim/effects.js';
import { B } from '../../src/sim/balance.js';
import { TRAINING } from '../../src/data/training.js';
import { PERIOD_VACATIONS } from '../../src/data/period-content.js';
import { VACATION_POSTS } from '../../src/sim/strain.js';
import { game, addStaff, oldTraining } from './helpers.js';

// One week of everything that touches Energy, mood and time away, in the order tick() runs it. settle(ctx) runs where
// the office answers a question by itself.
const MOVES = ['work', 'vacation', 'strain', 'sick-leave', 'meaning', 'events', 'booked-leave', 'staff-upkeep'];
function week(s, settle = () => {}) {
  const ctx = makeCtx(s);
  for (const sys of getSystems()) if (MOVES.includes(sys.name)) (sys.name === 'events' ? settle : sys.fn)(ctx);
  s.week++;
}
// Someone steady, who never quits in the middle of a test and has no vacation coming.
function company(over = {}) {
  const s = game(3);
  s.staff = [];
  s.week = 60;
  s.cash = 1e6;
  s.policies.sabbatical = true;
  const p = addStaff(s, 'marketer', 'mid', { traits: [], strain: 84, meaning: 50, founder: true, hiredWeek: 0, assignment: { type: 'marketing', targetId: null }, ...over });
  s.flags.vacationDue = { [p.id]: 1e6 };
  return { s, p };
}
const ok = (r) => expect(r.ok, r.reason).toBe(true);
const byHand = {
  timeOff: (s, p) => ok(dispatch(s, { type: 'timeOff', staffId: p.id })),
  sabbatical: (s, p) => ok(dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'sabbatical', targetId: null } })),
  // Only somebody low on Meaning can go.
  conference: (s, p) => { p.meaning = 30; ok(dispatch(s, { type: 'conference', staffId: p.id })); },
  oldConference: (s, p) => ok(dispatch(s, { type: 'train', staffId: p.id, program: 'conference' })),
  course: (s, p) => ok(dispatch(s, { type: 'train', staffId: p.id, program: 'course' })),
  question: (s, p) => applyEffects(makeCtx(s), { awayWeeks: 2 }, p.id),
};
const inWorkshop = (s, p) => ok(dispatch(s, { type: 'train', staffId: p.id, program: 'workshop', focus: 'polish' }));

// Plays until they have left and come back: the number the screens show first, the weeks of work missed and the rest.
function spell(s, p, settle) {
  for (let i = 0; p.mood !== 'away'; i++) {
    if (i > 40) throw new Error('never left');
    week(s, i === 0 ? settle : undefined);
  }
  const from = { strain: p.strain, meaning: p.meaning };
  const shown = p.sabbaticalWeeksLeft;
  let missed = 0;
  while (p.mood === 'away') { week(s); missed++; }
  return { shown, missed, strain: p.strain - from.strain, meaning: p.meaning - from.meaning };
}

describe('time away misses as many weeks of work as it says (#2856)', () => {
  const alone = (kind) => { const { s, p } = company(); byHand[kind](s, p); return spell(s, p); };
  const sentByHand = (lengths) => {
    for (const [kind, weeks] of Object.entries(lengths)) {
      it(`${kind}, sent by hand`, () => expect(alone(kind)).toMatchObject({ shown: weeks, missed: weeks }));
    }
  };
  sentByHand({ timeOff: B.timeOffWeeks, sabbatical: B.sabbaticalWeeks, conference: TRAINING.conference.awayWeeks, question: 2 });

  describe('with the old programs', () => {
    oldTraining();
    sentByHand({ oldConference: TRAINING.conference.awayWeeks, course: TRAINING.course.awayWeeks });

    for (const kind of ['timeOff', 'sabbatical', 'question']) {
      it(`${kind}, booked behind a workshop, with the same rest`, () => {
        const { s, p } = company();
        inWorkshop(s, p);
        byHand[kind](s, p);
        expect(p.mood).not.toBe('away');
        expect(spell(s, p)).toEqual(alone(kind));
      });
    }
  });

  it('a question the office settles during the week, with the same rest', () => {
    const { s, p } = company();
    expect(spell(s, p, (ctx) => applyEffects(ctx, { awayWeeks: 2 }, p.id))).toEqual(alone('question'));
  });

  it('a vacation is one week, and so is every line about it', () => {
    expect(B.vacationWeeks).toBe(1);
    const { s, p } = company();
    s.flags.vacationDue[p.id] = s.week;
    expect(spell(s, p)).toMatchObject({ shown: 1, missed: 1 });
    for (const line of [...VACATION_POSTS, ...PERIOD_VACATIONS]) expect(line).not.toMatch(/two weeks|2 weeks/i);
  });

  it('sick leave', () => {
    const { s, p } = company({ strain: 100, meaning: 80 });
    expect(spell(s, p)).toMatchObject({ shown: B.sickLeave.weeks, missed: B.sickLeave.weeks });
  });
});

describe('time off that is booked comes first (#2856)', () => {
  oldTraining();
  // The workshop has landed, and the booked leave starts this week.
  const landed = (over) => {
    const { s, p } = company(over);
    inWorkshop(s, p);
    byHand.timeOff(s, p);
    week(s);
    expect([p.training, p.mood === 'away']).toEqual([null, false]);
    return { s, p };
  };

  it('before a vacation that is due in the same week', () => {
    const { s, p } = landed();
    s.flags.vacationDue[p.id] = s.week;
    week(s);
    expect([p.mood, p.sabbaticalWeeksLeft, s.flags[`awayFor_${p.id}`]]).toEqual(['away', B.timeOffWeeks, 'Time off']);
  });

  it('before sick leave', () => {
    const { s, p } = landed({ strain: 100, mood: 'burnout' });
    s.flags.wornOutWeeks = { [p.id]: B.sickLeave.after };
    week(s);
    expect([p.mood, p.sabbaticalWeeksLeft, s.flags[`awayFor_${p.id}`]]).toEqual(['away', B.timeOffWeeks, 'Time off']);
  });

  it('and takes a place among those away, so no one else starts a vacation that week', () => {
    const { s, p } = landed();
    const other = addStaff(s, 'marketer', 'mid', { hiredWeek: 0, founder: true });
    s.flags.vacationDue[other.id] = s.week;
    week(s);
    expect([p.mood, other.mood === 'away']).toEqual(['away', false]);
  });

  it('and the forecast counts the week of work before it', () => {
    const { s, p } = company();
    inWorkshop(s, p);
    const off = restOptions(s, p.id).find((o) => o.kind === 'off');
    expect(off.cost).toEqual({ cash: 0, weeksAway: B.timeOffWeeks, startsIn: 2 });
    ok(dispatch(s, off.action));
    let before = 0;
    while (p.mood !== 'away') { week(s); before++; }
    expect(before).toBe(off.cost.startsIn);
    while (p.mood === 'away') week(s);
    expect(off.change[0].to).toBe(Math.round(100 - p.strain));
  });
});
