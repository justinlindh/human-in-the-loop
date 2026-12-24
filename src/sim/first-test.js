import { B } from './balance.js';
import { createRng, pick } from './rng.js';
import { cashWarning } from './needs.js';
import { EVENTS } from '../data/events.js';
import { FIRST_TEST_PROBLEMS } from '../data/first-test.js';
import { periodText } from '../data/period-content.js';

// The first user test under B.pacing.firstTest: the stranger gets stuck on one real problem of the first product,
// and the player's choice decides whether it is fixed before launch. project.userTest holds { problem, fixed },
// with `fixed` null until the player answers.

const EVENT_ID = 'first_user_test';
const openTest = (state) => state.projects.find((j) => j.userTest && j.userTest.fixed === null) ?? null;

// Takes the question out of the ask queue and the schedule.
function dropQuestion(state) {
  state.asks = (state.asks ?? []).filter((a) => a.ref?.eventId !== EVENT_ID);
  state.scheduled = state.scheduled.filter((x) => x.payload?.eventId !== EVENT_ID);
}

// Picks the problem as the question is raised, from the seed alone, so state.rng stays as it was.
export function startFirstTest(state, project) {
  if (!B.pacing.firstTest) return;
  project.userTest = { problem: pick(createRng(state.seed * 6151 + 41), Object.keys(FIRST_TEST_PROBLEMS)), fixed: null };
}

// A loaded save whose question was raised without a problem, and isn't answered yet, gets one, or its answer would do
// nothing. A card already open also gets this rule's hints. Once the first product is out, the question goes instead.
// One still waiting opens as a new game's would.
export function resumeFirstTest(state) {
  if (B.pacing.firstTest) for (const a of state.asks) if (a.ref?.eventId === EVENT_ID) a.rush = true;
  const card = state.pendingDecision?.eventId === EVENT_ID ? state.pendingDecision : null;
  const raised = card || state.asks.some((a) => a.ref?.eventId === EVENT_ID) || state.scheduled.some((x) => x.payload?.eventId === EVENT_ID);
  if (!B.pacing.firstTest || !raised || openTest(state)) return;
  const builds = state.stats.launches > 0 ? [] : state.projects.filter((j) => j.kind === 'new' && !j.userTest);
  if (!builds.length) {
    if (card) state.pendingDecision = null;
    dropQuestion(state);
    return;
  }
  startFirstTest(state, builds.reduce((a, b) => (b.progress / b.pointsNeeded > a.progress / a.pointsNeeded ? b : a)));
  card?.choices.forEach((c, i) => { c.hint = periodText(state, firstTestHint(state, EVENTS[EVENT_ID].choices[i])); });
}

// What the stranger did, for the card's result line.
export const firstTestStuck = (state) => FIRST_TEST_PROBLEMS[openTest(state)?.userTest.problem]?.stuck ?? '';

// The player's answer. A shorter build never needs less work than is already done.
export function answerFirstTest(state, answer) {
  const j = openTest(state);
  if (!j) return;
  j.userTest.fixed = answer === 'watch';
  if (answer === 'watch') j.pointsNeeded *= 1 + B.firstTest.fixWork;
  if (answer === 'skip') j.pointsNeeded = Math.max(j.progress, j.pointsNeeded * (1 - B.firstTest.skipWork));
}

const workDone = (project) => !!project && project.progress >= project.pointsNeeded;

// Whether a project's work is done and only its unasked question keeps it from launching.
export const awaitsFirstTest = (state, project) => workDone(project) && project.userTest?.fixed === null
  && (state.asks ?? []).some((a) => a.ref?.eventId === EVENT_ID);

// Whether a finished build holds its launch this week for its question. Cards and open menus can keep the question
// waiting while the company pays its people, so it holds for holdWeeks at most from the week the work was done, and
// not at all once the game warns about cash. A company gets those weeks once, whatever it builds first.
export function holdFirstLaunch(state, project) {
  if (!awaitsFirstTest(state, project)) return false;
  if (cashWarning(state)) return false;
  state.flags.firstLaunchHeld ??= state.week;
  return state.week - state.flags.firstLaunchHeld < B.firstTest.holdWeeks;
}

// A choice's hint while the test is open: its doneHint once the product's work is done.
export const firstTestHint = (state, choice) => (choice.doneHint && firstTestDone(state) ? choice.doneHint : choice.hint);
export const firstTestDone = (state) => workDone(openTest(state));

// A project that ends before its question was shown takes the question with it.
export function endFirstTest(state, project) {
  if (project.userTest?.fixed !== null || state.pendingDecision?.eventId === EVENT_ID) return;
  dropQuestion(state);
}

// The launch reviews after the test: a fixed problem lifts every outlet, 10 at most, and the highest score's quote
// praises the fix. One left in changes no score, and the lowest score's quote complains about it.
export function firstTestReviews(project, reviews) {
  const test = project.userTest;
  if (!test || test.fixed === null) return reviews;
  const out = reviews.map((r) => ({ ...r, score: test.fixed ? Math.min(10, r.score + B.firstTest.reviewBonus) : r.score }));
  const speaker = out.reduce((a, b) => ((test.fixed ? b.score > a.score : b.score < a.score) ? b : a));
  speaker.quote = FIRST_TEST_PROBLEMS[test.problem][test.fixed ? 'fixed' : 'notFixed'];
  return out;
}
