// A squad's lead gives its free members their next job, and the lead's level decides how well. All of it is behind
// B.squadLeads.enabled. The parts that other systems need every week are in squads.js.
import { B } from './balance.js';
import { round } from './util.js';
import { chance, next, sideRng } from './rng.js';
import { registerAction, registerSystem } from './registry.js';
import { offered } from './advisors.js';
import { oversightProvided, oversightRequired } from './automation.js';
import { cyberChance, securityPosture } from './incidents.js';
import { meters } from './jobs.js';
import { NOT_YET } from './learning.js';
import { maintenanceNeed, shortOf, supportLoad } from './products.js';
import { liveProducts } from './projects.js';
import { dropFromCrews, jobsBefore } from './release-crew.js';
import { responding } from './responders.js';
import { suffers } from './rest.js';
import { addLeadFields, leadGood, leadMemory, leadsOn, ownShare, settlePosting } from './squads.js';
import { defaultAssignment, findStaff } from './staff.js';
import { planWork, projectRates, weeksToShip } from './work.js';

const COVER = ['support', 'maintenance', 'oversight', 'security'];
const NEEDS_PRODUCT = new Set(['maintenance', 'support', 'sales', 'marketing']);
// Jobs that are never done, so somebody the player put on one stays there until they are given back.
const ENDLESS = new Set([...COVER, 'sales', 'marketing']);
const EXTRA_HANDS = new Set(['research', 'refactor', 'migration', 'y2k_compliance']);

const same = (a, b) => a.type === b.type && (a.targetId ?? null) === (b.targetId ?? null);
const builds = (p) => p.role === 'engineer' || p.role === 'designer' || !!p.founder;
const idle = (p) => p.assignment.type === 'idle';
const tired = (p) => 100 - (p.strain ?? 0) <= B.squadLeads.tiredEnergy;
const membersOf = (state, squad) => squad.memberIds.map((id) => findStaff(state, id)).filter(Boolean);
const findSquad = (state, id) => state.squads.find((sq) => sq.id === id) ?? null;

export const leadWord = (good) => (good < B.squadLeads.okay ? 'weak' : good < B.squadLeads.good ? 'okay' : 'good');

// How much of what a job needs is missing, 0 to 1.
function missing(state, type) {
  switch (type) {
    case 'maintenance': return liveProducts(state).length ? shortOf(planWork(state).maintenance, maintenanceNeed(state)) : 0;
    case 'support': { const { have, need } = supportLoad(state); return liveProducts(state).length ? shortOf(have, need) : 0; }
    case 'oversight': return shortOf(oversightProvided(state), oversightRequired(state));
    default: return cyberChance(state) > 0 ? shortOf(securityPosture(state), B.jobs.posture) : 0;
  }
}

// Agents build updates on their own, so one without people isn't waiting for anybody.
export const leftToAgents = (state, j) => j.kind === 'update' && state.automation.engineering.level > 0;

// What a lead goes by: which jobs are short of people now. Good until somebody's job changes.
function overview(state) {
  const crew = {};
  for (const p of state.staff) {
    const job = p.mood === 'away' ? state.flags[`returnTo_${p.id}`] : p.assignment;
    if (job?.type === 'project') crew[job.targetId] = (crew[job.targetId] ?? 0) + 1;
  }
  const rates = state.projects.length ? projectRates(state) : {};
  // The one that ships soonest first. Those that stand still come last, the one with the least left first.
  const weeks = (j) => weeksToShip(j, rates[j.id]) ?? Number.MAX_SAFE_INTEGER;
  const left = (j) => j.pointsNeeded - j.progress;
  const by = (list) => list.sort((a, b) => weeks(a) - weeks(b) || left(a) - left(b)).map((j) => ({ type: 'project', targetId: j.id }));
  const crewOf = (j) => crew[j.id] ?? 0;
  const full = (j) => (j.kind === 'new' ? B.jobs.crew[j.size] ?? B.jobs.crew.small : EXTRA_HANDS.has(j.kind) ? B.squadLeads.others : 1);
  return {
    alone: by(state.projects.filter((j) => !crewOf(j) && !leftToAgents(state, j))),
    short: COVER.map((type) => ({ type, gap: missing(state, type) })).filter((x) => x.gap > B.squadLeads.short)
      .sort((a, b) => (b.type === 'support') - (a.type === 'support') || b.gap - a.gap).map((x) => x.type),
    more: by(state.projects.filter((j) => crewOf(j) && crewOf(j) < full(j))),
  };
}

// The jobs somebody could be given now, the right one first.
function placesFor(state, p, view = overview(state)) {
  const projects = (list) => (builds(p) ? list : []);
  const cover = view.short.filter((type) => offered(p, type) && (type !== 'maintenance' || p.role === 'engineer')).map((type) => ({ type, targetId: null }));
  const usual = defaultAssignment(p);
  // Security can take in people for years before it is covered, and support is somebody else's trade, so whoever can
  // build goes to new products first.
  const late = (x) => x.type === 'security' || (x.type === 'support' && builds(p));
  const out = [...projects(view.alone), ...cover.filter((x) => !late(x)), ...projects(view.more), ...cover.filter(late)];
  if (usual.type !== 'idle' && (!NEEDS_PRODUCT.has(usual.type) || liveProducts(state).length) && !out.some((x) => same(x, usual))) out.push(usual);
  return out;
}

export const rightJob = (state, p) => placesFor(state, p)[0] ?? null;

// With B.squadLeads.care on, a lead gives a senior with low Meaning a hard problem, and calls them back once they are
// well. Seniors only, as when the player assigns one.
const HARD = { type: 'hardProblem', targetId: null };
const low = (p) => B.squadLeads.care.enabled && p.seniority === 'senior' && p.mood === 'coasting' && !['project', 'hardProblem'].includes(p.assignment.type);
const wellAgain = (p) => B.squadLeads.care.enabled && p.assignment.type === 'hardProblem' && p.placedBy === 'lead'
  && p.meaning > B.squadLeads.care.until;

// Whether the lead may take somebody off what they do. For a project: the job stays covered without them, or it is one
// that comes after projects.
function canSpare(state, p, view) {
  const type = p.assignment.type;
  if (low(p) || wellAgain(p)) return true;
  if (!builds(p) || !(view.alone.length || view.more.length) || !COVER.includes(type)) return false;
  if (type !== 'maintenance' && type === defaultAssignment(p).type) return false;
  if (type === 'security' || type === 'support') return true;
  const without = state.staff.map((x) => (x === p ? { ...p, assignment: { type: 'idle', targetId: null } } : x));
  return missing({ ...state, staff: without }, type) <= B.squadLeads.short;
}

const reachable = (state, p) => p.mood !== 'away' && !responding(state, p.id);

const dice = (state, what, p) => sideRng(state.seed, `lead:${what}:${p.id}`, state.week);

// Systems run before the week goes up, so what they find is first on screen in the next one. Waits count from there.
const onScreen = (state) => state.week + 1;

// How long the lead takes over somebody, drawn when they become free. A good lead gives a tired one time to breathe.
function newPlan(state, p, good) {
  const L = B.squadLeads;
  const breathes = idle(p) && tired(p) && chance(dice(state, 'breath', p), good);
  const breath = breathes ? L.breathWeeks : 0;
  return { idle: idle(p), since: onScreen(state) + breath, until: state.week + breath + Math.round(next(dice(state, 'wait', p)) * L.waitWeeks * (1 - good) ** 2), told: false };
}

function choose(state, p, places, good) {
  const [least, more] = B.squadLeads.rightJob;
  const r = dice(state, 'job', p);
  if (places.length < 2 || chance(r, least + more * good)) return places[0];
  return places[Math.min(places.length - 1, 1 + Math.floor(next(r) * 2))];
}

function leadWeek(ctx, sq, mem) {
  const { state } = ctx;
  const L = B.squadLeads;
  const lead = findStaff(state, sq.leadId);
  const good = leadGood(lead);
  const present = lead.mood !== 'away' && lead.mood !== 'burnout';
  sq.benchUntil = null;
  sq.crewIds = [];
  let view = overview(state);
  let dry = false;
  const plans = {};
  const members = membersOf(state, sq).filter((p) => reachable(state, p));
  for (const p of [...members.filter(idle), ...members.filter((x) => !idle(x))]) {
    if (!idle(p) && (p.placedBy === 'player' || !canSpare(state, p, view))) continue;
    const others = placesFor(state, p, view), none = !others.length;
    if (none && !low(p)) { dry ||= idle(p); continue; }
    let plan = mem.plans[p.id];
    if (plan?.idle !== idle(p)) plan = newPlan(state, p, good);
    // Weeks without other work don't count as waiting for the player, but the lead's own wait goes on.
    if (plan.none && !none) Object.assign(plan, { since: Math.max(plan.since, onScreen(state)), told: false });
    plan.none = none;
    const early = !present || state.week < plan.until;
    const places = !early && low(p) && chance(dice(state, 'care', p), good) ? [HARD] : others;
    if (early || !places.length) { dry ||= none && idle(p); plans[p.id] = plan; continue; }
    const job = choose(state, p, places, good);
    if (same(job, p.assignment)) continue;
    p.assignment = { ...job };
    p.placedBy = same(job, defaultAssignment(p)) ? null : 'lead';
    sq.moves = [...sq.moves, { week: state.week, staffId: p.id, assignment: { ...job } }].slice(-L.movesKept);
    ctx.emit({ type: 'leadGaveWork', squadId: sq.id, staffId: p.id, assignment: { ...job } });
    view = overview(state);
  }
  mem.plans = plans;
  mem.drySince = dry ? mem.drySince ?? onScreen(state) : null;
  sq.waiting = Object.entries(plans).filter(([, x]) => x.idle && !x.none && onScreen(state) >= x.since).map(([staffId, x]) => ({ staffId, since: x.since }));
  for (const { staffId, since } of sq.waiting) {
    if (plans[staffId].told || onScreen(state) - since < L.tellWeeks) continue;
    plans[staffId].told = true;
    ctx.emit({ type: 'squadMemberWaiting', squadId: sq.id, staffId });
  }
  settlePosting(state, sq);
}

registerSystem('squad-leads', (ctx) => {
  if (!leadsOn()) return;
  const { state } = ctx;
  addLeadFields(state);
  const before = jobsBefore(state);
  for (const sq of state.squads) {
    const mem = leadMemory(state, sq);
    if (mem.leadId && !sq.leadId) ctx.emit({ type: 'squadLeadLost', squadId: sq.id });
    mem.leadId = sq.leadId;
    if (sq.leadId) leadWeek(ctx, sq, mem);
    else Object.assign(mem, { plans: {}, drySince: null });
  }
  if (before) dropFromCrews(state, before);
}, 31);

registerAction('giveToLead', ({ state }, { squadId, staffIds = null }) => {
  if (!leadsOn()) return { ok: false, reason: NOT_YET };
  const sq = findSquad(state, squadId);
  if (!sq) return { ok: false, reason: 'No such squad' };
  if (!sq.leadId) return { ok: false, reason: 'This squad has no lead' };
  if (staffIds !== null && !(Array.isArray(staffIds) && staffIds.every((id) => sq.memberIds.includes(id)))) return { ok: false, reason: 'Not in this squad' };
  const back = membersOf(state, sq).filter((p) => p.placedBy === 'player' && (staffIds === null || staffIds.includes(p.id)));
  if (!back.length) return { ok: false, reason: 'You placed nobody there' };
  for (const p of back) p.placedBy = 'lead';
  return { ok: true };
});

const about = (squad, lead) => {
  const good = leadGood(lead);
  return { good, word: leadWord(good), ownWork: round(ownShare(squad), 2) };
};

// What a squad's card shows about its lead. Null when switched off or without a lead.
export function leadInfo(state, squadId) {
  const sq = leadsOn() ? findSquad(state, squadId) : null;
  const lead = sq?.leadId ? findStaff(state, sq.leadId) : null;
  if (!lead) return null;
  const mem = state.flags.squadLeads?.[sq.id];
  const members = membersOf(state, sq);
  const here = members.filter((p) => reachable(state, p));
  const breathing = (p) => idle(p) && mem?.plans[p.id]?.idle && state.week < mem.plans[p.id].since;
  const free = here.filter(idle);
  const view = free.length ? overview(state) : null;
  const without = free.filter((p) => !placesFor(state, p, view).length).map((p) => p.id);
  return {
    staffId: lead.id, ...about(sq, lead),
    waiting: (sq.waiting ?? []).filter((w) => free.some((p) => p.id === w.staffId) && !without.includes(w.staffId)).map((w) => ({ staffId: w.staffId, weeks: state.week - w.since })),
    tired: members.filter((p) => p.mood !== 'away' && (tired(p) || breathing(p))).map((p) => p.id),
    byHand: members.filter((p) => p.placedBy === 'player' && ENDLESS.has(p.assignment.type)).map((p) => p.id),
    noWork: without.length ? { since: mem?.drySince ?? state.week, staffIds: without } : null,
  };
}

// What choosing this member as the lead would mean, or null when switched off or for somebody who isn't in the squad.
export function leadPreview(state, squadId, staffId) {
  const sq = leadsOn() ? findSquad(state, squadId) : null;
  const p = sq?.memberIds.includes(staffId) ? findStaff(state, staffId) : null;
  if (!p) return null;
  const chosen = { ...state, squads: state.squads.map((x) => (x === sq ? { ...sq, leadId: staffId } : x)) };
  return { ...about(sq, p), worse: suffers(state, meters(state), meters(chosen)) };
}
