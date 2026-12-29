// Big trainings: a few people go away together for weeks and come back clearly better. One runs at a time, and one can
// be started from each set of offers.
import { B } from './balance.js';
import { chance, int, pick, shuffle, sideRng } from './rng.js';
import { clamp, round } from './util.js';
import { registerAction, registerSystem } from './registry.js';
import { findStaff, goAway, roleStats, weeklyXp } from './staff.js';
import { ideaPairs, land, rollBreakthrough, rollIdea } from './training.js';
import { IN_WORKSHOP, tiedUp } from './conference.js';
import { NOT_YET, bigTrainingOn, inWeeks, opensReason, trainingOpen } from './learning.js';
import { responding } from './responders.js';
import { waits } from './rest.js';
import { BIG_TRAININGS } from '../data/big-trainings.js';

const IDS = Object.keys(BIG_TRAININGS);
const known = (id) => Object.hasOwn(BIG_TRAININGS, id);
const numbers = (id) => B.bigTraining.trainings[id];
const isSpecial = (id) => !!numbers(id).fromStaff;
const room = (p, st) => 100 - p.skills[st];

// The skills a training raises for this person, without the ones they have in full.
function taught(p, id) {
  const { skill, roleSkills } = BIG_TRAININGS[id];
  return (skill ? [skill] : roleStats(p.role)).filter((st) => room(p, st) > 0).slice(0, roleSkills ?? 1);
}

// The most points a training can give this person.
export const mostGain = (p, id) => taught(p, id).reduce((n, st) => n + Math.min(numbers(id).skill[1], room(p, st)), 0);

function drawOffers(state) {
  const r = sideRng(state.seed, 'bigTraining:offers', state.week);
  const worth = (id) => state.staff.length >= (numbers(id).fromStaff ?? 0) && state.staff.some((p) => mostGain(p, id) >= numbers(id).worthFrom);
  const open = shuffle(r, IDS.filter(worth));
  const picked = [...open.filter(isSpecial).slice(0, 1), ...open.filter((id) => !isSpecial(id))].slice(0, B.bigTraining.offers);
  return IDS.filter((id) => picked.includes(id));
}

registerSystem('training-offers', ({ state }) => {
  const T = state.bigTraining;
  if (!bigTrainingOn() || !T || !trainingOpen(state) || (T.until !== null && state.week < T.until)) return;
  T.offers = drawOffers(state);
  T.until = state.week + B.bigTraining.offerWeeks;
  T.used = false;
}, 19.5);

export const mostPeople = (state, id) => Math.min(numbers(id).people, Math.max(1, Math.floor(state.staff.length / B.bigTraining.oneIn)));

function trainingReason(state, id) {
  if (!bigTrainingOn()) return NOT_YET;
  if (!known(id)) return 'Unknown training';
  if (!trainingOpen(state)) return opensReason();
  const T = state.bigTraining;
  if (T.current) return 'Another training is still running';
  if (T.used) return `You've already sent people this half-year. New trainings in ${inWeeks(Math.max(1, T.until - state.week))}`;
  if (!T.offers.includes(id)) return 'Not on offer right now';
  return state.cash < numbers(id).cost ? 'Not enough cash' : null;
}

function personReason(state, id, staffId) {
  const p = findStaff(state, staffId);
  if (!p) return 'No such staff member';
  if (p.mood === 'away') return 'They are away';
  if (tiedUp(state, p)) return IN_WORKSHOP;
  if (p.mood === 'burnout') return 'Burnt out. They need time off first';
  if (responding(state, p.id)) return "They're fixing the outage";
  const left = (p.bigTrainedWeek ?? -Infinity) + B.bigTraining.againWeeks - state.week;
  if (left > 0) return `Back from a training recently. Can go again in ${inWeeks(left)}`;
  return numbers(id).meaning || taught(p, id).length ? null : 'Already as good at this as it gets';
}

// Why a training can't start, or with a staffId why that person can't go.
export function bigTrainingReason(state, trainingId, staffId = null) {
  if (staffId === null) return trainingReason(state, trainingId);
  if (!bigTrainingOn()) return NOT_YET;
  return known(trainingId) ? personReason(state, trainingId, staffId) : 'Unknown training';
}

function startReason(state, id, staffIds) {
  const reason = trainingReason(state, id);
  if (reason) return reason;
  if (!Array.isArray(staffIds) || !staffIds.length) return 'Pick who goes';
  if (new Set(staffIds).size < staffIds.length) return 'Pick each person once';
  const most = mostPeople(state, id);
  if (staffIds.length > most) return `At most ${most} ${most === 1 ? 'person' : 'people'} can go`;
  for (const staffId of staffIds) {
    const why = personReason(state, id, staffId);
    if (why) return why;
  }
  return state.cash < staffIds.length * numbers(id).cost ? 'Not enough cash' : null;
}

// How likely a product idea is by the week they are back.
function ideaChance(state, { idea = 0, groupIdea = 0, weeks }, people) {
  const last = state.training.lastIdeaWeek;
  if (!people || (last !== null && state.week + weeks - 1 - last < B.training.ideaGapWeeks) || !ideaPairs(state).length) return 0;
  return round(1 - (1 - idea) ** people * (1 - groupIdea), 2);
}

export function bigTrainingPreview(state, trainingId, staffIds) {
  const reason = !bigTrainingOn() ? NOT_YET : startReason(state, trainingId, staffIds);
  if (!bigTrainingOn() || !known(trainingId)) return { ok: false, reason, cost: 0, weeks: 0, backWeek: state.week, gains: [], brand: 0, ideaChance: 0, worse: [] };
  const t = numbers(trainingId);
  const people = [...new Set(Array.isArray(staffIds) ? staffIds : [])].map((id) => findStaff(state, id)).filter(Boolean);
  const within = ([min, max], left) => ({ min: Math.min(min, left), max: Math.min(max, left) });
  return {
    ok: !reason, reason, cost: people.length * t.cost, weeks: t.weeks, backWeek: state.week + t.weeks,
    gains: people.map((p) => ({
      staffId: p.id,
      skills: taught(p, trainingId).map((skill) => ({ skill, ...within(t.skill, room(p, skill)) })),
      meaning: t.meaning ? within(t.meaning, 100 - p.meaning) : null,
    })),
    brand: t.brand ?? 0, ideaChance: ideaChance(state, t, people.length),
    worse: waits(state, people.filter((p) => p.mood !== 'away').map((p) => p.id), { startsIn: 0, weeksAway: t.weeks }),
  };
}

const names = (people) => {
  const first = people.map((p) => p.name.split(' ')[0]);
  return first.length < 2 ? first.join('') : `${first.slice(0, -1).join(', ')} and ${first.at(-1)}`;
};

registerAction('startBigTraining', (ctx, { trainingId, staffIds }) => {
  const { state } = ctx;
  const reason = bigTrainingOn() ? startReason(state, trainingId, staffIds) : NOT_YET;
  if (reason) return { ok: false, reason };
  const { weeks, cost } = numbers(trainingId);
  const { name } = BIG_TRAININGS[trainingId];
  const people = staffIds.map((id) => findStaff(state, id));
  const landsWeek = state.week + weeks;
  state.cash -= cost * people.length;
  for (const p of people) {
    goAway(state, p, { weeks, label: name });
    p.training = { program: trainingId, focus: null, startWeek: state.week, landsWeek };
  }
  Object.assign(state.bigTraining, { used: true, current: { trainingId, staffIds: [...staffIds], startWeek: state.week, landsWeek } });
  ctx.emit({ type: 'bigTrainingStarted', trainingId, staffIds: [...staffIds], landsWeek });
  ctx.emit({ type: 'toast', text: `${names(people)} ${people.length > 1 ? 'are' : 'is'} off to the ${name.toLowerCase()}. Back in ${inWeeks(weeks)}.`, tone: 'info' });
  return { ok: true };
});

// One person's return. What the company gets once per training comes with the last of them.
export function landBigTraining(ctx, p) {
  const { state } = ctx;
  const { program, startWeek, landsWeek } = p.training;
  const t = numbers(program);
  const { current } = state.bigTraining;
  if (current) current.staffIds = current.staffIds.filter((id) => id !== p.id);
  const last = !current?.staffIds.length;
  // Counted once for the whole group, so everybody on the company's first one lands as the first.
  const first = !state.training.landed[program];
  if (last) {
    state.bigTraining.current = null;
    state.training.landed[program] = (state.training.landed[program] ?? 0) + 1;
    state.brand = clamp(state.brand + (t.brand ?? 0), 0, 100);
  }
  p.bigTrainedWeek = landsWeek;
  land(ctx, p, {
    first, group: program, xp: (landsWeek - startWeek) * weeklyXp(state, p, state.staff.find((m) => m.menteeId === p.id)),
    give(r) {
      const rises = Object.fromEntries(taught(p, program).map((st) => [st, int(r, ...t.skill)]));
      const breakthrough = rollBreakthrough(state, r, p, rises, { sure: !!t.breakthrough, onTop: true });
      const idea = rollIdea(state, r, p, t.idea ?? 0) ?? (last && t.groupIdea ? rollIdea(state, r, p, t.groupIdea) : null);
      return { rises, breakthrough, idea, meaning: t.meaning ? int(r, ...t.meaning) : 0 };
    },
  });
}
