// Training: a person is sent on a program, and what it gives lands all at once when they're back.
import { B } from './balance.js';
import { chance, int, pick, sideRng, weighted } from './rng.js';
import { round, shortText } from './util.js';
import { registerAction } from './registry.js';
import { STATS, endMentorshipsOf, findStaff, levelUp, roleStats, staffMods } from './staff.js';
import { recordGrowth } from './progression.js';
import { TRAINING, TRAINING_TRAITS } from '../data/training.js';
import { ANGLES } from '../data/angles.js';
import { CATEGORIES } from '../data/categories.js';
import { comboFit } from '../data/combos.js';

const raise = (v, n) => Math.min(100, v + n);
const goesAway = (program) => TRAINING[program].awayWeeks > 0;

// Why someone can't train now, in the words `train` refuses with, or null. Without a program it checks only
// the person: away, or still inside the B.trainingGapWeeks wait that any program starts.
export function trainReason(state, staffId, program = null) {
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
    skills, xp: t.xp * staffMods(p).xp, knowledge: span(B.training.knowledge[program] ?? [0, 0], p.knowledge),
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
  p.training = { program, focus: workshop ? focus : null, startWeek: state.week, landsWeek: state.week + Math.max(1, t.awayWeeks) };
  if (goesAway(program)) {
    const before = p.assignment;
    p.mood = 'away';
    p.assignment = { type: 'sabbatical', targetId: null };
    p.sabbaticalWeeksLeft = t.awayWeeks;
    if (before.type === 'project') state.flags[`returnTo_${p.id}`] = before.targetId;
    endMentorshipsOf(state, p);
    state.flags[`awayFor_${p.id}`] = t.name;
  }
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
function rollBreakthrough(state, r, p, rises) {
  const T = B.training;
  const record = state.training;
  record.sinceBreakthrough++;
  const hit = chance(r, T.breakthrough) || record.sinceBreakthrough >= T.breakthroughSure;
  const allowed = record.lastBreakthroughWeek === null || state.week - record.lastBreakthroughWeek >= T.breakthroughGapWeeks;
  if (!hit || !allowed) return null;
  const traits = p.traits.length < 3 ? TRAINING_TRAITS[p.role].filter((id) => !p.traits.includes(id)) : [];
  const skill = roleStats(p.role).find((st) => p.skills[st] < 100);
  if (!traits.length && !skill) return null;
  record.sinceBreakthrough = 0;
  record.lastBreakthroughWeek = state.week;
  if (traits.length && (!skill || chance(r, T.breakthroughTrait))) {
    const traitId = pick(r, traits);
    p.traits.push(traitId);
    return { traitId };
  }
  rises[skill] = T.breakthroughSkill;
  return { skill, gain: Math.min(T.breakthroughSkill, 100 - p.skills[skill]) };
}

// A conference or course can bring back a strong pair the player hasn't tried, isn't building and could build now. Agentic angles
// and compliance-heavy categories are left out, because the filled-in product may offer the pair by itself.
function rollIdea(state, r, p, program) {
  const T = B.training;
  const hit = chance(r, T.idea[program] ?? 0);
  const last = state.training.lastIdeaWeek;
  if (!hit || (last !== null && state.week - last < T.ideaGapWeeks)) return null;
  const taken = new Set([...Object.keys(state.discoveredCombos), ...state.projects.map((j) => `${j.category}:${j.angle}`)]);
  const pairs = state.market.unlockedCategories.filter((c) => !CATEGORIES[c].compliance)
    .flatMap((c) => state.market.unlockedAngles.filter((a) => !ANGLES[a].agentic && comboFit(c, a) >= T.ideaFit && !taken.has(`${c}:${a}`)).map((a) => [c, a]));
  if (!pairs.length) return null;
  const [category, angle] = pick(r, pairs);
  state.training.lastIdeaWeek = state.week;
  state.discoveredCombos[`${category}:${angle}`] = round(comboFit(category, angle), 2);
  state.comboIdeas[`${category}:${angle}`] = { staffId: p.id, name: p.name, week: state.week };
  return { category, angle };
}

// Everything a finished training gives, with the level-ups and promotion its xp brings, in one trainingLanded event
// that carries old and new values. The usual growth events follow it. Its rolls come from a stream of their own.
export function landTraining(ctx, p) {
  const { state } = ctx;
  const T = B.training;
  const { program, focus } = p.training;
  const t = TRAINING[program];
  const r = sideRng(state.seed, `training:${p.id}`, state.week);
  const was = { ...p, skills: { ...p.skills } };
  p.training = null;
  const first = !state.training.landed[program];
  state.training.landed[program] = (state.training.landed[program] ?? 0) + 1;

  p.xp += t.xp * staffMods(p).xp;
  const rises = rollSkills(r, p, program, focus);
  const breakthrough = goesAway(program) ? rollBreakthrough(state, r, p, rises) : null;
  const idea = goesAway(program) ? rollIdea(state, r, p, program) : null;
  if (T.knowledge[program]) p.knowledge = raise(p.knowledge, int(r, ...T.knowledge[program]));
  if (T.meaning[program]) p.meaning = raise(p.meaning, int(r, ...T.meaning[program]));
  state.brand = raise(state.brand, t.brand);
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
  const stats = ['knowledge', 'meaning'].filter((key) => p[key] !== was[key]).map((key) => ({ key, from: was[key], to: p[key] }));
  const skills = STATS.filter((key) => key in rises || p.skills[key] !== was.skills[key]).map((key) => ({ key, from: was.skills[key], to: p.skills[key] }));
  stats.push(...skills.sort((a, b) => (a.to - a.from) - (b.to - b.from) || (a.key === main) - (b.key === main)));
  recordGrowth(state, p, 'trained', { program, stats, breakthrough, idea });
  ctx.emit({
    type: 'trainingLanded', staffId: p.id, program, focus, first, stats,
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
