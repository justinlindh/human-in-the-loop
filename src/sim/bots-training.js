// How much a bot trains its people, on top of whatever else it does: not at all (the default), a little or a lot. With
// B.bigTraining on it plays those rules, and otherwise the workshops.
import { B } from './balance.js';
import { trainReason } from './training.js';
import { JOB_SKILLS, bigTrainingOn, learningSkill } from './learning.js';
import { bigTrainingReason, mostPeople, taught } from './big-training.js';
import { TRAINING } from '../data/training.js';

// workshopGap: weeks between two workshops of the same person. level: the learning setting. people: how many go on a
// big training. bigGap: weeks between two of those; 0 starts one from every set of offers.
export const TRAINING_STYLES = {
  none: null,
  little: { workshopGap: 52, level: 'little', people: 2, bigGap: 52 },
  lot: { workshopGap: 26, level: 'lot', people: Infinity, bigGap: 0 },
};

// A bot pays for training only while it has ten times the price, as it does for the NOC and the robot.
const canPay = (s, cost) => s.cash >= 10 * cost;

// The week each game's bot last started a big training. It is the player's own memory, so it isn't in the state.
const lastBig = new WeakMap();

// Jobs that a bot never leaves without anybody, as a player reading the window wouldn't.
const KEEP_MANNED = new Set(['maintenance', 'support', 'oversight']);

// How much of a skill somebody's work uses: 1 for the one their job uses, and otherwise its weight in their role next to
// the role's highest, half of that when the job has a skill of its own.
function useOf(p, skill) {
  const own = JOB_SKILLS[p.assignment.type];
  if (own === skill) return 1;
  const weights = B.roleWeights[p.role];
  return (weights[skill] / Math.max(...Object.values(weights))) * (own ? 0.5 : 1);
}

// The points somebody would typically gain, counted by how much their work uses each skill.
function usefulGain(p, trainingId) {
  const [min, max] = B.bigTraining.trainings[trainingId].skill;
  return taught(p, trainingId).reduce((n, st) => n + Math.min((min + max) / 2, 100 - p.skills[st]) * useOf(p, st), 0);
}

// Nobody goes for fewer useful points than this.
const WORTH_GOING = 4;

// Who goes on a training: the people whose work gains the most, up to `most` of them.
export function pickGroup(s, trainingId, most) {
  const left = {};
  for (const p of s.staff) if (p.mood !== 'away') left[p.assignment.type] = (left[p.assignment.type] ?? 0) + 1;
  const group = [];
  const able = s.staff.filter((p) => usefulGain(p, trainingId) >= WORTH_GOING && !bigTrainingReason(s, trainingId, p.id));
  for (const p of able.sort((a, b) => usefulGain(b, trainingId) - usefulGain(a, trainingId))) {
    const job = p.assignment.type;
    if (group.length >= most) break;
    if (KEEP_MANNED.has(job) && left[job] < 2) continue;
    left[job]--;
    group.push(p);
  }
  return group;
}

function sendAway(s, style, dispatch) {
  if (s.week - (lastBig.get(s) ?? -Infinity) < style.bigGap) return;
  const plans = s.bigTraining.offers.filter((id) => !bigTrainingReason(s, id)).map((trainingId) => {
    const { cost } = B.bigTraining.trainings[trainingId];
    const who = pickGroup(s, trainingId, Math.min(style.people, mostPeople(s, trainingId), Math.floor(s.cash / (10 * cost))));
    return { trainingId, staffIds: who.map((p) => p.id), gain: who.reduce((n, p) => n + usefulGain(p, trainingId), 0) };
  });
  const best = plans.reduce((a, b) => (!a || b.gain > a.gain ? b : a), null);
  if (best?.staffIds.length && dispatch(s, { type: 'startBigTraining', trainingId: best.trainingId, staffIds: best.staffIds }).ok) lastBig.set(s, s.week);
}

export function trainPeople(s, name, dispatch) {
  const style = TRAINING_STYLES[name];
  if (!style || s.gameOver) return;
  if (bigTrainingOn()) {
    if (s.learning.level !== style.level) dispatch(s, { type: 'setLearning', level: style.level });
    sendAway(s, style, dispatch);
    return;
  }
  for (const p of s.staff) {
    const focus = learningSkill(p);
    if (!focus || s.week - (p.trainedWeek ?? -Infinity) < style.workshopGap || trainReason(s, p.id, 'workshop') || !canPay(s, TRAINING.workshop.cost)) continue;
    dispatch(s, { type: 'train', staffId: p.id, program: 'workshop', focus });
  }
}
