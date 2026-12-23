import { B } from './balance.js';
import { createRng, pick } from './rng.js';
import { FIRST_TEST_PROBLEMS } from '../data/first-test.js';

// The first user test under B.pacing.firstTest: the stranger gets stuck on one real problem of the first product,
// and the player's choice decides whether it is fixed before launch. project.userTest holds { problem, fixed },
// with `fixed` null until the player answers.

const EVENT_ID = 'first_user_test';
const openTest = (state) => state.projects.find((j) => j.userTest && j.userTest.fixed === null) ?? null;

// Picks the problem as the question is raised, from the seed alone, so state.rng stays as it was.
export function startFirstTest(state, project) {
  if (!B.pacing.firstTest) return;
  project.userTest = { problem: pick(createRng(state.seed * 6151 + 41), Object.keys(FIRST_TEST_PROBLEMS)), fixed: null };
}

// A save whose question was raised without a problem and still waits gets one, or its answer would do nothing.
export function resumeFirstTest(state) {
  if (!state.asks.some((a) => a.ref?.eventId === EVENT_ID) || openTest(state)) return;
  const builds = state.projects.filter((j) => j.kind === 'new' && !j.userTest);
  if (builds.length) startFirstTest(state, builds.reduce((a, b) => (b.progress / b.pointsNeeded > a.progress / a.pointsNeeded ? b : a)));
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

// A project that ends before its question was shown takes the question with it.
export function endFirstTest(state, project) {
  if (project.userTest?.fixed !== null || state.pendingDecision?.eventId === EVENT_ID) return;
  state.asks = (state.asks ?? []).filter((a) => a.ref?.eventId !== EVENT_ID);
  state.scheduled = state.scheduled.filter((x) => x.payload?.eventId !== EVENT_ID);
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
