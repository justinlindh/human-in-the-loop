import { describe, it, expect } from 'vitest';
import { partySpot } from './incentives.js';

// Where the winner stands, from the answer: beside the cart, a little further from the camera.
const winner = (s, yaw) => ({ x: s.x + Math.cos(yaw) * 0.9 * s.side - Math.sin(yaw) * 0.1, z: s.z - Math.sin(yaw) * 0.9 * s.side - Math.cos(yaw) * 0.1 });
const L = { W: 8, D: 6 };
// A room with square things standing in it: { x, z, r } is a box of half-width r.
const room = (things = []) => (x, z, r) => Math.abs(x) + r > L.W / 2 || Math.abs(z) + r > L.D / 2
  || things.some((t) => Math.abs(x - t.x) < t.r + r && Math.abs(z - t.z) < t.r + r);

describe('a Waffle Party with no meeting table', () => {
  it('stands in the open, the winner on the right, when nothing is in the way', () => {
    const s = partySpot({ L, yaw: 0, blocked: room() });
    expect(s.side).toBe(1);
    expect(Math.hypot(s.x, s.z)).toBeLessThan(1);
  });

  it.each([0, Math.PI / 4, Math.PI / 2, Math.PI, 5])('has the winner on free floor with nothing just before them, seen from %s', (yaw) => {
    const things = [{ x: 0.9, z: 0.4, r: 0.35 }, { x: -1.6, z: -1, r: 0.5 }, { x: 1.6, z: -1.4, r: 0.4 }], blocked = room(things);
    const s = partySpot({ L, yaw, blocked }), q = winner(s, yaw);
    expect(blocked(q.x, q.z, 0.25)).toBe(false);
    expect(blocked(s.x, s.z, 0.3)).toBe(false);
    for (const d of [0.4, 0.7, 1, 1.3]) expect(blocked(q.x + Math.sin(yaw) * d, q.z + Math.cos(yaw) * d, 0.15)).toBe(false);
  });

  it('puts the winner on the other side of the cart where only that side is free', () => {
    // Nobody is seen right of x = -0.4, and the floor ends at x = -1.1: too little for the cart left of them.
    const blocked = (x, z, r) => x - r < -1.1 || room()(x, z, r);
    const s = partySpot({ L, yaw: 0, blocked, sees: ([x]) => x < -0.4 });
    expect(s.side).toBe(-1);
    expect(blocked(winner(s, 0).x, winner(s, 0).z, 0.25)).toBe(false);
  });

  it('keeps the winner out from behind what the camera cannot see past, and from under a column', () => {
    // A tall wall from x = 0.5 on: nobody right of it is seen.
    const seen = partySpot({ L, yaw: 0, blocked: room(), sees: ([x]) => x < 0.5 });
    expect(winner(seen, 0).x).toBeLessThan(0.36);
    const columns = [{ x: 0.8, z: 2, h: 3 }], s = partySpot({ L, yaw: 0, blocked: room(), columns });
    expect(Math.abs(winner(s, 0).x - 0.8)).toBeGreaterThanOrEqual(0.6);
  });

  it('asks what the camera sees only at places better than the best so far', () => {
    const things = [{ x: -4, z: 2, r: 1.2 }, { x: 5, z: -3, r: 1.5 }, { x: 1, z: 0.5, r: 0.6 }], big = { W: 20, D: 16 };
    const blocked = (x, z, r) => Math.abs(x) + r > big.W / 2 || Math.abs(z) + r > big.D / 2 || things.some((t) => Math.abs(x - t.x) < t.r + r && Math.abs(z - t.z) < t.r + r);
    let asked = 0;
    const s = partySpot({ L: big, yaw: 0.7, blocked, sees: () => { asked++; return true; } });
    expect(s).toMatchObject(partySpot({ L: big, yaw: 0.7, blocked }));
    // Thousands of places have the floor for it, and each asks six times.
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThan(200);
  });

  it('has no place in a room without the floor for it', () => {
    expect(partySpot({ L, yaw: 0, blocked: () => true })).toBe(null);
  });
});
