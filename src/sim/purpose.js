import { B } from './balance.js';
import { clamp } from './util.js';
import { registerSystem } from './registry.js';
import { fillText, raiseDecision } from './events.js';
import { cardWaiting } from './asks.js';
import { eraAtLeast } from './eras.js';
import { sideRng } from './rng.js';
import { firstPurpose, pickAmbition } from './ambition.js';

// How far Purpose sits from neutral, -1..1 (0 when there is no mission yet).
export const purposeLift = (state) => (state.purpose ? clamp((state.purpose.value - 50) / 50, -1, 1) : 0);

export function setMission(state, mission) {
  state.purpose = { value: firstPurpose(mission), mission, tests: [] };
  pickAmbition(state, mission);
}

// An event's title as the player saw it, to keep with the test. subjectId and vars are the decision's own; without
// vars the company of today fills it in, on dice of its own.
export const testTitle = (state, title, subjectId = null, vars = null) => fillText(state, sideRng(state.seed, 'purpose', state.week), title, subjectId, vars);

// Moves Purpose by the delta the decision gives this mission (or `default`), and records the test.
export function testPurpose(state, deltas, text) {
  const p = state.purpose;
  if (!p) return;
  const delta = deltas[p.mission] ?? deltas.default ?? 0;
  if (!delta) return;
  p.value = clamp(p.value + delta, 0, 100);
  p.tests.push({ week: state.week, text, delta });
  if (p.tests.length > B.purposeTestsKept) p.tests.splice(0, p.tests.length - B.purposeTestsKept);
}

// Whether it is time to ask what the company is for: a couple of months into the Agents era. With ambitions on it is
// also time from the office stage B.ambition.askedStage, and never in a company's first couple of months.
function missionDue(state) {
  const agents = eraAtLeast(state, 'agents') && (state.era.id !== 'agents' || state.week >= state.era.since + B.missionAfterWeeks);
  if (!B.ambition.enabled) return agents;
  return state.week >= B.missionAfterWeeks && (agents || state.officeStage >= B.ambition.askedStage);
}

// Raises the mission decision when it is due, and again if it was asked, never answered and no card is left (a save
// can lose one).
export function purposeSystem(ctx) {
  const { state } = ctx;
  if (state.purpose || !missionDue(state) || cardWaiting(state, 'mission_statement')) return;
  state.flags.missionAsked ??= state.week;
  raiseDecision(ctx, 'mission_statement', null, { queue: true });
}

registerSystem('purpose', purposeSystem, 13);
