import { describe, expect, it } from 'vitest';
import { addsOf, addsScale } from './adds.js';
import { createGame } from '../sim/index.js';
import { startPreview } from './panels/startPreview.js';
import { addProduct } from '../../tests/sim/helpers.js';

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

  it('shows support and marketing at least one dot whatever their level or state, and a salesperson none', () => {
    const s = game();
    for (const level of [1, 5, 30]) for (const seniority of ['junior', 'senior']) for (const strain of [0, 90]) {
      for (const p of s.staff) Object.assign(p, { level, seniority, strain, remote: strain > 0 });
      for (const id of ['engineer', 'designer', 'marketer', 'security', 'support']) expect(said(s, id).length, `${id} L${level} ${seniority}`).toBeGreaterThan(0);
      expect(said(s, 'sales')).toEqual([]);
    }
  });

  // An update of one product, with a founder far stronger than the engineer being looked at.
  const update = (others) => {
    const s = game();
    const product = addProduct(s);
    const base = s.staff[0];
    const boss = { ...structuredClone(base), id: 'boss', founder: true, level: 8, seniority: 'senior', skills: { features: 100, polish: 100, reliability: 100, novelty: 100 } };
    const hire = { ...structuredClone(base), id: 'hire', level: 5 };
    s.staff = [boss, hire, ...others(base)];
    return { s, action: { kind: 'update', productId: product.id }, hire };
  };

  it('counts the only free engineer in a company of three', () => {
    const { s, action, hire } = update((base) => [{ ...structuredClone(base), id: 'help', role: 'support', assignment: { type: 'support', targetId: null } }]);
    Object.assign(hire, { level: 1, seniority: 'junior', skills: { features: 20, polish: 20, reliability: 20, novelty: 20 } });
    s.staff[0].assignment = { type: 'maintenance', targetId: null };
    expect(startPreview(s, action, ['hire']).weeks).toBeGreaterThan(0);
    expect(said(s, 'hire')).toEqual(['features:1']);
  });

  it('counts an engineer who brings an update in sooner', () => {
    const { s, action } = update(() => []);
    expect(startPreview(s, action, ['boss', 'hire']).weeks).toBeLessThan(startPreview(s, action, ['boss']).weeks);
    expect(said(s, 'hire').length).toBeGreaterThan(0);
  });

  it('changes nothing', () => {
    const s = game();
    const before = JSON.stringify(s);
    addsScale(s);
    said(s, 'engineer');
    expect(JSON.stringify(s)).toBe(before);
  });
});
