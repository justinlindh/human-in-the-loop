import { describe, it, expect } from 'vitest';
import { game, addStaff, addProduct, dispatch, expectFail, tick } from './helpers.js';
import { B } from '../../src/sim/balance.js';
import { personKnowHow, trainOffer, customerPrice } from '../../src/sim/index.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { outputMult, mentorOf, hasMentor, menteeOf, jobSkill, goodSkill, juniorLearning, removeStaff, goAway, levelUp } from '../../src/sim/staff.js';
import { supportHours, salesForce, productAppeal, customerPays, churnRate } from '../../src/sim/products.js';
import { CATEGORIES } from '../../src/data/categories.js';
import { categoryPrice } from '../../src/sim/pace.js';
import { postureParts } from '../../src/sim/incidents.js';
import { oversightProvided } from '../../src/sim/automation.js';
import { weeklyHype } from '../../src/sim/marketing.js';
import { weeklyMeaning } from '../../src/sim/meaning.js';
import { personEffort } from '../../src/sim/work.js';
import { applyEffects } from '../../src/sim/effects.js';
import { makeCtx } from './helpers.js';

const steady = { traits: [], path: null, level: 10, mood: 'ok', strain: 0, meaning: 80 };
const skills = (n) => ({ features: n, polish: n, reliability: n, novelty: n });
const reload = (s) => {
  const kept = new Map();
  const store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  saveGame(s, store);
  return loadGame(store).state;
};
const pair = (s) => {
  const mentor = addStaff(s, 'engineer', 'senior', { ...steady, assignment: { type: 'maintenance', targetId: null } });
  const junior = addStaff(s, 'engineer', 'junior', { ...steady, level: 2, assignment: { type: 'maintenance', targetId: null } });
  return { mentor, junior };
};

describe('level takes in speed and know-how', () => {
  it('a new person has neither number', () => {
    const p = addStaff(game(), 'engineer', 'mid');
    expect(p).not.toHaveProperty('speed');
    expect(p).not.toHaveProperty('knowledge');
    expect(p.menteeId).toBe(null);
  });

  it('each level is 1% more work done, and level 10 is the middle', () => {
    const s = game();
    const p = addStaff(s, 'engineer', 'mid', { ...steady });
    const mid = outputMult(s, p);
    expect(outputMult(s, { ...p, level: 15 }) / mid).toBeCloseTo(1.05, 6);
    expect(outputMult(s, { ...p, level: 1 }) / mid).toBeCloseTo(0.91, 6);
  });

  it('know-how comes from the level and stops at 100', () => {
    expect(personKnowHow({ level: 1 })).toBe(44);
    expect(personKnowHow({ level: 10 })).toBe(80);
    expect(personKnowHow({ level: 20 })).toBe(100);
  });

  it('no training gives know-how', () => {
    const s = game();
    const p = addStaff(s, 'engineer', 'mid', { ...steady });
    for (const program of ['workshop', 'course', 'conference']) expect(trainOffer(s, p.id, program, 'features')).not.toHaveProperty('knowledge');
  });
});

describe('the main skill counts in every job', () => {
  it('is 1 at 70, half as much again at 95 and never under 0.2', () => {
    expect(jobSkill({ skills: skills(70) }, 'polish')).toBe(1);
    expect(jobSkill({ skills: skills(95) }, 'polish')).toBeCloseTo(1.5, 6);
    expect(jobSkill({ skills: skills(35) }, 'polish')).toBeCloseTo(0.3, 6);
    expect(jobSkill({ skills: skills(1) }, 'polish')).toBe(0.2);
    expect(goodSkill({ skills: skills(20) }, 'polish')).toBe(0);
    expect(goodSkill({ skills: skills(100) }, 'polish')).toBe(1);
  });

  const cases = [
    ['support', 'support', 'polish', (s, p) => supportHours(s, p)],
    ['sales', 'sales', 'features', (s) => salesForce(s).peopleBoost],
    ['security', 'security', 'reliability', (s) => postureParts(s).staff],
    ['checking the agents', 'oversight', 'reliability', (s) => oversightProvided(s)],
    ['marketing, week by week', 'marketing', 'novelty', (s) => Object.values(weeklyHype(s))[0]],
  ];
  it.each(cases)('%s', (_, type, skill, read) => {
    const s = game();
    for (const f of s.staff) f.assignment = { type: 'idle', targetId: null };
    addProduct(s, { customers: 100 });
    const p = addStaff(s, 'support', 'mid', { ...steady, skills: { ...skills(70), [skill]: 95 }, assignment: { type, targetId: null } });
    const strong = read(s, p);
    p.skills = { ...skills(95), [skill]: 70 };
    const plain = read(s, p);
    expect(strong / plain).toBeCloseTo(1.5, 5);
  });

  it('good salespeople raise what every product earns, by 1% each', () => {
    const s = game();
    for (const f of s.staff) f.assignment = { type: 'idle', targetId: null };
    const p = addStaff(s, 'sales', 'mid', { ...steady, skills: skills(100), assignment: { type: 'sales', targetId: null } });
    expect(salesForce(s).priceLift).toBeCloseTo(1 + B.salesPriceLift * outputMult(s, p), 6);
    p.skills = skills(30);
    expect(salesForce(s).priceLift).toBe(1);
  });

  it('a bigger company earns less per customer and loses more of them to unanswered support', () => {
    const at = (mrr) => {
      const s = game();
      for (const f of s.staff) f.assignment = { type: 'idle', targetId: null };
      const p = addProduct(s, { mrr });
      const force = salesForce(s), calm = churnRate(s, p, force);
      s.ops.supportShortfall = 1;
      return { pays: customerPays(p, force) / categoryPrice(p.category), support: churnRate(s, p, force) - calm };
    };
    for (const [mrr, pays, support] of [[0, 1, 0.02], [50000, 1, 0.02], [275000, 0.925, 0.03], [500000, 0.85, 0.04], [5000000, 0.85, 0.04]]) {
      expect(at(mrr).pays, `price at ${mrr}`).toBeCloseTo(pays, 6);
      expect(at(mrr).support, `support at ${mrr}`).toBeCloseTo(support, 6);
    }
  });

  it('the price a customer really pays can be read, with what size takes off and sellers add', () => {
    const s = game();
    for (const f of s.staff) f.assignment = { type: 'idle', targetId: null };
    const base = categoryPrice('notes');
    expect(customerPrice(s, 'notes')).toEqual({ base, pays: base, sizeOff: 0, salesAdd: 0 });
    const p = addProduct(s, { category: 'notes', customers: 50000, mrr: 500000 });
    addStaff(s, 'sales', 'mid', { ...steady, skills: skills(100), assignment: { type: 'sales', targetId: null } });
    const before = structuredClone(s);
    const read = customerPrice(s, 'notes');
    expect(s).toEqual(before);
    expect(read.sizeOff).toBeCloseTo(0.15, 6);
    expect(read.salesAdd).toBeGreaterThan(0);
    expect(read.pays).toBeCloseTo(base * (1 - read.sizeOff) * (1 + read.salesAdd), 6);
    expect(read.pays).toBe(customerPays(p, salesForce(s)));
    tick(s);
    expect(p.mrr / p.customers).toBeCloseTo(read.pays, 1);
  });

  it('good marketers make every product more appealing', () => {
    const s = game();
    for (const f of s.staff) f.assignment = { type: 'idle', targetId: null };
    const product = addProduct(s);
    const none = productAppeal(s, product);
    const p = addStaff(s, 'marketer', 'mid', { ...steady, skills: skills(100), assignment: { type: 'marketing', targetId: null } });
    expect(productAppeal(s, product) / none).toBeCloseTo(1 + B.marketingAppeal * outputMult(s, p), 6);
  });
});

describe('mentoring beside a job', () => {
  it('leaves the mentor in their job at full output and teaches the junior', () => {
    const s = game();
    const { mentor, junior } = pair(s);
    const effort = personEffort(s, mentor).features;
    const alone = juniorLearning(s, junior);
    expect(dispatch(s, { type: 'setMentee', staffId: mentor.id, menteeId: junior.id }).ok).toBe(true);
    expect(mentor.assignment).toEqual({ type: 'maintenance', targetId: null });
    expect(personEffort(s, mentor).features).toBe(effort);
    expect(mentorOf(s, junior)).toBe(mentor);
    expect(menteeOf(s, mentor)).toBe(junior);
    expect(juniorLearning(s, junior)).toBeGreaterThan(alone * 2);
  });

  it('gives both their meaning', () => {
    const s = game();
    const { mentor, junior } = pair(s);
    const before = [weeklyMeaning(s, mentor), weeklyMeaning(s, junior)];
    mentor.menteeId = junior.id;
    expect(weeklyMeaning(s, mentor)).toBeGreaterThan(before[0]);
    expect(weeklyMeaning(s, junior)).toBeGreaterThan(before[1]);
  });

  it('refuses with the reasons the contract lists, and stopping always works', () => {
    const s = game();
    const { mentor, junior } = pair(s);
    const other = addStaff(s, 'designer', 'mid', { ...steady });
    const set = (staffId, menteeId) => ({ type: 'setMentee', staffId, menteeId });
    expectFail(expect, dispatch, s, set('nobody', junior.id), 'No such staff member');
    expectFail(expect, dispatch, s, set(junior.id, mentor.id), 'Only mids and seniors can mentor');
    expectFail(expect, dispatch, s, set(mentor.id, other.id), 'Mentors need a junior to mentor');
    expectFail(expect, dispatch, s, set(mentor.id, mentor.id), 'Mentors need a junior to mentor');
    dispatch(s, set(mentor.id, junior.id));
    expectFail(expect, dispatch, s, set(other.id, junior.id), 'Already has a mentor');
    goAway(s, other, { weeks: 2 });
    const second = addStaff(s, 'engineer', 'junior', { ...steady, level: 2 });
    expectFail(expect, dispatch, s, set(other.id, second.id), 'They are on sabbatical');
    expect(dispatch(s, set(other.id, null)).ok).toBe(true);
    expect(dispatch(s, set(mentor.id, null)).ok).toBe(true);
    expect(mentor.menteeId).toBe(null);
    expect(dispatch(s, set(mentor.id, null)).ok).toBe(true);
  });

  it('picking another junior replaces the first', () => {
    const s = game();
    const { mentor, junior } = pair(s);
    const second = addStaff(s, 'engineer', 'junior', { ...steady, level: 2 });
    dispatch(s, { type: 'setMentee', staffId: mentor.id, menteeId: junior.id });
    dispatch(s, { type: 'setMentee', staffId: mentor.id, menteeId: second.id });
    expect(mentor.menteeId).toBe(second.id);
    expect(hasMentor(s, junior)).toBe(false);
  });

  it('is not a job anyone can be assigned to', () => {
    const s = game();
    const { mentor, junior } = pair(s);
    expectFail(expect, dispatch, s, { type: 'assign', staffId: mentor.id, assignment: { type: 'mentor', targetId: junior.id } }, 'Unknown assignment');
  });

  it.each(['mentor', 'junior'])('pauses while the %s is away, and goes on after', (who) => {
    const s = game();
    const { mentor, junior } = pair(s);
    mentor.menteeId = junior.id;
    const gone = { mentor, junior }[who];
    goAway(s, gone, { weeks: 2 });
    expect(mentor.menteeId).toBe(junior.id);
    expect(mentorOf(s, junior)).toBeFalsy();
    expect(menteeOf(s, mentor)).toBeFalsy();
    expect(hasMentor(s, junior)).toBe(true);
    for (let i = 0; i < 4 && gone.mood === 'away'; i++) tick(s);
    expect(mentorOf(s, junior)).toBe(mentor);
  });

  it('ends when the junior is promoted, and when either of them leaves', () => {
    const s = game();
    const first = pair(s);
    first.mentor.menteeId = first.junior.id;
    first.junior.level = B.promoteMidLevel;
    levelUp(makeCtx(s), first.junior);
    expect(first.junior.seniority).toBe('mid');
    expect(first.mentor.menteeId).toBe(null);
    const second = pair(s);
    second.mentor.menteeId = second.junior.id;
    removeStaff(s, second.junior);
    expect(second.mentor.menteeId).toBe(null);
    const third = pair(s);
    third.mentor.menteeId = third.junior.id;
    removeStaff(s, third.mentor);
    expect(hasMentor(s, third.junior)).toBe(false);
  });

  it('an event that pairs a junior moves nobody', () => {
    const s = game();
    for (const f of s.staff) f.mood = 'away';
    const { mentor, junior } = pair(s);
    applyEffects(makeCtx(s), { assign: { type: 'mentor' } }, junior.id);
    expect(mentor.menteeId).toBe(junior.id);
    expect(mentor.assignment.type).toBe('maintenance');
  });
});

describe('old saves', () => {
  it('drop the two numbers, keep the level, and turn a mentor job into mentoring beside their usual one', () => {
    const s = game();
    const { mentor, junior } = pair(s);
    Object.assign(mentor, { speed: 1.1, knowledge: 80, assignment: { type: 'mentor', targetId: junior.id } });
    delete mentor.menteeId;
    delete junior.menteeId;
    Object.assign(s.candidates[0] ?? {}, { speed: 0.9, knowledge: 10 });
    const loaded = reload(s);
    const m = loaded.staff.find((p) => p.id === mentor.id);
    expect(m.menteeId).toBe(junior.id);
    expect(m.assignment).toEqual({ type: 'maintenance', targetId: null });
    expect(m.level).toBe(10);
    for (const p of [...loaded.staff, ...loaded.candidates]) {
      expect(p).not.toHaveProperty('speed');
      expect(p).not.toHaveProperty('knowledge');
      expect(p).toHaveProperty('menteeId');
    }
  });

  it('someone away from a mentor job comes back to their usual one, still mentoring', () => {
    const s = game();
    const { mentor, junior } = pair(s);
    goAway(s, mentor, { weeks: 1 });
    s.flags[`returnTo_${mentor.id}`] = { type: 'mentor', targetId: junior.id };
    delete mentor.menteeId;
    const loaded = reload(s);
    expect(loaded.staff.find((p) => p.id === mentor.id).menteeId).toBe(junior.id);
    expect(loaded.flags[`returnTo_${mentor.id}`]).toBeUndefined();
  });
});
