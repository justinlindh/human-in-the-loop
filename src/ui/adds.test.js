import { describe, expect, it } from 'vitest';
import { addsOf, addsScale } from './adds.js';
import { createGame } from '../sim/index.js';

const skills = { features: 50, polish: 50, reliability: 50, novelty: 50 };
const game = () => {
  const s = createGame({ seed: 3 });
  const base = s.staff[0];
  s.staff = ['engineer', 'designer', 'marketer', 'security', 'support', 'sales'].map((role) => ({
    ...structuredClone(base), id: role, role, founder: false, level: 5, seniority: 'mid', skills: { ...skills },
    traits: [], mood: 'ok', remote: false, assignment: { type: 'idle', targetId: null },
  }));
  return s;
};
const said = (s, id) => addsOf(s, s.staff.find((p) => p.id === id)).map((a) => `${a.stat.id}:${a.dots}`);

describe('what a person adds to a project', () => {
  it('names a salesperson as hardly helping and a security engineer as adding reliability', () => {
    const s = game();
    expect(said(s, 'sales')).toEqual([]);
    expect(said(s, 'security')).toEqual(['reliability:3']);
  });

  it('gives the two strongest parts, strongest first', () => {
    const s = game();
    expect(said(s, 'designer')).toEqual(['polish:3', 'novelty:2']);
    expect(said(s, 'engineer').map((x) => x.split(':')[0])).toEqual(['features', 'reliability']);
  });

  it('counts a founder who does not build as the sim does', () => {
    const s = game();
    s.staff.find((p) => p.id === 'sales').founder = true;
    expect(said(s, 'sales').length).toBeGreaterThan(0);
  });

  it('changes nothing', () => {
    const s = game();
    const before = JSON.stringify(s);
    addsScale(s);
    said(s, 'engineer');
    expect(JSON.stringify(s)).toBe(before);
  });
});
