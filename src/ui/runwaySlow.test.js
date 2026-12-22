import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../sim/needs.js', () => ({ needsSignals: (s) => ({ lowRunway: s.weeksLeft <= 8, runwayWeeks: s.weeksLeft }) }));

import { createRunwaySlow, runwaySlowText } from './runwaySlow.js';

const store = new Map();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
});

const game = (over = {}) => ({ week: 1, cash: 1000, weeksLeft: 20, seed: 7, companyName: 'Acme', flags: { saveSlot: 's1' }, ...over });

describe('runway speed drop', () => {
  it('drops once when the line first appears at 2x', () => {
    const slow = createRunwaySlow();
    expect(slow.check(game(), 2)).toBeNull();
    expect(slow.check(game({ week: 2, weeksLeft: 8 }), 2)).toEqual({ weeks: 8 });
    expect(slow.check(game({ week: 3, weeksLeft: 7 }), 2)).toBeNull();
    // The line going away and coming back does not drop again.
    slow.check(game({ week: 4, weeksLeft: 30 }), 2);
    expect(slow.check(game({ week: 5, weeksLeft: 3 }), 2)).toBeNull();
  });

  it('uses up the one time when the line first appears at 1x', () => {
    const slow = createRunwaySlow();
    expect(slow.check(game({ weeksLeft: 8 }), 1)).toBeNull();
    expect(slow.check(game({ week: 2, weeksLeft: 6 }), 2)).toBeNull();
  });

  it('remembers across a reload of the same save', () => {
    createRunwaySlow().check(game({ weeksLeft: 8 }), 2);
    expect(createRunwaySlow().check(game({ week: 9, weeksLeft: 4 }), 2)).toBeNull();
  });

  it('remembers when the game gets its save slot later', () => {
    const slow = createRunwaySlow();
    expect(slow.check(game({ weeksLeft: 8, flags: {} }), 2)).toEqual({ weeks: 8 });
    slow.check(game({ week: 2, weeksLeft: 7 }), 1);
    expect(createRunwaySlow().check(game({ week: 9, weeksLeft: 4 }), 2)).toBeNull();
  });

  it('starts over for a different game', () => {
    const slow = createRunwaySlow();
    slow.check(game({ weeksLeft: 8 }), 2);
    slow.reset();
    expect(slow.check(game({ weeksLeft: 8, seed: 8, flags: { saveSlot: 's2' } }), 4)).toEqual({ weeks: 8 });
  });

  it('leaves a negative balance to the red-weeks line', () => {
    expect(createRunwaySlow().check(game({ cash: -5, weeksLeft: 0 }), 2)).toBeNull();
  });

  it('words the toast', () => {
    expect(runwaySlowText(1)).toContain('1 week of cash left');
    expect(runwaySlowText(8)).toContain('8 weeks of cash left');
    expect(runwaySlowText(0)).toContain('under a week of cash left');
  });
});
