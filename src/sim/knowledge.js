import { forgetCarry } from './record.js';
import { B } from './balance.js';
import { clamp, sum } from './util.js';
import { registerSystem } from './registry.js';
import { researchBonus } from './bonus.js';
import { endMentorshipsOf, personKnowHow, staffMods } from './staff.js';
import { bumpDebt } from './debt.js';
import { responding } from './responders.js';
import { coolerShare } from './cooler.js';
import { dropLead } from './squads.js';

// Called whenever someone leaves (fired, resigned, event). The person must already be removed from staff.
export function onDeparture(state, person) {
  // Everyone who leaves joins the alumni network.
  const alumni = (state.flags.alumni ??= []);
  // The alumni list keeps the most recent few; this counts everyone who ever left.
  state.flags.departures = (state.flags.departures ?? alumni.length) + 1;
  alumni.push({ name: person.name, role: person.role, week: state.week, record: { ...(person.record ?? {}) } });
  forgetCarry(state, person.id);
  for (const sq of state.squads ?? []) {
    sq.memberIds = sq.memberIds.filter((id) => id !== person.id);
    sq.crewIds = (sq.crewIds ?? []).filter((id) => id !== person.id);
    if (sq.leadId === person.id) dropLead(sq);
    if (sq.waiting) sq.waiting = sq.waiting.filter((w) => w.staffId !== person.id);
  }
  for (const [name, id] of Object.entries(state.flags.owners ?? {})) if (id === person.id) state.flags[`${name}Gone`] = true;
  if (alumni.length > B.alumniKept) alumni.splice(0, alumni.length - B.alumniKept);
  bumpDebt(state, personKnowHow(person) * B.debtFromDeparturePerKnowledge * Math.max(0, 1 + researchBonus(state, 'departureDebt')));
  endMentorshipsOf(state, person);
  for (const pr of state.products) if (pr.ownerId === person.id) pr.ownerId = null;
  // A dog goes home with its owner; the office cat stays, owned by nobody.
  for (const pet of state.pets ?? []) if (pet.ownerId === person.id) pet.ownerId = null;
  if (state.pets) state.pets = state.pets.filter((pet) => pet.ownerId || pet.species === 'cat');
}

export function institutionalKnowledge(state) {
  const live = state.products.filter((p) => !p.killed).length;
  // Engineers and security hold the systems in their heads; founders built them, whatever their role.
  const weight = (p) => (p.role === 'engineer' || p.role === 'security' ? 1 : p.founder ? B.founderIkWeight : 0);
  const held = sum(state.staff, (p) => weight(p) * (personKnowHow(p) / 100) * B.seniorityOutput[p.seniority]);
  const standup = state.policies.daily_standups ? B.standupIkBonus : state.policies.async_standups ? B.standupIkBonus / 2 : 0;
  return clamp(((100 * held) / (B.ikBaseline + B.ikPerProduct * live)) * (1 + researchBonus(state, 'ik') + standup), 0, 100);
}

export function knowledgeSystem(ctx) {
  const { state } = ctx;
  coolerShare(ctx);

  state.institutionalKnowledge = institutionalKnowledge(state);

  const debt = state.comprehensionDebt;
  const flow = debtFlow(state);
  const before = state.flags.debtAfterKnowledge ?? debt;
  state.comprehensionDebt = clamp(debt + sum(Object.values(flow), (v) => v), 0, 100);
  state.debtFlow = { ...flow, oneOff: state.flags.debtOneOff ?? 0, net: state.comprehensionDebt - before };
  state.flags.debtOneOff = 0;
  state.flags.debtAfterKnowledge = state.comprehensionDebt;
}

// A paydown as a negative flow; zero stays +0 so the state survives a JSON round trip unchanged.
const paydown = (x) => (x > 0 ? -x : 0);

// Kinds of project that ship code people then have to understand.
const DEBT_WORK = new Set(['new', 'update', 'migration', 'research']);

// This week's comprehension debt change by source, before one-offs: inflows positive, paydowns negative.
export function debtFlow(state) {
  const debt = state.comprehensionDebt;
  const live = state.products.filter((p) => !p.killed).length;
  const { engineering, qa, ops } = state.automation;
  const ik = state.institutionalKnowledge;
  const here = state.staff.filter((p) => p.mood !== 'away');
  const shipping = new Set(state.projects.filter((j) => DEBT_WORK.has(j.kind)).map((j) => j.id));
  const builders = here.filter((p) => p.assignment.type === 'project' && shipping.has(p.assignment.targetId) && !responding(state, p.id));
  const engineers = here.filter((p) => p.role === 'engineer');
  const work = B.debtPerBuildWeek * sum(builders, (p) => B.debtBuildWeight[p.seniority] ?? 1) * (state.policies.crunch ? B.debtCrunchMult : 1);
  return {
    work,
    automation: B.debtFromEngAuto * engineering.level * (state.projects.length > 0 ? 1 : 0.5) + B.debtFromQaAuto * qa.level + B.debtFromOpsAuto * ops.level,
    products: B.debtPerProduct * live,
    lowKnowledge: ik < B.debtLowIkThreshold ? (B.debtLowIkThreshold - ik) * B.debtLowIkRate : 0,
    seniors: paydown(debt * B.debtPaydownPerSeniorEng * sum(engineers.filter((p) => p.seniority === 'senior'), (p) => (personKnowHow(p) / 100) * staffMods(p).debtPaydown)),
    maintenance: paydown(debt * B.debtPaydownMaintenance * engineers.filter((p) => p.assignment.type === 'maintenance' && !responding(state, p.id)).length),
    reviews: state.policies.comprehension_reviews ? paydown(debt * B.debtPaydownReviews) : 0,
  };
}

registerSystem('knowledge', knowledgeSystem, 55);
