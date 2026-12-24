// The first user test (B.pacing.firstTest): when its card may open, and what the product is doing after it.
import { B } from '../sim/balance.js';
import { awaitsFirstTest } from '../sim/index.js';
import { FIRST_TEST_PROBLEMS } from '../data/first-test.js';
import { pnow } from './pclock.js';

export const EVENT_ID = 'first_user_test';
// Real milliseconds the card waits for the stranger to get stuck: with a renderer that says when, this is
// only the longest it is believed; without one, it is the wait itself.
const HOLD_LIMIT_MS = 10000;
const HOLD_MS = 8000;

export const isFirstTest = (d) => d?.eventId === EVENT_ID && !!B.pacing.firstTest;

// holds(state): true while the test's card should stay closed, so the player can watch the stranger.
export function createCardHold(getRenderer, now = pnow) {
  let decision = null, since = 0, sawScene = false, over = false;
  return {
    holds(state) {
      const d = state.pendingDecision;
      if (!isFirstTest(d)) { decision = null; return false; }
      if (d !== decision) { decision = d; since = now(); sawScene = false; over = false; }
      if (over) return false;
      const r = getRenderer();
      const waited = now() - since;
      let hold;
      if (typeof r?.cardHold === 'function') hold = r.cardHold() === true && waited < HOLD_LIMIT_MS;
      else {
        // Skipping the scene ends its spotlight.
        const spot = !!r?.spotlight?.();
        hold = waited < HOLD_MS && !(sawScene && !spot);
        sawScene ||= spot;
      }
      over = !hold;
      return hold;
    },
  };
}

// What a finished first product says while its launch waits for the test's question, or null.
export const testWait = (s, j) => (awaitsFirstTest(s, j) ? 'Waiting for the user test' : null);

// What a project is busy with because the test showed a problem, or null.
export const testWork = (j) => (j.userTest?.fixed ? FIRST_TEST_PROBLEMS[j.userTest.problem]?.work ?? null : null);
