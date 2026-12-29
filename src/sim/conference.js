// The conference with B.bigTraining on: a week away that gives Meaning, for one person who is low on it.
import { B } from './balance.js';
import { int, sideRng } from './rng.js';
import { shortText } from './util.js';
import { registerAction } from './registry.js';
import { findStaff, goAway, leavingNow } from './staff.js';
import { NOT_YET, bigTrainingOn, inWeeks } from './learning.js';
import { TRAINING } from '../data/training.js';

const PROGRAM = 'conference';
export const IN_WORKSHOP = "They're in a workshop this week";
// Somebody in a workshop from an older save, or with leave booked behind one.
export const tiedUp = (state, p) => !!p.training || leavingNow(state, p);

export function conferenceReason(state, staffId) {
  if (!bigTrainingOn()) return NOT_YET;
  const C = B.bigTraining.conference;
  const p = findStaff(state, staffId);
  if (!p) return 'No such staff member';
  if (p.mood === 'away') return 'They are away';
  if (tiedUp(state, p)) return IN_WORKSHOP;
  if (p.meaning >= C.below) return 'Only for somebody who is low on Meaning';
  const left = (p.conferenceWeek ?? p.trainedWeek ?? -Infinity) + C.gapWeeks - state.week;
  if (left > 0) return `Went recently. Can go again in ${inWeeks(left)}`;
  return state.cash < C.cost ? 'Not enough cash' : null;
}

registerAction('conference', (ctx, { staffId }) => {
  const { state } = ctx;
  const reason = conferenceReason(state, staffId);
  if (reason) return { ok: false, reason };
  const p = findStaff(state, staffId);
  const { cost, weeks } = B.bigTraining.conference;
  state.cash -= cost;
  goAway(state, p, { weeks, label: TRAINING[PROGRAM].name });
  p.training = { program: PROGRAM, focus: null, startWeek: state.week, landsWeek: state.week + weeks };
  ctx.emit({ type: 'toast', text: `${p.name} is off to a conference.`, tone: 'info', topic: 'timeoff', subjectId: p.id, short: shortText('Off to a conference') });
  return { ok: true };
});

// Whether somebody is at a conference that gives only Meaning. One from an older save was sent by `train`, which
// set trainedWeek as they left.
export const atConference = (p) => p.training?.program === PROGRAM && p.trainedWeek !== p.training.startWeek;

export function landConference(ctx, p) {
  const { state } = ctx;
  const from = p.meaning;
  p.training = null;
  p.conferenceWeek = state.week + 1;
  p.meaning = Math.min(100, from + int(sideRng(state.seed, `conference:${p.id}`, state.week), ...B.bigTraining.conference.meaning));
  ctx.emit({ type: 'conferenceBack', staffId: p.id, meaning: { from, to: p.meaning } });
}
