import { describe, it, expect } from 'vitest';
import { createGame } from '../sim/index.js';
import { weeklyCosts } from '../sim/economy.js';
import { leftAfter } from './officeLeft.js';

const base = createGame({ seed: 1 });
const after = { ...base, officeStage: 1 };
const week = Object.values(weeklyCosts(after)).reduce((a, v) => a + v, 0);
const price = 100000;
const at = (weeks) => leftAfter({ ...base, cash: price + weeks * week }, after, price);

describe('what a move leaves in the bank', () => {
  it('says nothing when twelve weeks of costs or more are left', () => {
    expect(at(12)).toBeNull();
    expect(at(40)).toBeNull();
  });

  it('rounds the weeks down', () => {
    expect(at(11.9).weeks).toBe('about 11 weeks of costs');
    expect(at(5.5).weeks).toBe('about 5 weeks of costs');
    expect(at(1.5).weeks).toBe('about 1 week of costs');
    expect(at(0.5).weeks).toBe('less than a week of costs');
    expect(at(5.5).left).toBe(5.5 * week);
  });

  it('says nothing when the price is out of reach', () => {
    expect(at(-1)).toBeNull();
  });
});
