// The big trainings, learning at work and the conference (#3423), all behind B.bigTraining.enabled.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  bigTrainingPreview, bigTrainingReason, conferenceReason, createGame, dispatch, learningPreview, restOptions, tick, trainReason,
} from '../../src/sim/index.js';
import { advice } from '../../src/sim/advisors.js';
import { getSystems, makeCtx } from '../../src/sim/registry.js';
import { outputMult, removeStaff, roleStats, staffUpkeep, topStats } from '../../src/sim/staff.js';
import { projectRates, weeksToShip } from '../../src/sim/work.js';
import { B } from '../../src/sim/balance.js';
import { BIG_TRAININGS } from '../../src/data/big-trainings.js';
import { TRAINING } from '../../src/data/training.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, classicGame, addStaff, addProduct, snapshot, expectFail } from './helpers.js';

const C = B.bigTraining;
const T = B.training;
let keep, luck;
beforeEach(() => { keep = structuredClone(C); luck = structuredClone(T); C.enabled = true; });
afterEach(() => { Object.assign(C, keep); Object.assign(T, luck); });
const noLuck = () => {
  Object.assign(T, { breakthrough: 0, breakthroughSure: Infinity });
  for (const t of Object.values(C.trainings)) Object.assign(t, { idea: 0, groupIdea: 0 });
};

const on = (type, targetId = null) => ({ type, targetId });
const SKILLS = { features: 40, polish: 40, reliability: 40, novelty: 40 };
const person = (s, role = 'engineer', more = {}) => {
  const p = addStaff(s, role, 'mid', { mood: 'ok', traits: [], level: 7, xp: 0, strain: 0, meaning: 60, remote: false, assignment: on('idle'), skills: { ...SKILLS }, ...more });
  (s.flags.vacationDue ??= {})[p.id] = s.week + 500;
  return p;
};
// A company of n engineers with money, whose offers are all six trainings.
function company(n = 12, seed = 1) {
  const s = game(seed);
  Object.assign(s, { cash: 1e6, week: 100, candidatesWeek: 100, staff: [] });
  const people = Array.from({ length: n }, () => person(s));
  s.bigTraining = { offers: Object.keys(BIG_TRAININGS), until: 120, used: false, current: null };
  return { s, people };
}
const start = (s, trainingId, who) => dispatch(s, { type: 'startBigTraining', trainingId, staffIds: who.map((p) => p.id) });
const system = (s, name) => { const ctx = makeCtx(s); getSystems().find((x) => x.name === name).fn(ctx); return ctx.events; };
const week = (s) => { const ctx = makeCtx(s); staffUpkeep(ctx); s.week++; return ctx.events; };
const landed = (events) => events.filter((e) => e.type === 'trainingLanded');
function land(s, trainingId, who) {
  expect(start(s, trainingId, who)).toMatchObject({ ok: true });
  for (let i = 1; i <= C.trainings[trainingId].weeks; i++) { const ev = week(s); if (landed(ev).length) return ev; }
  throw new Error('never landed');
}

describe('switched off', () => {
  beforeEach(() => { C.enabled = false; });

  it('sets no field, refuses the actions and leaves the output alone', () => {
    const s = createGame({ seed: 3 });
    for (let i = 0; i < 3; i++) tick(s);
    expect([s.bigTraining, s.learning]).toEqual([undefined, undefined]);
    for (const p of [...s.staff, ...s.candidates]) for (const k of ['learned', 'bigTrainedWeek', 'conferenceWeek']) expect(p).not.toHaveProperty(k);
    const id = s.staff[0].id;
    for (const a of [{ type: 'startBigTraining', trainingId: 'design_school', staffIds: [id] }, { type: 'setLearning', level: 'lot' }, { type: 'conference', staffId: id }]) {
      expect(typeof expectFail(expect, dispatch, s, a).reason).toBe('string');
    }
    expect(s.unlocks.learning).toBeUndefined();
  });

  it('a level left in a save costs nothing', () => {
    const { s, people: [p] } = company();
    const before = outputMult(s, p);
    s.learning = { level: 'lot', changedWeek: null };
    expect(outputMult(s, p)).toBe(before);
  });
});

describe('what is on offer', () => {
  const draw = (s) => { s.bigTraining = { offers: [], until: null, used: false, current: null }; system(s, 'training-offers'); return s.bigTraining; };
  const special = (id) => ['masterclass', 'grand_tour'].includes(id);

  it('three schools below 10 people, and from 10 two schools and one of the special ones', () => {
    const seen = new Set();
    for (let seed = 1; seed <= 40; seed++) {
      const small = draw(company(9, seed).s).offers;
      expect([small.length, small.some(special)]).toEqual([3, false]);
      const big = draw(company(10, seed).s).offers;
      expect([new Set(big).size, big.filter(special).length]).toEqual([3, 1]);
      for (const id of [...small, ...big]) seen.add(id);
    }
    expect([...seen].sort()).toEqual(Object.keys(BIG_TRAININGS).sort());
  });

  it('they change every 26 weeks and the draw leaves the game\'s own stream alone', () => {
    const { s } = company();
    const rng = snapshot(s.rng);
    const first = draw(s);
    expect([first.until, first.used]).toEqual([s.week + C.offerWeeks, false]);
    first.used = true;
    s.week = first.until - 1;
    system(s, 'training-offers');
    expect(s.bigTraining.used).toBe(true);
    s.week = first.until;
    system(s, 'training-offers');
    expect([s.bigTraining.used, s.bigTraining.until]).toEqual([false, s.week + C.offerWeeks]);
    expect(snapshot(s.rng)).toBe(rng);
  });

  it('nothing before 5 people, and once open it stays open when the company shrinks', () => {
    const { s, people } = company(4);
    delete s.unlocks.learning;
    expect(draw(s).offers).toEqual([]);
    expect(bigTrainingReason(s, 'design_school')).toBe('Opens at 5 people');
    expectFail(expect, dispatch, s, { type: 'setLearning', level: 'little' }, 'Opens at 5 people');
    person(s);
    expect(draw(s).offers).toHaveLength(3);
    system(s, 'unlocks');
    expect(s.unlocks.learning).toBe(s.week);
    removeStaff(s, people[0]);
    expect(dispatch(s, { type: 'setLearning', level: 'little' }).ok).toBe(true);
  });

  it('a training nobody would gain enough from is left out, down to none', () => {
    const { s, people } = company(12);
    for (const p of people) Object.assign(p.skills, { features: 96, polish: 100, reliability: 95 });
    for (let seed = 1; seed <= 20; seed++) {
      s.seed = seed;
      expect(draw(s).offers).not.toContain('design_school');
      expect(s.bigTraining.offers).not.toContain('shipping_school');
    }
    for (const p of people) for (const k of Object.keys(p.skills)) p.skills[k] = 99;
    expect(draw(s).offers).toEqual([]);
  });
});

describe('who can go', () => {
  it('says why the training can\'t start', () => {
    const { s, people } = company();
    expect(bigTrainingReason(s, 'design_school')).toBeNull();
    expect(bigTrainingReason(s, 'nope')).toBe('Unknown training');
    s.bigTraining.offers = ['idea_lab'];
    expect(bigTrainingReason(s, 'design_school')).toBe('Not on offer right now');
    s.cash = 9999;
    expect(bigTrainingReason(s, 'idea_lab')).toBe('Not enough cash');
    s.cash = 1e6;
    start(s, 'idea_lab', [people[0]]);
    expect(bigTrainingReason(s, 'idea_lab')).toBe('Another training is still running');
    s.bigTraining.current = null;
    expect(bigTrainingReason(s, 'idea_lab')).toBe("You've already sent people this half-year. New trainings in 20 weeks");
    s.week = 119;
    expect(bigTrainingReason(s, 'idea_lab')).toBe("You've already sent people this half-year. New trainings in 1 week");
  });

  it('says why a person can\'t go', () => {
    const { s, people: [p, q] } = company();
    const why = (x = p, id = 'design_school') => bigTrainingReason(s, id, x.id);
    expect(why()).toBeNull();
    expect(bigTrainingReason(s, 'design_school', 'nope')).toBe('No such staff member');
    p.mood = 'burnout';
    expect(why()).toBe('Burnt out. They need time off first');
    p.mood = 'away';
    expect(why()).toBe('They are away');
    p.mood = 'ok';
    s.outage = { productId: 'x', kind: 'infra', severity: 2, weeks: 0, unrecoverable: false, responderIds: [p.id] };
    expect(why()).toBe("They're fixing the outage");
    s.outage = null;
    p.bigTrainedWeek = s.week - 10;
    expect(why()).toBe('Back from a training recently. Can go again in 42 weeks');
    p.bigTrainedWeek = s.week - C.againWeeks;
    expect(why()).toBeNull();
    p.skills.polish = 100;
    expect(why()).toBe('Already as good at this as it gets');
    p.training = { program: 'workshop', focus: 'polish', startWeek: s.week, landsWeek: s.week + 1 };
    expect(why()).toBe("They're in a workshop this week");
    q.founder = true;
    q.trainedWeek = s.week;
    expect(why(q)).toBeNull();
  });

  it('the grand tour takes somebody with nothing left to learn, for the Meaning', () => {
    const { s, people: [p] } = company();
    for (const k of Object.keys(p.skills)) p.skills[k] = 100;
    expect(bigTrainingReason(s, 'grand_tour', p.id)).toBeNull();
    expect(bigTrainingPreview(s, 'grand_tour', [p.id]).gains).toEqual([{ staffId: p.id, skills: [], meaning: { min: 10, max: 16 } }]);
  });

  it.each([[5, 1], [6, 2], [9, 3], [11, 3], [12, 4], [30, 4]])('of %i people at most %i go', (n, most) => {
    const { s, people } = company(n);
    expect(start(s, 'design_school', people.slice(0, most + 1))).toMatchObject({ ok: false, reason: `At most ${most} ${most === 1 ? 'person' : 'people'} can go` });
    expect(start(s, 'design_school', people.slice(0, most)).ok).toBe(true);
  });

  it('refuses bad lists without changing anything', () => {
    const { s, people: [p, q] } = company();
    const go = (trainingId, staffIds) => expectFail(expect, dispatch, s, { type: 'startBigTraining', trainingId, staffIds }).reason;
    expect(go('design_school', [])).toBe('Pick who goes');
    expect(go('design_school', null)).toBe('Pick who goes');
    expect(go('design_school', [p.id, p.id])).toBe('Pick each person once');
    expect(go('masterclass', [p.id, q.id])).toBe('At most 1 person can go');
    s.cash = 19999;
    expect(go('design_school', [p.id, q.id])).toBe('Not enough cash');
  });
});

describe('going and coming back', () => {
  it('everybody leaves at once, is paid for each, and lands in the same tick', () => {
    noLuck();
    const { s, people: [p, q, r] } = company();
    addProduct(s);
    q.assignment = on('maintenance');
    const at = s.week;
    const { events } = start(s, 'design_school', [p, q]);
    expect(events).toContainEqual({ type: 'bigTrainingStarted', trainingId: 'design_school', staffIds: [p.id, q.id], landsWeek: at + 6 });
    expect(s.cash).toBe(1e6 - 20000);
    expect(s.bigTraining).toMatchObject({ used: true, current: { trainingId: 'design_school', staffIds: [p.id, q.id], startWeek: at, landsWeek: at + 6 } });
    for (const x of [p, q]) expect([x.mood, x.training]).toEqual(['away', { program: 'design_school', focus: null, startWeek: at, landsWeek: at + 6 }]);
    expect(p.trainedWeek).toBeNull();
    for (let i = 0; i < 5; i++) expect(landed(week(s))).toEqual([]);
    expect(p.skills).toEqual(SKILLS);
    const back = landed(week(s));
    expect(s.week).toBe(at + 6);
    expect(back.map((e) => [e.staffId, e.program, e.group, e.focus, e.first])).toEqual([p, q].map((x) => [x.id, 'design_school', 'design_school', null, true]));
    for (const x of [p, q]) {
      expect([x.mood, x.training, x.bigTrainedWeek]).toEqual(['ok', null, at + 6]);
      expect(x.skills.polish).toBeGreaterThanOrEqual(48);
      expect(x.skills.polish).toBeLessThanOrEqual(52);
      expect({ ...x.skills, polish: 40 }).toEqual(SKILLS);
      expect(x.growth.at(-1)).toMatchObject({ kind: 'trained', detail: { program: 'design_school' } });
    }
    expect(q.assignment).toEqual(on('maintenance'));
    expect(s.bigTraining.current).toBeNull();
    expect(r.bigTrainedWeek).toBeNull();
    expect(s.training.landed).toEqual({ design_school: 1 });
  });

  it('they earn the XP of the same weeks at work', () => {
    noLuck();
    const { s, people: [p, q] } = company();
    addProduct(s);
    q.assignment = on('maintenance');
    q.role = p.role;
    p.level = q.level = 15;
    land(s, 'design_school', [p]);
    expect(p.xp).toBeCloseTo(q.xp, 6);
    expect(p.xp).toBeGreaterThan(0);
  });

  it.each(Object.keys(BIG_TRAININGS))('what lands from %s stays inside what the preview said', (id) => {
    noLuck();
    const seen = [];
    for (let seed = 1; seed <= 30; seed++) {
      const { s, people } = company(12, seed);
      for (const p of people) p.level = 20;
      people[0].skills = { ...SKILLS, [BIG_TRAININGS[id].skill ?? roleStats('engineer')[0]]: 93 };
      const who = people.slice(0, C.trainings[id].people);
      const said = bigTrainingPreview(s, id, who.map((p) => p.id));
      expect(said).toMatchObject({ ok: true, reason: null, cost: who.length * C.trainings[id].cost, weeks: C.trainings[id].weeks, backWeek: s.week + C.trainings[id].weeks });
      for (const e of landed(land(s, id, who))) {
        const { skills, meaning } = said.gains.find((g) => g.staffId === e.staffId);
        const got = Object.fromEntries(e.stats.map((x) => [x.key, x.to - x.from - (e.breakthrough?.skill === x.key ? e.breakthrough.gain : 0)]));
        expect(Object.keys(got).sort()).toEqual([...skills.map((x) => x.skill), ...(meaning ? ['meaning'] : [])].sort());
        for (const { skill, min, max } of skills) {
          expect(got[skill]).toBeGreaterThanOrEqual(min);
          expect(got[skill]).toBeLessThanOrEqual(max);
          if (e.staffId !== people[0].id) seen.push(got[skill]);
        }
        if (meaning) { expect(got.meaning).toBeGreaterThanOrEqual(10); expect(got.meaning).toBeLessThanOrEqual(16); }
      }
    }
    if (seen.length > 60) expect([Math.min(...seen), Math.max(...seen)]).toEqual(C.trainings[id].skill);
  });

  it('a masterclass raises the two skills the role uses most and always brings a breakthrough', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { s, people: [p] } = company(12, seed);
      s.training.lastBreakthroughWeek = s.week - 1;
      const [e] = landed(land(s, 'masterclass', [p]));
      const rise = Object.fromEntries(e.stats.map((x) => [x.key, x.to - x.from]));
      expect(e.breakthrough).not.toBeNull();
      for (const st of topStats('engineer')) expect(rise[st]).toBeGreaterThanOrEqual(8);
      if (e.breakthrough.skill) expect(rise[e.breakthrough.skill]).toBeGreaterThanOrEqual(8 + T.breakthroughSkill);
      expect(s.training.lastBreakthroughWeek).toBe(s.week - 1);
    }
  });

  it('the grand tour gives its brand once and at most one idea, whoever goes', () => {
    Object.assign(T, { breakthrough: 0, breakthroughSure: Infinity });
    let ideas = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { s, people } = company(12, seed);
      const brand = s.brand;
      const events = landed(land(s, 'grand_tour', people.slice(0, 4)));
      expect(s.brand).toBe(brand + 2);
      expect(events.filter((e) => e.idea).length).toBeLessThanOrEqual(1);
      ideas += events.filter((e) => e.idea).length;
    }
    expect(ideas).toBeGreaterThan(8);
    expect(ideas).toBeLessThan(32);
  });

  it('the preview\'s chance of an idea is 0 while the company had one lately', () => {
    const { s, people } = company();
    const ids = people.slice(0, 2).map((p) => p.id);
    expect(bigTrainingPreview(s, 'grand_tour', ids).ideaChance).toBe(0.5);
    expect(bigTrainingPreview(s, 'design_school', ids).ideaChance).toBeCloseTo(0.19, 6);
    s.training.lastIdeaWeek = s.week;
    expect(bigTrainingPreview(s, 'grand_tour', ids).ideaChance).toBe(0);
  });

  it('somebody who leaves the company drops out, the others finish, and with nobody left it is over', () => {
    noLuck();
    const { s, people: [p, q] } = company();
    start(s, 'design_school', [p, q]);
    dispatch(s, { type: 'fire', staffId: p.id });
    expect(s.bigTraining.current.staffIds).toEqual([q.id]);
    const x = structuredClone(s);
    let events = [];
    for (let i = 0; i < 6; i++) events = week(s);
    expect(landed(events).map((e) => e.staffId)).toEqual([q.id]);
    dispatch(x, { type: 'fire', staffId: q.id });
    expect(x.bigTraining.current).toBeNull();
    expect(x.cash).toBe(1e6 - 20000);
  });

  it('nobody can be called back or sent elsewhere while they are away', () => {
    const { s, people: [p] } = company();
    start(s, 'design_school', [p]);
    for (const a of [{ type: 'assign', staffId: p.id, assignment: on('support') }, { type: 'timeOff', staffId: p.id }, { type: 'conference', staffId: p.id }]) expectFail(expect, dispatch, s, a);
  });
});

describe('what the preview says will suffer', () => {
  it('a project\'s weeks count everybody who goes, and a job that gets short is listed', () => {
    const { s, people } = company();
    addProduct(s, { customers: 3000 });
    const j = { id: 'j1', kind: 'new', name: 'Inboxly', category: 'email', angle: 'faster', size: 'medium', pointsNeeded: 2000, progress: 0,
      stats: { features: 0, polish: 0, reliability: 0, novelty: 0 }, productId: null, startedWeek: s.week, bankedHype: 0, agentEffort: 0 };
    s.projects.push(j);
    for (const p of people.slice(0, 3)) p.assignment = on('project', 'j1');
    people[3].assignment = on('support');
    const before = snapshot(s);
    const line = (n) => bigTrainingPreview(s, 'design_school', people.slice(0, n).map((p) => p.id)).worse;
    const [one, two, four] = [line(1), line(2), line(4)];
    expect(snapshot(s)).toBe(before);
    const project = (w) => w.find((x) => x.project?.id === 'j1');
    expect(project(one).from).toBe(weeksToShip(j, projectRates(s).j1));
    expect(project(two).to).toBeGreaterThan(project(one).to);
    expect(two.some((x) => x.label === 'Tickets covered')).toBe(false);
    expect(four.some((x) => x.label === 'Tickets covered' && x.to < x.from)).toBe(true);
    expect(bigTrainingPreview(s, 'design_school', []).worse).toEqual([]);
  });

  it('an unknown training or person gives an answer, not a crash', () => {
    const { s } = company();
    expect(bigTrainingPreview(s, 'nope', ['x'])).toMatchObject({ ok: false, reason: 'Unknown training', cost: 0, gains: [], worse: [] });
    expect(bigTrainingPreview(s, 'design_school', ['x'])).toMatchObject({ ok: false, reason: 'No such staff member', gains: [], worse: [] });
  });
});

describe('learning at work', () => {
  const weeks = (s, n) => { for (let i = 0; i < n; i++) { system(s, 'learning'); s.week++; } };
  const set = (s, level) => dispatch(s, { type: 'setLearning', level });

  it.each([['little', 0.0125, 1, 60], ['regular', 0.025, 2, 90], ['lot', 0.0375, 3, 120]])('%s costs %f of the work and gives +%i and %i XP a year', (level, time, points, xp) => {
    const { s, people: [p] } = company();
    const quick = person(s, 'engineer', { traits: ['fast_learner'] });
    addProduct(s);
    p.assignment = on('support');
    s.week = 104;
    const before = outputMult(s, p);
    expect(set(s, level).ok).toBe(true);
    expect(outputMult(s, p)).toBeCloseTo(before * (1 - time), 10);
    weeks(s, 52);
    expect(p.skills).toEqual({ ...SKILLS, polish: 40 + points });
    expect(p.learned.year).toEqual({ polish: points });
    expect(p.xp).toBeCloseTo(xp, 8);
    expect(quick.xp).toBeCloseTo(xp * 1.5, 8);
  });

  it('gives no XP while somebody is away, burnt out or has nothing left to learn, or at none', () => {
    const { s, people: [p, away, burnt, full] } = company();
    weeks(s, 10);
    expect(p.xp).toBe(0);
    set(s, 'lot');
    away.mood = 'away';
    burnt.mood = 'burnout';
    full.skills = { features: 100, polish: 100, reliability: 100, novelty: 100 };
    weeks(s, 10);
    expect(p.xp).toBeGreaterThan(0);
    expect([away.xp, burnt.xp, full.xp]).toEqual([0, 0, 0]);
  });

  it('its XP brings the next level the usual way', () => {
    const { s, people: [p, q] } = company();
    addProduct(s);
    s.learning = { level: 'lot', changedWeek: null };
    for (const x of [p, q]) Object.assign(x, { assignment: on('support'), xp: B.xpPerLevel * x.level - B.xpPerWeekWorking - 1 });
    q.skills = { features: 100, polish: 100, reliability: 100, novelty: 100 };
    system(s, 'learning');
    const ups = week(s).filter((e) => e.type === 'levelUp').map((e) => e.staffId);
    expect(ups).toEqual([p.id]);
    expect(p.level).toBe(8);
  });

  it('teaches what the job uses, then the next skill the role uses, and then costs nothing', () => {
    const { s } = company();
    addProduct(s);
    s.week = 104;
    set(s, 'lot');
    const learns = (type, role, skills = {}) => {
      const p = person(s, role, { assignment: on(type), skills: { ...SKILLS, ...skills } });
      const was = { ...p.skills };
      weeks(s, 18);
      s.week -= 18;
      return Object.keys(was).filter((k) => p.skills[k] > was[k]);
    };
    expect(learns('support', 'support')).toEqual(['polish']);
    expect(learns('sales', 'sales')).toEqual(['features']);
    expect(learns('marketing', 'marketer')).toEqual(['novelty']);
    expect(learns('hardProblem', 'engineer')).toEqual(['novelty']);
    for (const job of ['maintenance', 'security', 'oversight']) expect(learns(job, 'engineer')).toEqual(['reliability']);
    expect(learns('idle', 'designer')).toEqual(['polish']);
    expect(learns('maintenance', 'engineer', { reliability: 100 })).toEqual(['features']);
    const done = person(s, 'security', { assignment: on('security'), skills: { ...SKILLS, reliability: 100 } });
    expect(learns('security', 'security', { reliability: 100 })).toEqual([]);
    const cost = outputMult(s, done);
    s.learning.level = 'none';
    expect(outputMult(s, done)).toBe(cost);
  });

  it('stops while somebody is away or burnt out, at no cost, and sends no event', () => {
    const { s, people: [p, q, r] } = company();
    set(s, 'lot');
    q.mood = 'burnout';
    start(s, 'design_school', [r]);
    const events = [];
    for (let i = 0; i < 40; i++) { events.push(...system(s, 'learning')); s.week++; }
    expect(events).toEqual([]);
    expect(p.skills).not.toEqual(SKILLS);
    expect([q.skills, r.skills]).toEqual([SKILLS, SKILLS]);
    const burnt = outputMult(s, q);
    s.learning.level = 'none';
    expect(outputMult(s, q)).toBe(burnt);
  });

  it('can change once in 13 weeks, and choosing the same level again is no change', () => {
    const { s } = company();
    expect(s.learning).toEqual({ level: 'none', changedWeek: null });
    expect(set(s, 'none').ok).toBe(true);
    expect(s.learning.changedWeek).toBeNull();
    set(s, 'regular');
    expect(s.learning).toEqual({ level: 'regular', changedWeek: s.week });
    s.week += 3;
    expect(set(s, 'regular').ok).toBe(true);
    expect(s.learning.changedWeek).toBe(s.week - 3);
    expectFail(expect, dispatch, s, { type: 'setLearning', level: 'lot' }, 'Changed recently. You can change it again in 10 weeks');
    s.week += 9;
    expectFail(expect, dispatch, s, { type: 'setLearning', level: 'lot' }, 'Changed recently. You can change it again in 1 week');
    s.week += 1;
    expect(set(s, 'lot').ok).toBe(true);
    expectFail(expect, dispatch, s, { type: 'setLearning', level: 'heaps' }, 'Unknown level');
    expectFail(expect, dispatch, s, { type: 'setLearning', level: 'toString' }, 'Unknown level');
  });

  it('this year\'s points start again with the year', () => {
    const { s, people: [p] } = company();
    set(s, 'lot');
    s.week = 104 + 40;
    p.learned = { toward: 0.5, year: { polish: 2 } };
    weeks(s, 12);
    expect(p.learned.year.polish).toBe(2);
    weeks(s, 1);
    expect(p.learned.year).not.toHaveProperty('polish');
  });

  it('the preview counts people and shows what slows down, changing nothing', () => {
    const { s, people } = company();
    s.projects.push({ id: 'j1', kind: 'new', name: 'Inboxly', category: 'email', angle: 'faster', size: 'medium', pointsNeeded: 4000, progress: 0,
      stats: { features: 0, polish: 0, reliability: 0, novelty: 0 }, productId: null, startedWeek: s.week, bankedHype: 0, agentEffort: 0 });
    for (const p of people) p.assignment = on('project', 'j1');
    for (const k of Object.keys(SKILLS)) people[0].skills[k] = 100;
    people[1].mood = 'away';
    const before = snapshot(s);
    const lot = learningPreview(s, 'lot');
    expect(lot).toMatchObject({ workTime: 0.0375, skillAYear: 3, xpAYear: 120, learns: 10, full: 1, reason: null });
    expect(lot.worse).toContainEqual(expect.objectContaining({ project: { id: 'j1', name: 'Inboxly', stops: false } }));
    expect(learningPreview(s, 'none')).toEqual({ workTime: 0, skillAYear: 0, xpAYear: 0, learns: 0, full: 1, worse: [], reason: null });
    expect(learningPreview(s, 'heaps')).toMatchObject({ xpAYear: 0, learns: 0, worse: [], reason: 'Unknown level' });
    expect(snapshot(s)).toBe(before);
  });

  it('opens with a note that isn\'t a card and leaves the other unlocks their turn', () => {
    const play = (enabled) => {
      C.enabled = enabled;
      const s = classicGame(4);
      while (s.staff.length < 5) person(s);
      const seen = [];
      for (let i = 0; i < 30; i++) { seen.push(...system(s, 'unlocks').filter((e) => e.type === 'unlock').map((e) => [e.key, s.week])); s.week++; }
      return { seen, last: s.flags.lastPauseWeek };
    };
    const off = play(false), with3423 = play(true);
    expect(with3423.seen.filter(([k]) => k === 'learning')).toEqual([['learning', 0]]);
    expect(with3423.seen.filter(([k]) => k !== 'learning')).toEqual(off.seen);
    expect(with3423.last).toBe(off.last);
  });
});

describe('the conference', () => {
  const go = (s, p) => dispatch(s, { type: 'conference', staffId: p.id });

  it('is a week away that gives Meaning and nothing else', () => {
    noLuck();
    const { s, people: [p] } = company();
    p.meaning = 40;
    const was = structuredClone({ skills: p.skills, xp: p.xp, brand: s.brand });
    expect(go(s, p).events.find((e) => e.type === 'toast').text).toBe(`${p.name} is off to a conference.`);
    expect([s.cash, p.mood]).toEqual([1e6 - 8000, 'away']);
    const events = week(s);
    const e = events.find((x) => x.type === 'conferenceBack');
    expect(e).toEqual({ type: 'conferenceBack', staffId: p.id, meaning: { from: 40, to: p.meaning } });
    expect(p.meaning).toBeGreaterThanOrEqual(47);
    expect(p.meaning).toBeLessThanOrEqual(53);
    expect(landed(events)).toEqual([]);
    expect({ skills: p.skills, xp: p.xp, brand: s.brand }).toEqual(was);
    expect([p.training, p.conferenceWeek, p.mood]).toEqual([null, s.week, 'ok']);
  });

  it('says why somebody can\'t go', () => {
    const { s, people: [p] } = company();
    const why = () => conferenceReason(s, p.id);
    expect(why()).toBe('Only for somebody who is low on Meaning');
    p.meaning = 49;
    expect(why()).toBeNull();
    p.trainedWeek = s.week - 20;
    expect(why()).toBe('Went recently. Can go again in 6 weeks');
    p.conferenceWeek = s.week - 30;
    expect(why()).toBeNull();
    p.conferenceWeek = s.week - 25;
    expect(why()).toBe('Went recently. Can go again in 1 week');
    p.conferenceWeek = null;
    p.trainedWeek = null;
    s.cash = 7999;
    expect(why()).toBe('Not enough cash');
    p.training = { program: 'workshop', focus: 'polish', startWeek: s.week, landsWeek: s.week + 1 };
    expect(why()).toBe("They're in a workshop this week");
    p.mood = 'away';
    expect(why()).toBe('They are away');
    expect(conferenceReason(s, 'nope')).toBe('No such staff member');
  });

  it('takes the course\'s place among what helps somebody worn out', () => {
    const { s, people: [p] } = company();
    addProduct(s);
    Object.assign(p, { meaning: 30, strain: 70, assignment: on('maintenance') });
    const option = restOptions(s, p.id).find((o) => o.kind === 'conference');
    expect(option).toMatchObject({ action: { type: 'conference', staffId: p.id }, label: 'Conference', cost: { cash: 8000, weeksAway: 1, startsIn: 0 } });
    const meaning = option.change.find((c) => c.label === 'Meaning');
    expect(meaning.to - meaning.from).toBeGreaterThanOrEqual(7);
    expect(dispatch(s, option.action).ok).toBe(true);
    p.mood = 'ok';
    p.training = null;
    p.meaning = 80;
    expect(restOptions(s, p.id).map((o) => o.kind)).not.toContain('conference');
    expect(restOptions(s, p.id).map((o) => o.kind)).not.toContain('course');
  });
});

describe('the old programs', () => {
  it('train is refused, and no advisor points at it', () => {
    const { s, people: [p] } = company();
    expectFail(expect, dispatch, s, { type: 'train', staffId: p.id, program: 'workshop', focus: 'polish' }, trainReason(s, p.id));
    p.seniority = 'junior';
    for (const a of advice(s)) for (const o of a.options) expect(o.target?.focus).not.toBe('training');
  });

  const storage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
  // A company from before the switch, saved with somebody partway through the given program.
  function oldSave(program) {
    C.enabled = false;
    const s = game(2);
    Object.assign(s, { cash: 1e6, week: 100, candidatesWeek: 100, staff: [] });
    for (let i = 0; i < 6; i++) person(s);
    const p = s.staff[0];
    expect(dispatch(s, { type: 'train', staffId: p.id, program, focus: 'polish' }).ok).toBe(true);
    if (program === 'course') week(s);
    const box = storage();
    saveGame(s, box);
    return { s, box, id: p.id };
  }

  it.each(['workshop', 'course', 'conference'])('an older save\'s %s finishes and gives what it promised', (program) => {
    const { s, box, id } = oldSave(program);
    const plain = landed(week(s));
    C.enabled = true;
    const { state: x } = loadGame(box);
    expect(x.bigTraining).toEqual({ offers: [], until: null, used: false, current: null });
    expect(x.learning).toEqual({ level: 'none', changedWeek: null });
    for (const p of [...x.staff, ...x.candidates]) expect(p).toMatchObject({ learned: { toward: 0, year: {} }, bigTrainedWeek: null, conferenceWeek: null });
    const events = week(x);
    expect(landed(events)).toEqual(plain);
    expect(plain[0]).toMatchObject({ staffId: id, program, group: null });
    expect(events.some((e) => e.type === 'conferenceBack')).toBe(false);
    const p = x.staff.find((y) => y.id === id);
    expect(p.xp).toBe(TRAINING[program].xp);
    system(x, 'training-offers');
    expect(x.bigTraining.offers.length).toBeGreaterThan(0);
    expect(bigTrainingReason(x, x.bigTraining.offers[0], id)).toBeNull();
    p.meaning = 30;
    expect(conferenceReason(x, id)).toMatch(/^Went recently/);
  });

  it('a save with a big training running plays on the same', () => {
    const { s, people } = company();
    start(s, 'design_school', people.slice(0, 3));
    dispatch(s, { type: 'setLearning', level: 'lot' });
    for (let i = 0; i < 2; i++) week(s);
    const again = (state) => { const box = storage(); saveGame(state, box); return loadGame(box).state; };
    const a = again(s), b = again(a);
    expect([b.bigTraining, b.learning, b.staff.map((p) => p.learned)]).toEqual([s.bigTraining, s.learning, s.staff.map((p) => p.learned)]);
    const events = [];
    for (let i = 0; i < 6; i++) { events.push(...tick(a)); expect(b).not.toBe(a); tick(b); }
    expect(b).toEqual(a);
    expect(landed(events)).toHaveLength(3);
  });
});
