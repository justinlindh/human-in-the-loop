import { describe, it, expect } from 'vitest';
import { dispatch, jobAfterLeave } from '../../src/sim/index.js';
import { applyEffects } from '../../src/sim/effects.js';
import { makeCtx } from '../../src/sim/registry.js';
import { defaultAssignment, removeStaff, staffUpkeep } from '../../src/sim/staff.js';
import { vacationSystem } from '../../src/sim/strain.js';
import { TRAINING } from '../../src/data/training.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { game, addStaff } from './helpers.js';

const job = (type, targetId = null) => ({ type, targetId });
const upkeep = (s) => { staffUpkeep(makeCtx(s)); s.week++; };
// Runs the weeks until this person is back.
function untilBack(s, p) {
  for (let i = 0; i < 10 && p.mood === 'away'; i++) upkeep(s);
  expect(p.mood).not.toBe('away');
}
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};

function company() {
  const s = game(3);
  s.week = 60;
  s.cash = 1e6;
  const p = addStaff(s, 'engineer', 'senior');
  const junior = addStaff(s, 'engineer', 'junior');
  const { ok, reason, projectId } = dispatch(s, { type: 'startProject', kind: 'new', category: s.market.unlockedCategories[0], angle: 'web', model: null, size: 'medium', name: 'Slowly' });
  expect(ok, reason).toBe(true);
  return { s, p, junior, projectId };
}
const timeOff = (s, p) => expect(dispatch(s, { type: 'timeOff', staffId: p.id }).ok).toBe(true);

describe('people come back from time off to the job they had (#2666)', () => {
  for (const type of ['project', 'maintenance', 'oversight', 'mentor', 'hardProblem', 'support', 'sales', 'security', 'marketing', 'idle']) {
    it(type, () => {
      const { s, p, junior, projectId } = company();
      const had = job(type, { project: projectId, mentor: junior.id }[type] ?? null);
      expect(dispatch(s, { type: 'assign', staffId: p.id, assignment: had }).ok).toBe(true);
      timeOff(s, p);
      expect(p.assignment.type).toBe('sabbatical');
      expect(jobAfterLeave(s, p)).toEqual(had);
      untilBack(s, p);
      expect(p.assignment).toEqual(had);
      expect(jobAfterLeave(s, p)).toBeNull();
      expect(Object.keys(s.flags).filter((k) => k.startsWith('returnTo_'))).toEqual([]);
    });
  }

  it('after a vacation, a conference, a course and weeks off from an event too', () => {
    const ways = {
      vacation: (s, p) => { s.flags.vacationDue = Object.fromEntries(s.staff.map((x) => [x.id, x === p ? s.week : 1e6])); vacationSystem(makeCtx(s)); },
      conference: (s, p) => dispatch(s, { type: 'train', staffId: p.id, program: 'conference' }),
      course: (s, p) => dispatch(s, { type: 'train', staffId: p.id, program: 'course' }),
      event: (s, p) => applyEffects(makeCtx(s), { awayWeeks: 2 }, p.id),
    };
    for (const [name, leave] of Object.entries(ways)) {
      const { s, p } = company();
      p.assignment = job('oversight');
      leave(s, p);
      expect(p.mood, name).toBe('away');
      expect(jobAfterLeave(s, p), name).toEqual(job('oversight'));
      if (TRAINING[name]) expect([p.sabbaticalWeeksLeft, s.flags[`awayFor_${p.id}`]]).toEqual([TRAINING[name].awayWeeks, TRAINING[name].name]);
      untilBack(s, p);
      expect(p.assignment, name).toEqual(job('oversight'));
    }
  });

  it('time off booked during a workshop gives back the job they had when it began', () => {
    const { s, p } = company();
    p.assignment = job('support');
    dispatch(s, { type: 'train', staffId: p.id, program: 'workshop', focus: 'polish' });
    timeOff(s, p);
    expect(jobAfterLeave(s, p)).toBeNull();
    p.assignment = job('oversight');
    s.flags.vacationDue = Object.fromEntries(s.staff.map((x) => [x.id, 1e6]));
    upkeep(s);
    vacationSystem(makeCtx(s));
    expect(p.mood).toBe('away');
    untilBack(s, p);
    expect(p.assignment).toEqual(job('oversight'));
  });

  it('the Sabbatical Program still brings them back to their usual job', () => {
    const { s, p } = company();
    s.policies.sabbatical = true;
    p.assignment = job('oversight');
    dispatch(s, { type: 'assign', staffId: p.id, assignment: job('sabbatical') });
    expect(jobAfterLeave(s, p)).toEqual(defaultAssignment(p));
    untilBack(s, p);
    expect(p.assignment).toEqual(defaultAssignment(p));
  });
});

describe('when the old job is gone, they take their usual one', () => {
  const away = (assign) => {
    const c = company();
    c.p.assignment = assign(c);
    timeOff(c.s, c.p);
    return c;
  };
  const usual = ({ s, p }) => {
    expect(jobAfterLeave(s, p)).toEqual(defaultAssignment(p));
    untilBack(s, p);
    expect(p.assignment).toEqual(defaultAssignment(p));
  };

  it('the project was cancelled', () => {
    const c = away(({ projectId }) => job('project', projectId));
    dispatch(c.s, { type: 'cancelProject', projectId: c.projectId });
    usual(c);
  });

  it('the junior left, moved up, or has another mentor', () => {
    const mentoring = () => away(({ junior }) => job('mentor', junior.id));
    const left = mentoring();
    removeStaff(left.s, left.junior);
    usual(left);
    const grown = mentoring();
    grown.junior.seniority = 'mid';
    usual(grown);
    const taken = mentoring();
    addStaff(taken.s, 'engineer', 'senior').assignment = job('mentor', taken.junior.id);
    usual(taken);
  });
});

describe('saves from before', () => {
  const reload = (s) => { const storage = memory(); saveGame(s, storage); const r = loadGame(storage); expect(r.ok).toBe(true); return r.state; };

  it('a saved project id still leads back to the project', () => {
    const { s, p, projectId } = company();
    p.assignment = job('project', projectId);
    timeOff(s, p);
    s.flags[`returnTo_${p.id}`] = projectId;
    const loaded = reload(s);
    const same = loaded.staff.find((x) => x.id === p.id);
    expect(jobAfterLeave(loaded, same)).toEqual(job('project', projectId));
    untilBack(loaded, same);
    expect(same.assignment).toEqual(job('project', projectId));
  });

  it('someone away with nothing saved takes their usual job', () => {
    const { s, p } = company();
    p.assignment = job('oversight');
    timeOff(s, p);
    delete s.flags[`returnTo_${p.id}`];
    const loaded = reload(s);
    const same = loaded.staff.find((x) => x.id === p.id);
    untilBack(loaded, same);
    expect(same.assignment).toEqual(defaultAssignment(same));
  });

  it('leave booked by an older build remembers the job once it starts', () => {
    const { s, p } = company();
    s.flags.leaveBooked = { [p.id]: { weeks: 2, label: 'Time off', backToProject: true } };
    s.flags.vacationDue = Object.fromEntries(s.staff.map((x) => [x.id, 1e6]));
    p.assignment = job('oversight');
    const loaded = reload(s);
    const same = loaded.staff.find((x) => x.id === p.id);
    vacationSystem(makeCtx(loaded));
    expect(jobAfterLeave(loaded, same)).toEqual(job('oversight'));
  });
});
