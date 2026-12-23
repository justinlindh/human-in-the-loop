import { describe, it, expect } from 'vitest';
import { LEGEND, SMALL, pathBeats, pathScene } from './growth-beats.js';
import { FULL_GAP_S } from './training-beats.js';

describe('what a career path gets when it is picked', () => {
  const recent = { sinceStaged: FULL_GAP_S - 1 };
  it('plays in full for something new, or five minutes after the last staged scene', () => {
    expect(pathScene({ first: true, ...recent })).toBe('full');
    expect(pathScene({ sinceStaged: FULL_GAP_S })).toBe('full');
    expect(pathScene(recent)).toBe('cheer');
  });
  it('is the usual cheer once training told the promotion, at top speed, or while the camera is taken', () => {
    for (const no of [{ told: true }, { speed: 4 }, { camera: false }]) expect(pathScene({ first: true, ...no })).toBe('cheer');
  });
  it('is the small card for a player who turned camera scenes off, and only when it would have played', () => {
    expect(pathScene({ first: true, camera: false, films: false })).toBe('small');
    expect(pathScene({ ...recent, camera: false, films: false })).toBe('cheer');
  });
});

describe('when everything in a scene falls', () => {
  it('has the plate on the desk before the first number, and the two numbers apart', () => {
    for (const long of [true, false]) {
      const b = pathBeats({ long });
      expect(b.up).toBeLessThan(b.put);
      expect(b.put).toBeLessThan(b.down);
      expect(b.down).toBeLessThan(b.stats[0]);
      expect(b.stats[1] - b.stats[0]).toBeGreaterThan(0.5);
      expect(b.means).toBeGreaterThan(b.stats[1]);
      expect(b.end).toBeGreaterThan(b.close);
    }
    expect(pathBeats({ long: true }).end).toBeLessThan(8.7);
    expect(pathBeats({ long: false }).end).toBeLessThan(5.6);
  });
  it('shows a legend no card before the halo, after a held breath of more than a second', () => {
    expect(LEGEND.halo - LEGEND.hush).toBeGreaterThan(1);
    expect(LEGEND.card).toBeGreaterThan(LEGEND.halo);
    expect(LEGEND.end).toBeLessThan(8.7);
    expect(SMALL.close).toBe(3);
  });
});
