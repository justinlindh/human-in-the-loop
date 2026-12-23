import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { B } from '../sim/balance.js';
import { createCardHold, testWork } from './firstTest.js';

const asked = () => ({ pendingDecision: { eventId: 'first_user_test' } });
let was;
beforeEach(() => { was = B.pacing.firstTest; B.pacing.firstTest = true; });
afterEach(() => { B.pacing.firstTest = was; vi.restoreAllMocks(); });

describe('the first user test card', () => {
  it('waits while the renderer holds it, and no longer than 10 s', () => {
    let t = 0, held = true;
    const gate = createCardHold(() => ({ cardHold: () => held }), () => t);
    const s = asked();
    expect(gate.holds(s)).toBe(true);
    t = 9000; expect(gate.holds(s)).toBe(true);
    held = false; expect(gate.holds(s)).toBe(false);
    held = true; expect(gate.holds(s)).toBe(false);
    const again = asked();
    expect(gate.holds(again)).toBe(true);
    t = 19000; expect(gate.holds(again)).toBe(false);
  });

  it('waits 8 s without a renderer that says, or until its scene is skipped', () => {
    let t = 0, spot = null;
    const gate = createCardHold(() => ({ spotlight: () => spot }), () => t);
    const s = asked();
    expect(gate.holds(s)).toBe(true);
    t = 7900; expect(gate.holds(s)).toBe(true);
    t = 8000; expect(gate.holds(s)).toBe(false);
    const skipped = asked();
    spot = { key: 'first_user_test' }; expect(gate.holds(skipped)).toBe(true);
    spot = null; expect(gate.holds(skipped)).toBe(false);
  });

  it('holds nothing else, and nothing with the switch off', () => {
    const gate = createCardHold(() => ({ cardHold: () => true }), () => 0);
    expect(gate.holds({ pendingDecision: { eventId: 'other' } })).toBe(false);
    B.pacing.firstTest = false;
    expect(gate.holds(asked())).toBe(false);
  });

  it('names the fix as the work once the player has watched', () => {
    expect(testWork({ userTest: { problem: 'save_button', fixed: true } })).toBe('Making the save button easier to find');
    expect(testWork({ userTest: { problem: 'save_button', fixed: false } })).toBeNull();
    expect(testWork({ userTest: null })).toBeNull();
  });
});
