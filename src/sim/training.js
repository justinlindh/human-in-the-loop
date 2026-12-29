// Training: a person is sent on a program, and what it gives lands all at once when they're back.
import { B } from './balance.js';
import { chance, int, pick, sideRng, weighted } from './rng.js';
import { round, shortText } from './util.js';
import { registerAction } from './registry.js';
import { STATS, findStaff, goAway, levelUp, roleStats, staffMods } from './staff.js';
import { recordGrowth } from './progression.js';
import { bigTrainingOn } from './learning.js';
import { landBigTraining } from './big-training.js';
import { atConference, landConference } from './conference.js';
import { BIG_TRAININGS } from '../data/big-trainings.js';
import { TRAINING, TRAINING_TRAITS } from '../data/training.js';
import { ANGLES } from '../data/angles.js';
import { CATEGORIES } from '../data/categories.js';
import { comboFit } from '../data/combos.js';

const raise = (v, n) => Math.min(100, v + n);
const goesAway = (program) => !!BIG_TRAININGS[program] || TRAINING[program].awayWeeks > 0;

// Why someone can't train now, in the words `train` refuses with, or null. Without a program it checks only
// the person: away, or still inside the B.trainingGapWeeks wait that any program starts.
export function trainReason(state, staffId, program = null) {
  if (bigTrainingOn()) return 'Not offered any more';
  const p = findStaff(state, staffId);
  if (!p) return 'No such staff member';
  if (program && !TRAINING[program]) return 'Unknown program';
  if (p.mood === 'away') return 'They are away';
  const left = (p.trainedWeek ?? -Infinity) + B.trainingGapWeeks - state.week;
  if (left > 0) return `Trained recently. Can go again in ${left} ${left === 1 ? 'week' : 'weeks'}`;
  return program && state.cash < TRAINING[program].cost ? 'Not enough cash' : null;
}

// What a program can give this person, for the card before paying: ranges, capped at 100. A conference's second
// skill is picked on the return, so it is null here when there is more than one it could be.
export function trainOffer(state, staffId, program, focus = null) {
  const p = findStaff(state, staffId);
  const t = TRAINING[program];
  if (!p || !t || (program === 'workshop' && !STATS.includes(focus))) return null;
  const top = B.training.rolls.length - 1;
  const range = (skill, min, max) => { const room = skill ? 100 - p.skills[skill] : max; return { skill, min: Math.min(min, room), max: Math.min(max, room) }; };
  const span = ([min, max], v) => ({ min: raise(v, min) - v, max: raise(v, max) - v });
  const [main, ...others] = roleStats(p.role);
  let skills;
  if (program === 'workshop') skills = [range(focus, 1, 1 + top)];
  else if (!others.length) skills = [range(main, 1, 2 * top)];
  else skills = [range(main, 0, top), range(program === 'course' || others.length === 1 ? others[0] : null, 0, top)];
  return {
    skills, xp: t.xp * staffMods(p).xp,
    meaning: span(B.training.meaning[program] ?? [0, 0], p.meaning), brand: t.brand, awayWeeks: t.awayWeeks, cost: t.cost,
  };
}

registerAction('train', (ctx, { staffId, program, focus }) => {
  const { state } = ctx;
  const p = findStaff(state, staffId);
  if (!p) return { ok: false, reason: 'No such staff member' };
  const t = TRAINING[program];
  if (!t) return { ok: false, reason: 'Unknown program' };
  const workshop = program === 'workshop';
  if (workshop && !STATS.includes(focus)) return { ok: false, reason: 'Pick a skill to focus' };
  const reason = trainReason(state, staffId, program);
  if (reason) return { ok: false, reason };
  p.trainedWeek = state.week;
  state.cash -= t.cost;
  // Leaves first: with a training set, goAway would book the leave for after it.
  if (goesAway(program)) goAway(state, p, { weeks: t.awayWeeks, label: t.name });
  p.training = { program, focus: workshop ? focus : null, startWeek: state.week, landsWeek: state.week + Math.max(1, t.awayWeeks) };
  const offTo = `off to a ${t.name.toLowerCase()}`;
  const [text, short] = goesAway(program) ? [`${p.name} is ${offTo}.`, `Off${offTo.slice(3)}`]
    : [`${p.name} is doing a ${t.name.toLowerCase()} at their desk this week.`, `${t.name} at their desk`];
  ctx.emit({ type: 'toast', text, tone: 'info', topic: 'timeoff', subjectId: p.id, short: shortText(short) });
  return { ok: true };
});

// Whether a training held in the office lands this week. The ones that send someone away land as they come back.
export const workshopDue = (state, p) => !!p.training && !goesAway(p.training.program) && state.week + 1 >= p.training.landsWeek;

const roll = (r) => weighted(r, B.training.rolls.map((w, n) => ({ w, n })), (x) => x.w).n;

// How much each skill rises, by skill.
function rollSkills(r, p, program, focus) {
  if (program === 'workshop') return { [focus]: 1 + roll(r) };
  const [main, ...others] = roleStats(p.role);
  const second = !others.length ? main : program === 'course' ? others[0] : pick(r, others);
  const rises = {};
  for (const st of [main, second]) rises[st] = (rises[st] ?? 0) + roll(r);
  if (!Object.values(rises).some(Boolean)) rises[main] = 1;
  return rises;
}

// A return from a conference or course can be a breakthrough: a new trait, or a much bigger rise in place of a
// roll (written into `rises`). At most one a year in the company, and certain once enough returns went without.
// sure: it comes whatever the chance and the yearly limit say. onTop: the rise is added to what the skill gets anyway.
export function rollBreakthrough(state, r, p, rises, { sure = false, onTop = false } = {}) {
  const T = B.training;
  const record = state.training;
  record.sinceBreakthrough++;
  const hit = chance(r, T.breakthrough) || record.sinceBreakthrough >= T.breakthroughSure;
  const allowed = record.lastBreakthroughWeek === null || state.week - record.lastBreakthroughWeek >= T.breakthroughGapWeeks;
  if (!sure && (!hit || !allowed)) return null;
  const traits = p.traits.length < 3 ? TRAINING_TRAITS[p.role].filter((id) => !p.traits.includes(id)) : [];
  const has = (st) => p.skills[st] + (onTop ? rises[st] ?? 0 : 0);
  const skill = roleStats(p.role).find((st) => has(st) < 100);
  if (!traits.length && !skill) return null;
  record.sinceBreakthrough = 0;
  record.lastBreakthroughWeek = state.week;
  if (traits.length && (!skill || chance(r, T.breakthroughTrait))) {
    const traitId = pick(r, traits);
    p.traits.push(traitId);
    return { traitId };
  }
  const gain = Math.min(T.breakthroughSkill, 100 - has(skill));
  rises[skill] = has(skill) - p.skills[skill] + T.breakthroughSkill;
  return { skill, gain };
}

// The strong pairs the player hasn't tried, isn't building and could build now. Agentic angles and compliance-heavy
// categories are left out, because the filled-in product may offer the pair by itself.
export function ideaPairs(state) {
  const taken = new Set([...Object.keys(state.discoveredCombos), ...state.projects.map((j) => `${j.category}:${j.angle}`)]);
  return state.market.unlockedCategories.filter((c) => !CATEGORIES[c].compliance)
    .flatMap((c) => state.market.unlockedAngles.filter((a) => !ANGLES[a].agentic && comboFit(c, a) >= B.training.ideaFit && !taken.has(`${c}:${a}`)).map((a) => [c, a]));
}

// Somebody can bring one of those pairs back, with the given chance.
export function rollIdea(state, r, p, likely) {
  const hit = chance(r, likely);
  const last = state.training.lastIdeaWeek;
  if (!hit || (last !== null && state.week - last < B.training.ideaGapWeeks)) return null;
  const pairs = ideaPairs(state);
  if (!pairs.length) return null;
  const [category, angle] = pick(r, pairs);
  state.training.lastIdeaWeek = state.week;
  state.discoveredCombos[`${category}:${angle}`] = round(comboFit(category, angle), 2);
  state.comboIdeas[`${category}:${angle}`] = { staffId: p.id, name: p.name, week: state.week };
  return { category, angle };
}

export function landTraining(ctx, p) {
  const { state } = ctx;
  const { program, focus } = p.training;
  if (BIG_TRAININGS[program]) { landBigTraining(ctx, p); return; }
  if (atConference(p)) { landConference(ctx, p); return; }
  const t = TRAINING[program];
  const away = goesAway(program);
  const meaning = B.training.meaning[program];
  const first = !state.training.landed[program];
  state.training.landed[program] = (state.training.landed[program] ?? 0) + 1;
  state.brand = raise(state.brand, t.brand);
  land(ctx, p, {
    first, group: null, xp: t.xp * staffMods(p).xp,
    give(r) {
      const rises = rollSkills(r, p, program, focus);
      return {
        rises,
        breakthrough: away ? rollBreakthrough(state, r, p, rises) : null,
        idea: away ? rollIdea(state, r, p, B.training.idea[program] ?? 0) : null,
        meaning: meaning ? int(r, ...meaning) : 0,
      };
    },
  });
}

// Everything a finished training gives, with the level-ups and promotion its xp brings, in one trainingLanded event
// that carries old and new values. The usual growth events follow it. give(r) rolls what it brings, in the order its
// fields are listed: { rises, breakthrough, idea, meaning }, from a stream of its own.
export function land(ctx, p, { first, group, xp, give }) {
  const { state } = ctx;
  const { program, focus } = p.training;
  const r = sideRng(state.seed, `training:${p.id}`, state.week);
  const was = { ...p, skills: { ...p.skills } };
  p.training = null;
  p.xp += xp;
  const { rises, breakthrough, idea, meaning } = give(r);
  p.meaning = raise(p.meaning, meaning);
  const trained = [];
  for (const [skill, n] of Object.entries(rises)) {
    const from = p.skills[skill];
    p.skills[skill] = raise(from, n);
    if (p.skills[skill] > from) trained.push({ type: 'skillTrained', staffId: p.id, skill, gain: p.skills[skill] - from });
  }

  // Level-ups happen before the event so it can show where everything ended up, and are told after it.
  ctx.happenings ??= {};
  const growth = [];
  levelUp({ ...ctx, emit: (e) => growth.push(e) }, p);

  const main = roleStats(p.role)[0];
  const stats = p.meaning !== was.meaning ? [{ key: 'meaning', from: was.meaning, to: p.meaning }] : [];
  const skills = STATS.filter((key) => key in rises || p.skills[key] !== was.skills[key]).map((key) => ({ key, from: was.skills[key], to: p.skills[key] }));
  stats.push(...skills.sort((a, b) => (a.to - a.from) - (b.to - b.from) || (a.key === main) - (b.key === main)));
  recordGrowth(state, p, 'trained', { program, stats, breakthrough, idea });
  ctx.emit({
    type: 'trainingLanded', staffId: p.id, program, focus, group, first, stats,
    level: { from: was.level, to: p.level }, promoted: p.seniority !== was.seniority ? p.seniority : null,
    salary: { from: was.salary, to: p.salary }, legend: !!p.legend && !was.legend, breakthrough, idea,
  });
  for (const e of trained) ctx.emit(e);
  if (breakthrough?.traitId) {
    ctx.emit({ type: 'traitEarned', staffId: p.id, traitId: breakthrough.traitId, source: 'training' });
    recordGrowth(state, p, 'trait', { traitId: breakthrough.traitId, source: 'training' });
  }
  for (const e of growth) ctx.emit(e);
}
