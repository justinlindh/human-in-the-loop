import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { dispatch, restOptions, tick, weeksToBurnout } from '../../src/sim/index.js';
import { getSystems, makeCtx } from '../../src/sim/registry.js';
import { assertFinite, runBot } from '../../src/sim/bots.js';
import { game, addStaff, addProduct, snapshot, oldTraining } from './helpers.js';

const on = (type, targetId = null) => ({ type, targetId });

function company() {
  const s = game(1);
  s.week = 60;
  s.cash = 500000;
  s.staff = [];
  s.modifiers = [];
  for (const fn of Object.keys(s.automation)) s.automation[fn].level = 0;
  return s;
}
const person = (s, role = 'engineer', seniority = 'mid', over = {}) => {
  const p = addStaff(s, role, seniority, { mood: 'ok', remote: false, traits: [], strain: 0, meaning: 80, assignment: on('maintenance'), ...over });
  (s.flags.vacationDue ??= {})[p.id] = s.week + 500;
  return p;
};
const project = (s, over = {}) => {
  const j = { id: `j${s.nextId++}`, kind: 'new', name: 'Legalese', category: 'email', angle: 'faster', size: 'medium', pointsNeeded: 1000, progress: 0,
    stats: { features: 0, polish: 0, reliability: 0, novelty: 0 }, productId: null, startedWeek: s.week, bankedHype: 0, agentEffort: 0, ...over };
  s.projects.push(j);
  return j;
};
const outage = (s, productId, weeks = 0) => { s.outage = { productId, kind: 'infra', severity: 2, weeks, unrecoverable: false }; };

// One week of the systems that move a person's energy and meaning, as tick() runs them.
const MOVES = ['work', 'products', 'vacation', 'sick-leave', 'strain', 'meaning', 'booked-leave', 'staff-upkeep'];
function week(s) {
  const ctx = makeCtx(s);
  for (const sys of getSystems()) if (MOVES.includes(sys.name)) sys.fn(ctx);
  if (s.outage) s.outage.weeks++;
  s.week++;
}
// What really happens: the weeks until this person's mood is burnout, or null after `limit`.
function played(s, id, limit = B.rest.forecastWeeks) {
  const x = structuredClone(s);
  for (let n = 1; n <= limit; n++) {
    week(x);
    if (x.staff.find((p) => p.id === id).mood === 'burnout') return n;
  }
  return null;
}

describe('weeksToBurnout', () => {
  it('counts the weeks the game takes to exhaust someone, and changes nothing', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid', { strain: 70 });
    s.policies.crunch = true;
    const before = snapshot(s);
    const out = weeksToBurnout(s, p.id);
    expect(snapshot(s)).toBe(before);
    expect(out.why).toBe('tired');
    expect(out.weeks).toBeGreaterThan(0);
    expect(out.weeks).toBe(played(s, p.id));
  });

  it('says it is the meaning when that runs out first', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid', { meaning: 17 });
    for (let i = 0; i < 60; i++) person(s);
    s.modifiers.push({ key: 'meaningRecovery', value: -5, untilWeek: s.week + 100, label: 'Gloom' });
    const out = weeksToBurnout(s, p.id);
    expect(out.why).toBe('meaning');
    expect(out.weeks).toBe(played(s, p.id));
  });

  it('is 0 for someone burnt out now, with what it was', () => {
    const s = company();
    const tired = person(s, 'engineer', 'mid', { mood: 'burnout', strain: 70 });
    const empty = person(s, 'engineer', 'mid', { mood: 'burnout', meaning: 10 });
    expect(weeksToBurnout(s, tired.id)).toEqual({ weeks: 0, why: 'tired' });
    expect(weeksToBurnout(s, empty.id)).toEqual({ weeks: 0, why: 'meaning' });
  });

  it('is null for someone away, someone who is fine and someone who is gone', () => {
    const s = company();
    const away = person(s, 'engineer', 'mid', { mood: 'away', strain: 84, assignment: on('sabbatical'), sabbaticalWeeksLeft: 2 });
    const fine = person(s);
    expect(weeksToBurnout(s, away.id)).toBe(null);
    expect(weeksToBurnout(s, fine.id)).toBe(null);
    expect(weeksToBurnout(s, 'nobody')).toBe(null);
  });

  it('looks 8 weeks ahead and no further', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid');
    s.policies.crunch = true;
    const real = new Set();
    for (p.strain = 84; p.strain >= 40; p.strain--) {
      const weeks = played(s, p.id, 26);
      real.add(weeks);
      expect(weeksToBurnout(s, p.id)?.weeks ?? null).toBe(weeks <= 8 ? weeks : null);
    }
    expect([...real]).toEqual(expect.arrayContaining([1, 8, 9]));
  });

  it('lets a push end', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid', { strain: 45 });
    s.modifiers.push({ key: 'output', value: 0.2, untilWeek: s.week + 4, label: 'Big push' });
    expect(weeksToBurnout(s, p.id)).toBe(null);
    s.modifiers[0].untilWeek = s.week + 100;
    expect(weeksToBurnout(s, p.id).weeks).toBe(played(s, p.id));
  });

  it('stops an outage tiring people after its on-call weeks', () => {
    const s = company();
    const prod = addProduct(s, { customers: 10 });
    const p = person(s, 'engineer', 'mid', { strain: 72 });
    outage(s, prod.id, 0);
    expect(weeksToBurnout(s, p.id)?.weeks ?? null).toBe(played(s, p.id));
    p.strain = 76;
    expect(weeksToBurnout(s, p.id).weeks).toBe(played(s, p.id));
    outage(s, prod.id, B.strainOnCallWeeks);
    expect(weeksToBurnout(s, p.id)).toBe(null);
  });

  it('counts a vacation that falls due, and one that has to wait', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid', { strain: 60 });
    s.modifiers.push({ key: 'output', value: 0.12, untilWeek: s.week + 100, label: 'Big push' });
    const without = weeksToBurnout(s, p.id).weeks;
    s.flags.vacationDue[p.id] = s.week + 2;
    const rested = weeksToBurnout(s, p.id);
    expect(rested?.weeks ?? null).toBe(played(s, p.id));
    expect(rested?.weeks ?? 99).toBeGreaterThan(without);
    s.modifiers = [];
    s.policies.crunch = true;
    s.flags.vacationDue[p.id] = s.week + 1;
    expect(weeksToBurnout(s, p.id)?.weeks ?? null).toBe(played(s, p.id));
  });

  describe('with the old programs', () => {
    oldTraining();

    it('counts leave that is booked for after a workshop', () => {
      const s = company();
      const p = person(s, 'engineer', 'mid', { strain: 78 });
      s.policies.crunch = true;
      dispatch(s, { type: 'train', staffId: p.id, program: 'workshop', focus: 'features' });
      const without = weeksToBurnout(s, p.id).weeks;
      dispatch(s, { type: 'timeOff', staffId: p.id });
      expect(weeksToBurnout(s, p.id)).toBe(null);
      const keep = B.rest.forecastWeeks;
      B.rest.forecastWeeks = 26;
      try {
        const out = weeksToBurnout(s, p.id);
        expect(out.weeks).toBe(played(s, p.id));
        expect(out.weeks).toBeGreaterThan(without);
      } finally { B.rest.forecastWeeks = keep; }
    });
  });
});

describe('restOptions', () => {
  const kinds = (list) => list.map((x) => x.kind);
  const pick = (list, kind) => list.find((x) => x.kind === kind);

  it('offers what the game takes now, in order, and changes nothing', () => {
    const s = company();
    s.policies.sabbatical = true;
    addProduct(s, { customers: 100000 });
    const j = project(s);
    const p = person(s, 'engineer', 'senior', { strain: 75, assignment: on('project', j.id) });
    s.policies.crunch = true;
    const before = snapshot(s);
    const out = restOptions(s, p.id);
    expect(snapshot(s)).toBe(before);
    assertFinite(out);
    expect(kinds(out)).toEqual(['off', 'job', 'sabbatical']);
    for (const x of out) {
      expect(Object.keys(x).sort()).toEqual(['action', 'change', 'cost', 'kind', 'label', 'worse']);
      expect(Object.keys(x.cost).sort()).toEqual(['cash', 'startsIn', 'weeksAway']);
      for (const c of x.change) expect(Object.keys(c).sort()).toEqual(['from', 'label', 'to', 'unit']);
      for (const c of x.worse) expect(Object.keys(c).sort()).toEqual(['from', 'label', 'project', 'to', 'unit']);
      expect(x.change[0].label).toBe(x.kind === 'job' ? 'Energy a week' : 'Energy');
      const copy = JSON.parse(before);
      expect(dispatch(copy, x.action).ok).toBe(true);
      expect(s.cash - copy.cash).toBe(x.cost.cash);
    }
  });

  it('offers a sabbatical once there is room and the policy is on', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid', { strain: 75 });
    expect(kinds(restOptions(s, p.id))).toEqual(['off']);
    s.policies.sabbatical = true;
    const out = restOptions(s, p.id);
    expect(kinds(out)).toEqual(['off', 'sabbatical']);
    expect(pick(out, 'sabbatical').cost).toEqual({ cash: 0, weeksAway: B.sabbaticalWeeks, startsIn: 0 });
    expect(dispatch(s, pick(out, 'sabbatical').action).ok).toBe(true);
  });

  it('gives the energy and meaning they really come back with', () => {
    const s = company();
    s.policies.sabbatical = true;
    const p = person(s, 'engineer', 'mid', { strain: 90, mood: 'burnout', meaning: 30 });
    for (const x of restOptions(s, p.id)) {
      const copy = structuredClone(s);
      dispatch(copy, x.action);
      const q = copy.staff[0];
      let n = 0;
      while (q.mood === 'away') { week(copy); n++; }
      expect(n).toBe(x.cost.weeksAway + x.cost.startsIn);
      expect(x.change[0]).toEqual({ label: 'Energy', from: 10, to: Math.round(100 - q.strain), unit: 'points' });
      expect(x.change[1]).toEqual({ label: 'Meaning', from: 30, to: Math.round(q.meaning), unit: 'points' });
    }
  });

  describe('with the old programs', () => {
    oldTraining();

    it('offers a course before a sabbatical', () => {
      const s = company();
      const p = person(s, 'engineer', 'mid', { strain: 75 });
      expect(kinds(restOptions(s, p.id))).toEqual(['off', 'course']);
      s.policies.sabbatical = true;
      expect(kinds(restOptions(s, p.id))).toEqual(['off', 'course', 'sabbatical']);
    });

    it('leaves the course out when it is too dear or too soon after the last one', () => {
      const s = company();
      const p = person(s, 'engineer', 'mid', { strain: 75 });
      s.cash = 100;
      expect(kinds(restOptions(s, p.id))).toEqual(['off']);
      s.cash = 500000;
      p.trainedWeek = s.week - 1;
      expect(kinds(restOptions(s, p.id))).toEqual(['off']);
    });

    it('waits for a workshop to finish, and offers no second leave once one is booked', () => {
      const s = company();
      s.policies.sabbatical = true;
      const p = person(s, 'engineer', 'mid', { strain: 70 });
      dispatch(s, { type: 'train', staffId: p.id, program: 'workshop', focus: 'features' });
      const out = restOptions(s, p.id);
      expect(kinds(out)).toEqual(['off', 'sabbatical']);
      const off = pick(out, 'off');
      expect(off.cost).toEqual({ cash: 0, weeksAway: B.timeOffWeeks, startsIn: 2 });
      dispatch(s, off.action);
      expect(kinds(restOptions(s, p.id))).toEqual([]);
      for (let i = 0; i < off.cost.startsIn + off.cost.weeksAway; i++) week(s);
      expect(p.mood).not.toBe('away');
      expect(off.change[0].to).toBe(Math.round(100 - p.strain));
    });

    it('time off booked behind a workshop comes before sick leave', () => {
      const s = company();
      const p = person(s, 'engineer', 'mid', { strain: 95, mood: 'burnout', meaning: 50 });
      s.flags.wornOutWeeks = { [p.id]: B.sickLeave.after };
      dispatch(s, { type: 'train', staffId: p.id, program: 'workshop', focus: 'features' });
      const off = pick(restOptions(s, p.id), 'off');
      expect(off.cost.startsIn).toBeGreaterThan(0);
      dispatch(s, off.action);
      for (let i = 0; i < off.cost.startsIn; i++) week(s);
      week(s);
      expect(s.flags[`awayFor_${p.id}`]).toBe('Time off');
      for (let i = 1; i < off.cost.weeksAway; i++) week(s);
      expect(p.mood).not.toBe('away');
      expect(off.change.map((c) => c.to)).toEqual([Math.round(100 - p.strain), Math.round(p.meaning)]);
    });
  });

  it('offers the job that saves the most energy, and only from 1 a week', () => {
    const s = company();
    addProduct(s, { customers: 100000 });
    const j = project(s);
    const p = person(s, 'engineer', 'mid', { strain: 75, assignment: on('project', j.id) });
    s.policies.crunch = true;
    const job = pick(restOptions(s, p.id), 'job');
    expect(job.action).toMatchObject({ type: 'assign', staffId: p.id });
    expect(['project', 'maintenance']).not.toContain(job.action.assignment.type);
    expect(job.change[0].to - job.change[0].from).toBeGreaterThanOrEqual(B.rest.jobSaves);
    expect(job.cost).toEqual({ cash: 0, weeksAway: 0, startsIn: 0 });

    const idle = person(s, 'engineer', 'mid', { strain: 75, assignment: on('idle') });
    expect(pick(restOptions(s, idle.id), 'job')).toBeUndefined();
  });

  it('shows what a job does to their energy each week, as the game plays it', () => {
    const s = company();
    const j = project(s);
    addProduct(s, { customers: 10 });
    const p = person(s, 'engineer', 'mid', { strain: 50,assignment: on('project', j.id) });
    person(s, 'engineer', 'junior', { name: 'Ana Lima' });
    s.policies.crunch = true;
    const job = pick(restOptions(s, p.id), 'job');
    const after = (copy) => { const q = copy.staff[0]; const was = q.strain; week(copy); return Math.round(10 * (was - q.strain)) / 10; };
    expect(job.change[0].from).toBeCloseTo(after(structuredClone(s)), 5);
    const moved = structuredClone(s);
    dispatch(moved, job.action);
    expect(job.change[0].to).toBeCloseTo(after(moved), 5);
    expect(job.change.slice(1).every((c) => c.label === 'Meaning a week')).toBe(true);
  });

  it('counts the weeks a project loses while they are away, and none when it barely matters', () => {
    const s = company();
    s.policies.sabbatical = true;
    const j = project(s, { pointsNeeded: 60 });
    const p = person(s, 'engineer', 'mid', { strain: 40, assignment: on('project', j.id) });
    const out = restOptions(s, p.id);
    let off = pick(out, 'off');
    const line = off.worse.find((c) => c.label === 'Weeks left on Legalese');
    expect(line.to - line.from).toBe(B.timeOffWeeks);
    // They come back from a sabbatical to their usual job, so nobody finishes this one.
    expect(line.project).toEqual({ id: j.id, name: 'Legalese', stops: false });
    expect(pick(out, 'sabbatical').worse).toContainEqual({ label: 'People on Legalese', from: 1, to: 0, unit: 'count', project: { id: j.id, name: 'Legalese', stops: true } });

    person(s, 'engineer', 'mid', { assignment: on('project', j.id) });
    off = pick(restOptions(s, p.id), 'off');
    const shared = off.worse.find((c) => c.label === 'Weeks left on Legalese');
    expect(shared ? shared.to - shared.from : 0).toBeLessThan(B.timeOffWeeks);
    expect(off.worse.some((c) => c.label.startsWith('People on'))).toBe(false);
  });

  it('shows the cover that drops while they are away', () => {
    const s = company();
    addProduct(s, { customers: 100000 });
    const p = person(s, 'engineer', 'senior', { strain: 75 });
    const off = pick(restOptions(s, p.id), 'off');
    expect(off.worse).toContainEqual(expect.objectContaining({ label: 'Maintenance covered', to: 0, unit: 'pct', project: null }));
  });

  it('says which project a lighter job would slow down, and which it would stop', () => {
    const s = company();
    addProduct(s, { customers: 100000 });
    const j = project(s, { pointsNeeded: 60 });
    const p = person(s, 'engineer', 'mid', { strain: 75, assignment: on('project', j.id) });
    s.policies.crunch = true;
    const lines = () => pick(restOptions(s, p.id), 'job').worse.filter((c) => c.project);
    expect(lines()).toEqual([{ label: 'People on Legalese', from: 1, to: 0, unit: 'count', project: { id: j.id, name: 'Legalese', stops: true } }]);
    person(s, 'engineer', 'mid', { assignment: on('project', j.id) });
    const [slow, ...more] = lines();
    expect(more).toEqual([]);
    expect(slow).toMatchObject({ label: 'Weeks left on Legalese', project: { id: j.id, name: 'Legalese', stops: false } });
    expect(slow.to).toBeGreaterThan(slow.from);
  });

  it('counts the fresh ideas someone on a hard problem gives the projects', () => {
    const s = company();
    // They come back to the hard problem, so this is a size where two weeks without their ideas costs a whole week.
    const j = project(s, { pointsNeeded: 70 });
    person(s, 'engineer', 'mid', { assignment: on('project', j.id) });
    const p = person(s, 'engineer', 'senior', { strain: 75, assignment: on('hardProblem') });
    const off = pick(restOptions(s, p.id), 'off');
    const slow = off.worse.find((c) => c.project?.id === j.id);
    expect(slow.project.stops).toBe(false);
    const ships = (copy) => { let n = 0; while (copy.projects.length && n < 99) { tick(copy); copy.pendingDecision = null; n++; } return n; };
    const away = structuredClone(s);
    dispatch(away, off.action);
    expect(ships(away)).toBeGreaterThan(ships(structuredClone(s)));
  });

  it('is empty for someone away or gone', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid', { mood: 'away', assignment: on('sabbatical'), sabbaticalWeeksLeft: 2 });
    expect(restOptions(s, p.id)).toEqual([]);
    expect(restOptions(s, 'nobody')).toEqual([]);
  });

  it('holds for everyone through whole games', () => {
    for (const bot of ['sensible', 'recklessHumans']) {
      runBot(bot, 3, 200, {
        onWeek: (s) => {
          if (s.week % 20) return;
          const before = snapshot(s);
          for (const p of s.staff) {
            const w = weeksToBurnout(s, p.id);
            if (w) expect(w.weeks).toBeLessThanOrEqual(B.rest.forecastWeeks);
            const out = restOptions(s, p.id);
            assertFinite(out);
            expect(out.length).toBeLessThanOrEqual(3);
            for (const x of out) expect(dispatch(JSON.parse(before), x.action).ok).toBe(true);
          }
          expect(snapshot(s)).toBe(before);
        },
      });
    }
  });
});
