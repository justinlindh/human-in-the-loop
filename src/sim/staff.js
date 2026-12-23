import { B } from './balance.js';
import { int, range, pick, shuffle, weighted, next } from './rng.js';
import { clamp, round, newId, marketYear, shortText } from './util.js';
import { ROLES } from '../data/roles.js';
import { TRAITS, NEVER_HIRED } from '../data/traits.js';
import { emptyRecord, addToRecord } from './record.js';
import {
  US_FIRST_NAMES, SOUTH_ASIAN_FIRST_NAMES, INTL_FIRST_NAMES, US_LAST_NAMES, SOUTH_ASIAN_LAST_NAMES, INTL_LAST_NAMES, FAMOUS_NAMES, NAME_VOICE,
} from '../data/names.js';
import { deskCapacity, assignSeats } from './office.js';
import { CHATTER } from '../data/chatter.js';
import { periodChatter, periodCopy } from '../data/period-content.js';
import { registerAction, registerSystem } from './registry.js';
import { onDeparture } from './knowledge.js';
import { emitChat } from './chat.js';
import { modifierBonus } from './modifiers.js';
import { itemBonus, researchBonus } from './bonus.js';
import { onReachedSenior, onLevelUp, progressRecords, recordGrowth } from './progression.js';
import { PATHS, ADDITIVE_PATH_KEYS } from '../data/paths.js';
import { TRAINING } from '../data/training.js';
import { eraLines, eraOnlyAllowsText, eraAtLeast } from './eras.js';
import { remoteLearning } from './ladder.js';
import { purposeLift } from './purpose.js';
import { squadOutputBonus } from './squads.js';
import { tasteFor } from './radio.js';
import { interviewsOn, shapeCandidate, hireFeeMult, onInterviewHire } from './ai-interviews.js';

export const STATS = ['features', 'polish', 'reliability', 'novelty'];
export const SENIORITIES = ['junior', 'mid', 'senior'];

const SHIRTS = ['#4f8cff', '#ff7eb6', '#ffb020', '#34c38f', '#e5484d', '#9b6bff', '#f2efe6', '#2f3a4a', '#7fc8c0', '#d98c5f'];
const HAIR = ['#2b1d16', '#4a3222', '#7a4b2a', '#c68b4e', '#e8c170', '#b8b8b8', '#1c1c24', '#a3442f'];
const PANTS = ['#2e3440', '#4b5563', '#6b4f3a', '#1f3b5c', '#8a7f6a', '#3b3b46'];
const ACCESSORIES = ['none', 'none', 'none', 'none', 'none', 'glasses', 'glasses', 'headphones', 'beanie', 'cap'];

const SKILL_RANGE = { junior: [15, 35], mid: [35, 60], senior: [60, 85] };
const LEVEL_RANGE = { junior: [1, 2], mid: [5, 7], senior: [10, 13] };

export function topStats(role) {
  const w = B.roleWeights[role];
  return [...STATS].filter((st) => w[st] > 0).sort((a, b) => w[b] - w[a]).slice(0, 2);
}

const DEFAULT_MODS = {
  output: 1, meaningDrain: 1, meaningRecovery: 1, mentorBonus: 1, xp: 1, hype: 1, oversight: 1, stamina: 1,
  features: 1, polish: 1, reliability: 1, novelty: 1, resign: 1, salary: 1, catch: 0,
  debtPaydown: 1, knowledgeGain: 1, oversightMeaning: 1, hardProblemNovelty: 1, brandGain: 1, supportHours: 1,
  churn: 1, outageFix: 1, salesBoost: 1, acquisition: 1, brandPerWeek: 0, postureFlat: 0,
};

const LEGEND_BOOST = 1.25;

// Trait mods and career-path mods merged. A Legend's path perk is 25% further from neutral.
// The result depends only on traits, path and legend, so it is shared (frozen) between people and weeks.
// Traits are only ever appended, so a person's entry stays valid while the same array keeps its length.
const MODS_CACHE = new Map();
const MODS_BY_PERSON = new WeakMap();
export function staffMods(person) {
  const { traits, path = null, legend = false } = person;
  const hit = MODS_BY_PERSON.get(person);
  if (hit && hit.traits === traits && hit.n === traits.length && hit.path === path && hit.legend === legend) return hit.m;
  const k = `${traits.join(',')}|${path ?? ''}|${legend ? 1 : 0}`;
  let m = MODS_CACHE.get(k);
  if (!m) { m = Object.freeze(buildMods(person)); MODS_CACHE.set(k, m); }
  MODS_BY_PERSON.set(person, { traits, n: traits.length, path, legend, m });
  return m;
}

function buildMods(person) {
  const m = { ...DEFAULT_MODS };
  for (const id of person.traits) {
    const t = TRAITS[id];
    if (!t) continue;
    for (const [k, v] of Object.entries(t.mods)) m[k] = k === 'catch' ? m[k] + v : m[k] * v;
  }
  const path = person.path ? PATHS[person.path] : null;
  if (path) {
    const boost = person.legend ? LEGEND_BOOST : 1;
    for (const [k, v] of Object.entries(path.mods)) {
      if (ADDITIVE_PATH_KEYS.includes(k)) m[k] += v * boost;
      else m[k] *= 1 + (v - 1) * boost;
    }
  }
  return m;
}

const RANDOM_TRAITS = Object.keys(TRAITS).filter((id) => !NEVER_HIRED.has(id));

// A person's voice for the audio barks, chosen from their first name and id without touching the rng:
// the set follows the name (neutral names take either), the variant (0..7) and pitch spread by id.
export function voiceFor(person) {
  const n = Number(String(person.id).replace(/\D/g, '')) || 0;
  const named = NAME_VOICE[person.name.split(' ')[0]];
  return {
    set: named ?? (n % 2 ? 'fem' : 'masc'),
    variant: (n * 5) % 8,
    pitch: Math.round((((n * 37) % 21) - 10) / 10 * 100) / 100,
  };
}

const FIRST_TIERS = [US_FIRST_NAMES, SOUTH_ASIAN_FIRST_NAMES, INTL_FIRST_NAMES];
const LAST_TIERS = [US_LAST_NAMES, SOUTH_ASIAN_LAST_NAMES, INTL_LAST_NAMES];

// How often each tier is drawn: US, South Asian (a share of the US mix), international.
function tierWeights() {
  const us = 1 - B.intlNameShare;
  return [us * (1 - B.southAsianNameShare), us * B.southAsianNameShare, B.intlNameShare];
}

// One draw picks a name part: it lands in a tier by weight, and the rest of the draw picks within the tier.
// Names `taken` rules out are skipped while any are left. Returns the name and its tier.
function tieredPick(r, tiers, weights, taken) {
  const u = next(r);
  const total = weights.reduce((a, b) => a + b, 0);
  let lo = 0;
  for (let t = 0; t < tiers.length; t++) {
    const w = weights[t] / total;
    if (u < lo + w || t === tiers.length - 1) {
      const left = tiers[t].filter((n) => !taken(n));
      const pool = left.length ? left : tiers[t];
      const f = w > 0 ? Math.min(0.999999, Math.max(0, (u - lo) / w)) : 0;
      return { name: pool[Math.floor(f * pool.length)], tier: t };
    }
    lo += w;
  }
  return null;
}

// A name nobody at the company (staff or candidates) already has: a first name not in use if one is left,
// never a full name in use, and never a famous person's. The last name leans toward the first name's tier
// (B.nameTierMatch) without changing how often each tier comes up overall.
function freshName(state, r) {
  const people = [...(state.staff ?? []), ...(state.candidates ?? [])];
  const firsts = new Set(people.map((p) => p.name.split(' ')[0]));
  const base = tierWeights();
  const first = tieredPick(r, FIRST_TIERS, base, (n) => firsts.has(n));
  const m = B.nameTierMatch;
  const lastWeights = base.map((w, t) => (1 - m) * w + (t === first.tier ? m : 0));
  // The last names already used with this first name, at the company or by someone famous.
  const lasts = new Set([...people.map((p) => p.name), ...FAMOUS_NAMES].filter((n) => n.startsWith(`${first.name} `)).map((n) => n.slice(first.name.length + 1)));
  return `${first.name} ${tieredPick(r, LAST_TIERS, lastWeights, (n) => lasts.has(n)).name}`;
}

export function generateStaff(state, { role, seniority }) {
  const r = state.rng;
  const top = topStats(role);
  const [lo, hi] = SKILL_RANGE[seniority];
  const skills = {};
  // The talent pool improves over the years as people grow up with the tools.
  // A company with real Purpose draws better people once AI is everywhere.
  const growth = B.candidateSkillPerYear * marketYear(state) + (state.era?.id === 'plateau' ? B.purposeHiring * purposeLift(state) : 0);
  for (const st of STATS) {
    const base = (int(r, lo, hi) + growth) * (top.includes(st) ? 1.3 : 1);
    skills[st] = Math.round(clamp(base, 1, 100));
  }
  // AI-flavoured traits (an AI Enthusiast, a Vibe Coder) wait for the AI eras.
  const traits = shuffle(r, RANDOM_TRAITS.filter((id) => eraOnlyAllowsText(state, `${TRAITS[id].name} ${periodCopy(state, 'traits', TRAITS[id]).desc}`)
    && (!TRAITS[id].era || eraAtLeast(state, TRAITS[id].era)))).slice(0, int(r, 0, 2));
  const person = {
    id: newId(state, 's'),
    name: freshName(state, r),
    role, seniority,
    level: int(r, ...LEVEL_RANGE[seniority]), xp: 0,
    skills, speed: round(range(r, 0.8, 1.2), 2),
    meaning: int(r, 70, 90), stamina: 100, knowledge: B.newHireKnowledge, traits,
    assignment: { type: ROLES[role].defaultAssignment, targetId: null },
    mood: 'ok', burnoutWeeks: 0, sabbaticalWeeksLeft: 0,
    salary: 0, hiredWeek: state.week, founder: false, deskId: null, remote: false, call: null, strain: 0,
    path: null, pathPending: seniority === 'senior' && state.unlocks?.paths !== undefined, legend: false, record: emptyRecord(), growth: [], trainedWeek: null,
    appearance: {
      skin: int(r, 0, 5), hair: int(r, 0, 7), hairColor: pick(r, HAIR), shirt: pick(r, SHIRTS),
      pants: pick(r, PANTS), accessory: pick(r, ACCESSORIES), build: int(r, 0, 2),
    },
  };
  person.salary = Math.round((B.salary[seniority] * staffMods(person).salary * range(r, 0.9, 1.1)) / 10) * 10;
  person.voice = voiceFor(person);
  return person;
}

const SENIORITY_WEIGHTS = { senior: 20, mid: 40, junior: 40 };
const ROLE_WEIGHTS = { engineer: 35, designer: 13, marketer: 13, support: 13, security: 13, sales: 13 };

export function refreshCandidates(state) {
  state.candidates = [];
  // Remote-first companies hire from a wider pool.
  const count = B.candidateCount + (state.workPolicy === 'remote' ? B.remoteExtraCandidates : 0)
    + (interviewsOn(state) ? B.aiInterviews.extraCandidates : 0);
  for (let i = 0; i < count; i++) {
    const seniority = weighted(state.rng, SENIORITIES, (s) => SENIORITY_WEIGHTS[s]);
    const role = weighted(state.rng, Object.keys(ROLES), (x) => ROLE_WEIGHTS[x]);
    state.candidates.push(shapeCandidate(state, makeCandidate(state, role, seniority)));
  }
  state.candidatesWeek = state.week;
}

export function makeCandidate(state, role, seniority) {
  const c = generateStaff(state, { role, seniority });
  if (seniority === 'junior' && state.policies.apprenticeship) {
    for (const st of STATS) c.skills[st] = Math.min(100, c.skills[st] + B.apprenticeSkillBonus);
  }
  return c;
}

const MOOD_MULT = { ok: 1, coasting: () => B.coastingOutput, burnout: () => B.burnoutOutput, away: 0 };

const BUILDER_ROLES = new Set(['engineer', 'designer']);

export function outputMult(state, person) {
  const m = MOOD_MULT[person.mood];
  const moodMult = typeof m === 'function' ? m() : (m ?? 1);
  const staminaMult = person.stamina < B.staminaLowBelow ? 0.7 : 1;
  const strained = Math.max(0.6, 1 - B.strainOutputPenalty * Math.max(0, (person.strain ?? 0) - B.strainWarn) / (100 - B.strainWarn));
  const craft = (state.policies.craft_fridays ? B.craftFridaysOutput : 1) * (state.policies.no_crunch ? 1 + B.noCrunchOutput : 1)
    * (state.policies.crunch && BUILDER_ROLES.has(person.role) ? 1 + B.crunchOutput : 1);
  return B.seniorityOutput[person.seniority] * person.speed * moodMult * staminaMult * strained * staffMods(person).output * craft
    * Math.max(0, 1 + modifierBonus(state, 'output') + itemBonus(state, 'output') + (state.policies.daily_standups ? B.standupDailyOutput : 0))
    * (1 + squadOutputBonus(state, person));
}

export const capacity = (state) => deskCapacity(state);

export const findStaff = (state, id) => state.staff.find((p) => p.id === id);

export const isWorking = (p) => p.mood !== 'away' && p.assignment.type !== 'idle' && p.assignment.type !== 'sabbatical';

export const mentorOf = (state, junior) => state.staff.find((p) => p.assignment.type === 'mentor' && p.assignment.targetId === junior.id && p.mood !== 'away');

export const defaultAssignment = (p) => ({ type: ROLES[p.role].defaultAssignment, targetId: null });

export const roleName = (role) => ROLES[role].title ?? ROLES[role].name;

const ASSIGNMENT_TYPES = ['project', 'maintenance', 'oversight', 'mentor', 'hardProblem', 'support', 'sales', 'security', 'marketing', 'idle', 'sabbatical'];

// Sends anyone mentoring this person back to their default assignment.
export function endMentorshipsOf(state, person) {
  for (const m of state.staff) {
    if (m.assignment.type === 'mentor' && m.assignment.targetId === person.id) m.assignment = defaultAssignment(m);
  }
}

// Removes a person from staff and runs departure bookkeeping.
export function removeStaff(state, person) {
  state.staff = state.staff.filter((p) => p.id !== person.id);
  onDeparture(state, person);
}

// Famous companies hire for less: people apply instead of being recruited.
export const hireFee = (state, c) => c.salary * B.hireFeeWeeks * (1 - B.fameHireRelief * (state.fame ?? 0) / 100) * hireFeeMult(state);

// Why this candidate can't be hired right now, or null.
export function hireProblem(state, candidateId) {
  const c = state.candidates.find((x) => x.id === candidateId);
  if (!c) return 'No such candidate';
  if (state.staff.length >= deskCapacity(state)) return 'No free desk';
  if (state.cash < hireFee(state, c)) return 'Not enough cash';
  return null;
}

registerAction('hire', (ctx, { candidateId }) => {
  const why = hireProblem(ctx.state, candidateId);
  if (why) return { ok: false, reason: why };
  hireCandidate(ctx, candidateId);
  return { ok: true };
});

// Hires a candidate that hireProblem has cleared.
export function hireCandidate(ctx, candidateId) {
  const { state } = ctx;
  const c = state.candidates.find((x) => x.id === candidateId);
  const fee = hireFee(state, c);
  state.candidates = state.candidates.filter((x) => x.id !== c.id);
  c.hiredWeek = state.week;
  delete c.watched;
  c.knowledge = Math.min(100, c.knowledge + researchBonus(state, 'newHireKnowledge'));
  if (B.boombox.enabled) c.taste ??= tasteFor(state, c.id);
  state.staff.push(c);
  assignSeats(state);
  state.cash -= fee;
  state.stats.hires++;
  if (c.seniority === 'junior') state.stats.juniorsHired++;
  ctx.emit({ type: 'hire', staffId: c.id });
  onInterviewHire(ctx, c);
  // One hello per week: when several people start together, the first one speaks for the group.
  if (state.flags.helloWeek !== state.week) {
    state.flags.helloWeek = state.week;
    // Hellos remember the last few so back-to-back hiring weeks do not greet the same way.
    const recent = (state.flags.recentHello ??= []);
    const safe = eraLines(state, periodChatter(state, 'hello', CHATTER.hello));
    const pool = safe.filter((l) => !recent.includes(l));
    const line = pick(ctx.rng, pool.length ? pool : safe);
    recent.push(line);
    if (recent.length > B.helloMemory) recent.splice(0, recent.length - B.helloMemory);
    emitChat(ctx, { person: c, text: line });
  }
}

registerAction('fire', (ctx, { staffId }) => {
  const { state } = ctx;
  const p = findStaff(state, staffId);
  if (!p) return { ok: false, reason: 'No such staff member' };
  if (p.founder) return { ok: false, reason: 'Founders cannot be fired' };
  removeStaff(state, p);
  ctx.emit({ type: 'resign', staffId: p.id, name: p.name, fired: true, reason: 'fired' });
  ctx.emit({ type: 'toast', text: `${p.name} has left ${state.companyName}.`, tone: 'info' });
  return { ok: true };
});

export function validateAssignment(state, p, a) {
  if (!a || !ASSIGNMENT_TYPES.includes(a.type)) return 'Unknown assignment';
  if (p.mood === 'away') return 'They are on sabbatical';
  switch (a.type) {
    case 'project':
      if (!state.projects.some((j) => j.id === a.targetId)) return 'No such project';
      break;
    case 'mentor': {
      if (p.seniority === 'junior') return 'Only mids and seniors can mentor';
      const t = findStaff(state, a.targetId);
      if (!t || t.id === p.id || t.seniority !== 'junior') return 'Mentors need a junior to mentor';
      if (state.staff.some((m) => m.id !== p.id && m.assignment.type === 'mentor' && m.assignment.targetId === t.id)) return 'Already has a mentor';
      break;
    }
    case 'hardProblem':
      if (p.seniority !== 'senior') return 'Hard problems need a senior';
      break;
    case 'sabbatical':
      if (!state.policies.sabbatical) return 'Needs the Sabbatical Program';
      break;
    default:
  }
  return null;
}

// Applies an assignment after validation; shared by the action and by events.
export function applyAssignment(state, p, a) {
  const needsTarget = a.type === 'project' || a.type === 'mentor';
  p.assignment = { type: a.type, targetId: needsTarget ? a.targetId : null };
  if (a.type === 'sabbatical') {
    p.mood = 'away';
    p.sabbaticalWeeksLeft = B.sabbaticalWeeks;
    endMentorshipsOf(state, p);
  }
}

export function tryAssign(state, p, a) {
  const reason = validateAssignment(state, p, a);
  if (reason) return reason;
  applyAssignment(state, p, a);
  return null;
}

registerAction('assign', (ctx, { staffId, assignment }) => {
  const p = findStaff(ctx.state, staffId);
  if (!p) return { ok: false, reason: 'No such staff member' };
  const reason = tryAssign(ctx.state, p, assignment);
  return reason ? { ok: false, reason } : { ok: true };
});

// Why someone can't train now, in the words `train` refuses with, or null. Without a program it checks only
// the person: away, or still inside the B.trainingGapWeeks wait that any program starts.
export function trainReason(state, staffId, program = null) {
  const p = findStaff(state, staffId);
  if (!p) return 'No such staff member';
  if (p.mood === 'away') return 'They are away';
  const left = (p.trainedWeek ?? -Infinity) + B.trainingGapWeeks - state.week;
  if (left > 0) return `Trained recently. Can go again in ${left} ${left === 1 ? 'week' : 'weeks'}`;
  return program && state.cash < TRAINING[program].cost ? 'Not enough cash' : null;
}

registerAction('train', (ctx, { staffId, program, focus }) => {
  const { state } = ctx;
  const p = findStaff(state, staffId);
  if (!p) return { ok: false, reason: 'No such staff member' };
  const t = TRAINING[program];
  if (!t) return { ok: false, reason: 'Unknown program' };
  if (t.skill > 0 && !STATS.includes(focus)) return { ok: false, reason: 'Pick a skill to focus' };
  const reason = trainReason(state, staffId, program);
  if (reason) return { ok: false, reason };
  p.trainedWeek = state.week;
  state.cash -= t.cost;
  const gain = t.xp * staffMods(p).xp;
  p.xp += gain;
  const trainedFrom = t.skill > 0 ? p.skills[focus] : null;
  if (t.skill > 0) p.skills[focus] = Math.min(100, p.skills[focus] + t.skill);
  p.meaning = Math.min(100, p.meaning + t.meaning);
  p.knowledge = Math.min(100, p.knowledge + t.knowledge);
  state.brand = Math.min(100, state.brand + t.brand);
  if (t.awayWeeks > 0) {
    const before = p.assignment;
    p.mood = 'away';
    p.assignment = { type: 'sabbatical', targetId: null };
    p.sabbaticalWeeksLeft = t.awayWeeks;
    if (before.type === 'project') state.flags[`returnTo_${p.id}`] = before.targetId;
    endMentorshipsOf(state, p);
    state.flags[`awayFor_${p.id}`] = t.name;
  }
  ctx.emit({ type: 'bubble', staffId: p.id, text: `+${Math.round(gain)} XP`, tone: 'good' });
  if (trainedFrom !== null) ctx.emit({ type: 'skillTrained', staffId: p.id, skill: focus, gain: p.skills[focus] - trainedFrom });
  recordGrowth(state, p, 'trained', { skill: trainedFrom !== null ? focus : null, gain: trainedFrom !== null ? p.skills[focus] - trainedFrom : 0, program });
  ctx.emit({ type: 'toast', text: `${p.name} is off to a ${t.name.toLowerCase()}.`, tone: 'info', topic: 'timeoff', subjectId: p.id, short: shortText(`Off to a ${t.name.toLowerCase()}`) });
  return { ok: true };
});

function levelUp(ctx, p) {
  const { state } = ctx;
  while (p.level < B.maxLevel && p.xp >= B.xpPerLevel * p.level) {
    p.xp -= B.xpPerLevel * p.level;
    p.level++;
    const mentor = state.staff.find((m) => m.assignment.type === 'mentor' && m.assignment.targetId === p.id);
    if (mentor) addToRecord(state, mentor, 'mentored', 1);
    const gains = {};
    for (const st of topStats(p.role)) {
      const before = p.skills[st];
      p.skills[st] = Math.min(100, p.skills[st] + int(ctx.rng, 2, 4));
      if (p.skills[st] > before) gains[st] = p.skills[st] - before;
    }
    ctx.emit({ type: 'levelUp', staffId: p.id, level: p.level, gains });
    recordGrowth(state, p, 'level', { level: p.level, gains });
    (ctx.happenings ??= {}).levelUps = [...(ctx.happenings.levelUps ?? []), p.id];
    onLevelUp(ctx, p);
  }
  if (p.level >= B.maxLevel) p.xp = Math.min(p.xp, B.xpPerLevel * p.level);
  const next = p.seniority === 'junior' && p.level >= B.promoteMidLevel ? 'mid'
    : p.seniority === 'mid' && p.level >= B.promoteSeniorLevel ? 'senior' : null;
  if (!next) return;
  p.seniority = next;
  p.salary = Math.round((B.salary[next] * staffMods(p).salary) / 10) * 10;
  endMentorshipsOf(state, p);
  (ctx.happenings ??= {}).promoted = [...(ctx.happenings.promoted ?? []), p.id];
  emitChat(ctx, { channel: 'wins', from: '@hr-bot', text: `Please congratulate ${p.name}, now a ${next === 'mid' ? 'Mid' : 'Senior'} ${roleName(p.role)}!`, kind: 'win' });
  ctx.emit({ type: 'celebrate', staffId: p.id });
  ctx.emit({ type: 'promoted', staffId: p.id, seniority: next });
  recordGrowth(state, p, 'promoted', { seniority: next });
  if (next === 'senior') onReachedSenior(ctx, p);
}

// How fast a working junior learns: a mentor speeds them up, and automated engineering slows one down without.
export function juniorLearning(state, p, mentor = mentorOf(state, p)) {
  return mentor ? B.mentorXpMult * staffMods(mentor).mentorBonus * remoteLearning(state, p) * remoteLearning(state, mentor)
    : 1 - B.juniorXpAutomationPenalty * state.automation.engineering.level;
}

export function staffUpkeep(ctx) {
  const { state } = ctx;
  for (const p of state.staff) {
    const mods = staffMods(p);
    const working = isWorking(p);
    const mentor = p.seniority === 'junior' ? mentorOf(state, p) : null;
    if (working) {
      let gain = B.xpPerWeekWorking * mods.xp * Math.max(0, 1 + modifierBonus(state, 'xp'));
      if (p.seniority === 'junior') gain *= juniorLearning(state, p, mentor);
      p.xp += gain;
      levelUp(ctx, p);
    }
    const recover = B.staminaRecovery * (1 + itemBonus(state, 'staminaRecovery'));
    if (p.mood === 'away') p.stamina += recover * 0.5;
    else if (working) p.stamina -= B.staminaDrainWorking * mods.stamina * Math.max(0, 1 + modifierBonus(state, 'staminaDrain') + itemBonus(state, 'staminaDrain'));
    else p.stamina += recover * 2;
    p.stamina = clamp(p.stamina, 0, 100);
    if (p.mood === 'away' && p.sabbaticalWeeksLeft > 0) {
      p.sabbaticalWeeksLeft--;
      if (p.sabbaticalWeeksLeft === 0) {
        p.mood = 'ok';
        const back = state.flags[`returnTo_${p.id}`];
        delete state.flags[`returnTo_${p.id}`];
        p.assignment = back && state.projects.some((j) => j.id === back) ? { type: 'project', targetId: back } : defaultAssignment(p);
        const from = state.flags[`awayFor_${p.id}`];
        delete state.flags[`awayFor_${p.id}`];
        ctx.emit({ type: 'toast', text: from ? `${p.name} is back from the ${from.toLowerCase()}, full of ideas.` : `${p.name} is back, rested and dangerous.`, tone: 'good', topic: 'back', subjectId: p.id,
          short: from ? 'Back! Full of ideas' : 'Back, rested and dangerous' });
      }
    }
  }
  for (const p of state.staff) progressRecords(ctx, p);
  if (state.week % 52 === 51 && state.staff.length) {
    for (const p of state.staff) p.salary = Math.round((p.salary * (1 + B.yearlyRaise)) / 10) * 10;
    ctx.emit({ type: 'toast', text: `Annual raises: payroll +${Math.round(B.yearlyRaise * 100)}%.`, tone: 'info' });
  }
  if (state.week - state.candidatesWeek >= (interviewsOn(state) ? B.aiInterviews.refreshWeeks : B.candidateRefreshWeeks)) refreshCandidates(state);
}

registerSystem('staff-upkeep', staffUpkeep, 85);
