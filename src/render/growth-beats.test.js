import { describe, it, expect } from 'vitest';
import { LEGEND, PUSH, SMALL, pathBeats, pathFrames, pathScene, widerFrames } from './growth-beats.js';
import { FULL_GAP_S } from './training-beats.js';

describe('the close-up of a career path', () => {
  const at = (across, more = {}) => ({ across, toward: 0, turn: 0, aspect: 16 / 9, high: Math.tan((19 * Math.PI) / 180), side: 0.56, near: 2.45, ...more });
  // How far out the plate's far end is, 1 being the picture's edge.
  const reach = (o) => {
    const { side, near } = pathFrames(o).at(-1), half = o.high * o.aspect;
    return Math.max(...[-0.27, 0.27].map((s) => Math.abs(o.across + s * Math.cos(o.turn) - side) / ((near - PUSH - o.toward + s * Math.sin(o.turn)) * half)));
  };
  it('is the usual one with the plate on their screen close by', () => {
    expect(pathFrames(at(-0.2))).toEqual([{ side: 0.56, near: 2.45, cut: 0 }]);
  });
  it('has a frame with all of a plate further to the left, however it is turned', () => {
    for (const across of [-0.6, -0.8, -0.95]) for (const turn of [-1, -0.4, 0, 0.4, 1]) expect(reach(at(across, { turn }))).toBeLessThan(1);
    expect(pathFrames(at(-0.8))[0]).toMatchObject({ side: 0.56, near: 2.45 });
    expect(pathFrames(at(-0.8))[0].cut).toBeGreaterThan(0);
  });
  it('says how much of it a frame cuts off, and does not back away for it on an upright phone', () => {
    expect(pathFrames(at(-3)).every((f) => f.cut > 0)).toBe(true);
    expect(pathFrames(at(-0.8, { aspect: 0.46, side: 0 }))).toMatchObject([{ side: 0, near: 2.45 }]);
  });
  it('has wider ones for when those fail, with all of a person still in the picture', () => {
    const { high, aspect, side, near } = at(0), wide = widerFrames({ upright: false, near });
    for (const f of wide) {
      expect(f.side).toBeGreaterThan(side);
      expect(f.near).toBeGreaterThan(near);
      expect((f.side + 0.35) / ((f.near - PUSH) * high * aspect)).toBeLessThan(0.95);
    }
    const phone = widerFrames({ upright: true, near });
    expect(phone[0].side).toBe(0);
    for (const f of phone) expect(phone.some((g) => g.near === f.near && g.side + f.side === 0)).toBe(true);
  });
});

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
  it('has one number, and ends sooner, when their pay is not known', () => {
    for (const long of [true, false]) {
      const b = pathBeats({ long, pay: false });
      expect(b.stats).toHaveLength(1);
      expect(b.down).toBeLessThan(b.stats[0]);
      expect(b.end).toBeLessThan(pathBeats({ long }).end - 0.5);
    }
  });
  it('shows a legend no card before the halo, after a held breath of more than a second', () => {
    expect(LEGEND.halo - LEGEND.hush).toBeGreaterThan(1);
    expect(LEGEND.card).toBeGreaterThan(LEGEND.halo);
    expect(LEGEND.end).toBeLessThan(8.7);
    expect(SMALL.close).toBe(3);
  });
});
