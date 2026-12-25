import { describe, expect, it } from 'vitest';
import { stepProgress, chipModel } from './model.js';

const step = (over) => ({ key: 'people.1', name: 'seniors', have: 7, target: 10, unit: 'count', week: null, paid: 0, waits: null, pays: true, ...over });
const status = (over, steps) => ({ id: 'people', waits: null, stage: 0, next: 0, steps: steps ?? [step()], ...over });

describe('a step in words', () => {
  it('counts in the step\'s own unit', () => {
    expect(stepProgress(status(), step())).toBe('7 of 10');
    expect(stepProgress(status(), step({ unit: 'weeks', have: 3, target: 52 }))).toBe('3 of 52 weeks');
    expect(stepProgress(status(), step({ unit: 'score', have: 8.6, target: 9 }))).toBe('8.6 of 9.0');
    expect(stepProgress(status(), step({ unit: 'customers', have: 12000, target: 51200 }))).toBe('12,000 of 51,200');
  });

  it('says why it cannot move, and what it paid once reached', () => {
    expect(stepProgress(status(), step({ waits: 'Opens after step 1' }))).toBe('Opens after step 1');
    expect(stepProgress(status({ waits: 'Starts with your first $1M month' }), step())).toBe('Starts with your first $1M month');
    expect(stepProgress(status(), step({ week: 90, paid: 0 }))).toBe('Done');
    expect(stepProgress(status(), step({ week: 90, paid: 2600000 }))).toMatch(/^Done\. Paid \$2\.6M/);
  });
});

describe('the next step on the main screen', () => {
  it('counts only once something does, and goes when all are reached', () => {
    expect(chipModel(status({}, [step({ have: 0 })])).count).toBe(null);
    expect(chipModel(status()).part).toBeCloseTo(0.7);
    expect(chipModel(status({ next: null }))).toBe(null);
  });
});
