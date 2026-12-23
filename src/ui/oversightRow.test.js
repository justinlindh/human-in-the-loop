import { describe, it, expect } from 'vitest';
import { needList, standing, comesBack } from './needs.js';
import { game, addStaff } from '../../tests/sim/helpers.js';
import { B } from '../sim/balance.js';
import { rogueRisk } from '../sim/incidents.js';

function agents() {
  const s = game(1);
  s.era = { ...s.era, id: 'agents' };
  for (const fn of Object.keys(s.automation)) s.automation[fn] = { level: 1, model: 'chatgbt' };
  return s;
}
const risk = (s) => Object.keys(s.automation).reduce((a, fn) => a + rogueRisk(s, fn), 0);
const row = (s, opts) => needList(s, opts).find((n) => n.key === 'oversight');

describe('nobody is checking the agents', () => {
  it('has a row once agents run unchecked, with a pick list behind it', () => {
    const s = agents();
    expect(risk(s)).toBeGreaterThanOrEqual(B.needsYou.oversightRisk);
    expect(row(s)).toMatchObject({ text: 'Nobody is checking the agents', verb: 'Pick someone', go: ['pick', 'oversight'] });
    expect(row(s).urgent).toBeFalsy();
  });

  it('goes once someone is on the job', () => {
    const s = agents();
    addStaff(s, 'engineer', 'mid', { assignment: { type: 'oversight', targetId: null } });
    expect(row(s)).toBeUndefined();
    expect(standing(s).has('oversight')).toBe(false);
  });

  it('has no row while the one on the job is away and coming back to it', () => {
    const s = agents();
    const p = addStaff(s, 'engineer', 'mid', { assignment: { type: 'idle', targetId: null }, mood: 'away' });
    s.flags[`returnTo_${p.id}`] = { type: 'oversight', targetId: null };
    expect(row(s)).toBeUndefined();
    expect(standing(s).has('oversight')).toBe(false);
  });

  it('has the row while someone away comes back to other work', () => {
    const s = agents();
    addStaff(s, 'engineer', 'mid', { assignment: { type: 'idle', targetId: null }, mood: 'away' });
    expect(row(s)).toBeDefined();
  });

  it('has no row before there are agents, or with none running', () => {
    const s = agents();
    s.era = { ...s.era, id: 'chatgbt' };
    expect(row(s)).toBeUndefined();
    const idle = game(1);
    idle.era = { ...idle.era, id: 'agents' };
    expect(row(idle)).toBeUndefined();
  });

  it('stays left until it is solved, then comes back', () => {
    const s = agents();
    expect(row(s, { left: (k) => k === 'oversight' })).toBeUndefined();
    expect(standing(s).has('oversight')).toBe(true);
    expect(comesBack('oversight')).toBe(true);
  });
});
