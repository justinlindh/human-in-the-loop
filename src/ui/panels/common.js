import { ASSIGNMENT_LABEL, B } from '../content.js';
import { jobDoes, worthOf, worthText } from '../jobWorth.js';
import { agentsHere } from '../v2content.js';
import { createRng, next } from '../../sim/rng.js';
import { outageHeadline } from '../../sim/incidents.js';
import { productName } from '../../data/product-names.js';
import { ERA_IDS } from '../../data/eras.js';
import { ROLE_JOBS, ROLE_JOBS_FALLBACK } from '../../data/roles.js';
import { JOB_SKILL, STAT } from '../stats.js';

export const KIND_LABEL = { new: 'New product', update: 'Update', migration: 'Migration', refactor: 'Refactor', craft: 'Craft project', research: 'Internal tool', y2k_compliance: 'Y2K compliance' };

export function projectLabel(state, j) {
  const prod = j.productId ? state.products.find((p) => p.id === j.productId) : null;
  if (j.kind === 'new') return j.name || 'Untitled';
  if (j.kind === 'update') return `${prod?.name ?? j.name ?? 'Product'} v${(prod?.version ?? 1) + 1}`;
  if (j.kind === 'migration') return `Migrate ${prod?.name ?? j.name ?? 'product'}`;
  if (j.kind === 'refactor') return j.name || 'Refactor';
  if (j.kind === 'research') return j.name || 'Internal tool';
  return j.name || 'Craft project';
}

// What someone is doing, as a sentence fragment: project work gets its verb ("Building Legalese",
// "Updating Inboxer to v3"); anything else reads as assignmentText does.
const DEFAULT_NAMES = new Set(['The Big Refactor', 'Refactor', 'Craft project']);
export function doingText(state, p) {
  // Responders leave their work while an outage lasts; their assignment waits for the all-clear.
  if (state.outage?.responderIds?.includes(p.id)) return `Responding: ${outageHeadline(state.products?.find((x) => x.id === state.outage.productId), state.outage.kind)}`;
  const a = p.assignment ?? { type: 'idle' };
  const j = a.type === 'project' ? state.projects.find((x) => x.id === a.targetId) : null;
  if (!j) return assignmentText(state, p);
  const prod = j.productId ? state.products.find((x) => x.id === j.productId) : null;
  const name = prod?.name ?? j.name;
  switch (j.kind) {
    case 'new': return `Building ${j.name || 'a new product'}`;
    case 'update': return `Updating ${name ?? 'a product'} to v${(prod?.version ?? 1) + 1}`;
    case 'migration': return `Migrating ${name ?? 'a product'}`;
    // The sim names these itself ('The Big Refactor', 'Craft project'); those defaults read as no name.
    case 'refactor': return j.name && !DEFAULT_NAMES.has(j.name) ? `Refactoring ${j.name}` : 'Refactoring the code';
    case 'research': return `Researching ${j.name || 'an internal tool'}`;
    case 'y2k_compliance': return 'Renaming date fields';
    default: return j.name && !DEFAULT_NAMES.has(j.name) ? `Crafting ${j.name}` : 'Crafting a side project';
  }
}

// Mentoring happens beside the mentor's own job: the mentor carries who they mentor.
export const mentorOf = (state, junior) => state.staff.find((p) => p.menteeId === junior.id) ?? null;
export const menteeOf = (state, p) => (p.menteeId ? state.staff.find((x) => x.id === p.menteeId) ?? null : null);

// Mentoring stands still while either of the two is away.
export function mentoringText(state, p) {
  const first = (x) => x.name.split(' ')[0];
  const junior = menteeOf(state, p), mentor = mentorOf(state, p);
  const paused = (other) => (!isAvailable(p) ? ` (paused while ${first(p)} is away)` : !isAvailable(other) ? ` (paused while ${first(other)} is away)` : '');
  if (junior) return `Mentoring ${first(junior)}${paused(junior)}`;
  return mentor ? `Mentored by ${first(mentor)}${paused(mentor)}` : '';
}

// Engineering automation moves new, update and migration projects along with nobody assigned.
const AUTOMATED_KINDS = new Set(['new', 'update', 'migration']);
export const automatedProject = (state, j) => (state.automation?.engineering?.level ?? 0) > 0 && AUTOMATED_KINDS.has(j.kind);
// With the calmer pace on, the office sends somebody to an update by itself.
export const officeStaffs = (j) => !!B.pace?.enabled && j.kind === 'update';
// A project with nobody on it that neither automation nor the office will carry.
export const stalledProject = (state, j) => !automatedProject(state, j) && !officeStaffs(j)
  && !state.staff.some((p) => p.assignment?.type === 'project' && p.assignment.targetId === j.id);

export function assignmentText(state, p) {
  const a = p.assignment ?? { type: 'idle' };
  if (a.type === 'project') {
    const j = state.projects.find((x) => x.id === a.targetId);
    return j ? projectLabel(state, j) : 'Project';
  }
  // The sim reuses the sabbatical assignment for vacations, time off and training trips, and names
  // the reason in flags.awayFor_<id>.
  if (a.type === 'sabbatical') return `${state.flags?.[`awayFor_${p.id}`] ?? 'Sabbatical'}${p.sabbaticalWeeksLeft ? ` (${p.sabbaticalWeeksLeft}w)` : ''}`;
  return jobLabel(state, a.type);
}

// A job's name. Before there are agents, the people checking are checking the work.
export const jobLabel = (state, type) => (type === 'oversight' && !agentsHere(state) ? 'Checking the work' : ASSIGNMENT_LABEL[type] ?? type);

// "counts most in Support" for the skill a job of this type goes by, else null.
export const countsMostIn = (state, type, skillId) => (JOB_SKILL[type] === skillId ? `counts most in ${jobLabel(state, type)}` : null);

// "Craft 62 counts most", for a job offered to this person, else null.
export function countingSkill(p, type) {
  const id = JOB_SKILL[type];
  return id ? `${STAT[id].skill} ${Math.round(p.skills?.[id] ?? 0)} counts most` : null;
}

// Options for a person's assignment dropdown. Value encodes "type:targetId".
export function assignmentOptions(state, p) {
  const out = [];
  const add = (type, targetId, label, group) => out.push({ value: `${type}:${targetId ?? ''}`, type, targetId: targetId ?? null, label, group });
  for (const j of state.projects) add('project', j.id, `Build: ${projectLabel(state, j)}`, 'Projects');
  const byRole = ROLE_JOBS[p.role] ?? ROLE_JOBS_FALLBACK;
  for (const t of byRole) {
    add(t, null, jobLabel(state, t), 'Jobs');
    // What counts for this person, what the job does, and what it has and needs.
    const worth = worthOf(state, t);
    if (worth) out.at(-1).sub = [countingSkill(p, t), jobDoes(t), worthText(worth, { brief: true })].filter(Boolean).join(' · ');
  }
  if (p.seniority === 'senior') add('hardProblem', null, 'Hard Problem', 'Growth');
  // Someone away for another reason shows that reason (the current option below), not "Sabbatical".
  const awayFor = p.assignment?.type === 'sabbatical' ? state.flags?.[`awayFor_${p.id}`] : null;
  // While someone is away for another reason, "Sabbatical" is not offered: the current option shows the reason.
  if (!awayFor && (state.policies?.sabbatical || p.assignment?.type === 'sabbatical')) add('sabbatical', null, 'Sabbatical', 'Growth');
  add('idle', null, 'Idle', 'Jobs');
  const cur = `${p.assignment?.type}:${p.assignment?.targetId ?? ''}`;
  if (!out.some((o) => o.value === cur)) add(p.assignment?.type ?? 'idle', p.assignment?.targetId, assignmentText(state, p), 'Current');
  return out;
}

export function isAvailable(p) {
  return p.mood !== 'away' && p.assignment?.type !== 'sabbatical';
}

// Suggestions per game seed, so the same game asks for the same names in the same order.
const suggested = new Map();
// The product name cap is the sim's (B.productNameMax), so the two cannot drift.
export const NAME_MAX = B.productNameMax ?? 20;

// Joke names are tagged by era in src/data/product-names.js; with no era given, every joke is in the pool.
export function suggestName(category, eraId = ERA_IDS.at(-1), seed = 0) {
  const n = (suggested.get(seed) ?? 0) + 1;
  suggested.set(seed, n);
  const rng = createRng((Number(seed) >>> 0) ^ Math.imul(n, 0x9e3779b1));
  return productName(category, (k) => Math.floor(next(rng) * k), n, eraId);
}
