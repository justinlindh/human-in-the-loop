import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { jobSuggestions, dispatch } from '../../src/sim/index.js';
import { assertFinite, runBot } from '../../src/sim/bots.js';
import { supportLoad } from '../../src/sim/products.js';
import { game, addStaff, addProduct, snapshot } from './helpers.js';

const IDLE = { type: 'idle', targetId: null };
const ORDER = ['run', 'build', 'people'];

function company() {
  const s = game(1);
  s.week = 60;
  s.cash = 500000;
  s.staff = [];
  for (const fn of Object.keys(s.automation)) s.automation[fn].level = 0;
  return s;
}
const person = (s, role = 'engineer', seniority = 'mid', over = {}) => addStaff(s, role, seniority,
  { mood: 'ok', remote: false, traits: [], strain: 0, meaning: 80, assignment: IDLE, ...over });
const project = (s, over = {}) => {
  const j = { id: `j${s.nextId++}`, kind: 'new', name: 'Legalese', category: 'email', angle: 'faster', size: 'medium', pointsNeeded: 1000, progress: 0,
    stats: { features: 0, polish: 0, reliability: 0, novelty: 0 }, productId: null, startedWeek: s.week, bankedHype: 0, agentEffort: 0, ...over };
  s.projects.push(j);
  return j;
};
const types = (list) => list.map((x) => x.assignment.type);

describe('jobSuggestions', () => {
  it('suggests one job from each group, in the group order, ready for the assign action', () => {
    const s = company();
    const p = person(s, 'engineer', 'senior');
    person(s, 'engineer', 'junior', { name: 'Ana Lima', assignment: { type: 'support', targetId: null } });
    addProduct(s, { customers: 9000 });
    const j = project(s);
    const before = snapshot(s);
    const out = jobSuggestions(s, p.id);
    expect(snapshot(s)).toBe(before);
    assertFinite(out);
    expect(out.map((x) => x.group)).toEqual(ORDER);
    expect(types(out)).toEqual(['support', 'project', 'mentor']);
    expect(out[1].assignment).toEqual({ type: 'project', targetId: j.id });
    for (const x of out) {
      expect(Object.keys(x).sort()).toEqual(['assignment', 'change', 'group', 'label', 'worse']);
      expect(x.change.length).toBeGreaterThan(0);
      for (const c of [...x.change, ...x.worse]) {
        expect(Object.keys(c).sort()).toEqual(['from', 'label', 'to', 'unit']);
        expect(c.from).not.toBe(c.to);
      }
      expect(`${x.label} ${x.change.map((c) => c.label).join(' ')}`).not.toMatch(/best|recommend|should/i);
      expect(dispatch(JSON.parse(before), { type: 'assign', staffId: p.id, assignment: x.assignment }).ok).toBe(true);
    }
  });

  it('shows the change the job makes: upkeep covered, weeks left, how fast a junior learns', () => {
    const s = company();
    const p = person(s, 'engineer', 'senior');
    person(s, 'engineer', 'junior', { name: 'Ana Lima' });
    addProduct(s, { customers: 100000 });
    s.automation.support.level = supportLoad(s).need / B.autoSupportHours;
    const j = project(s);
    let out = jobSuggestions(s, p.id);
    expect(out[0]).toMatchObject({ label: 'Maintenance', worse: [] });
    expect(out[0].change).toEqual([{ label: 'Maintenance covered', from: 0, to: expect.any(Number), unit: 'pct' }]);
    expect(out[1].label).toBe('Build Legalese');
    expect(out[1].change).toEqual([{ label: 'People on Legalese', from: 0, to: 1, unit: 'count' }]);
    expect(out[2].label).toBe('Mentor Ana');
    expect(out[2].change[0]).toMatchObject({ from: 100, unit: 'pct' });
    expect(out[2].change[0].to).toBeGreaterThan(100);
    person(s, 'engineer', 'mid', { assignment: { type: 'project', targetId: j.id } });
    out = jobSuggestions(s, p.id);
    const weeks = out.find((x) => x.assignment.type === 'project').change[0];
    expect(weeks.label).toBe('Weeks left on Legalese');
    expect(weeks.to).toBeLessThan(weeks.from);
  });

  it('picks the job in a group with the biggest gap between what is needed and what is covered', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid');
    addProduct(s, { customers: 9000 });
    person(s, 'engineer', 'senior', { assignment: { type: 'maintenance', targetId: null } });
    expect(jobSuggestions(s, p.id).find((x) => x.group === 'run').assignment.type).toBe('support');
  });

  it('puts support first while it is short, however much more upkeep needs someone', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid', { founder: true });
    person(s, 'engineer', 'junior', { name: 'Ana Lima', assignment: { type: 'support', targetId: null } });
    addProduct(s, { customers: 9000 });
    project(s);
    const { have, need } = supportLoad(s);
    s.automation.support.level = 0.9 * (need - have) / B.autoSupportHours;
    expect(supportLoad(s).have).toBeLessThan(need);
    const out = jobSuggestions(s, p.id);
    expect(types(out)).toEqual(['support', 'project', 'mentor']);
    expect(out[0].change[0].label).toBe('Tickets covered');
  });

  it('keeps the widest gap first once support is covered', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid', { founder: true });
    addProduct(s, { customers: 9000 });
    project(s);
    s.automation.support.level = supportLoad(s).need / B.autoSupportHours;
    const out = types(jobSuggestions(s, p.id));
    expect(out[0]).toBe('maintenance');
    expect(out).not.toContain('support');
  });

  it('suggests nothing that would change nothing, and fewer than three when fewer would help', () => {
    const s = company();
    const p = person(s);
    expect(jobSuggestions(s, p.id)).toEqual([]);
    // A designer on maintenance fixes nothing, so it is never suggested to one.
    const d = person(s, 'designer');
    addProduct(s, { customers: 20000 });
    expect(types(jobSuggestions(s, d.id))).not.toContain('maintenance');
    // An outage is fixed by whoever knows the systems, wherever they are assigned.
    s.outage = { productId: s.products[0].id, kind: 'ransomware', severity: 4, weeks: 1, responderIds: [], unrecoverable: false };
    expect(jobSuggestions(s, p.id).every((x) => x.assignment.type !== 'outage')).toBe(true);
  });

  it('fills an empty group from another, still in group order', () => {
    const s = company();
    const p = person(s, 'engineer', 'mid');
    addProduct(s, { customers: 60000 });
    const out = jobSuggestions(s, p.id);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((x) => x.group === 'run')).toBe(true);
    expect(new Set(types(out)).size).toBe(out.length);
  });

  it('keeps marketing away from a product already hyped past what it delivers', () => {
    const s = company();
    const p = person(s, 'marketer');
    const product = addProduct(s, { customers: 10, score: 7, hype: 10 });
    expect(types(jobSuggestions(s, p.id))).toContain('marketing');
    Object.assign(product, { score: 3, hype: 70 });
    expect(types(jobSuggestions(s, p.id))).not.toContain('marketing');
  });

  it('offers a sabbatical only to someone worn out, and only once the program is on', () => {
    const s = company();
    const p = person(s, 'support', 'mid', { strain: 80 });
    expect(types(jobSuggestions(s, p.id))).not.toContain('sabbatical');
    s.policies.sabbatical = true;
    expect(jobSuggestions(s, p.id).find((x) => x.assignment.type === 'sabbatical').change[0]).toMatchObject({ label: 'Energy', from: 20, to: 100 });
    p.strain = 5;
    expect(types(jobSuggestions(s, p.id))).not.toContain('sabbatical');
  });

  it('says what gets worse when someone would leave a job that needs them', () => {
    const s = company();
    addProduct(s, { customers: 60000 });
    const j = project(s);
    const p = person(s, 'engineer', 'mid', { assignment: { type: 'project', targetId: j.id } });
    const m = jobSuggestions(s, p.id).find((x) => x.assignment.type === 'maintenance');
    expect(m.worse).toEqual([{ label: 'People on Legalese', from: 1, to: 0, unit: 'count' }]);
    expect(jobSuggestions(s, p.id).some((x) => x.assignment.targetId === j.id)).toBe(false);
  });

  it('has nothing for someone away or unknown', () => {
    const s = company();
    addProduct(s, { customers: 60000 });
    expect(jobSuggestions(s, 'nope')).toEqual([]);
    expect(jobSuggestions(s, person(s, 'engineer', 'mid', { mood: 'away' }).id)).toEqual([]);
  });

  it('stays valid, legal and finite through whole games', () => {
    for (const startEra of [undefined, 'preinternet', 'agents']) {
      runBot('balanced', 2, 400, { founding: { startEra }, onWeek: (s) => {
        if (s.week % 9 || s.gameOver) return;
        for (const p of s.staff) {
          const out = jobSuggestions(s, p.id);
          assertFinite(out);
          expect(out.length).toBeLessThanOrEqual(B.jobs.shown);
          const at = out.map((x) => ORDER.indexOf(x.group));
          expect(at).toEqual([...at].sort((a, b) => a - b));
          for (const x of out) expect(x.change.length, x.label).toBeGreaterThan(0);
        }
      } });
    }
  });
});
