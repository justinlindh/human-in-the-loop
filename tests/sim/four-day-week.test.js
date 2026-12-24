import { describe, it, expect } from 'vitest';
import { choiceEffects, dispatch } from '../../src/sim/index.js';
import { raiseDecision } from '../../src/sim/events.js';
import { strainDelta } from '../../src/sim/strain.js';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { game, addStaff, makeCtx } from './helpers.js';

const [KEEP, BACK] = [0, 1];
function asked(eventId) {
  const s = game();
  const p = addStaff(s, 'engineer', 'mid', { traits: [], strain: 30, assignment: { type: 'maintenance', targetId: null } });
  raiseDecision(makeCtx(s), eventId, s.staff[0].id);
  expect(s.pendingDecision.eventId).toBe(eventId);
  return { s, p };
}
const answer = (s, choice) => expect(dispatch(s, { type: 'resolveDecision', choice }).ok).toBe(true);
// What a week at work takes out of someone, before the little it gives back.
const tiring = (s, p) => strainDelta(s, p, 0) + B.strainRecoverWorking;

describe('the four-day week', () => {
  it('makes work half as tiring once it is kept', () => {
    const { s, p } = asked('four_day_week_review');
    const before = tiring(s, p);
    answer(s, KEEP);
    expect(before).toBeGreaterThan(0);
    expect(tiring(s, p)).toBeCloseTo(before / 2);
  });

  it('tires people as usual again when it runs out', () => {
    const { s, p } = asked('four_day_week_review');
    const before = tiring(s, p);
    answer(s, KEEP);
    s.week += 260;
    expect(tiring(s, p)).toBeCloseTo(before);
  });

  it('going back to five days, or the first trial, leaves it as tiring as before', () => {
    for (const [eventId, choice] of [['four_day_week_review', BACK], ['four_day_week', 0]]) {
      const { s, p } = asked(eventId);
      const before = tiring(s, p);
      answer(s, choice);
      expect(tiring(s, p), eventId).toBeCloseTo(before);
    }
  });

  it('the card says both sides before the player picks', () => {
    const { s } = asked('four_day_week_review');
    const parts = choiceEffects(s, s.pendingDecision)[KEEP];
    expect(parts.find((x) => x.key === 'output')).toMatchObject({ amount: -10, unit: 'pct', weeks: 260, good: false });
    expect(parts.find((x) => x.key === 'staminaDrain')).toMatchObject({ label: 'Energy drain', amount: -50, unit: 'pct', weeks: 260, good: true });
    expect(EVENTS.four_day_week_review.choices[KEEP].hint).toMatch(/10% less output.*half as tiring.*tired team.*260 weeks/);
  });
});
