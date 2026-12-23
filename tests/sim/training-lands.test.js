import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dispatch, tick, trainOffer, trainReason, createGame } from '../../src/sim/index.js';
import { staffUpkeep, topStats } from '../../src/sim/staff.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { makeCtx } from '../../src/sim/registry.js';
import { applyEffects } from '../../src/sim/effects.js';
import { B } from '../../src/sim/balance.js';
import { TRAINING, TRAINING_TRAITS } from '../../src/data/training.js';
import { TRAITS } from '../../src/data/traits.js';
import { ANGLES } from '../../src/data/angles.js';
import { CATEGORIES } from '../../src/data/categories.js';
import { comboFit } from '../../src/data/combos.js';
import { ROLES } from '../../src/data/roles.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff } from './helpers.js';

const T = B.training;
let keep;
beforeEach(() => { keep = structuredClone(T); T.breakthrough = 0; T.breakthroughSure = Infinity; T.idea = { conference: 0, course: 0 }; });
afterEach(() => { Object.assign(T, keep); });

const rich = (seed = 1) => { const s = game(seed); s.cash = 1e6; s.week = 100; s.candidatesWeek = 100; return s; };
// Idle, so the only xp comes from the training.
const person = (s, role = 'engineer', more = {}) => addStaff(s, role, 'mid', { traits: [], level: 7, xp: 0, assignment: { type: 'idle', targetId: null },
  skills: { features: 40, polish: 40, reliability: 40, novelty: 40 }, knowledge: 30, meaning: 50, ...more });
const go = (s, p, program, focus = 'polish') => dispatch(s, { type: 'train', staffId: p.id, program, focus });
const week = (s) => { const ctx = makeCtx(s); staffUpkeep(ctx); s.week++; return ctx.events; };
const landed = (events) => events.filter((e) => e.type === 'trainingLanded');
// Sends them and plays until they land; returns that week's events.
function land(s, p, program, focus) {
  expect(go(s, p, program, focus).ok).toBe(true);
  for (let i = 0; i < 4; i++) { const ev = week(s); if (landed(ev).length) return ev; }
  throw new Error('never landed');
}
const rises = (e) => Object.fromEntries(e.stats.map((x) => [x.key, x.to - x.from]));

describe('training gives nothing until it lands', () => {
  it.each([['workshop', 1], ['conference', 1], ['course', 2]])('a %s is paid for at once and lands %i week(s) later', (program, weeks) => {
    const s = rich();
    const p = person(s);
    const before = JSON.stringify([p.skills, p.xp, p.meaning, p.knowledge, s.brand]);
    const at = s.week;
    const { events } = go(s, p, program);
    expect(s.cash).toBe(1e6 - TRAINING[program].cost);
    expect(p.training).toEqual({ program, focus: program === 'workshop' ? 'polish' : null, startWeek: at, landsWeek: at + weeks });
    expect(events.some((e) => ['skillTrained', 'levelUp', 'trainingLanded'].includes(e.type))).toBe(false);
    expect(JSON.stringify([p.skills, p.xp, p.meaning, p.knowledge, s.brand])).toBe(before);
    expect(p.mood).toBe(program === 'workshop' ? 'ok' : 'away');
    for (let w = 1; w < weeks; w++) expect(landed(week(s))).toEqual([]);
    const [e] = landed(week(s));
    expect(s.week).toBe(at + weeks);
    expect(e).toMatchObject({ staffId: p.id, program, first: true, promoted: null, legend: false, breakthrough: null, idea: null });
    expect(p.training).toBeNull();
    expect(p.mood).toBe('ok');
    expect(p.xp).toBe(TRAINING[program].xp);
    for (const { key, to } of e.stats) expect(to).toBe(p.skills[key] ?? p[key]);
  });

  it('a workshop says they stay at their desk, and the other two say where they are off to', () => {
    const said = (program) => {
      const s = rich();
      const p = person(s, 'engineer', { name: 'Ines Kovac' });
      const { text, short } = go(s, p, program).events.find((e) => e.type === 'toast');
      return [text, short];
    };
    expect(said('workshop')).toEqual(['Ines Kovac is doing a workshop at their desk this week.', 'Workshop at their desk']);
    expect(said('conference')).toEqual(['Ines Kovac is off to a conference.', 'Off to a conference']);
    expect(said('course')).toEqual(['Ines Kovac is off to a course.', 'Off to a course']);
  });

  it('someone who leaves first brings nothing back, and the cost is gone', () => {
    const s = rich();
    const p = person(s);
    go(s, p, 'course');
    dispatch(s, { type: 'fire', staffId: p.id });
    expect([...week(s), ...week(s), ...week(s)].filter((e) => e.type === 'trainingLanded')).toEqual([]);
    expect(s.cash).toBeLessThanOrEqual(1e6 - TRAINING.course.cost);
  });

  it('the first landing of each program is marked, once per company', () => {
    const s = rich();
    const firsts = (program) => { const p = person(s); return landed(land(s, p, program))[0].first; };
    expect([firsts('workshop'), firsts('workshop'), firsts('course'), firsts('workshop')]).toEqual([true, false, true, false]);
    expect(s.training.landed).toEqual({ workshop: 3, course: 1 });
  });
});

describe('what each program gives', () => {
  const many = (program, role, n = 60) => Array.from({ length: n }, (_, i) => {
    const s = rich(i + 1);
    const p = person(s, role);
    return { s, p, e: landed(land(s, p, program))[0] };
  });

  it('a workshop raises the chosen skill by 1 to 5, and all of them come up', () => {
    const seen = many('workshop', 'engineer').map(({ e }) => rises(e));
    for (const r of seen) expect(Object.keys(r)).toEqual(['polish']);
    expect([...new Set(seen.map((r) => r.polish))].sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('a course raises the two skills the role uses most by 0 to 4, never nothing, and know-how by 10 to 20', () => {
    const [main, second] = topStats('engineer');
    let zero = 0;
    for (const { e } of many('course', 'engineer')) {
      const { knowledge, ...skills } = rises(e);
      expect(Object.keys(skills).sort()).toEqual([main, second].sort());
      for (const n of Object.values(skills)) { expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(4); if (!n) zero++; }
      expect(skills[main] + skills[second]).toBeGreaterThan(0);
      expect(knowledge).toBeGreaterThanOrEqual(10);
      expect(knowledge).toBeLessThanOrEqual(20);
    }
    expect(zero).toBeGreaterThan(0);
  });

  it('a conference raises the main skill and one other the role uses, meaning by 7 to 13, and brand', () => {
    const [main] = topStats('designer');
    const others = new Set();
    for (const { s, e } of many('conference', 'designer')) {
      const { meaning, ...skills } = rises(e);
      expect(Object.keys(skills)).toContain(main);
      for (const k of Object.keys(skills)) if (k !== main) others.add(k);
      expect(skills.reliability).toBeUndefined();
      expect(meaning).toBeGreaterThanOrEqual(7);
      expect(meaning).toBeLessThanOrEqual(13);
      expect(e.stats.some((x) => x.key === 'brand')).toBe(false);
      expect(s.brand).toBeGreaterThan(0);
    }
    expect(others.size).toBe(2);
  });

  it('a role that uses one skill gets both rolls on it', () => {
    const seen = many('course', 'security').map(({ e }) => rises(e));
    for (const r of seen) expect(Object.keys(r).sort()).toEqual(['knowledge', 'reliability']);
    expect(Math.max(...seen.map((r) => r.reliability))).toBeGreaterThan(4);
  });

  it('nothing goes past 100', () => {
    const s = rich();
    const p = person(s, 'engineer', { skills: { features: 100, polish: 99, reliability: 100, novelty: 100 }, knowledge: 95, meaning: 99 });
    expect(landed(land(s, p, 'workshop'))[0].stats).toEqual([{ key: 'polish', from: 99, to: 100 }]);
    s.week += B.trainingGapWeeks;
    land(s, p, 'course');
    expect(p.knowledge).toBe(100);
  });

  it('the reveal goes know-how, meaning, then skills from the smallest rise to the biggest, the main skill last on a tie', () => {
    const [main] = topStats('engineer');
    for (const program of ['course', 'conference']) for (const { e } of many(program, 'engineer', 40)) {
      const skills = e.stats.filter((x) => x.key in { features: 1, polish: 1, reliability: 1, novelty: 1 });
      expect(e.stats.slice(-skills.length)).toEqual(skills);
      const rise = skills.map((x) => x.to - x.from);
      expect(rise).toEqual([...rise].sort((a, b) => a - b));
      if (rise.length === 2 && rise[0] === rise[1]) expect(skills[1].key).toBe(main);
    }
  });
});

describe('levels and promotions land with it', () => {
  it('one event covers the training and the level-up it brings, ahead of their own events', () => {
    const s = rich();
    const p = person(s, 'engineer', { level: B.promoteSeniorLevel - 1, xp: B.xpPerLevel * (B.promoteSeniorLevel - 1) - 1, seniority: 'mid', salary: 1600 });
    const events = land(s, p, 'course');
    const e = landed(events)[0];
    const [main, second] = topStats('engineer');
    expect(e).toMatchObject({ level: { from: B.promoteSeniorLevel - 1, to: B.promoteSeniorLevel }, promoted: 'senior', salary: { from: 1600, to: p.salary } });
    expect(p.salary).toBeGreaterThan(1600);
    const order = events.map((x) => x.type).filter((x) => ['trainingLanded', 'skillTrained', 'levelUp', 'promoted'].includes(x));
    expect(order[0]).toBe('trainingLanded');
    expect(order).toEqual(expect.arrayContaining(['levelUp', 'promoted']));
    const level = events.find((x) => x.type === 'levelUp');
    const trained = Object.fromEntries(events.filter((x) => x.type === 'skillTrained').map((x) => [x.skill, x.gain]));
    for (const st of [main, second]) expect(rises(e)[st]).toBe((level.gains[st] ?? 0) + (trained[st] ?? 0));
  });

  it('someone at work levels up once, not again beside the landing', () => {
    const s = rich();
    const p = person(s, 'engineer', { level: 7, xp: B.xpPerLevel * 7 - 1, assignment: { type: 'maintenance', targetId: null } });
    const events = land(s, p, 'workshop');
    expect(events.filter((x) => x.type === 'levelUp' && x.staffId === p.id)).toHaveLength(1);
    expect(landed(events)[0].level).toEqual({ from: 7, to: 8 });
  });

  it('a landing that makes a legend says so', () => {
    const s = rich();
    const p = person(s, 'engineer', { seniority: 'senior', level: B.maxLevel - 1, xp: B.xpPerLevel * (B.maxLevel - 1) - 1 });
    expect(landed(land(s, p, 'course'))[0].legend).toBe(true);
    expect(p.legend).toBe(true);
  });

  it('the growth history keeps one entry with everything that landed', () => {
    const s = rich();
    const p = person(s);
    const [e] = landed(land(s, p, 'course'));
    expect(p.growth.filter((x) => x.kind === 'trained').map((x) => x.detail)).toEqual([{ program: 'course', stats: e.stats, breakthrough: null, idea: null }]);
  });
});

describe('breakthroughs', () => {
  it('come at most once a year in the company, and the count runs on until the next one is allowed', () => {
    T.breakthrough = 1;
    const s = rich();
    const hits = [];
    for (let i = 0; i < 30; i++) {
      const p = person(s);
      const [e] = landed(land(s, p, 'conference'));
      if (e.breakthrough) hits.push(s.week);
      s.staff = s.staff.filter((x) => x !== p);
      s.week += 3;
    }
    expect(hits.length).toBeGreaterThan(1);
    for (let i = 1; i < hits.length; i++) expect(hits[i] - hits[i - 1]).toBeGreaterThanOrEqual(T.breakthroughGapWeeks);
  });

  it('the 15th return without one is certain; workshops do not count', () => {
    T.breakthroughSure = keep.breakthroughSure;
    const s = rich();
    const once = (program) => { const p = person(s); const [e] = landed(land(s, p, program)); s.staff = s.staff.filter((x) => x !== p); return !!e.breakthrough; };
    for (let i = 0; i < 20; i++) expect(once('workshop')).toBe(false);
    for (let i = 1; i < 15; i++) expect(once('conference'), `return ${i}`).toBe(false);
    expect(once('conference')).toBe(true);
    expect(s.training.sinceBreakthrough).toBe(0);
  });

  it('is a trait without a drawback from the role\'s list about half the time, otherwise +8 on the main skill instead of its roll', () => {
    T.breakthrough = 1;
    const [main] = topStats('engineer');
    let traits = 0;
    const n = 80;
    for (let seed = 1; seed <= n; seed++) {
      const s = rich(seed);
      const p = person(s);
      const events = land(s, p, 'course');
      const [e] = landed(events);
      if (e.breakthrough.traitId) {
        traits++;
        expect(TRAINING_TRAITS.engineer).toContain(e.breakthrough.traitId);
        expect(p.traits).toEqual([e.breakthrough.traitId]);
        expect(events).toContainEqual({ type: 'traitEarned', staffId: p.id, traitId: e.breakthrough.traitId, source: 'training' });
      } else {
        expect(e.breakthrough).toEqual({ skill: main, gain: T.breakthroughSkill });
        expect(rises(e)[main]).toBe(T.breakthroughSkill);
      }
    }
    expect(traits).toBeGreaterThan(n * 0.3);
    expect(traits).toBeLessThan(n * 0.7);
  });

  it('with no room for a trait it is the skill; at 100, the next skill with room; with no room at all, none, and the count carries on', () => {
    T.breakthrough = 1;
    const three = ['loyal', 'cynic', 'night_owl'];
    const [main, second] = topStats('engineer');
    const at = (skills, seed) => { const s = rich(seed); const p = person(s, 'engineer', { traits: [...three], skills }); return { s, e: landed(land(s, p, 'course'))[0] }; };
    for (let seed = 1; seed < 8; seed++) {
      expect(at({ features: 40, polish: 40, reliability: 40, novelty: 40 }, seed).e.breakthrough.skill).toBe(main);
      expect(at({ features: 40, polish: 40, reliability: 40, novelty: 40, [main]: 100 }, seed).e.breakthrough.skill).toBe(second);
    }
    const none = at({ features: 100, polish: 100, reliability: 100, novelty: 100 }, 1);
    expect(none.e.breakthrough).toBeNull();
    expect(none.s.training.sinceBreakthrough).toBe(1);
  });

  it('every role has a list, and none of its traits has a drawback', () => {
    expect(Object.keys(TRAINING_TRAITS).sort()).toEqual(Object.keys(ROLES).sort());
    const worse = { meaningDrain: 1, stamina: 1, resign: 1, salary: 1 };
    for (const id of new Set(Object.values(TRAINING_TRAITS).flat())) {
      for (const [k, v] of Object.entries(TRAITS[id].mods)) expect(worse[k] ? v < 1 : v > 1, `${id} ${k}`).toBe(true);
    }
  });
});

describe('ideas', () => {
  const withIdea = (seed = 1) => { T.idea = { conference: 1, course: 1 }; const s = rich(seed); const p = person(s); return { s, p, e: landed(land(s, p, 'conference'))[0] }; };

  it('is a strong pair the player can build and has not tried, clear of agentic angles and compliance-heavy categories', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { s, p, e } = withIdea(seed);
      const { category, angle } = e.idea;
      const key = `${category}:${angle}`;
      expect(comboFit(category, angle)).toBeGreaterThanOrEqual(T.ideaFit);
      expect(s.market.unlockedCategories).toContain(category);
      expect(s.market.unlockedAngles).toContain(angle);
      expect([!!ANGLES[angle].agentic, !!CATEGORIES[category].compliance]).toEqual([false, false]);
      expect(s.discoveredCombos[key]).toBeCloseTo(comboFit(category, angle), 2);
      expect(s.comboIdeas).toEqual({ [key]: { staffId: p.id, name: p.name, week: s.week - 1 } });
    }
  });

  it('comes at most every 26 weeks in the company, and never from a workshop', () => {
    const { s } = withIdea();
    const again = (program) => { const p = person(s); const [e] = landed(land(s, p, program)); s.staff = s.staff.filter((x) => x !== p); return !!e.idea; };
    expect(again('conference')).toBe(false);
    s.week = s.training.lastIdeaWeek + T.ideaGapWeeks;
    expect(again('workshop')).toBe(false);
    expect(again('course')).toBe(true);
  });

  it('is never a pair already being built', () => {
    T.idea = { conference: 1, course: 1 };
    const s = rich();
    const pairs = s.market.unlockedCategories.flatMap((c) => s.market.unlockedAngles.map((a) => [c, a]))
      .filter(([c, a]) => !CATEGORIES[c].compliance && !ANGLES[a].agentic && comboFit(c, a) >= T.ideaFit && !(`${c}:${a}` in s.discoveredCombos));
    expect(pairs.length).toBeGreaterThan(1);
    s.projects = pairs.slice(1).map(([category, angle], i) => ({ id: `j${i}`, kind: 'new', category, angle }));
    expect(landed(land(s, person(s), 'conference'))[0].idea).toEqual({ category: pairs[0][0], angle: pairs[0][1] });

    const t = rich();
    t.projects = pairs.map(([category, angle], i) => ({ id: `j${i}`, kind: 'new', category, angle }));
    expect(landed(land(t, person(t), 'conference'))[0].idea).toBeNull();
    expect([t.comboIdeas, t.training.lastIdeaWeek]).toEqual([{}, null]);
  });

  it('with no pair left, nothing happens', () => {
    T.idea = { conference: 1, course: 1 };
    const s = rich();
    for (const c of Object.keys(CATEGORIES)) for (const a of Object.keys(ANGLES)) s.discoveredCombos[`${c}:${a}`] = 1;
    expect(landed(land(s, person(s), 'conference'))[0].idea).toBeNull();
    expect([s.comboIdeas, s.training.lastIdeaWeek]).toEqual([{}, null]);
  });

  it('stops being an idea when the pair launches', () => {
    const { s, e } = withIdea();
    const { category, angle } = e.idea;
    const model = ANGLES[angle].ai ? Object.keys(s.models).find((m) => s.models[m].available) : null;
    const { projectId, ok, reason } = dispatch(s, { type: 'startProject', kind: 'new', name: 'Abby\'s idea', category, angle, model, size: 'small' });
    expect(ok, reason).toBe(true);
    const j = s.projects.find((x) => x.id === projectId);
    j.progress = j.pointsNeeded;
    projectsSystem(makeCtx(s));
    expect(s.products.some((x) => x.category === category && x.angle === angle)).toBe(true);
    expect(s.comboIdeas).toEqual({});
    expect(s.discoveredCombos[`${category}:${angle}`]).toBeDefined();
  });
});

describe('time off during a workshop starts after it lands', () => {
  const inWorkshop = () => {
    const s = rich();
    const p = person(s, 'engineer', { hiredWeek: 0 });
    s.flags.vacationDue = Object.fromEntries(s.staff.map((x) => [x.id, 1e6]));
    s.policies.sabbatical = true;
    expect(go(s, p, 'workshop').ok).toBe(true);
    return { s, p };
  };
  const who = (s, p) => s.staff.find((x) => x.id === p.id);
  // The workshop lands with them at their desk, they work the week after, and all their weeks away are still to come.
  const landsThenLeaves = (s, p, weeks, label) => {
    expect(who(s, p).mood).not.toBe('away');
    expect(landed(tick(s)).map((e) => e.staffId)).toEqual([p.id]);
    expect(who(s, p).mood).not.toBe('away');
    tick(s);
    expect(who(s, p)).toMatchObject({ mood: 'away', assignment: { type: 'sabbatical', targetId: null } });
    expect(who(s, p).sabbaticalWeeksLeft).toBe(weeks);
    expect(s.flags[`awayFor_${p.id}`]).toBe(label);
  };

  it('a vacation that falls due waits a week', () => {
    const { s, p } = inWorkshop();
    s.flags.vacationDue[p.id] = s.week;
    landsThenLeaves(s, p, B.vacationWeeks, 'Vacation');
  });

  it('time off the player gives is booked, and they go back to their project after it', () => {
    const { s, p } = inWorkshop();
    s.projects.push({ id: 'jx', kind: 'craft', name: 'x', category: null, angle: null, model: null, size: 'small', researchId: null, pointsNeeded: 1e9, progress: 0,
      stats: { features: 0, polish: 0, reliability: 0, novelty: 0 }, productId: null, startedWeek: s.week, bankedHype: 0 });
    p.assignment = { type: 'project', targetId: 'jx' };
    const r = dispatch(s, { type: 'timeOff', staffId: p.id });
    expect(r.ok).toBe(true);
    expect(r.events.filter((e) => e.type === 'toast').map((e) => e.text)).toEqual([`${p.name} is taking two weeks off, right after the workshop.`]);
    expect(p.assignment.type).toBe('project');
    landsThenLeaves(s, p, B.timeOffWeeks, 'Time off');
    for (let i = 0; i < B.timeOffWeeks; i++) { expect(who(s, p).mood).toBe('away'); tick(s); }
    expect(who(s, p)).toMatchObject({ mood: 'ok', assignment: { type: 'project', targetId: 'jx' } });
  });

  it('a sabbatical waits too, and the last choice of the two counts', () => {
    const { s, p } = inWorkshop();
    expect(dispatch(s, { type: 'timeOff', staffId: p.id }).ok).toBe(true);
    expect(dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'sabbatical', targetId: null } }).ok).toBe(true);
    landsThenLeaves(s, p, B.sabbaticalWeeks, undefined);
  });

  it('so does a break from a decision', () => {
    const { s, p } = inWorkshop();
    applyEffects(makeCtx(s), { awayWeeks: 4 }, p.id);
    landsThenLeaves(s, p, 4, undefined);
  });

  it('survives a save, and someone who left the company takes the booking with them', () => {
    const { s, p } = inWorkshop();
    dispatch(s, { type: 'timeOff', staffId: p.id });
    landsThenLeaves(JSON.parse(JSON.stringify(s)), p, B.timeOffWeeks, 'Time off');
    dispatch(s, { type: 'fire', staffId: p.id });
    tick(s);
    expect(s.flags.leaveBooked).toEqual({});
  });
});

describe('trainOffer says what a program can give before paying', () => {
  it('names the skills and ranges', () => {
    const s = rich();
    const p = person(s);
    const [main, second] = topStats('engineer');
    expect(trainOffer(s, p.id, 'workshop', 'polish')).toEqual({ skills: [{ skill: 'polish', min: 1, max: 5 }], xp: 30, knowledge: { min: 0, max: 0 }, meaning: { min: 0, max: 0 }, brand: 0, awayWeeks: 0, cost: 2000 });
    expect(trainOffer(s, p.id, 'course')).toMatchObject({ skills: [{ skill: main, min: 0, max: 4 }, { skill: second, min: 0, max: 4 }], knowledge: { min: 10, max: 20 }, awayWeeks: 2, cost: 5000 });
    expect(trainOffer(s, p.id, 'conference')).toMatchObject({ skills: [{ skill: main, min: 0, max: 4 }, { skill: null, min: 0, max: 4 }], meaning: { min: 7, max: 13 }, brand: 0.5 });
    expect(trainOffer(s, person(s, 'security').id, 'course').skills).toEqual([{ skill: 'reliability', min: 1, max: 8 }]);
  });

  it('caps the ranges at 100, and gives null for an unknown person, program or focus', () => {
    const s = rich();
    const p = person(s, 'engineer', { skills: { features: 98, polish: 100, reliability: 40, novelty: 40 }, knowledge: 95 });
    expect(trainOffer(s, p.id, 'workshop', 'polish').skills).toEqual([{ skill: 'polish', min: 0, max: 0 }]);
    expect(trainOffer(s, p.id, 'course')).toMatchObject({ skills: [{ skill: 'features', min: 0, max: 2 }, { skill: 'reliability', min: 0, max: 4 }], knowledge: { min: 5, max: 5 } });
    expect([trainOffer(s, 'nobody', 'course'), trainOffer(s, p.id, 'yoga'), trainOffer(s, p.id, 'workshop')]).toEqual([null, null, null]);
    expect(trainReason(s, p.id, 'yoga')).toBe('Unknown program');
  });
});

describe('the rest of the game', () => {
  it('training draws from a stream of its own, and the same game lands the same way', () => {
    const run = () => { const s = rich(7); const p = person(s); const rng = s.rng.s; const e = landed(land(s, p, 'course'))[0]; return { e, same: s.rng.s === rng }; };
    expect(run()).toEqual(run());
    expect(run().same).toBe(true);
  });

  it('new games and older saves have nothing in training; someone away on an old course brings nothing more', () => {
    const fresh = createGame({ seed: 3 });
    const empty = { sinceBreakthrough: 0, lastBreakthroughWeek: null, lastIdeaWeek: null, landed: {} };
    expect([fresh.training, fresh.comboIdeas, fresh.staff.map((p) => p.training)]).toEqual([empty, {}, fresh.staff.map(() => null)]);
    const s = rich();
    const p = person(s);
    go(s, p, 'course');
    const q = person(s);
    go(s, q, 'course');
    delete p.training;
    delete s.training;
    delete s.comboIdeas;
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    saveGame(s, storage);
    const back = loadGame(storage).state;
    expect([back.training, back.comboIdeas]).toEqual([empty, {}]);
    const events = [...tick(back), ...tick(back)];
    expect(landed(events).map((e) => e.staffId)).toEqual([q.id]);
    expect(back.staff.find((x) => x.id === p.id).mood).toBe('ok');
  });
});
