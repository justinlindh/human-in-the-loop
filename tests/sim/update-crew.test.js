// Who the game suggests for an update with B.falling on (#3457): people who are good at what it needs and can be spared.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dispatch, suggestUpdateCrew } from '../../src/sim/index.js';
import { handleUpdates, suggestedCrew } from '../../src/sim/bots-updates.js';
import { B } from '../../src/sim/balance.js';
import { planWork } from '../../src/sim/work.js';
import { game, addStaff, addProduct } from './helpers.js';

const F = B.falling;
beforeEach(() => { F.enabled = true; });
afterEach(() => { F.enabled = false; });

const job = (type, targetId = null) => ({ type, targetId });
// A product whose biggest problem is its rivals, which an update puts right with features.
function company() {
  const s = game(1);
  s.staff = [];
  Object.assign(s, { cash: 1e6, week: 300 });
  s.automation.engineering.level = s.automation.ops.level = 0;
  const p = addProduct(s, { name: 'Old', customers: 0, launchedWeek: 100, novelty: 0, releaseFreshness: 5, falling: { since: 299, reason: 'age' }, recent: [] });
  const add = (id, features, type, more = {}) => Object.assign(addStaff(s, 'engineer', 'mid', { mood: 'ok', traits: [], assignment: job(type), skills: { features, polish: 50, reliability: 50, novelty: 50 }, ...more }), { id });
  const project = (id, kind, productId = null) => { s.projects.push({ id, kind, name: id, productId, size: 'small', progress: 0, pointsNeeded: 500, points: {}, fix: null }); return id; };
  return { s, p, add, project, crew: () => suggestUpdateCrew(s, p.id) };
}
// Customers that need this share of what maintenance does now.
const need = (s, p, share) => { p.customers = (share * planWork(s).maintenance - B.maintenancePerProduct) / B.maintenancePerCustomer; };

describe('who is ticked', () => {
  it('up to three with 75 or more, the best first, and no fourth', () => {
    const { add, crew } = company();
    for (const [id, x] of [['d', 76], ['b', 90], ['weak', 40], ['a', 95], ['c', 77]]) add(id, x, 'idle');
    expect(crew()).toEqual({ staffIds: ['a', 'b', 'c'], better: [] });
  });

  it('with fewer than two of those, the next best up to two', () => {
    const { s, add, crew } = company();
    add('good', 80, 'idle'); add('low', 30, 'idle'); add('next', 60, 'idle');
    expect(crew().staffIds).toEqual(['good', 'next']);
    s.staff = s.staff.filter((x) => x.id !== 'good');
    expect(crew().staffIds).toEqual(['next', 'low']);
  });

  it('nobody who leaves maintenance short, and an empty crew when that is everybody', () => {
    const { s, p, add, crew } = company();
    add('a', 95, 'maintenance'); add('b', 90, 'maintenance');
    need(s, p, 0.4);
    expect(crew().staffIds).toEqual(['a']);
    need(s, p, 1);
    expect(crew().staffIds).toEqual([]);
    expect(crew().better.map((x) => x.staffId)).toEqual(['a', 'b']);
    add('idle', 20, 'idle');
    expect(crew().staffIds).toEqual(['idle']);
  });

  it('nobody on a project or another job, burnt out, away, on an outage, or who builds nothing', () => {
    const { s, p, add, project, crew } = company();
    add('busy', 99, 'project', { assignment: job('project', project('j', 'new')) });
    add('checks', 98, 'oversight');
    add('burnt', 97, 'idle', { mood: 'burnout' });
    add('away', 96, 'idle', { mood: 'away' });
    add('fixer', 95, 'idle');
    add('seller', 94, 'idle', { role: 'sales' });
    add('free', 30, 'idle');
    s.outage = { productId: p.id, kind: 'bug', severity: 2, weeks: 0, responderIds: ['fixer'] };
    expect(crew().staffIds).toEqual(['free']);
    expect(crew().better).toEqual([
      { staffId: 'busy', value: 99, assignment: job('project', 'j') }, { staffId: 'checks', value: 98, assignment: job('oversight') }]);
  });

  it('by the average of all skills when the update needs none in particular', () => {
    const { s, p, add, project, crew } = company();
    project('up', 'update', p.id);
    s.projects[0].fix = { reason: 'support', stat: null, effort: 0, skill: 0 };
    add('featured', 95, 'idle');
    add('even', 80, 'idle', { skills: { features: 80, polish: 80, reliability: 80, novelty: 80 } });
    add('busy', 90, 'oversight', { skills: { features: 90, polish: 90, reliability: 90, novelty: 90 } });
    expect(crew().staffIds).toEqual(['even', 'featured']);
    expect(crew().better).toEqual([{ staffId: 'busy', value: 90, assignment: job('oversight') }]);
  });
});

describe('who is better', () => {
  it('the three best who beat the best one ticked, but nobody on another update', () => {
    const { add, project, crew } = company();
    add('free', 80, 'idle'); add('free 2', 78, 'idle');
    const build = job('project', project('new', 'new'));
    for (const [id, x] of [['w', 85], ['x', 99], ['y', 90], ['z', 88], ['same', 80]]) add(id, x, 'project', { assignment: { ...build } });
    add('picked', 100, 'project', { assignment: job('project', project('up', 'update', 'other')) });
    expect(crew()).toEqual({ staffIds: ['free', 'free 2'], better: ['x', 'y', 'z'].map((id, i) => ({ staffId: id, value: [99, 90, 88][i], assignment: build })) });
  });
});

describe('the function', () => {
  it('changes nothing, and is null when switched off or for a product that is gone', () => {
    const { s, p, add, crew } = company();
    add('a', 80, 'idle');
    const before = JSON.stringify(s);
    expect(crew().staffIds).toEqual(['a']);
    expect(JSON.stringify(s)).toBe(before);
    expect(suggestUpdateCrew(s, 'nope')).toBeNull();
    F.enabled = false;
    expect(crew()).toBeNull();
    F.enabled = true;
    p.killed = true;
    expect(crew()).toBeNull();
  });
});

describe('the player who updates as usual', () => {
  it('takes that crew, and with nobody to spare waits, or leaves it to the agents', () => {
    const { s, p, add } = company();
    add('a', 95, 'maintenance');
    need(s, p, 1);
    const turn = () => handleUpdates(s, 'balanced', 'usual', dispatch);
    turn();
    expect(s.projects).toEqual([]);
    add('b', 60, 'idle');
    expect(suggestedCrew(s, p)).toEqual(['b']);
    turn();
    expect(s.projects.map((j) => j.kind)).toEqual(['update']);
    expect(s.staff.map((x) => x.assignment.type)).toEqual(['maintenance', 'project']);

    const other = company();
    other.add('a', 95, 'maintenance');
    need(other.s, other.p, 1);
    other.s.automation.engineering.level = 1;
    other.s.staff[0].assignment = job('oversight');
    handleUpdates(other.s, 'balanced', 'usual', dispatch);
    expect([other.s.projects.length, other.s.staff[0].assignment.type]).toEqual([1, 'oversight']);
  });
});
