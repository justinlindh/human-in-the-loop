import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { choresSystem } from '../../src/sim/chores.js';
import { dropFromCrews } from '../../src/sim/release-crew.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addProduct, dispatch, tick, makeCtx } from './helpers.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const crews = (s) => s.flags.releaseCrew;
const assign = (s, p, type, targetId = null) => expect(dispatch(s, { type: 'assign', staffId: p.id, assignment: { type, targetId } })).toMatchObject({ ok: true });

function company() {
  const s = game(3);
  s.cash = 1e7;
  s.week = 60;
  const people = { engineer: addStaff(s, 'engineer', 'mid'), designer: addStaff(s, 'designer', 'mid'), marketer: addStaff(s, 'marketer', 'mid') };
  return { s, ...people, team: Object.values(people) };
}

// Starts a project, puts the team on it and lands it in the current week. Returns the product, if it has one.
function land(s, team, action) {
  expect(dispatch(s, { type: 'startProject', ...action })).toMatchObject({ ok: true });
  const j = s.projects.at(-1);
  for (const p of s.staff) if (p.assignment.targetId === j.id && !team.includes(p)) p.assignment = { type: 'idle', targetId: null };
  for (const p of team) p.assignment = { type: 'project', targetId: j.id };
  j.progress = j.pointsNeeded;
  projectsSystem(makeCtx(s));
  expect(s.projects).not.toContain(j);
  return s.products.find((p) => p.id === action.productId) ?? s.products.at(-1);
}
const NEW = { kind: 'new', name: 'Inboxly', category: 'notes', angle: 'web', size: 'small' };
const ids = (people) => people.map((p) => p.id).sort();

describe('issue #3400: the crew of a release', () => {
  it('waits crewBreatherWeeks before it counts as having nothing to do', () => {
    expect(B.needsYou.crewBreatherWeeks).toBe(3);
  });

  it('is remembered for a launch and for a new version, whatever job each of them falls back to', () => {
    const { s, team, designer, engineer } = company();
    expect(crews(s)).toBeUndefined();
    const p = land(s, team, NEW);
    expect(engineer.assignment.type).toBe('maintenance');
    expect(designer.assignment.type).toBe('idle');
    expect(crews(s)[p.id].slice().sort()).toEqual(ids(team));
    land(s, [designer], { kind: 'update', productId: p.id });
    expect(crews(s)).toEqual({ [p.id]: [designer.id] });
  });

  it('is not kept for work that ships nothing', () => {
    const { s, team } = company();
    const p = addProduct(s, { name: 'Summarizzle', migrationDueWeek: 70 });
    land(s, team, { kind: 'migration', productId: p.id, model: 'clod' });
    expect(crews(s)).toBeUndefined();
  });

  it('loses whoever gets another job, at once, and for good', () => {
    const { s, team, designer, engineer, marketer } = company();
    const p = land(s, team, NEW);
    assign(s, designer, 'maintenance');
    expect(crews(s)[p.id].slice().sort()).toEqual(ids([engineer, marketer]));
    assign(s, designer, 'idle');
    expect(crews(s)[p.id]).not.toContain(designer.id);
  });

  it('keeps somebody who is idle, on their usual job or away', () => {
    const { s, team, designer, engineer } = company();
    const p = land(s, team, NEW);
    assign(s, engineer, 'idle');
    assign(s, engineer, 'maintenance');
    s.policies.sabbatical = true;
    assign(s, designer, 'sabbatical');
    expect(designer.mood).toBe('away');
    tick(s);
    expect(crews(s)[p.id].slice().sort()).toEqual(ids(team));
  });

  describe('with the office doing the chores', () => {
    beforeEach(() => { B.pace.enabled = true; });
    afterEach(() => { B.pace.enabled = false; });
    const chores = (s) => { choresSystem(makeCtx(s)); dropFromCrews(s); };

    it('keeps whoever the office sends to a job, until the player gives them another', () => {
      const { s, designer, engineer, marketer } = company();
      const p = land(s, [designer, engineer], NEW);
      p.customers = 50000;
      s.projects = [];
      assign(s, engineer, 'idle');
      s.automation.ops.level = 1e6;
      s.automation.support.level = 0;
      chores(s);
      expect(engineer.assignment.type).toBe('support');
      assign(s, marketer, 'sales');
      expect(crews(s)[p.id].slice().sort()).toEqual(ids([designer, engineer]));
      assign(s, engineer, 'security');
      expect(crews(s)[p.id]).toEqual([designer.id]);
    });

    it('also on a project nobody was on, until that ships something of its own', () => {
      const { s, designer } = company();
      const p = land(s, [designer], NEW);
      expect(dispatch(s, { type: 'startProject', ...NEW, name: 'Planio' })).toMatchObject({ ok: true });
      const j = s.projects.at(-1);
      for (const x of s.staff) if (x !== designer) x.assignment = { type: 'sales', targetId: null };
      designer.assignment = { type: 'idle', targetId: null };
      s.flags.releaseCrew = { [p.id]: [designer.id] };
      chores(s);
      expect(designer.assignment).toEqual({ type: 'project', targetId: j.id });
      expect(crews(s)).toEqual({ [p.id]: [designer.id] });
      j.progress = j.pointsNeeded;
      projectsSystem(makeCtx(s));
      expect(crews(s)).toEqual({ [s.products.at(-1).id]: [designer.id] });
    });
  });

  it('loses whoever leaves the company, and is gone once nobody is left', () => {
    const { s, designer, engineer } = company();
    const p = land(s, [designer, engineer], NEW);
    s.staff = s.staff.filter((x) => x !== engineer);
    tick(s);
    expect(crews(s)[p.id]).toEqual([designer.id]);
    s.staff = s.staff.filter((x) => x !== designer);
    s.pendingDecision = null; // a question on screen would hold the week
    tick(s);
    expect(crews(s)).toEqual({});
  });

  it('moves on with its people when they build something else', () => {
    const { s, team, designer } = company();
    const first = land(s, team, NEW);
    const second = land(s, [designer], { ...NEW, name: 'Planio' });
    expect(crews(s)[second.id]).toEqual([designer.id]);
    expect(crews(s)[first.id]).not.toContain(designer.id);
    expect(crews(s)[first.id]).toHaveLength(2);
  });

  it('comes back with a save, and an older save simply has none', () => {
    const { s, team } = company();
    const p = land(s, team, NEW);
    const storage = memory();
    saveGame(s, storage);
    expect(loadGame(storage).state.flags.releaseCrew).toEqual({ [p.id]: crews(s)[p.id] });
    delete s.flags.releaseCrew;
    saveGame(s, storage);
    const back = loadGame(storage).state;
    expect(crews(back)).toBeUndefined();
    tick(back);
    expect(crews(back)).toBeUndefined();
  });
});
