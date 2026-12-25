import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { jobWorth } from '../../src/sim/index.js';
import { assertFinite, runBot } from '../../src/sim/bots.js';
import { maintenanceNeed, salesForce, supportLoad } from '../../src/sim/products.js';
import { oversightProvided, oversightRequired } from '../../src/sim/automation.js';
import { securityPosture } from '../../src/sim/incidents.js';
import { planWork } from '../../src/sim/work.js';
import { marketingSystem, weeklyHype } from '../../src/sim/marketing.js';
import { makeCtx } from '../../src/sim/registry.js';
import { weeklyJoins } from '../../src/sim/jobs.js';
import { game, addStaff, addProduct, snapshot } from './helpers.js';

const TYPES = ['sales', 'marketing', 'support', 'maintenance', 'oversight', 'security'];
const on = (type) => ({ type, targetId: null });

function company() {
  const s = game(1);
  s.week = 300;
  s.cash = 500000;
  s.staff = [];
  s.comprehensionDebt = 0;
  for (const fn of Object.keys(s.automation)) s.automation[fn].level = 0;
  return s;
}
// Everybody at the skill where a job's main skill multiplies by one.
const PAR = { features: 70, polish: 70, reliability: 70, novelty: 70 };
const person = (s, role, type = 'idle', over = {}) => addStaff(s, role, 'mid',
  { mood: 'ok', remote: false, traits: [], strain: 0, meaning: 80, level: 10, skills: { ...PAR }, assignment: on(type), ...over });
const product = (s, over = {}) => addProduct(s, { launchedWeek: 0, customers: 9000, mrr: 60000, ...over });

describe('jobWorth', () => {
  it('has one shape for every job, and changes nothing', () => {
    const s = company();
    product(s);
    s.automation.support.level = 0.5;
    person(s, 'engineer', 'maintenance');
    const before = snapshot(s);
    for (const type of TYPES) {
      const w = jobWorth(s, type);
      expect(Object.keys(w).sort()).toEqual(['enough', 'gain', 'have', 'need', 'type']);
      expect(w.type).toBe(type);
      assertFinite(w);
    }
    expect(snapshot(s)).toBe(before);
  });

  it('is null while a job has no work: nothing on sale, nothing automated, no attacks yet', () => {
    const s = company();
    person(s, 'engineer');
    for (const type of TYPES) expect(jobWorth(s, type)).toBe(null);
    product(s, { launchedWeek: s.week });
    expect(jobWorth(s, 'security')).toBe(null);
    expect(jobWorth(s, 'oversight')).toBe(null);
    expect(jobWorth(s, 'maintenance')).not.toBe(null);
    expect(jobWorth(s, 'nonsense')).toBe(null);
  });

  it.each([
    ['support', 'support', (s) => supportLoad(s).have, (s) => supportLoad(s).need],
    ['maintenance', 'engineer', (s) => planWork(s).maintenance, maintenanceNeed],
    ['oversight', 'engineer', oversightProvided, oversightRequired],
  ])('%s: putting `need` people on it covers it, and one fewer does not', (type, role, have, need) => {
    const s = company();
    product(s, { customers: type === 'maintenance' ? 300000 : 40000 });
    s.projects.push({ id: 'j1', kind: 'new', name: 'Legalese', category: 'email', angle: 'faster', size: 'medium', pointsNeeded: 1000, progress: 0,
      stats: { features: 0, polish: 0, reliability: 0, novelty: 0 }, productId: null, startedWeek: 0, bankedHype: 0, agentEffort: 0 });
    if (type === 'oversight') for (const fn of ['engineering', 'support', 'sales']) s.automation[fn].level = 1;
    person(s, role, type);
    for (let i = 0; i < 30; i++) person(s, role);
    const w = jobWorth(s, type);
    expect(w).toMatchObject({ have: 1, enough: false, gain: { unit: 'pct' } });
    expect(w.need).toBeGreaterThan(1);
    const before = have(s) / need(s);
    const idle = s.staff.filter((p) => p.assignment.type === 'idle');
    idle[0].assignment = on(type);
    expect(w.gain.value).toBeCloseTo(100 * (Math.min(1, have(s) / need(s)) - before), 0);
    for (let i = 1; i < w.need - 1; i++) {
      expect(have(s)).toBeLessThan(need(s));
      expect(jobWorth(s, type).need).toBe(w.need);
      idle[i].assignment = on(type);
    }
    expect(have(s)).toBeGreaterThanOrEqual(need(s));
    expect(jobWorth(s, type)).toMatchObject({ have: w.need, need: w.need, enough: true, gain: null });
    // Two too many still says how many it takes.
    for (const p of idle.slice(w.need, w.need + 2)) p.assignment = on(type);
    expect(jobWorth(s, type)).toMatchObject({ have: w.need + 2, need: w.need, enough: true });
  });

  it('needs nobody where the agents cover it all', () => {
    const s = company();
    product(s);
    s.automation.support.level = supportLoad(s).need / B.autoSupportHours;
    expect(jobWorth(s, 'support')).toEqual({ type: 'support', have: 0, need: 0, enough: true, gain: null });
  });

  it('asks for nobody over a last bit too small to matter', () => {
    const s = company();
    product(s, { customers: 40000 });
    person(s, 'support');
    const full = supportLoad(s).need / B.autoSupportHours;
    s.automation.support.level = 0.995 * full;
    expect(jobWorth(s, 'support')).toMatchObject({ need: 0, enough: true });
    s.automation.support.level = 0.98 * full;
    expect(jobWorth(s, 'support')).toMatchObject({ need: 1, enough: false, gain: { value: 2, unit: 'pct' } });
  });

  it('security goes up to the posture the game asks for, in points', () => {
    const s = company();
    product(s);
    person(s, 'security');
    const w = jobWorth(s, 'security');
    const before = securityPosture(s);
    s.staff[0].assignment = on('security');
    expect(w.gain).toEqual({ value: expect.closeTo(securityPosture(s) - before, 1), unit: 'points' });
    s.security.auditBoost = 100;
    expect(jobWorth(s, 'security')).toMatchObject({ need: 0, enough: true, gain: null });
  });

  it('says nothing about one more person where tech debt swallows what they add', () => {
    const s = company();
    product(s);
    person(s, 'security');
    s.comprehensionDebt = 100;
    const w = jobWorth(s, 'security');
    expect(w).toMatchObject({ have: 0, enough: false, gain: null });
    expect(w.need).toBeGreaterThan(1);
  });

  it('sales counts customers a week, up to the sellers who count', () => {
    const s = company();
    product(s, { customers: 0 });
    for (let i = 0; i < 8; i++) person(s, 'sales');
    const w = jobWorth(s, 'sales');
    // More would always help a little until then, so there is no number the company needs.
    expect(w).toMatchObject({ have: 0, need: null, enough: false, gain: { unit: 'customers' } });
    expect(w.gain.value).toBeGreaterThanOrEqual(1);
    const boost = () => salesForce(s).peopleBoost;
    for (let i = 0; i < B.teamCounted; i++) s.staff[i].assignment = on('sales');
    const full = boost();
    expect(jobWorth(s, 'sales')).toMatchObject({ have: B.teamCounted, need: B.teamCounted, enough: true, gain: null });
    s.staff[B.teamCounted].assignment = on('sales');
    expect(boost()).toBe(full);
  });

  it('sales is enough once hardly anybody is left to win', () => {
    const s = company();
    product(s, { customers: 1e9 });
    person(s, 'sales', 'sales');
    person(s, 'sales');
    expect(jobWorth(s, 'sales')).toEqual({ type: 'sales', have: 1, need: 1, enough: true, gain: null });
  });

  it('marketing counts customers a week: what every product gains in appeal, and the week\'s hype', () => {
    const s = company();
    const p = product(s, { customers: 0, score: 7, hype: 10 });
    person(s, 'marketer');
    const w = jobWorth(s, 'marketing');
    const before = weeklyJoins({ ...s, products: [{ ...p, hype: 10 * (1 - B.hypeDecay) }] });
    s.staff[0].assignment = on('marketing');
    const hype = (10 + weeklyHype(s)[p.id]) * (1 - B.hypeDecay);
    const after = weeklyJoins({ ...s, products: [{ ...p, hype }] });
    expect(w).toMatchObject({ have: 0, need: null, enough: false, gain: { unit: 'customers', value: expect.closeTo(after - before, 1) } });
  });

  it('marketing counts the marketers\' push in the last week of a campaign, as the week itself does', () => {
    const s = company();
    const p = product(s, { customers: 0, score: 7, hype: 10 });
    person(s, 'marketer');
    s.campaigns.push({ id: 'c1', channel: 'content', audience: null, name: null, strength: null, productId: p.id, projectId: null, weeksLeft: 1 });
    const said = jobWorth(s, 'marketing').gain.value;
    const real = (type) => {
      const c = structuredClone(s);
      c.staff[0].assignment = on(type);
      marketingSystem(makeCtx(c));
      return weeklyJoins(c);
    };
    expect(said).toBeCloseTo(real('marketing') - real('idle'), 0);
  });

  it('marketing counts hype that goes over the most a product can carry until the week\'s fading brings it back', () => {
    const s = company();
    const p = product(s, { customers: 0, score: 9 });
    for (let i = 0; i < 9; i++) person(s, 'marketer', 'marketing');
    const extra = person(s, 'marketer');
    // Without the extra marketer the week ends one point under full hype.
    p.hype = 99 / (1 - B.hypeDecay) - weeklyHype(s)[p.id];
    const said = jobWorth(s, 'marketing');
    const real = (type) => {
      const c = structuredClone(s);
      c.staff.find((x) => x.id === extra.id).assignment = on(type);
      marketingSystem(makeCtx(c));
      expect(c.products[0].hype).toBeGreaterThan(98);
      return weeklyJoins(c);
    };
    expect(said).toMatchObject({ have: 9, enough: false, gain: { unit: 'customers' } });
    expect(said.gain.value).toBeCloseTo(real('marketing') - real('idle'), 0);
  });

  it('marketing is not enough at full hype while one more still wins customers', () => {
    const s = company();
    product(s, { customers: 0, score: 7, hype: 100 });
    for (let i = 0; i < 20; i++) person(s, 'marketer');
    let n = 0;
    for (; n < 19 && !jobWorth(s, 'marketing').enough; n++) {
      expect(jobWorth(s, 'marketing')).toMatchObject({ have: n, need: null, gain: { unit: 'customers' } });
      s.staff[n].assignment = on('marketing');
    }
    // Everybody after the ones who count adds nothing, and `need` stays where it is.
    expect(n).toBeGreaterThanOrEqual(B.teamCounted);
    expect(jobWorth(s, 'marketing')).toEqual({ type: 'marketing', have: n, need: n, enough: true, gain: null });
    s.staff[n].assignment = on('marketing');
    expect(jobWorth(s, 'marketing')).toMatchObject({ have: n + 1, need: n, enough: true });
  });

  it('marketing says hype when it brings no customers worth saying, and is enough when that would not help either', () => {
    const s = company();
    // Nobody is left to win, so only hype can move.
    const p = product(s, { customers: 1e9, score: 7, hype: 10 });
    for (let i = 0; i < 12; i++) person(s, 'marketer');
    const w = jobWorth(s, 'marketing');
    const before = weeklyHype(s)[p.id];
    s.staff[0].assignment = on('marketing');
    const each = weeklyHype(s)[p.id] - before;
    expect(w).toMatchObject({ have: 0, need: null, enough: false, gain: { unit: 'hype', value: expect.closeTo(each, 1) } });
    const most = 10 * (p.score + B.wrapperGap);
    p.hype = most;
    expect(jobWorth(s, 'marketing')).toMatchObject({ have: 1, need: 1, enough: true, gain: null });
    // With room for more hype, it is enough at the team that would hold the product at the most it can carry.
    p.hype = 10;
    const holds = (n) => (most + n * each) * (1 - B.hypeDecay) >= most;
    let n = 1;
    for (; !holds(n); n++) {
      expect(jobWorth(s, 'marketing')).toMatchObject({ have: n, enough: false });
      s.staff[n].assignment = on('marketing');
    }
    expect(jobWorth(s, 'marketing')).toMatchObject({ have: n, need: n, enough: true, gain: null });
  });

  it('goes by the best free person, then by a typical hire, never by somebody who has a job', () => {
    const s = company();
    product(s, { customers: 40000 });
    const hire = jobWorth(s, 'support').gain.value;
    expect(hire).toBeGreaterThan(0);
    const strong = person(s, 'support', 'oversight', { seniority: 'senior', level: 20 });
    expect(jobWorth(s, 'support').gain.value).toBe(hire);
    const weak = person(s, 'support', 'idle', { seniority: 'junior', level: 1 });
    expect(jobWorth(s, 'support').gain.value).toBeLessThan(hire);
    strong.assignment = on('idle');
    expect(jobWorth(s, 'support').gain.value).toBeGreaterThan(hire);
    // Nobody away or worn out is counted on.
    strong.mood = 'burnout';
    weak.mood = 'away';
    expect(jobWorth(s, 'support').gain.value).toBe(hire);
  });

  it('leaves out who is away, and who could not do the job at all', () => {
    const s = company();
    product(s, { customers: 40000 });
    person(s, 'engineer', 'maintenance', { mood: 'away' });
    const alone = jobWorth(s, 'maintenance');
    expect(alone.have).toBe(0);
    // Upkeep takes an engineer.
    person(s, 'designer');
    expect(jobWorth(s, 'maintenance')).toEqual(alone);
  });

  it('does not ask for more upkeep because an engineer is busy with an outage', () => {
    const s = company();
    const p = product(s);
    const e = person(s, 'engineer', 'maintenance');
    const before = jobWorth(s, 'maintenance');
    s.outage = { productId: p.id, kind: 'ransomware', severity: 1, weeks: 1, unrecoverable: false, responderIds: [e.id], etaWeeks: 1, cost: null, cause: '', misread: null };
    expect(jobWorth(s, 'maintenance')).toEqual(before);
  });

  it('stays finite and leaves the game alone all through a played one', () => {
    const seen = new Set();
    runBot('balanced', 3, 700, { onWeek: (s) => {
      if (s.week % 20) return;
      const before = snapshot(s);
      for (const type of TYPES) {
        const w = jobWorth(s, type);
        if (!w) continue;
        assertFinite(w);
        expect(w.enough ? w.gain : 'open').toBe(w.enough ? null : 'open');
        if (w.enough) expect(w.need).toBeLessThanOrEqual(w.have);
        else if (type === 'sales' || type === 'marketing') expect(w.need).toBe(null);
        else expect(w.need).toBeGreaterThan(w.have);
        seen.add(`${type}:${w.enough}`);
      }
      expect(snapshot(s)).toBe(before);
    } });
    expect(seen.size).toBeGreaterThan(6);
  });
});
