import { afterEach, expect, it } from 'vitest';
import { pacingOn } from './pacing.js';
import { B } from '../sim/balance.js';

const real = B.pacing;
afterEach(() => { B.pacing = real; });

it('a switch is on only when its key is exactly true', () => {
  B.pacing = { shownExpiry: true, askQueue: 1, other: false };
  expect(pacingOn('shownExpiry')).toBe(true);
  expect(pacingOn('askQueue')).toBe(false);
  expect(pacingOn('other')).toBe(false);
  expect(pacingOn('missing')).toBe(false);
  delete B.pacing;
  expect(pacingOn('shownExpiry')).toBe(false);
});
