import { describe, it, expect } from 'vitest';
import { dispatch, jobAfterLeave } from '../../src/sim/index.js';
import { getSystems, makeCtx } from '../../src/sim/registry.js';
import { B } from '../../src/sim/balance.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { game, addStaff } from './helpers.js';

const { after, weeks } = B.sickLeave;
// Steady people in a quiet job, who never quit in the middle of a test.
const worker = (s, over = {}) => addStaff(s, 'marketer', 'mid', { traits: [], strain: 100, meaning: 80, founder: true, assignment: { type: 'marketing', targetId: null }, ...over });
// One week of everything that touches Energy, mood and time away, in the order tick() runs it.
const MOVES = ['work', 'sick-leave', 'strain', 'meaning', 'staff-upkeep'];
function week(s) {
  const ctx = makeCtx(s);
  for (const sys of getSystems()) if (MOVES.includes(sys.name)) sys.fn(ctx);
  s.week++;
  return ctx.events;
}
const notices = (events) => events.filter((e) => e.type === 'toast' && /signed off sick/.test(e.text));
function company() {
  const s = game(3);
  s.staff = [];
  s.week = 60;
  return s;
}
// Runs weeks until someone is signed off, and returns that week's events and how many weeks they were burnt out first.
function untilSignedOff(s, p, limit = 40) {
  let burnt = 0;
  for (let i = 0; i < limit; i++) {
    const events = week(s);
    if (p.mood === 'away') return { events, burnt };
    if (p.mood === 'burnout') burnt++;
  }
  throw new Error('never signed off');
}

describe('someone burnt out from low Energy is signed off sick (#2572)', () => {
  it(`after ${after} weeks in a row, for ${weeks} weeks`, () => {
    const s = company();
    const p = worker(s);
    const { burnt, events } = untilSignedOff(s, p);
    expect(burnt).toBe(after);
    expect(notices(events)).toHaveLength(1);
    // The screens count sabbaticalWeeksLeft down, so it agrees with the notice, and every week of it is a week not worked.
    expect(p.sabbaticalWeeksLeft).toBe(weeks);
    let missed = 0;
    while (p.mood === 'away') { week(s); missed++; }
    expect(missed).toBe(weeks);
    expect(p.strain).toBe(100 - weeks * B.strainRecoverAway);
  });

  it('is not for someone who recovers in the week they would go', () => {
    const s = company();
    const p = worker(s, { assignment: { type: 'idle', targetId: null } });
    for (let i = 0; i < after; i++) week(s);
    p.strain = B.strainRecoveredBelow + 1;
    expect(notices(week(s))).toEqual([]);
    expect(p.mood).toBe('ok');
  });

  it('they return to the job they had', () => {
    const s = company();
    const p = worker(s, { role: 'engineer', assignment: { type: 'oversight', targetId: null } });
    untilSignedOff(s, p);
    expect(jobAfterLeave(s, p)).toEqual({ type: 'oversight', targetId: null });
    while (p.mood === 'away') week(s);
    expect(p.assignment).toEqual({ type: 'oversight', targetId: null });
    expect(p.mood).toBe('ok');
  });

  it('gains them no Meaning, unlike time off', () => {
    const sick = company(), rested = company();
    const a = worker(sick), b = worker(rested);
    untilSignedOff(sick, a);
    const before = a.meaning;
    while (a.mood === 'away') week(sick);
    expect(a.meaning).toBe(before);
    expect(dispatch(rested, { type: 'timeOff', staffId: b.id }).ok).toBe(true);
    const start = b.meaning;
    while (b.mood === 'away') week(rested);
    expect(b.meaning).toBeGreaterThan(start);
  });

  it('is not for burnout from low Meaning', () => {
    const s = company();
    const p = worker(s, { strain: 10, meaning: 0 });
    for (let i = 0; i < 12; i++) { p.meaning = 0; p.strain = 10; expect(notices(week(s))).toEqual([]); expect(p.mood).toBe('burnout'); }
  });

  // Holds someone at these numbers for a week, so only the rule decides.
  const held = (s, p, over) => { Object.assign(p, over); return week(s); };

  it('is not for burnout from low Meaning at any Energy above exhaustion', () => {
    for (const strain of [B.strainRecoveredBelow, 60, B.strainBurnout - 5]) {
      const s = company();
      const p = worker(s, { strain, meaning: 5 });
      for (let i = 0; i < 12; i++) {
        expect(notices(held(s, p, { strain, meaning: 5 })), `strain ${strain}`).toEqual([]);
        expect(p.mood).toBe('burnout');
        expect(s.flags.wornOutWeeks[p.id]).toBeUndefined();
      }
    }
  });

  it('counts from the week low Energy is what keeps them burnt out', () => {
    // Exhausted on top of low Meaning, and still short of recovering.
    const s = company();
    const p = worker(s, { strain: 60, meaning: 5 });
    for (let i = 0; i < 6; i++) held(s, p, { strain: 60, meaning: 5 });
    held(s, p, { strain: 95, meaning: 5 });
    expect(s.flags.wornOutWeeks[p.id]).toBe(1);
    held(s, p, { strain: 60, meaning: 5 });
    expect(s.flags.wornOutWeeks[p.id]).toBe(2);
    // Meaning has come back, and only their Energy is left to hold them down.
    const s2 = company();
    const q = worker(s2, { strain: 60, meaning: 5 });
    for (let i = 0; i < 6; i++) held(s2, q, { strain: 60, meaning: 5 });
    held(s2, q, { strain: 60, meaning: 80 });
    expect(q.mood).toBe('burnout');
    expect(s2.flags.wornOutWeeks[q.id]).toBe(1);
  });

  it('only weeks in a row count, and time off starts the count again', () => {
    const s = company();
    const p = worker(s);
    for (let i = 0; i < after - 1; i++) week(s);
    expect(p.mood).toBe('burnout');
    p.strain = 20;
    week(s);
    expect(p.mood).toBe('ok');
    p.strain = 100;
    expect(untilSignedOff(s, p).burnt).toBe(after);
  });

  it('never twice in a row: there are working weeks between, and the count starts over', () => {
    const s = company();
    s.policies.crunch = true;
    const p = worker(s, { assignment: { type: 'maintenance', targetId: null }, role: 'engineer' });
    untilSignedOff(s, p);
    while (p.mood === 'away') week(s);
    let working = 0, burnt = 0;
    for (let i = 0; i < 200 && p.mood !== 'away'; i++) { week(s); if (p.mood === 'burnout') burnt++; else if (p.mood !== 'away') working++; }
    expect(p.mood).toBe('away');
    expect(working).toBeGreaterThan(0);
    expect(burnt).toBe(after);
  });

  it('leaves the yearly vacation where it was', () => {
    const s = company();
    const p = worker(s);
    s.flags.vacationDue = { [p.id]: s.week + 30 };
    const due = s.flags.vacationDue[p.id];
    untilSignedOff(s, p);
    expect(s.flags.vacationDue[p.id]).toBe(due);
  });

  it('says so once when several go in the same week, and names a long list briefly', () => {
    for (const [n, who] of [[1, 'Ada is'], [2, 'Ada and Bo are'], [3, 'Ada, Bo, and Cy are'], [5, 'Ada, Bo, and 3 others are']]) {
      const s = company();
      const people = ['Ada Hill', 'Bo Lind', 'Cy Moss', 'Di Nash', 'Ed Orr'].slice(0, n).map((name) => worker(s, { name }));
      const said = notices(untilSignedOff(s, people[0]).events);
      expect(people.every((p) => p.mood === 'away')).toBe(true);
      expect(said.map((e) => e.text)).toEqual([`${who} burnt out and signed off sick for ${weeks} weeks. Two weeks off at the first warning would have prevented it.`]);
      // No topic: ui shows topics as desk bubbles, and this one always stays a notice.
      expect(said[0].topic).toBeUndefined();
      expect(said[0].tone).toBe('bad');
    }
  });

  it('waits for a workshop at their desk to land', () => {
    const s = company();
    const p = worker(s);
    for (let i = 0; i < after; i++) week(s);
    p.training = { program: 'workshop', focus: 'speed', startWeek: s.week, landsWeek: s.week + 5 };
    week(s);
    expect(p.mood).toBe('burnout');
    p.training = null;
    week(s);
    expect(p.mood).toBe('away');
  });

  it('the welcome back fits where they were', () => {
    const s = company();
    const p = worker(s);
    untilSignedOff(s, p);
    let back;
    while (p.mood === 'away') back = week(s).find((e) => e.topic === 'back');
    expect(back.text).toBe(`${p.name} is back from sick leave, and feels like a person again.`);
    expect(back.short.length).toBeLessThanOrEqual(32);
  });

  it('a save in the middle keeps the count, and one from before it starts from none', () => {
    const map = new Map();
    const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
    const s = company();
    const p = worker(s);
    for (let i = 0; i < after - 1; i++) week(s);
    saveGame(s, storage);
    const loaded = loadGame(storage).state;
    const q = loaded.staff.find((x) => x.id === p.id);
    expect(untilSignedOff(loaded, q).burnt).toBe(1);
    delete s.flags.wornOutWeeks;
    expect(untilSignedOff(s, p).burnt).toBe(after);
  });
});
