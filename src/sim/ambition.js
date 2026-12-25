// What the company is for (#3130): the picked ambition, its three steps and what reaching them does.
// state.ambition is replaced rather than changed in place, because the preview of a choice plays it on a shallow
// copy of the state.
import { B } from './balance.js';
import { avg, sum } from './util.js';
import { registerAction, registerSystem } from './registry.js';
import { eraAtLeast } from './eras.js';
import { findProduct, liveProducts } from './projects.js';
import { totalMrr } from './products.js';
import { installedCustomers } from './boxed.js';
import { oversightProvided, oversightRequired } from './automation.js';
import { emitChat } from './chat.js';
import { founderOf } from './mail.js';
import { ambitionPiece, settleAmbitionPiece } from './office.js';
import { AMBITION_DATA, WAITS } from '../data/ambitions.js';
import { PURPOSE_INFO } from '../data/purpose.js';

export const AMBITIONS = Object.keys(AMBITION_DATA);
export const isAmbition = (id) => AMBITIONS.includes(id);

const here = (state) => state.staff.filter((p) => p.mood !== 'away');
const joinedAsJunior = (p) => !!p.growth?.some((g) => g.kind === 'promoted' && g.detail?.seniority === 'mid');
const grownSeniors = (state) => state.staff.filter((p) => p.seniority === 'senior' && joinedAsJunior(p));
const customersOf = (state) => sum(liveProducts(state), installedCustomers);
const dials = (state) => Object.values(state.automation).map((a) => a.level);
export const engineeringTooHigh = (state) => state.automation.engineering.level > B.ambition.craftDial + 1e-9;
const allUp = (state) => dials(state).every((l) => l >= B.ambition.growthDial - 1e-9);

const eraCome = (state, id, i) => B.ambition.eras[id][i] === null || eraAtLeast(state, B.ambition.eras[id][i]);

// Starts whose bar for going public is lower than Classic's ask for that much less money and fewer customers.
const lowered = (state) => Math.min(1, B.eraStarts[state.founding?.startEra ?? 'classic']?.exitMrrMult ?? 1);
export const incomePerPerson = (state) => Math.round(B.ambition.perPerson * lowered(state) / 1000) * 1000;

const baseOf = (state) => ({ grown: grownSeniors(state).length, customers: Math.floor(customersOf(state)) });

// The steps that ask for more than the company has when they begin: grown seniors and customers.
const byCompany = (id, i) => i === 1 && (id === 'people' || id === 'trust');

// What step i takes for a company that has `base` when it begins to count.
function targetOf(state, id, i, base) {
  const target = B.ambition.targets[id][i];
  if (!byCompany(id, i)) return target;
  if (id === 'people') return Math.max(target, base.grown + B.ambition.grownMore);
  return Math.ceil(Math.max(target * lowered(state), B.ambition.customersMore * base.customers) / 100 - 1e-9) * 100;
}

const UNITS = {
  craft: ['score', 'count', 'count'], people: ['weeks', 'count', 'weeks'], trust: ['weeks', 'customers', 'weeks'], growth: ['count', 'weeks', 'weeks'],
};

// A product that came out with an answer to a card, between two weeks, counts in the next one.
export function releasedBetweenWeeks(state, product) {
  state.flags.releasedBetween = product.id;
}

// What the company released this week. fresh: a new product, not an update.
function released({ state, events }) {
  const out = events.filter((e) => e.type === 'launch').map((e) => ({ id: e.productId, fresh: e.prevScore === null }));
  if (state.flags.releasedBetween && !out.some((r) => r.id === state.flags.releasedBetween)) out.push({ id: state.flags.releasedBetween, fresh: true });
  return out.map((r) => ({ product: findProduct(state, r.id), fresh: r.fresh })).filter((r) => r.product);
}
// The ones that count for craft: people did at least half of it.
const releases = (ctx) => released(ctx).filter((r) => !r.product.byAgents);

// The weeks of the new products a growth company has released since step 1 began, as far back as releaseWeeks.
function newProductWeeks(ctx, step) {
  const { week } = ctx.state;
  const now = released(ctx).filter((r) => r.fresh).map(() => week);
  return [...(step.productWeeks ?? []).filter((w) => w > week - B.ambition.releaseWeeks), ...now];
}

const badIncident = (e) => e.type === 'incident' && !e.caught && e.severity >= B.ambition.badSeverity;

// This week's count of step i, from last week's.
function advance(ctx, id, i, step) {
  const { state } = ctx;
  const { count } = step;
  const week = (ok) => count + (ok ? 1 : 0);
  if (id === 'craft') {
    const out = releases(ctx);
    if (i === 0) return Math.max(count, ...out.map((r) => r.product.score));
    return count + out.filter((r) => r.fresh && r.product.score >= B.ambition.craftGood).length;
  }
  if (id === 'people') {
    if (i === 1) return grownSeniors(state).length;
    const team = here(state);
    if (!team.length) return count;
    return week(i === 0 ? team.every((p) => p.mood === 'ok') : avg(team, (p) => p.meaning) >= B.ambition.meaning);
  }
  if (id === 'trust') {
    if (i === 1) return Math.floor(customersOf(state));
    if (!ctx.events.some(badIncident)) return count + 1;
    return i === 0 ? 0 : count - count % 52;   // the last step keeps its clean years
  }
  if (i === 0) return step.productWeeks.length;
  if (!allUp(state)) return count;
  if (i === 1) return week(oversightProvided(state) >= oversightRequired(state) - 1e-6);
  return week(state.staff.length > 0 && totalMrr(state) / state.staff.length >= incomePerPerson(state));
}

const freshSteps = () => [0, 1, 2].map(() => ({ count: 0, target: null, week: null, paid: 0 }));
const withStep = (steps, i, step) => steps.map((s, k) => (k === i ? step : s));

// The first step that isn't reached begins to count once its era has come, from what the company has now. since and
// base are step 1's.
function begin(state, ambition) {
  const { id, stage: i, steps } = ambition;
  if (i >= steps.length || steps[i].target !== null || !eraCome(state, id, i)) return ambition;
  const base = baseOf(state);
  const count = id === 'craft' && i === 2 ? steps[1].count : 0;   // its new products go on from those of step 2
  const next = { ...steps[i], count, target: targetOf(state, id, i, base) };
  return { ...ambition, since: ambition.since ?? state.week, base: ambition.base ?? base, steps: withStep(steps, i, next) };
}

const picked = (state, id, kept = {}) => begin(state, {
  id, pickedWeek: state.week, since: null, base: null, steps: freshSteps(), stage: 0, paidSteps: [], finished: [], freeChange: false, closing: null, ...kept,
});

// Where Purpose starts for a mission.
export const firstPurpose = (id) => (B.ambition.enabled ? B.ambition.purposeStart[id] : undefined) ?? B.purposeStart[id] ?? 50;

// The answer to "What are we for?" is the ambition too.
export function pickAmbition(state, id) {
  if (B.ambition.enabled && isAmbition(id)) state.ambition = picked(state, id);
}

// A company that answered before ambitions existed goes for its answer from now, and may change it once for free.
export function adoptAmbition(state) {
  if (!B.ambition.enabled || state.ambition || !isAmbition(state.purpose?.mission)) return;
  state.ambition = picked(state, state.purpose.mission, { freeChange: true });
}

const stepPay = (state) => Math.round(B.ambition.payWeeks * totalMrr(state) * 12 / 52);

function closingOf(state, id, productId) {
  const grown = id === 'people' ? grownSeniors(state) : [];
  return {
    id, line: AMBITION_DATA[id].closing(state, { grown: grown.length }), staffIds: grown.filter((p) => p.mood !== 'away').map((p) => p.id), productId,
    canFail: B.ambition.riskyStarts.includes(state.founding?.startEra ?? 'classic'),
  };
}

function reach(ctx) {
  const { state } = ctx;
  const { id, stage: i } = state.ambition;
  const key = `${id}.${i + 1}`;
  const paid = state.ambition.paidSteps.includes(key) ? 0 : stepPay(state);
  state.cash += paid;
  const last = state.ambition.steps[i];
  const steps = withStep(state.ambition.steps, i, { ...last, count: last.target, week: state.week, paid });
  const stage = i + 1;
  state.ambition = { ...state.ambition, steps, stage, paidSteps: paid ? [...state.ambition.paidSteps, key] : state.ambition.paidSteps };
  settleAmbitionPiece(state);
  const name = AMBITION_DATA[id].steps[i].name(steps[i].target, incomePerPerson(state));
  if (stage < steps.length) ctx.emit({ type: 'ambitionStep', id, step: i, stage, name, paid });
  else {
    const closing = closingOf(state, id, id === 'craft' ? releases(ctx).at(-1)?.product.id ?? null : null);
    state.ambition = { ...state.ambition, finished: [...state.ambition.finished, { id, week: state.week }], closing };
    ctx.emit({ type: 'ambitionDone', id, step: i, name, paid, closing });
  }
  const founder = founderOf(state);
  if (founder) emitChat(ctx, { id: `ambition_${id}_${stage}`, person: founder, text: AMBITION_DATA[id].chat[stage - 1], important: true });
}

export function ambitionSystem(ctx) {
  if (ctx.events.some(badIncident)) ctx.state.flags.badIncidentWeek = ctx.state.week;
  if (B.ambition.enabled && ctx.state.ambition) {
    countWeek(ctx);
    settleAmbitionPiece(ctx.state);
  }
  delete ctx.state.flags.releasedBetween;
}

function countWeek(ctx) {
  const { state } = ctx;
  const { id, stage, steps } = state.ambition;
  if (stage < steps.length && steps[stage].target !== null) {
    const step = id === 'growth' && stage === 0 ? { ...steps[0], productWeeks: newProductWeeks(ctx, steps[0]) } : steps[stage];
    const count = Math.min(step.target, advance(ctx, id, stage, step));
    state.ambition = { ...state.ambition, steps: withStep(steps, stage, { ...step, count }) };
    if (count >= step.target) reach(ctx);
  }
  // Last, because what is released in the week a step starts was made before it counted.
  state.ambition = begin(state, state.ambition);
}

// The engineering dial of every week something is being built: too high once is too high for that release.
function watchDial({ state }) {
  if (!engineeringTooHigh(state)) return;
  for (const j of state.projects) j.byAgents = true;
}

registerSystem('ambition-dial', watchDial, 29);
registerSystem('ambition', ambitionSystem, 87.5);

const weeks = (n) => `${n} ${n === 1 ? 'week' : 'weeks'}`;

// The week of the last bad incident, null for none. A log that is full may have dropped an older one.
function lastBad(state) {
  if (state.flags.badIncidentWeek !== undefined) return { week: state.flags.badIncidentWeek, atLeast: false };
  const log = state.incidentLog ?? [];
  const bad = log.filter((x) => !x.caught && x.severity >= B.ambition.badSeverity).at(-1);
  if (bad) return { week: bad.week, atLeast: false };
  return log.length >= B.incidentLogMax ? { week: log[0].week, atLeast: true } : null;
}

// Null when there is nothing to say yet: before the agents, nobody knows what a dial is.
function todayLine(state, id) {
  if (id === 'craft') {
    const best = Math.max(0, ...state.products.filter((p) => p.reviews?.length || p.scoreReason).map((p) => p.score));
    return best ? `Today: your best release scored ${best.toFixed(1)}` : 'Today: nothing released yet';
  }
  if (id === 'people') {
    const n = grownSeniors(state).length;
    return n === 0 ? 'Today: none of your seniors joined as juniors' : n === 1 ? 'Today: 1 of your seniors joined as a junior' : `Today: ${n} of your seniors joined as juniors`;
  }
  if (id === 'trust') {
    const last = lastBad(state);
    return last ? `Today: ${last.atLeast ? 'more than ' : ''}${weeks(state.week - last.week)} since a bad incident` : 'Today: no bad incident yet';
  }
  return eraAtLeast(state, 'agents') ? `Today: agents do ${Math.round(100 * avg(dials(state), (l) => l))}% of the work` : null;
}

// Why step i can't move yet for a company that has reached `stage` steps, or null. A step names its era until that has
// come, even while the step before it is open, so the player knows before choosing.
function waiting(state, id, i, stage) {
  if (i < stage) return null;
  if (!eraCome(state, id, i)) return WAITS.era[B.ambition.eras[id][i]];
  return i > stage ? WAITS.after(i) : null;
}

// Whether the player can change their mind now, and if not why and from which week they can.
function changeOffer(state) {
  const a = state.ambition;
  if (!a) return { ok: false, reason: 'Pick what you are for first', week: null };
  const from = a.pickedWeek + B.ambition.changeWeeks;
  if (a.freeChange || state.week >= from) return { ok: true, reason: null, week: null };
  return { ok: false, reason: `You can change again in ${weeks(from - state.week)}`, week: from };
}

// Everything the screens show about an ambition: the picked one, or `id` as if it were picked today.
export function ambitionStatus(state, id = state.ambition?.id) {
  if (!B.ambition.enabled || !isAmbition(id)) return null;
  const mine = state.ambition?.id === id ? state.ambition : null;
  const data = AMBITION_DATA[id];
  const stage = mine?.stage ?? 0;
  const per = incomePerPerson(state);
  const paidSteps = state.ambition?.paidSteps ?? [];
  const steps = data.steps.map((step, i) => {
    // A step that goes by what the company has when it begins shows no number of its own before that.
    const open = !byCompany(id, i) || (mine?.steps[i].target ?? null) !== null;
    const words = open ? step : step.before;
    const least = mine?.steps[i].target ?? targetOf(state, id, i, { grown: 0, customers: 0 });
    const target = open ? least : null;
    const unit = UNITS[id][i];
    const count = mine ? mine.steps[i].count : 0;
    const key = `${id}.${i + 1}`;
    return {
      key, name: words.name(least, per), rule: words.rule(least, per),
      have: Math.min(least, unit === 'score' ? Math.floor(count * 10 + 1e-9) / 10 : Math.floor(count)), target, unit,
      inRow: id === 'trust' && i === 0, waits: waiting(state, id, i, stage),
      week: mine?.steps[i].week ?? null, paid: mine?.steps[i].paid ?? 0, pays: !paidSteps.includes(key),
    };
  });
  const counts = (j) => stage < steps.length && (j.kind === 'new' || (j.kind === 'update' && stage === 0));
  return {
    id, name: PURPOSE_INFO.missions[id].name, today: todayLine(state, id), note: eraAtLeast(state, 'agents') ? data.note : null,
    waits: stage === 0 ? steps[0].waits : null,
    pays: stepPay(state), bonus: Math.round((B.ambition.scoreMult - 1) * 100), steps, stage, noRoom: stage > 0 && !ambitionPiece(state),
    next: stage < steps.length ? stage : null,
    dialTooHigh: !!mine && id === 'craft' && engineeringTooHigh(state),
    wontCount: mine && id === 'craft' ? state.projects.filter((j) => j.byAgents && counts(j)).map((j) => j.id) : [],
    change: changeOffer(state),
  };
}

// What a reached ambition adds to the final score.
export const ambitionScore = (state) => (state.ambition?.finished.length ? B.ambition.scoreMult : 1);

registerAction('changeAmbition', ({ state }, { id }) => {
  if (!B.ambition.enabled || !isAmbition(id)) return { ok: false, reason: 'No such ambition' };
  const a = state.ambition;
  if (!a) return { ok: false, reason: 'Pick what you are for first' };
  if (a.id === id) return { ok: false, reason: 'That is already what you are for' };
  if (a.finished.some((f) => f.id === id)) return { ok: false, reason: 'You have reached that one' };
  const offer = changeOffer(state);
  if (!offer.ok) return { ok: false, reason: offer.reason };
  state.ambition = picked(state, id, { paidSteps: a.paidSteps, finished: a.finished, closing: a.closing });
  state.office.placed = state.office.placed.filter((p) => p !== ambitionPiece(state));
  state.purpose = { ...state.purpose, mission: id, value: Math.min(state.purpose.value, firstPurpose(id)) };
  return { ok: true };
});

registerAction('closeAmbition', ({ state }) => {
  if (!state.ambition?.closing) return { ok: false, reason: 'Nothing to close' };
  state.ambition = { ...state.ambition, closing: null };
  return { ok: true };
});
