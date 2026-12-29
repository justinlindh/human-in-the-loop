// Learning at work: one setting for the whole company. It takes a share of everybody's work, slowly raises
// the skill their job uses and gives some XP. Also the parts that every rule behind B.bigTraining.enabled shares.
import { B } from './balance.js';
import { calendarDate } from './util.js';
import { registerAction, registerSystem } from './registry.js';
import { isUnlocked } from './unlocks.js';
import { roleStats, staffMods } from './staff.js';
import { meters } from './jobs.js';
import { suffers } from './rest.js';

export const bigTrainingOn = () => B.bigTraining.enabled;
export const NOT_YET = 'Not available yet';
export const inWeeks = (n) => `${n} ${n === 1 ? 'week' : 'weeks'}`;

// Big trainings and the setting open together, and stay open when the company shrinks. The people count too, because
// the unlock is only written at the end of a week.
export const trainingOpen = (state) => isUnlocked(state, 'learning') || state.staff.length >= B.bigTraining.opensAt;
export const opensReason = () => `Opens at ${B.bigTraining.opensAt} people`;

export const noLearner = () => ({ learned: { toward: 0, year: {} }, bigTrainedWeek: null, conferenceWeek: null });

// Fills in what a company needs for the new training, for a new game and for a save from before it.
export function addTrainingFields(state) {
  state.bigTraining ??= { offers: [], until: null, used: false, current: null };
  state.learning ??= { level: 'none', changedWeek: null };
  for (const p of [...state.staff, ...state.candidates]) for (const [k, v] of Object.entries(noLearner())) p[k] ??= v;
}

export const JOB_SKILLS = {
  support: 'polish', sales: 'features', marketing: 'novelty', hardProblem: 'novelty',
  maintenance: 'reliability', security: 'reliability', oversight: 'reliability',
};

// What somebody learns in the job they have: the skill it uses, or else the one their role uses most, as long as
// there is room for more. Null when there is nothing left.
export const learningSkill = (p) => [JOB_SKILLS[p.assignment.type], ...roleStats(p.role)].find((st) => st && p.skills[st] < 100) ?? null;

const isHere = (p) => p.mood !== 'away' && p.mood !== 'burnout';
const levelOf = (state) => (bigTrainingOn() && state.learning ? B.bigTraining.learning[state.learning.level] : null);

// The share of somebody's work that learning takes: 0 when they learn nothing.
export function learningTime(state, p) {
  const level = levelOf(state);
  return level?.time && isHere(p) && learningSkill(p) ? level.time : 0;
}

// Runs right before the week's work, so whoever pays for learning this week is who learns.
export function learningSystem({ state }) {
  if (!bigTrainingOn() || !state.learning) return;
  const newYear = state.week > 0 && calendarDate(state).year !== calendarDate(state, state.week - 1).year;
  const level = levelOf(state);
  for (const p of state.staff) {
    if (newYear) p.learned.year = {};
    if (!learningTime(state, p)) continue;
    // The level it may bring comes with the week's work, in staff-upkeep.
    p.xp += (level.xpAYear / 52) * staffMods(p).xp;
    p.learned.toward += level.skillAYear / 52;
    // A hair under a whole point counts as one, since 52 parts of a year don't add up to exactly one.
    if (p.learned.toward < 1 - 1e-9) continue;
    const skill = learningSkill(p);
    p.learned.toward = Math.max(0, p.learned.toward - 1);
    p.skills[skill] = Math.min(100, p.skills[skill] + 1);
    p.learned.year[skill] = (p.learned.year[skill] ?? 0) + 1;
  }
}

registerSystem('learning', learningSystem, 19);

function levelReason(state, level) {
  if (!bigTrainingOn()) return NOT_YET;
  if (!Object.hasOwn(B.bigTraining.learning, level)) return 'Unknown level';
  if (level === state.learning.level) return null;
  if (!trainingOpen(state)) return opensReason();
  const left = (state.learning.changedWeek ?? -Infinity) + B.bigTraining.learningGapWeeks - state.week;
  return left > 0 ? `Changed recently. You can change it again in ${inWeeks(left)}` : null;
}

registerAction('setLearning', ({ state }, { level }) => {
  const reason = levelReason(state, level);
  if (reason) return { ok: false, reason };
  if (level !== state.learning.level) state.learning = { level, changedWeek: state.week };
  return { ok: true };
});

// What a level would cost and give, next to the one the company has now.
export function learningPreview(state, level) {
  const reason = levelReason(state, level);
  const known = bigTrainingOn() && Object.hasOwn(B.bigTraining.learning, level);
  const { time, skillAYear, xpAYear } = B.bigTraining.learning[known ? level : 'none'];
  const at = { ...state, learning: { ...state.learning, level } };
  return {
    workTime: time, skillAYear, xpAYear, reason,
    learns: known ? state.staff.filter((p) => learningTime(at, p) > 0).length : 0,
    full: state.staff.filter((p) => !learningSkill(p)).length,
    worse: known ? suffers(state, meters(state), meters(at)) : [],
  };
}
