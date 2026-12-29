// Someone who is worn out (#2262): how long until they burn out, and what the player could do about it now.
import { B } from './balance.js';
import { clamp, round } from './util.js';
import { goAway, leavingNow, validateAssignment, weekAway } from './staff.js';
import { strainDelta, takeVacation } from './strain.js';
import { moodOf, weeklyMeaning } from './meaning.js';
import { trainReason, workshopDue } from './training.js';
import { compare, meters, openJobs } from './jobs.js';
import { today } from './causes.js';
import { projectRates, weeksToShip } from './work.js';
import { bigTrainingOn } from './learning.js';
import { conferenceReason } from './conference.js';
import { TRAINING } from '../data/training.js';

// A copy of the company to play one person's coming weeks in, and that person in it.
function rehearsal(state, staffId) {
  const { vacationDue, vacationPostponed, leaveBooked } = state.flags;
  const s = {
    ...today(state),
    staff: state.staff.map((x) => ({ ...x })),
    flags: { ...state.flags, vacationDue: { ...vacationDue }, vacationPostponed: { ...vacationPostponed }, leaveBooked: { ...leaveBooked } },
    outage: state.outage && { ...state.outage },
  };
  return { s, p: s.staff.find((x) => x.id === staffId) };
}

const colleaguesBurntOut = (state, p) => state.staff.filter((x) => x.mood === 'burnout' && x.id !== p.id).length;
const strainOf = (state, p) => strainDelta(state, p, colleaguesBurntOut(state, p));

// Plays a week of a rehearsal for one person, in the order the systems run. Nobody else changes, except that people
// who are away come back.
function playWeek(s, p) {
  const worked = p.mood !== 'away';
  takeVacation(s, p, s.staff.filter((x) => x.mood === 'away' || leavingNow(s, x)).length);
  p.strain = clamp((p.strain ?? 0) + strainOf(s, p), 0, 100);
  p.meaning = clamp(p.meaning + (p.mood === 'away' ? B.meaningRecovery.sabbatical : weeklyMeaning(s, p)), 0, 100);
  if (p.mood !== 'away') p.mood = moodOf(p);
  if (leavingNow(s, p)) {
    const leave = s.flags.leaveBooked[p.id];
    delete s.flags.leaveBooked[p.id];
    goAway(s, p, leave);
  }
  if (workshopDue(s, p)) p.training = null;
  for (const x of s.staff) if (x !== p || !worked) weekAway(s, x);
  if (s.outage) s.outage.weeks++;
  s.week++;
}

const whyBurntOut = (p) => (p.meaning < B.burnoutBelow ? 'meaning' : 'tired');

export function weeksToBurnout(state, staffId) {
  const now = state.staff.find((x) => x.id === staffId);
  if (!now || now.mood === 'away') return null;
  if (now.mood === 'burnout') return { weeks: 0, why: whyBurntOut(now) };
  const { s, p } = rehearsal(state, staffId);
  for (let weeks = 1; weeks <= B.rest.forecastWeeks; weeks++) {
    playWeek(s, p);
    if (p.mood === 'burnout') return { weeks, why: whyBurntOut(p) };
  }
  return null;
}

const points = (label, from, to, dp = 0) => ({ label, from: round(from, dp) + 0, to: round(to, dp) + 0, unit: 'points' });
const moved = (c) => c.from !== c.to;

// Whole weeks until `left` points are done, through stages of [weeks, points a week] and then at `rate`, or null
// when they never are.
function weeksThrough(left, stages, rate) {
  let gone = 0;
  for (const [weeks, perWeek] of stages) {
    if (perWeek > 0 && left <= weeks * perWeek) return gone + Math.max(1, Math.ceil(left / perWeek));
    left -= weeks * perWeek;
    gone += weeks;
  }
  return rate > 0 ? gone + Math.ceil(left / rate) : null;
}

// The project a line is about. stops: nobody would finish it.
const about = (j, stops) => ({ id: j.id, name: j.name, stops });

// What suffers between two readings of the meters, each line with the project it is about, or null. A project's crew
// is only listed when the project would stop.
export const suffers = (state, before, after) => Object.entries(compare(before, after).worse).map(([key, line]) => {
  const [kind, id] = key.split(':');
  const j = (kind === 'crew' || kind === 'project') && state.projects.find((x) => x.id === id);
  return { ...line, project: j ? about(j, kind === 'crew') : null };
});

// What suffers while these people are away: the cover that drops, and each project's weeks with them gone and then back
// at `job`, or at the jobs they have. A project that nobody finishes shows its crew instead.
export function waits(state, staffIds, { startsIn, weeksAway }, job = null) {
  if (!staffIds.length) return [];
  const { s: gone } = rehearsal(state, null);
  const { s: back } = rehearsal(state, null);
  for (const p of gone.staff.filter((x) => staffIds.includes(x.id))) {
    p.training = null;
    goAway(gone, p, { weeks: weeksAway });
  }
  if (job) for (const p of back.staff.filter((x) => staffIds.includes(x.id))) p.assignment = job;
  const before = meters(state), after = meters(gone);
  const worse = suffers(state, before, after).filter((c) => !c.project);
  const [now, without, later] = [state, gone, back].map(projectRates);
  for (const j of state.projects) {
    const from = weeksToShip(j, now[j.id]);
    if (from === null) continue;
    const to = weeksThrough(j.pointsNeeded - j.progress, [[startsIn, now[j.id]], [weeksAway, without[j.id]]], later[j.id]);
    const crew = before[`crew:${j.id}`];
    if (to === null) worse.push({ label: crew.label, from: crew.value, to: after[`crew:${j.id}`].value, unit: crew.unit, project: about(j, true) });
    else if (to > from) worse.push({ label: before[`project:${j.id}`].label, from, to, unit: 'count', project: about(j, false) });
  }
  return worse;
}

// Time away of any kind, played until they are back. leave: as goAway takes it. Behind a workshop it starts after the
// week that follows the landing. lift: the Meaning it gives on top of the time away.
function timeAway(state, now, kind, label, action, leave, cash = 0, lift = 0) {
  const { s, p } = rehearsal(state, now.id);
  goAway(s, p, leave);
  const cost = { cash, weeksAway: leave.weeks, startsIn: p.training ? Math.max(1, p.training.landsWeek - state.week) + 1 : 0 };
  for (let n = 0; n < cost.startsIn + cost.weeksAway; n++) playWeek(s, p);
  const change = [points('Energy', 100 - (now.strain ?? 0), 100 - p.strain), points('Meaning', now.meaning, Math.min(100, p.meaning + lift))];
  return { kind, action, label, change: change.filter((c, i) => i === 0 || moved(c)), worse: waits(state, [now.id], cost, p.assignment), cost };
}

// The open job that leaves them the most energy each week, when it saves enough to be worth a move.
function lighterJob(state, now) {
  const weekly = (assignment) => {
    const p = { ...now, assignment };
    const s = { ...state, staff: state.staff.map((x) => (x === now ? p : x)) };
    return { s, energy: -strainOf(today(s), p), meaning: weeklyMeaning(s, p) };
  };
  const here = weekly(now.assignment);
  const jobs = openJobs(state, now).filter((x) => x.assignment.type !== 'sabbatical').sort((a, b) => b.gap - a.gap)
    .map(({ label, assignment }) => {
      const there = weekly(assignment);
      return { label, assignment, s: there.s, energy: points('Energy a week', here.energy, there.energy, 1), meaning: points('Meaning a week', here.meaning, there.meaning, 1) };
    });
  const best = jobs.reduce((a, b) => (!a || b.energy.to > a.energy.to ? b : a), null);
  if (!best || round(best.energy.to - best.energy.from, 1) < B.rest.jobSaves) return null;
  return {
    kind: 'job', action: { type: 'assign', staffId: now.id, assignment: best.assignment }, label: best.label,
    change: [best.energy, best.meaning].filter((c, i) => i === 0 || moved(c)),
    worse: suffers(state, meters(state), meters(best.s)),
    cost: { cash: 0, weeksAway: 0, startsIn: 0 },
  };
}

export function restOptions(state, staffId) {
  const p = state.staff.find((x) => x.id === staffId);
  if (!p || p.mood === 'away' || state.gameOver) return [];
  const booked = !!state.flags.leaveBooked?.[p.id];
  const sabbatical = { type: 'sabbatical', targetId: null };
  const { course, conference } = TRAINING;
  const out = [];
  if (!booked) out.push(timeAway(state, p, 'off', 'Time off', { type: 'timeOff', staffId }, { weeks: B.timeOffWeeks }));
  const job = lighterJob(state, p);
  if (job) out.push(job);
  if (bigTrainingOn()) {
    const { weeks, cost, meaning: [least, most] } = B.bigTraining.conference;
    if (!conferenceReason(state, staffId)) out.push(timeAway(state, p, 'conference', conference.name, { type: 'conference', staffId }, { weeks }, cost, (least + most) / 2));
  } else if (!trainReason(state, staffId, 'course')) {
    out.push(timeAway(state, p, 'course', course.name, { type: 'train', staffId, program: 'course' }, { weeks: course.awayWeeks }, course.cost));
  }
  if (!booked && out.length < B.rest.shown && !validateAssignment(state, p, sabbatical)) {
    out.push(timeAway(state, p, 'sabbatical', 'Sabbatical', { type: 'assign', staffId, assignment: sabbatical }, { weeks: B.sabbaticalWeeks, backToJob: false }));
  }
  return out;
}
