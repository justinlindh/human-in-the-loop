import { B } from './balance.js';
import { int, range, pick, shuffle, weighted, next } from './rng.js';
import { clamp, round, newId, marketYear } from './util.js';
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
import { leaveThing, missPerson } from './left-behind.js';
import { emitChat } from './chat.js';
import { modifierBonus } from './modifiers.js';
import { itemBonus, researchBonus } from './bonus.js';
import { onReachedSenior, onLevelUp, progressRecords, recordGrowth } from './progression.js';
import { PATHS, ADDITIVE_PATH_KEYS } from '../data/paths.js';
import { landTraining, workshopDue } from './training.js';
import { bigTrainingOn, learningTime, noLearner } from './learning.js';
import { eraLines, eraOnlyAllowsText, eraAtLeast } from './eras.js';
import { remoteLearning } from './ladder.js';
import { purposeLift } from './purpose.js';
import { leadShare, placedByPlayer, placedField, squadOutputBonus } from './squads.js';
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

// The skills a role uses, the one it uses most first.
export function roleStats(role) {
  const w = B.roleWeights[role];
  return [...STATS].filter((st) => w[st] > 0).sort((a, b) => w[b] - w[a]);
}
export const topStats = (role) => roleStats(role).slice(0, 2);

const DEFAULT_MODS = {
  output: 1, meaningDrain: 1, meaningRecovery: 1, mentorBonus: 1, xp: 1, hype: 1, oversight: 1, stamina: 1,
  features: 1, polish: 1, reliability: 1, novelty: 1, resign: 1, salary: 1, catch: 0,
  debtPaydown: 1, oversightMeaning: 1, hardProblemNovelty: 1, brandGain: 1, supportHours: 1,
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

// The talent pool improves over the years as people grow up with the tools.
// A company with real Purpose draws better people once AI is everywhere.
const poolGrowth = (state) => B.candidateSkillPerYear * marketYear(state) + (state.era?.id === 'plateau' ? B.purposeHiring * purposeLift(state) : 0);

// A plain mid-level hire for sums about somebody who isn't here: the middle of every range, no traits, no job.
// It draws no randomness and joins nothing.
export function typicalStaff(state, role) {
  const top = topStats(role), growth = poolGrowth(state), middle = ([lo, hi]) => (lo + hi) / 2;
  return {
    id: null, role, seniority: 'mid', level: middle(LEVEL_RANGE.mid), traits: [], path: null, legend: false, mood: 'ok', strain: 0, remote: false,
    skills: Object.fromEntries(STATS.map((st) => [st, clamp((middle(SKILL_RANGE.mid) + growth) * (top.includes(st) ? 1.3 : 1), 1, 100)])),
    assignment: { type: 'idle', targetId: null },
  };
}

export function generateStaff(state, { role, seniority }) {
  const r = state.rng;
  const top = topStats(role);
  const [lo, hi] = SKILL_RANGE[seniority];
  const skills = {};
  const growth = poolGrowth(state);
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
    skills, meaning: int(r, 70, 90), traits,
    assignment: { type: ROLES[role].defaultAssignment, targetId: null }, menteeId: null,
    mood: 'ok', burnoutWeeks: 0, sabbaticalWeeksLeft: 0,
    salary: 0, hiredWeek: state.week, founder: false, deskId: null, remote: false, call: null, strain: 0,
    path: null, pathPending: seniority === 'senior' && state.unlocks?.paths !== undefined, legend: false, record: emptyRecord(), growth: [], trainedWeek: null, training: null,
    appearance: {
      skin: int(r, 0, 5), hair: int(r, 0, 7), hairColor: pick(r, HAIR), shirt: pick(r, SHIRTS),
      pants: pick(r, PANTS), accessory: pick(r, ACCESSORIES), build: int(r, 0, 2),
    },
    ...(bigTrainingOn() ? noLearner() : {}), ...placedField(),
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
  const strained = 1 - B.strainOutputPenalty * Math.max(0, (person.strain ?? 0) - B.strainOutputFrom) / (100 - B.strainOutputFrom);
  const craft = (state.policies.craft_fridays ? B.craftFridaysOutput : 1) * (state.policies.no_crunch ? 1 + B.noCrunchOutput : 1)
    * (state.policies.crunch && BUILDER_ROLES.has(person.role) ? 1 + B.crunchOutput : 1);
  return B.seniorityOutput[person.seniority] * (1 + B.levelOutput.perLevel * (person.level - B.levelOutput.par)) * moodMult * strained * staffMods(person).output * craft
    * Math.max(0, 1 + modifierBonus(state, 'output') + itemBonus(state, 'output') + (state.policies.daily_standups ? B.standupDailyOutput : 0))
    * (1 + squadOutputBonus(state, person)) * (1 - learningTime(state, person)) * leadShare(state, person);
}

// How well someone knows the systems, 0 to 100. It comes from their level alone.
export const personKnowHow = (p) => Math.min(100, B.knowHow.base + B.knowHow.perLevel * p.level);

// How much a job's main skill multiplies what someone gets done in it: 1 at B.jobSkill.par.
export const jobSkill = (p, skill) => Math.max(B.jobSkill.least, 1 + B.jobSkill.slope * (p.skills[skill] - B.jobSkill.par) / 100);

// How good someone is at a skill, 0 to 1. Nothing up to B.goodSkillFrom, so a beginner adds nothing here.
export const goodSkill = (p, skill) => Math.max(0, (p.skills[skill] - B.goodSkillFrom) / (100 - B.goodSkillFrom));

export const capacity = (state) => deskCapacity(state);

export const findStaff = (state, id) => state.staff.find((p) => p.id === id);

export const isWorking = (p) => p.mood !== 'away' && p.assignment.type !== 'idle' && p.assignment.type !== 'sabbatical';

// Mentoring goes on beside the mentor's own job, in menteeId. It pauses while either of the two is away:
// mentorOf and menteeOf find the other one only while it goes on, hasMentor also counts a paused one.
export const mentorOf = (state, junior) => (junior.mood === 'away' ? undefined : state.staff.find((p) => p.menteeId === junior.id && p.mood !== 'away'));
export const menteeOf = (state, mentor) => (mentor.menteeId && mentor.mood !== 'away' ? state.staff.find((p) => p.id === mentor.menteeId && p.mood !== 'away') : undefined);
export const hasMentor = (state, junior) => state.staff.some((p) => p.menteeId === junior.id);

export const defaultAssignment = (p) => ({ type: ROLES[p.role].defaultAssignment, targetId: null });

export const roleName = (role) => ROLES[role].title ?? ROLES[role].name;

const ASSIGNMENT_TYPES = ['project', 'maintenance', 'oversight', 'hardProblem', 'support', 'sales', 'security', 'marketing', 'idle', 'sabbatical'];

// Ends the mentoring of someone who was promoted or left the company.
export function endMentorshipsOf(state, person) {
  for (const m of state.staff) if (m.menteeId === person.id) m.menteeId = null;
}

// Why this person can't mentor that one, or null.
export function mentorProblem(state, p, menteeId) {
  if (p.seniority === 'junior') return 'Only mids and seniors can mentor';
  const junior = findStaff(state, menteeId);
  if (!junior || junior.id === p.id || junior.seniority !== 'junior') return 'Mentors need a junior to mentor';
  if (state.staff.some((m) => m.id !== p.id && m.menteeId === junior.id)) return 'Already has a mentor';
  return p.mood === 'away' ? 'They are on sabbatical' : null;
}

registerAction('setMentee', ({ state }, { staffId, menteeId = null }) => {
  const p = findStaff(state, staffId);
  if (!p) return { ok: false, reason: 'No such staff member' };
  const reason = menteeId === null ? null : mentorProblem(state, p, menteeId);
  if (reason) return { ok: false, reason };
  p.menteeId = menteeId;
  return { ok: true };
});

// What the interface calls time away after burning out from low Energy. It gives Energy back and no Meaning.
export const SICK_LEAVE = 'Signed off sick';
export const onSickLeave = (state, p) => p.mood === 'away' && state.flags[`awayFor_${p.id}`] === SICK_LEAVE;

// Sends someone away for some weeks. In the middle of a workshop the leave is booked instead, in flags.leaveBooked,
// and startBookedLeave begins it once they have worked the week after the workshop lands. Returns whether they left now.
// label: what the interface calls it (none for a sabbatical); backToJob: they return to the job they have now, which
// waits in flags.returnTo_<id>, rather than to their role's usual one.
export function goAway(state, p, { weeks, label = null, backToJob = true }) {
  if (p.training) {
    (state.flags.leaveBooked ??= {})[p.id] = { weeks, label, backToJob };
    return false;
  }
  if (backToJob) state.flags[`returnTo_${p.id}`] = { ...p.assignment };
  else delete state.flags[`returnTo_${p.id}`];
  p.mood = 'away';
  p.assignment = { type: 'sabbatical', targetId: null };
  p.sabbaticalWeeksLeft = weeks;
  if (label) state.flags[`awayFor_${p.id}`] = label;
  return true;
}

// The job someone who is away comes back to: the one they had, or their usual one when that is gone or they are on
// a sabbatical. Null for someone who is here.
export function jobAfterLeave(state, p) {
  if (p.mood !== 'away') return null;
  const had = state.flags[`returnTo_${p.id}`];
  return had && !jobProblem(state, p, had) ? { ...had } : defaultAssignment(p);
}

// Whether someone's workshop has landed and their booked leave starts at the end of this week.
export const leavingNow = (state, p) => !p.training && p.mood !== 'away' && !!state.flags.leaveBooked?.[p.id];

// Begins the leave of everyone whose workshop has landed. onLeave(person, leave) runs for each.
export function startBookedLeave(state, onLeave) {
  const booked = state.flags.leaveBooked ?? {};
  for (const [id, leave] of Object.entries(booked)) {
    const p = findStaff(state, id);
    if (p?.training) continue;
    delete booked[id];
    if (!p || p.mood === 'away') continue;
    goAway(state, p, leave);
    onLeave(p, leave);
  }
}

// Removes a person from staff and runs departure bookkeeping.
export function removeStaff(state, person) {
  state.staff = state.staff.filter((p) => p.id !== person.id);
  // The others on a big training finish it without them.
  const training = state.bigTraining?.current;
  if (training) {
    training.staffIds = training.staffIds.filter((id) => id !== person.id);
    if (!training.staffIds.length) state.bigTraining.current = null;
  }
  onDeparture(state, person);
}

// The same for someone who leaves by their own choice. Render reads the flag, so an old hand's goodbye scene plays
// at most once a game.
export function resignFrom(state, person) {
  leaveThing(state, person);
  removeStaff(state, person);
  if (person.founder) return;
  state.flags.longestServedLeft = Math.max(state.flags.longestServedLeft ?? 0, state.week - person.hiredWeek);
}

// The same for someone the company sends away: a colleague will miss them.
export function letGo(ctx, person) {
  const { state } = ctx;
  leaveThing(state, person);
  missPerson(state, person);
  removeStaff(state, person);
  ctx.emit({ type: 'resign', staffId: person.id, name: person.name, fired: true, reason: 'fired' });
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
  c.xp += researchBonus(state, 'newHireXp');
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
  letGo(ctx, p);
  ctx.emit({ type: 'toast', text: `${p.name} has left ${state.companyName}.`, tone: 'info' });
  return { ok: true };
});

export function validateAssignment(state, p, a) {
  if (!a || !ASSIGNMENT_TYPES.includes(a.type)) return 'Unknown assignment';
  if (p.mood === 'away') return 'They are on sabbatical';
  return jobProblem(state, p, a);
}

// Why this person can't do this job, whether or not they are here now, or null.
function jobProblem(state, p, a) {
  switch (a.type) {
    case 'project':
      if (!state.projects.some((j) => j.id === a.targetId)) return 'No such project';
      break;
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
  if (a.type === 'sabbatical') { goAway(state, p, { weeks: B.sabbaticalWeeks, backToJob: false }); return; }
  p.assignment = { type: a.type, targetId: a.type === 'project' ? a.targetId : null };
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
  if (reason) return { ok: false, reason };
  placedByPlayer(ctx.state, p);
  if (assignment.type === 'sabbatical' && p.mood !== 'away') {
    ctx.emit({ type: 'toast', text: `${p.name}'s sabbatical starts right after the workshop.`, tone: 'good', topic: 'timeoff', subjectId: p.id, short: 'Workshop first, then away' });
  }
  return { ok: true };
});

export function levelUp(ctx, p) {
  const { state } = ctx;
  while (p.level < B.maxLevel && p.xp >= B.xpPerLevel * p.level) {
    p.xp -= B.xpPerLevel * p.level;
    p.level++;
    const mentor = mentorOf(state, p);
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
  const from = p.salary;
  p.salary = Math.round((B.salary[next] * staffMods(p).salary) / 10) * 10;
  endMentorshipsOf(state, p);
  (ctx.happenings ??= {}).promoted = [...(ctx.happenings.promoted ?? []), p.id];
  emitChat(ctx, { channel: 'wins', from: '@hr-bot', text: `Please congratulate ${p.name}, now a ${next === 'mid' ? 'Mid' : 'Senior'} ${roleName(p.role)}!`, kind: 'win' });
  ctx.emit({ type: 'celebrate', staffId: p.id });
  ctx.emit({ type: 'promoted', staffId: p.id, seniority: next, salary: { from, to: p.salary } });
  recordGrowth(state, p, 'promoted', { seniority: next });
  if (next === 'senior') onReachedSenior(ctx, p);
}

// How fast a working junior learns: a mentor speeds them up, and automated engineering slows one down without.
export function juniorLearning(state, p, mentor = mentorOf(state, p)) {
  return mentor ? B.mentorXpMult * staffMods(mentor).mentorBonus * remoteLearning(state, p) * remoteLearning(state, mentor)
    : 1 - B.juniorXpAutomationPenalty * state.automation.engineering.level;
}

// The xp a week of work gives this person.
export function weeklyXp(state, p, mentor) {
  const gain = B.xpPerWeekWorking * staffMods(p).xp * Math.max(0, 1 + modifierBonus(state, 'xp')) * (1 + itemBonus(state, 'knowledgeGain'));
  return p.seniority === 'junior' ? gain * juniorLearning(state, p, mentor) : gain;
}

// Counts down a week of someone's time away and returns whether they are back, in the job they go to.
export function weekAway(state, p) {
  if (p.mood !== 'away' || !(p.sabbaticalWeeksLeft > 0) || --p.sabbaticalWeeksLeft > 0) return false;
  const had = state.flags[`returnTo_${p.id}`];
  p.assignment = jobAfterLeave(state, p);
  // Nobody chose the job they come back to when it isn't the one they had.
  if (p.placedBy && !(had?.type === p.assignment.type && (had.targetId ?? null) === p.assignment.targetId)) p.placedBy = null;
  p.mood = 'ok';
  delete state.flags[`returnTo_${p.id}`];
  return true;
}

export function staffUpkeep(ctx) {
  const { state } = ctx;
  for (const p of state.staff) {
    if (isWorking(p)) {
      p.xp += weeklyXp(state, p, p.seniority === 'junior' ? mentorOf(state, p) : null);
      // A workshop landing this week levels them up itself, so it all shows at once.
      if (!workshopDue(state, p)) levelUp(ctx, p);
    }
    if (workshopDue(state, p)) landTraining(ctx, p);
    if (!ctx.atWork?.has(p.id) && weekAway(state, p)) {
      const from = state.flags[`awayFor_${p.id}`];
      delete state.flags[`awayFor_${p.id}`];
      const [text, short] = from === SICK_LEAVE ? ['is back from sick leave, and feels like a person again.', 'Back, and a person again']
        : from ? [`is back from the ${from.toLowerCase()}, full of ideas.`, 'Back! Full of ideas'] : ['is back, rested and dangerous.', 'Back, rested and dangerous'];
      ctx.emit({ type: 'toast', text: `${p.name} ${text}`, tone: 'good', topic: 'back', subjectId: p.id, short });
      if (p.training) landTraining(ctx, p);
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
