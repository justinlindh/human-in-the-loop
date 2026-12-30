// Squads: named groups the player posts to work as a unit. Membership lives only on the squad; posting a
// squad dispatches each member's ordinary assignment, so every other system sees people, not squads.
import { B } from './balance.js';
import { clamp, newId } from './util.js';
import { upkeepOf } from './pace.js';
import { registerAction, registerSystem } from './registry.js';
import { isUnlocked } from './unlocks.js';
import { findStaff, tryAssign, defaultAssignment, personKnowHow } from './staff.js';
import { personPoints } from './work.js';

const POSTINGS = new Set(['project', 'maintenance', 'support', 'idle']);

export const squadOf = (state, staffId) => state.squads.find((sq) => sq.memberIds.includes(staffId)) ?? null;
const findSquad = (state, id) => state.squads.find((sq) => sq.id === id) ?? null;
const ready = (state) => state.officeStage >= 1 || state.staff.length >= B.squadUnlockStaff;
const lockedText = () => `Squads unlock with the Office Floor or ${B.squadUnlockStaff} people`;

// Squads unlock the first week the company is ready, silently, and stay unlocked after that.
function unlocked(state) {
  if (!isUnlocked(state, 'squads') && ready(state)) state.unlocks.squads = state.week;
  return isUnlocked(state, 'squads');
}
const cleanName = (name) => (typeof name === 'string' ? name.trim() : '');

const membersText = () => `A squad has 1 to ${B.squadMaxMembers} people`;

function checkMembers(state, memberIds) {
  if (!Array.isArray(memberIds) || memberIds.length < 1 || memberIds.length > B.squadMaxMembers) return membersText();
  if (new Set(memberIds).size !== memberIds.length) return membersText();
  if (memberIds.some((id) => !findStaff(state, id))) return 'No such staff member';
  return null;
}

// What the other systems need of a lead who hands out work (squad-leads.js), all behind B.squadLeads.enabled.
export const leadsOn = () => B.squadLeads.enabled;
export const leadGood = (p) => clamp((p.level - B.squadLeads.level[0]) / (B.squadLeads.level[1] - B.squadLeads.level[0]), 0, 1);
export const ownShare = (squad) => Math.max(0, 1 - B.squadLeads.workPerMember * (squad.memberIds.length - 1));
const ledSquad = (state, staffId) => { const sq = leadsOn() ? squadOf(state, staffId) : null; return sq?.leadId ? sq : null; };

export const placedField = () => (leadsOn() ? { placedBy: null } : {});
export function addLeadFields(state) {
  for (const p of state.staff) p.placedBy ??= null;
  for (const sq of state.squads) { sq.waiting ??= []; sq.moves ??= []; }
}

// What a lead remembers about a squad from week to week: { leadId, plans, drySince }.
export const leadMemory = (state, squad) => ((state.flags.squadLeads ??= {})[squad.id] ??= { leadId: squad.leadId, plans: {}, drySince: null });

// The share of their own work somebody still does beside leading, 1 for everybody else.
export function leadShare(state, p) {
  const sq = ledSquad(state, p.id);
  return sq?.leadId === p.id ? ownShare(sq) : 1;
}

// The Energy somebody at work loses a week because squad mates wait for the lead.
export function carryStrain(state, p) {
  const sq = ledSquad(state, p.id);
  return sq ? Math.min(B.squadLeads.carryMost, B.squadLeads.carry * (sq.waiting ?? []).filter((w) => w.staffId !== p.id).length) : 0;
}

// Leaves a squad without a lead, because the lead left it.
export function dropLead(squad) {
  squad.leadId = null;
  if (leadsOn()) squad.waiting = [];
}

// Somebody whose project is over waits for the lead. Returns false when no lead looks after them.
export function backToLead(state, p) {
  if (!ledSquad(state, p.id)) return false;
  p.assignment = { type: 'idle', targetId: null };
  p.placedBy = null;
  return true;
}

// Notes that the player gave somebody the job they have now.
export function placedByPlayer(state, p) {
  if (leadsOn()) p.placedBy = ledSquad(state, p.id) && p.assignment.type !== 'idle' && p.assignment.type !== 'sabbatical' ? 'player' : null;
}

function forgetPlacing(state, staffIds) {
  if (leadsOn()) for (const p of state.staff) if (staffIds.includes(p.id)) p.placedBy = null;
}

// With a lead, a squad's posting is what most of its members do. On a tie it stays as it is.
export function settlePosting(state, squad) {
  const count = new Map();
  for (const id of squad.memberIds) {
    const a = findStaff(state, id)?.assignment;
    if (!a || a.type === 'idle' || !POSTINGS.has(a.type)) continue;
    const key = `${a.type}:${a.targetId ?? ''}`;
    count.set(key, { n: (count.get(key)?.n ?? 0) + 1, posting: { type: a.type, targetId: a.targetId ?? null } });
  }
  const most = Math.max(0, ...[...count.values()].map((x) => x.n));
  const now = `${squad.posting.type}:${squad.posting.targetId ?? ''}`;
  if (most ? count.get(now)?.n === most : squad.posting.type === 'idle') return;
  squad.posting = most ? [...count.values()].find((x) => x.n === most).posting : { type: 'idle', targetId: null };
  squad.postedWeek = state.week;
}

// Makes memberIds the squad's members: anyone joining leaves their old squad, and any squad that gains or
// loses someone loses half its cohesion.
function setMembers(state, squad, memberIds) {
  const before = new Set(squad.memberIds);
  forgetPlacing(state, [...memberIds.filter((id) => !before.has(id)), ...squad.memberIds.filter((id) => !memberIds.includes(id))]);
  for (const other of state.squads) {
    if (other === squad) continue;
    const kept = other.memberIds.filter((id) => !memberIds.includes(id));
    if (kept.length !== other.memberIds.length) {
      other.memberIds = kept;
      other.crewIds = other.crewIds.filter((id) => kept.includes(id));
      other.cohesion /= 2;
      if (other.leadId && !kept.includes(other.leadId)) dropLead(other);
      if (leadsOn()) other.waiting = (other.waiting ?? []).filter((w) => kept.includes(w.staffId));
    }
  }
  const changed = memberIds.length !== before.size || memberIds.some((id) => !before.has(id));
  squad.memberIds = [...memberIds];
  squad.crewIds = squad.crewIds.filter((id) => memberIds.includes(id));
  if (changed) squad.cohesion /= 2;
  if (squad.leadId && !memberIds.includes(squad.leadId)) dropLead(squad);
  if (leadsOn()) squad.waiting = (squad.waiting ?? []).filter((w) => memberIds.includes(w.staffId));
}

// Why a member can't take a posting, or null. Maintenance is engineering work; the rest follow assign's rules.
function postingBlocker(person, posting) {
  if (posting.type === 'maintenance' && person.role !== 'engineer') return 'Only engineers do maintenance';
  return null;
}

registerAction('createSquad', (ctx, { name, memberIds }) => {
  const { state } = ctx;
  if (!unlocked(state)) return { ok: false, reason: lockedText() };
  if (state.squads.length >= B.squadMax) return { ok: false, reason: `Up to ${B.squadMax} squads` };
  const n = cleanName(name);
  if (!n || n.length > 20) return { ok: false, reason: 'Name the squad' };
  const bad = checkMembers(state, memberIds);
  if (bad) return { ok: false, reason: bad };
  const squad = { id: newId(state, 'q'), name: n, memberIds: [], leadId: null, posting: { type: 'idle', targetId: null },
    afterLaunch: 'upkeep', benchUntil: null, cohesion: 0, formedWeek: state.week, postedWeek: state.week, crewIds: [], ...(leadsOn() ? { waiting: [], moves: [] } : {}) };
  state.squads.push(squad);
  setMembers(state, squad, memberIds);
  return { ok: true, squadId: squad.id };
});

registerAction('renameSquad', (ctx, { squadId, name }) => {
  const squad = findSquad(ctx.state, squadId);
  if (!squad) return { ok: false, reason: 'No such squad' };
  const n = cleanName(name);
  if (!n || n.length > 20) return { ok: false, reason: 'Name the squad' };
  squad.name = n;
  return { ok: true };
});

registerAction('disbandSquad', (ctx, { squadId }) => {
  const { state } = ctx;
  const squad = findSquad(state, squadId);
  if (!squad) return { ok: false, reason: 'No such squad' };
  forgetPlacing(state, squad.memberIds);
  if (state.flags.squadLeads) delete state.flags.squadLeads[squadId];
  state.squads = state.squads.filter((sq) => sq.id !== squadId);
  return { ok: true };
});

registerAction('setSquadMembers', (ctx, { squadId, memberIds }) => {
  const { state } = ctx;
  const squad = findSquad(state, squadId);
  if (!squad) return { ok: false, reason: 'No such squad' };
  const bad = checkMembers(state, memberIds);
  if (bad) return { ok: false, reason: bad };
  setMembers(state, squad, memberIds);
  return { ok: true };
});

registerAction('setSquadLead', (ctx, { squadId, staffId }) => {
  const squad = findSquad(ctx.state, squadId);
  if (!squad) return { ok: false, reason: 'No such squad' };
  if (staffId !== null && !squad.memberIds.includes(staffId)) return { ok: false, reason: 'Not in this squad' };
  if (leadsOn() && squad.leadId !== staffId) {
    // A new lead starts afresh: nobody's wait goes on, and nobody is benched or left on an upkeep crew.
    Object.assign(leadMemory(ctx.state, squad), { leadId: staffId, plans: {}, drySince: null });
    squad.waiting = [];
    if (staffId !== null) Object.assign(squad, { benchUntil: null, crewIds: [] });
  }
  squad.leadId = staffId;
  return { ok: true };
});

registerAction('setSquadAfterLaunch', (ctx, { squadId, mode }) => {
  const squad = findSquad(ctx.state, squadId);
  if (!squad) return { ok: false, reason: 'No such squad' };
  if (mode !== 'upkeep' && mode !== 'maintenance') return { ok: false, reason: 'Unknown mode' };
  squad.afterLaunch = mode;
  return { ok: true };
});

// Posts every member who can take the work, except those in exclude (the player left them off); the rest keep
// what they were doing.
export function postSquad(state, squad, posting, exclude = []) {
  const placed = [];
  const skipped = [];
  const assignment = { type: posting.type, targetId: posting.type === 'project' ? posting.targetId : null };
  for (const id of squad.memberIds) {
    const p = findStaff(state, id);
    const left = exclude.includes(id) ? 'Left off' : null;
    const crew = posting.type !== 'maintenance' && squad.crewIds.includes(id) ? 'On maintenance crew' : null;
    const reason = left ?? crew ?? postingBlocker(p, posting) ?? tryAssign(state, p, assignment);
    if (reason) skipped.push({ staffId: id, reason });
    else placed.push(id);
  }
  return { placed, skipped };
}

registerAction('postSquad', (ctx, { squadId, posting, exclude = [] }) => {
  const { state } = ctx;
  const squad = findSquad(state, squadId);
  if (!squad) return { ok: false, reason: 'No such squad' };
  if (!posting || !POSTINGS.has(posting.type)) return { ok: false, reason: 'Unknown posting' };
  if (posting.type === 'project' && !state.projects.some((j) => j.id === posting.targetId)) return { ok: false, reason: 'No such project' };
  if (!Array.isArray(exclude)) return { ok: false, reason: 'Bad exclude list' };
  if (!squad.memberIds.length) return { ok: false, reason: 'The squad is empty' };
  const { placed, skipped } = postSquad(state, squad, posting, exclude);
  if (!placed.length) return { ok: false, reason: skipped[0].reason, placed, skipped };
  for (const id of placed) placedByPlayer(state, findStaff(state, id));
  squad.posting = { type: posting.type, targetId: posting.type === 'project' ? posting.targetId : null };
  squad.postedWeek = state.week;
  squad.benchUntil = null;
  if (posting.type === 'maintenance') squad.crewIds = [];
  return { ok: true, placed, skipped };
});

// Working the squad's posting, or looking after a product as its upkeep crew.
const onPosting = (squad, p) => p.mood !== 'away' && ((squad.crewIds.includes(p.id) && p.assignment.type === 'maintenance')
  || (squad.posting.type !== 'idle' && p.assignment.type === squad.posting.type
    && (squad.posting.type !== 'project' || p.assignment.targetId === squad.posting.targetId)));

// The output bonus a person gets from their squad's cohesion while working its posting.
export function squadOutputBonus(state, person) {
  for (const sq of state.squads ?? []) {
    if (sq.cohesion > 0 && sq.memberIds.includes(person.id)) return onPosting(sq, person) ? sq.cohesion * B.squadCohesionOutput : 0;
  }
  return 0;
}

// Called when a project finishes, after its team went back to their default work. A squad posted to a new
// product keeps an upkeep crew on it (the engineers who know most, enough to cover its maintenance) and
// benches the rest; after an update, migration or internal project the whole squad is benched, since the
// product already has its upkeep. With afterLaunch 'maintenance' everyone keeps their default work.
export function squadsAfterProject(ctx, project, team, product, { cancelled = false } = {}) {
  const { state } = ctx;
  if (leadsOn()) for (const p of team) backToLead(state, p);
  for (const sq of state.squads ?? []) {
    if (leadsOn() && sq.leadId) { settlePosting(state, sq); continue; }
    if (sq.posting.type !== 'project' || sq.posting.targetId !== project.id) continue;
    const mine = team.filter((p) => sq.memberIds.includes(p.id));
    if (sq.afterLaunch === 'maintenance' && !cancelled) {
      sq.posting = { type: 'maintenance', targetId: null };
      sq.postedWeek = state.week;
      continue;
    }
    const crew = [];
    if (product && project.kind === 'new' && !cancelled) {
      const need = upkeepOf(product.customers);
      let covered = 0;
      for (const p of mine.filter((x) => x.role === 'engineer').sort((a, b) => personKnowHow(b) - personKnowHow(a))) {
        if (crew.length && covered >= need) break;
        crew.push(p);
        const pts = personPoints(state, p);
        covered += pts.features + pts.reliability;
      }
    }
    for (const p of mine) p.assignment = crew.includes(p) ? { type: 'maintenance', targetId: null } : { type: 'idle', targetId: null };
    sq.crewIds = [...new Set([...sq.crewIds, ...crew.map((p) => p.id)])];
    const cared = (state.flags.crewProduct ??= {});
    for (const p of crew) cared[p.id] = product.id;
    sq.posting = { type: 'idle', targetId: null };
    sq.postedWeek = state.week;
    sq.benchUntil = state.week + B.squadBenchWeeks;
    ctx.emit({ type: 'squadFreed', squadId: sq.id, productId: product?.id ?? null, crewIds: crew.map((p) => p.id) });
  }
}

// Weekly: records the unlock, benches run out, crews shed anyone no longer on upkeep, and cohesion builds
// for squads working their posting.
export function squadsSystem(ctx) {
  const { state } = ctx;
  unlocked(state);
  for (const sq of state.squads) {
    const members = sq.memberIds.map((id) => findStaff(state, id)).filter(Boolean);
    // Someone moved off maintenance by hand, or whose product was retired, has left the crew.
    const cared = state.flags.crewProduct ?? {};
    const live = (id) => state.products.some((pr) => pr.id === cared[id] && !pr.killed);
    sq.crewIds = sq.crewIds.filter((id) => findStaff(state, id)?.assignment.type === 'maintenance' && live(id));
    if (sq.benchUntil !== null && state.week >= sq.benchUntil) {
      for (const p of members) if (p.assignment.type === 'idle' && p.mood !== 'away') p.assignment = defaultAssignment(p);
      sq.benchUntil = null;
      sq.posting = { type: 'maintenance', targetId: null };
      sq.postedWeek = state.week;
      ctx.emit({ type: 'squadBenchEnded', squadId: sq.id });
    }
    const working = members.filter((p) => onPosting(sq, p)).length;
    if (members.length && working * 2 >= members.length) sq.cohesion = Math.min(1, sq.cohesion + 1 / B.squadCohesionWeeks);
  }
  const cared = state.flags.crewProduct;
  if (cared) for (const id of Object.keys(cared)) if (!state.squads.some((sq) => sq.crewIds.includes(id))) delete cared[id];
}

registerSystem('squads', squadsSystem, 32);
