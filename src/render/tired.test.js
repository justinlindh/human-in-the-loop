import { describe, it, expect } from 'vitest';
import { tiredTurn, tiredPose, cupsFor, ROUND_S } from './tired.js';

const poseAt = (t) => tiredPose({ bodyY: 0, headY: 0 }, t, 0, -1.32);

describe('somebody low on Energy at their desk', () => {
  it('goes through every turn in a round, and starts somewhere else for each person', () => {
    const seen = new Set();
    for (let t = 0; t < ROUND_S; t += 0.1) seen.add(tiredTurn(t).turn);
    expect([...seen]).toEqual(['prop', 'nod', 'start', 'stretch']);
    expect(tiredTurn(ROUND_S + 0.5).turn).toBe('prop');
    expect(tiredTurn(0, Math.PI).turn).not.toBe('prop');
  });

  it('sinks in the nod, sits up with a jolt and yawns with both arms up', () => {
    const lowest = (turn, key) => {
      let v = -Infinity;
      for (let t = 0; t < ROUND_S; t += 0.05) if (tiredTurn(t).turn === turn) v = Math.max(v, poseAt(t)[key]);
      return v;
    };
    expect(lowest('nod', 'lean')).toBeGreaterThan(lowest('start', 'lean') + 0.1);
    expect(lowest('start', 'bodyY')).toBeGreaterThan(0.03);
    expect(lowest('stretch', 'armRZ')).toBeGreaterThan(1.8);
  });

  it('piles up more cups the less Energy is left', () => {
    const cups = [40, 30, 20, 10, 0].map((energy) => cupsFor(energy, 40));
    expect(cups).toEqual([...cups].sort((a, b) => a - b));
    expect(cups[0]).toBeGreaterThanOrEqual(3);
    expect(cups.at(-1)).toBeGreaterThan(cups[0]);
  });
});
