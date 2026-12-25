import { beforeAll, describe, expect, it } from 'vitest';
import { stepProgress, chipModel, changeCost, reportModel } from './model.js';
import { B } from '../../sim/balance.js';
import { createGame } from '../../sim/state.js';

// Switched on, where the sim has ambitions, so the other ambitions are read the way a real game reads them.
beforeAll(() => { if (B.ambition) B.ambition.enabled = true; });

const step = (over) => ({ key: 'people.1', name: 'seniors', have: 7, target: 10, unit: 'count', week: null, paid: 0, waits: null, pays: true, ...over });
const status = (over, steps) => ({ id: 'people', waits: null, stage: 0, next: 0, steps: steps ?? [step()], ...over });

describe('a step in words', () => {
  it('counts in the step\'s own unit', () => {
    expect(stepProgress(status(), step())).toBe('7 of 10');
    expect(stepProgress(status(), step({ unit: 'weeks', have: 3, target: 52 }))).toBe('3 of 52 weeks');
    expect(stepProgress(status(), step({ unit: 'score', have: 8.6, target: 9 }))).toBe('8.6 of 9.0');
    expect(stepProgress(status(), step({ unit: 'customers', have: 12000, target: 51200 }))).toBe('12,000 of 51,200');
  });

  it('shows a step with no number yet by its rule, and never prints the missing number', () => {
    const later = step({ target: null, have: 0, rule: 'A quarter more than you have then.' });
    expect(stepProgress(status(), later)).toBe('');
    expect(chipModel(status({}, [later])).name).toBe('A quarter more than you have then.');
    expect(chipModel(status({}, [later])).count).toBe(null);
  });

  it('says why it cannot move, and what it paid once reached', () => {
    expect(stepProgress(status(), step({ waits: 'Opens after step 1' }))).toBe('Opens after step 1');
    expect(stepProgress(status({ waits: 'Starts later' }), step())).toBe('Starts later');
    expect(stepProgress(status(), step({ week: 90, paid: 0 }))).toBe('Done');
    expect(stepProgress(status(), step({ week: 90, paid: 2600000 }))).toMatch(/^Done\. Paid \$2\.6M/);
  });
});

describe('what a change of mind takes away', () => {
  const start = B.purposeStart.trust;

  it('says Purpose falls and the thing goes, only when they do', () => {
    const high = changeCost({ purpose: { value: start + 35 } }, status({ stage: 1 }), 'trust');
    expect(high).toContain(`Purpose drops from ${start + 35} to ${start}.`);
    expect(high).toContain('The thing in the office goes.');
    const low = changeCost({ purpose: { value: start - 5 } }, status({ stage: 0 }), 'trust');
    expect(low).not.toContain('Purpose');
    expect(low).not.toContain('office');
    const unplaced = changeCost({ purpose: { value: start } }, { ...status({ stage: 1 }), noRoom: true }, 'trust');
    expect(unplaced).not.toContain('office');
  });

  it('leaves out an ambition already reached', () => {
    const s = { ...createGame({ seed: 3 }), week: 100, purpose: { value: 60 }, ambition: { finished: [{ id: 'craft' }] } };
    const model = reportModel(s, status({ wontCount: [], change: { ok: true, reason: null, week: null } }), null);
    expect(model.others.map((o) => o.id)).toEqual(['trust', 'growth']);
  });
});

describe('the next step on the main screen', () => {
  it('counts only once something does, and goes when all are reached', () => {
    expect(chipModel(status({}, [step({ have: 0 })])).count).toBe(null);
    expect(chipModel(status()).part).toBeCloseTo(0.7);
    expect(chipModel(status({ next: null }))).toBe(null);
  });
});
