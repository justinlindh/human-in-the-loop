import { B } from './balance.js';
import { chance, int, pick, range, shuffle, next } from './rng.js';
import { clamp, newId, calendarWeek, sum, twoDigits, withCommas } from './util.js';
import { registerSystem } from './registry.js';
import { emitChat } from './chat.js';
import { raiseDecision } from './events.js';
import { cardWaiting } from './asks.js';
import { liveProducts } from './projects.js';
import { takenByRival, targetCustomers } from './products.js';
import { eraAtLeast } from './eras.js';
import { FIRST_NAMES, LAST_NAMES, FAMOUS_NAMES } from '../data/names.js';
import { RIVAL_NAMES, PET_NAMES, CALL_SCRIPTS } from '../data/ladder.js';
import { isPeriod, PERIOD_RIVAL_NAMES } from '../data/period-content.js';

const present = (state) => state.staff.filter((p) => p.mood !== 'away');
const hasPlants = (state) => state.office.placed.some((p) => p.itemId === 'plant' || p.itemId === 'plant_wall');

// How much of a week's mentoring and learning survives working from home.
export function remoteLearning(state, person) {
  return person?.remote ? B.remoteLearningMult : 1;
}

// Who works from home: everyone but the stayer during the lockdown, then per the work policy. Patterns are
// sticky: each person keeps their in or out pattern for a couple of months before it is rolled again.
// Under remote-first a core stays in the office: the founders and the seniors.
function setRemote(ctx) {
  const { state } = ctx;
  const lock = state.lockdown && state.week < state.lockdown.until;
  const until = (state.flags.remoteUntil ??= {});
  for (const p of state.staff) {
    if (p.mood === 'away') { p.remote = false; continue; }
    if (lock) { p.remote = p.id !== state.lockdown.stayerId; continue; }
    const core = p.founder || p.seniority === 'senior';
    const share = state.workPolicy === 'hybrid' ? B.hybridRemoteShare : state.workPolicy === 'remote' && !core ? B.remoteFirstShare : 0;
    if (!share) { p.remote = false; delete until[p.id]; continue; }
    if ((until[p.id] ?? -1) > state.week) continue;
    p.remote = chance(ctx.rng, share);
    until[p.id] = state.week + int(ctx.rng, ...B.remotePatternWeeks);
  }
  for (const id of Object.keys(until)) if (!state.staff.some((p) => p.id === id)) delete until[id];
}

// The share of the team working from home this week.
export const remoteShare = (state) => (state.staff.length ? state.staff.filter((p) => p.remote).length / state.staff.length : 0);

// The lockdown is asked first: its card names the stayer, and the office empties once it is answered.
function lockdownStep(ctx) {
  const { state } = ctx;
  if (!state.lockdown && state.flags.lockdownWeek === undefined && eraAtLeast(state, 'classic') && (state.founding?.calendarOffset ?? 0) <= B.lockdownWeek && calendarWeek(state) >= B.lockdownWeek && state.staff.length) {
    const stayer = pick(ctx.rng, state.staff);
    state.flags.lockdownWeek = state.week;
    state.flags.lockdownStayer = stayer.id;
    raiseDecision(ctx, 'lockdown_start', stayer.id, { queue: true });
    return;
  }
  if (!state.lockdown && state.flags.lockdownStayer !== undefined && !cardWaiting(state, 'lockdown_start')) {
    const stayerId = state.staff.some((p) => p.id === state.flags.lockdownStayer) ? state.flags.lockdownStayer : null;
    delete state.flags.lockdownStayer;
    state.lockdown = { since: state.week, until: state.week + B.lockdownWeeks, stayerId };
    emitChat(ctx, { from: '@officebot', text: hasPlants(state) ? 'The office is closed until further notice. Please take your plants home.' : 'The office is closed until further notice. Please take your chair home. Only your chair.', important: true });
    return;
  }
  if (state.lockdown && state.week >= state.lockdown.until && state.flags.workPolicyAsked === undefined) {
    state.flags.workPolicyAsked = state.week;
    raiseDecision(ctx, 'work_policy', null, { queue: true });
    emitChat(ctx, { from: '@officebot', text: hasPlants(state) ? 'The office is open again. The plants did not make it. We are not talking about it.' : 'The office is open again. It smells like a closed office. Windows are open. Please be patient.', important: true });
  } else if (state.flags.workPolicyAsked !== undefined && state.workPolicy === null && !cardWaiting(state, 'work_policy')) {
    // Asked and never answered, with no card left (a save can lose one): ask again.
    raiseDecision(ctx, 'work_policy', null, { queue: true });
  }
}

// A rival founder's name: a first and last name, moving to the next last name if the pair is someone famous.
function rivalFounder(rng) {
  const first = pick(rng, FIRST_NAMES);
  let i = Math.floor(next(rng) * LAST_NAMES.length);
  while (FAMOUS_NAMES.has(`${first} ${LAST_NAMES[i]}`)) i = (i + 1) % LAST_NAMES.length;
  return `${first} ${LAST_NAMES[i]}`;
}

const people = (n) => withCommas(twoDigits(n));
const facing = (state) => liveProducts(state).filter((p) => p.category === state.rival.categoryId);

// The rival's news: a line in Yak and a bubble in the office. Neither stops the clock.
function rivalNews(ctx, id, text, tone, short) {
  emitChat(ctx, { id, channel: 'random', from: '@newsbot', text, important: true });
  ctx.emit({ type: 'toast', text, tone, topic: 'rival', subjectId: null, short });
}

// The rival closes by itself. Its pull on the market ends with it, which sets its customers free.
function closeRival(ctx, status, text, more, happened) {
  const { state } = ctx;
  const r = state.rival;
  const free = sum(facing(state), (p) => takenByRival(state, p));
  r.status = status;
  const line = free < B.rivalNews.closing ? text : `${text} ${more}About ${people(free)} of its customers are looking for something new.`;
  rivalNews(ctx, null, line, 'good', `${r.name} ${happened}`);
}

// Says how many customers the rival takes from the products it is up against, naming the one that loses the most.
// flags.rivalNews remembers the last time: when, what share of them it took, and how many from each product.
function takingStep(ctx) {
  const { state } = ctx;
  const N = B.rivalNews;
  const last = state.flags.rivalNews;
  if (last && (last.count >= N.max || state.week - last.week < N.weeks)) return;
  const lost = facing(state).map((p) => ({ p, n: takenByRival(state, p) })).sort((a, b) => b.n - a.n);
  const taken = sum(lost, (x) => x.n);
  if (taken < N.people) return;
  const share = taken / sum(lost, (x) => targetCustomers(state, x.p));
  if (share < (last ? Math.max(N.share, last.share + N.more) : N.share)) return;
  const [{ p, n }] = lost;
  const name = state.rival.name;
  const before = last?.taken[p.id];
  // A product it takes no more from than last time, or that is new since, is told as the first time.
  const more = before && twoDigits(n) > twoDigits(before);
  const next = state.projects.some((j) => j.kind === 'update' && j.productId === p.id)
    ? 'The version you\'re building should win some of them back.' : 'A better version would win some of them back.';
  const text = more ? `${name} is taking more of ${p.name}'s customers: about ${people(n)} now, up from ${people(before)}. ${next}`
    : `${name} is taking customers from ${p.name}: about ${people(n)} people who would buy it chose ${name} instead. ${next}`;
  const short = `${name} is taking ${more ? 'more' : 'customers'}`;
  const count = (last?.count ?? 0) + 1;
  state.flags.rivalNews = { count, week: state.week, share, taken: Object.fromEntries(lost.map((x) => [x.p.id, x.n])) };
  rivalNews(ctx, `rival${count}`, text, 'warn', short.length <= 32 ? short : 'A rival is taking customers');
}

function rivalStep(ctx) {
  const { state } = ctx;
  const live = liveProducts(state);
  if (!state.rival && state.stats.launches >= 2 && state.week >= B.rivalFromWeek && live.length) {
    const category = pick(ctx.rng, live).category;
    state.rival = {
      name: pick(ctx.rng, isPeriod(state) ? PERIOD_RIVAL_NAMES : RIVAL_NAMES), founderName: rivalFounder(ctx.rng),
      logoColor: pick(ctx.rng, ['#e5484d', '#9b6bff', '#34c38f', '#4f8cff', '#ffb020']), categoryId: category,
      strength: B.rivalStartStrength, status: 'rising',
    };
    raiseDecision(ctx, 'rival_appears', null, { queue: true });
    emitChat(ctx, { channel: 'random', from: '@newsbot', text: `Just launched: ${state.rival.name}, "like the thing you already use, but ours".`, important: true });
    return;
  }
  const r = state.rival;
  // Once the rival is out of the picture, anything the team put up about it comes down.
  if (r && r.status !== 'rising' && r.status !== 'stalled') state.flags.rivalGone = true;
  if (!r || (r.status !== 'rising' && r.status !== 'stalled')) return;
  if (r.status === 'rising') {
    r.strength = clamp(r.strength + range(ctx.rng, 0, B.rivalGrowth * 2), 0, 100);
    if (r.strength >= 100 || chance(ctx.rng, B.rivalStallChance)) r.status = 'stalled';
  }
  // The rival's story resolves once the industry starts consolidating.
  if (eraAtLeast(state, 'consolidation') && state.flags.rivalFateWeek === undefined && state.week >= state.era.since + B.rivalFateAfterWeeks) {
    state.flags.rivalFateWeek = state.week;
    const roll = int(ctx.rng, 0, 2);
    if (roll === 0) {
      closeRival(ctx, 'acquired', `${r.name} has been acquired. ${r.founderName} posted a thread about "the journey".`, 'The product is closing. ', 'was bought');
    } else if (roll === 1) {
      closeRival(ctx, 'dead', `${r.name} is shutting down. Their last blog post is titled "What we learned". It is very long.`, '', 'shut down');
    } else {
      raiseDecision(ctx, 'rival_merge', null, { queue: true });
    }
  }
  if (state.flags.rivalFateWeek === undefined) takingStep(ctx);
}

// The rival's pressure on its category, in the same units as incumbent strength.
export const rivalPressure = (state, categoryId) => {
  const r = state.rival;
  return r && r.categoryId === categoryId && (r.status === 'rising' || r.status === 'stalled') ? r.strength * B.rivalStrengthScale : 0;
};

function petsStep(state) {
  // A pet stays only while its owner does; the office cat stays regardless (it chose the office, not the owner).
  for (const pet of state.pets) {
    if (pet.ownerId && !state.staff.some((p) => p.id === pet.ownerId)) pet.ownerId = null;
  }
  state.pets = state.pets.filter((pet) => pet.ownerId || pet.species === 'cat');
}

// Meaning recovery from pets that are in the office this week.
export function petComfort(state) {
  const here = state.pets.filter((pet) => !pet.ownerId || state.staff.some((p) => p.id === pet.ownerId && p.mood !== 'away' && !p.remote));
  return Math.min(B.petMaxCount, here.length) * B.petMeaningRecovery;
}

// Adds a pet for an owner (from a decision). Returns the pet.
export function adoptPet(state, species, ownerId, rng) {
  const pet = { id: newId(state, 'pet'), species, name: pick(rng, PET_NAMES[species]), ownerId, arrivedWeek: state.week };
  state.pets.push(pet);
  return pet;
}

// Call weeks: every lockdown week, and some weeks under hybrid or remote-first. People on the call get
// staff.call = { muted, frozen, badCamera }; everyone else has call null. Sometimes the call has a moment.
function callStep(ctx) {
  const { state, rng } = ctx;
  const lock = state.lockdown && state.week < state.lockdown.until;
  const callWeek = lock || ((state.workPolicy === 'hybrid' || state.workPolicy === 'remote') && chance(rng, B.callWeekChance));
  const onCall = callWeek ? state.staff.filter((p) => p.mood !== 'away' && (lock || p.remote)) : [];
  for (const p of state.staff) {
    p.call = onCall.includes(p)
      ? { muted: chance(rng, B.callMutedChance), frozen: chance(rng, B.callFrozenChance), badCamera: chance(rng, B.callBadCameraChance) }
      : null;
  }
  // No call moment in the lockdown's last week: people are already packing up for the office.
  const lastWeek = lock && state.week >= state.lockdown.until - 1;
  if (onCall.length < 2 || lastWeek || !chance(rng, B.callMomentChance)) return;
  const [a, b] = shuffle(rng, onCall);
  const names = { a: a.name.split(' ')[0], b: b.name.split(' ')[0] };
  let prev = null;
  for (const [role, variants] of pick(rng, CALL_SCRIPTS)) {
    const who = role === 'a' ? a : b;
    const text = pick(rng, variants).replace(/\{(a|b)\}/g, (_, k) => names[k]);
    const e = { type: 'say', id: newId(state, 'v'), week: state.week, staffId: who.id, text, toId: (who === a ? b : a).id, replyTo: prev?.id ?? null };
    ctx.emit(e);
    prev = e;
  }
}

export function ladderSystem(ctx) {
  const { state } = ctx;
  lockdownStep(ctx);
  setRemote(ctx);
  callStep(ctx);
  rivalStep(ctx);
  petsStep(state);
  if (present(state).length && state.lockdown && state.week === state.lockdown.since + 1 && state.lockdown.stayerId) {
    const stayer = state.staff.find((p) => p.id === state.lockdown.stayerId);
    if (stayer) ctx.emit({ type: 'say', id: newId(state, 'v'), week: state.week, staffId: stayer.id, text: hasPlants(state) ? 'Somebody has to water the plants.' : 'Somebody has to keep the lights on. Literally, the switch is sticky.', toId: null, replyTo: null });
  }
}

registerSystem('ladder', ladderSystem, 11);
