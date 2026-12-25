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

// Whether a start named in B.ambition has come: null is at once, a number is a week, anything else a goal to meet.
export const hasCome = (state, when) => when === null || (typeof when === 'number' ? state.week >= when : !!state.goals[when]?.done);

// Starts whose bar for going public is lower than Classic's ask for that much less money and fewer customers.
const lowered = (state) => Math.min(1, B.eraStarts[state.founding?.startEra ?? 'classic']?.exitMrrMult ?? 1);
export const incomePerPerson = (state) => Math.round(B.ambition.perPerson * lowered(state) / 1000) * 1000;

const baseOf = (state) => ({ grown: grownSeniors(state).length, customers: Math.floor(customersOf(state)) });

// What each step of an ambition takes, for a company that had `base` when it began to count.
function targets(state, id, base) {
  const a = B.ambition;
  if (id === 'craft') return [a.craftScore, ...a.craftProducts];
  if (id === 'people') return [Math.max(a.grown, base.grown + a.grownMore), a.weeks, a.weeks];
  if (id === 'trust') {
    const customers = Math.max(a.customers * lowered(state), a.customersMore * base.customers);
    return [a.weeks, Math.ceil(customers / 100 - 1e-9) * 100, a.trustWeeks];
  }
  return [dials(state).length, a.weeks, a.weeks];
}

const UNITS = {
  craft: ['score', 'count', 'count'], people: ['count', 'weeks', 'weeks'], trust: ['weeks', 'customers', 'weeks'], growth: ['count', 'weeks', 'weeks'],
};

// A product that came out with an answer to a card, between two weeks, counts in the next one.
export function releasedBetweenWeeks(state, product) {
  state.flags.releasedBetween = product.id;
}

// What the company released this week that counts: people did at least half of it.
function releases({ state, events }) {
  const out = events.filter((e) => e.type === 'launch').map((e) => ({ id: e.productId, fresh: e.prevScore === null }));
  if (state.flags.releasedBetween && !out.some((r) => r.id === state.flags.releasedBetween)) out.push({ id: state.flags.releasedBetween, fresh: true });
  return out.map((r) => ({ product: findProduct(state, r.id), fresh: r.fresh })).filter((r) => r.product && !r.product.byAgents);
}

const badIncident = (e) => e.type === 'incident' && !e.caught && e.severity >= B.ambition.badSeverity;

// This week's count of each step, from last week's. opened: whether the steps before it are reached.
function advance(ctx, id, counts, opened) {
  const { state } = ctx;
  const week = (ok, i) => counts[i] + (ok ? 1 : 0);
  if (id === 'craft') {
    const out = releases(ctx);
    const good = out.filter((r) => r.fresh && r.product.score >= B.ambition.craftGood).length;
    return [Math.max(counts[0], ...out.map((r) => r.product.score)), counts[1] + good, counts[2] + good];
  }
  if (id === 'people') {
    const team = here(state);
    const calm = team.length > 0 && team.every((p) => p.mood === 'ok');
    const meaning = team.length > 0 && avg(team, (p) => p.meaning) >= B.ambition.meaning;
    const grown = grownSeniors(state).length;
    return [grown, week(calm, 1), week(opened(0, grown) && eraAtLeast(state, 'agents') && meaning, 2)];
  }
  if (id === 'trust') {
    const bad = ctx.events.some(badIncident);
    return [bad ? 0 : counts[0] + 1, Math.floor(customersOf(state)), bad ? 0 : counts[2] + 1];
  }
  const up = allUp(state);
  const checked = oversightProvided(state) >= oversightRequired(state) - 1e-6;
  const rich = state.staff.length > 0 && totalMrr(state) / state.staff.length >= incomePerPerson(state);
  return [dials(state).filter((l) => l >= B.ambition.growthDial - 1e-9).length, week(up && checked, 1), week(up && rich, 2)];
}

const freshSteps = () => [0, 1, 2].map(() => ({ count: 0, target: null, week: null, paid: 0 }));

// The steps whose start has come begin to count, from what the company has now. since and base are the first one's.
function begin(state, ambition) {
  const due = ambition.steps.map((s, i) => s.target === null && hasCome(state, B.ambition.starts[ambition.id][i]));
  if (!due.includes(true)) return ambition;
  const base = baseOf(state);
  const goal = targets(state, ambition.id, base);
  const steps = ambition.steps.map((s, i) => (due[i] ? { ...s, target: goal[i] } : s));
  return { ...ambition, since: ambition.since ?? state.week, base: ambition.base ?? base, steps };
}

const picked = (state, id, kept = {}) => begin(state, {
  id, pickedWeek: state.week, since: null, base: null, steps: freshSteps(), stage: 0, paidSteps: [], finished: [], freeChange: false, closing: null, ...kept,
});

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

function reach(ctx, i) {
  const { state } = ctx;
  const { id } = state.ambition;
  const key = `${id}.${i + 1}`;
  const paid = state.ambition.paidSteps.includes(key) ? 0 : stepPay(state);
  state.cash += paid;
  const steps = state.ambition.steps.map((s, k) => (k === i ? { ...s, count: s.target, week: state.week, paid } : s));
  const stage = state.ambition.stage + 1;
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
  const { id, steps } = state.ambition;
  const counting = (s) => s.target !== null && s.week === null;
  if (steps.some(counting)) {
    const opened = (i, count) => steps[i].week !== null || (counting(steps[i]) && count >= steps[i].target);
    const counts = advance(ctx, id, steps.map((s) => s.count), opened);
    state.ambition = { ...state.ambition, steps: steps.map((s, i) => (counting(s) ? { ...s, count: Math.min(counts[i], s.target) } : s)) };
    steps.forEach((s, i) => { if (counting(s) && counts[i] >= s.target) reach(ctx, i); });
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
  return eraAtLeast(state, 'agents') ? `Today: agents do ${Math.round(100 * avg(dials(state), (l) => l))}% of the work` : WAITS.agents;
}

function waiting(state, id, i, reached) {
  const agents = eraAtLeast(state, 'agents');
  if (id === 'growth') return agents ? null : WAITS.agents;
  if (id !== 'people' || i !== 2) return null;
  return !reached(0) ? WAITS.step1 : agents ? null : WAITS.agentsEra;
}

const startWords = (state, when) => WAITS.goal[when] ?? `Starts in ${weeks(Math.max(1, when - state.week))}`;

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
  const goal = targets(state, id, baseOf(state)).map((t, i) => mine?.steps[i].target ?? t);
  const starts = B.ambition.starts[id];
  const held = starts.map((when, i) => ((mine ? mine.steps[i].target !== null : hasCome(state, when)) ? null : startWords(state, when)));
  const allHeld = held.every((h) => h === held[0]) ? held[0] : null;
  const per = incomePerPerson(state);
  const reached = (i) => mine?.steps[i].week != null;
  const paidSteps = state.ambition?.paidSteps ?? [];
  const steps = data.steps.map((words, i) => {
    const unit = UNITS[id][i];
    const count = mine ? mine.steps[i].count : 0;
    const key = `${id}.${i + 1}`;
    return {
      key, name: words.name(goal[i], per), rule: words.rule(goal[i], per),
      have: Math.min(goal[i], unit === 'score' ? Math.floor(count * 10 + 1e-9) / 10 : Math.floor(count)), target: goal[i], unit,
      inRow: id === 'trust' && unit === 'weeks', waits: reached(i) ? null : (allHeld ? null : held[i]) ?? waiting(state, id, i, reached),
      week: mine?.steps[i].week ?? null, paid: mine?.steps[i].paid ?? 0, pays: !paidSteps.includes(key),
    };
  });
  const open = steps.findIndex((s) => s.week === null && !s.waits);
  const left = steps.findIndex((s) => s.week === null);
  const counts = (j) => (j.kind === 'new' && !(reached(1) && reached(2))) || ((j.kind === 'new' || j.kind === 'update') && !reached(0));
  return {
    id, name: PURPOSE_INFO.missions[id].name, today: todayLine(state, id), note: data.note,
    waits: allHeld,
    pays: stepPay(state), bonus: Math.round((B.ambition.scoreMult - 1) * 100), steps, stage: mine?.stage ?? 0, noRoom: !!mine?.stage && !ambitionPiece(state),
    next: open >= 0 ? open : left >= 0 ? left : null,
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
  state.purpose = { ...state.purpose, mission: id, value: Math.min(state.purpose.value, B.purposeStart[id]) };
  return { ok: true };
});

registerAction('closeAmbition', ({ state }) => {
  if (!state.ambition?.closing) return { ok: false, reason: 'Nothing to close' };
  state.ambition = { ...state.ambition, closing: null };
  return { ok: true };
});
