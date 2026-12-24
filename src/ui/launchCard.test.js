import { describe, it, expect } from 'vitest';
import { launchHasNoCard, quietNewLaunch } from './launchCard.js';

const s = { products: [{ id: 'a', version: 1 }, { id: 'b', version: 2 }] };
const launch = (productId, card) => ({ type: 'launch', productId, card });

describe('launch without a card', () => {
  it('is only the launch the sim marks', () => {
    expect(launchHasNoCard(launch('a', false))).toBe(true);
    expect(launchHasNoCard(launch('a', true))).toBe(false);
    expect(launchHasNoCard({ type: 'launch', productId: 'a' })).toBe(false);
  });

  it('counts for the quiet only when the product is new', () => {
    expect(quietNewLaunch(launch('a', false), s)).toBe(true);
    expect(quietNewLaunch(launch('b', false), s)).toBe(false);
    expect(quietNewLaunch(launch('a', true), s)).toBe(false);
  });
});
