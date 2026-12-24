import { describe, it, expect } from 'vitest';
import { danceAt, guestSpot, BEAT, CAST } from './mascots.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const VIEWS = [0, 1, 2, 3].map((k) => k * Math.PI / 2);

// An empty floor: nothing blocked, and every way a straight line.
const nav = { isBlocked: () => false, path: (a, b) => [a, b] };
const party = { center: { x: 0, z: 0 }, seat: { x: 0, z: -0.9 }, plate: { x: 0, z: -0.4 }, yaw: Math.PI / 4, door: { x: 6, z: 0 }, nav, people: [{ x: 1.2, z: 1.2 }, { x: 0.2, z: 1.9 }, { x: 1.9, z: 0.2 }] };
const places = (over = {}) => {
  const o = { ...party, ...over }, spots = [];
  for (const who of CAST) { const s = guestSpot(who, { ...o, people: [...o.people, ...spots] }); if (s) spots.push(s); }
  return spots;
};

describe('the Waffle Party guests', () => {
  it.each(CAST)('%s dances without a jump from one frame to the next', (who) => {
    const dt = 1 / 120;
    let was = danceAt(who, 0);
    for (let t = dt; t < 32 * BEAT; t += dt) {
      const p = danceAt(who, t), at = `${who} at ${t.toFixed(2)} s`;
      for (const n of ['x', 'y']) expect(Math.abs(p[n] - was[n]), `${n}, ${at}`).toBeLessThan(0.02);
      expect(Math.abs(wrap(p.turn - was.turn)), `turn, ${at}`).toBeLessThan(0.1);
      for (const n of ['lean', 'tip', 'squash', 'kickL', 'kickR']) expect(Math.abs(p[n] - was[n]), `${n}, ${at}`).toBeLessThan(0.06);
      for (const n of ['armL', 'armR']) p[n].forEach((v, k) => expect(Math.abs(v - was[n][k]), `${n}, ${at}`).toBeLessThan(0.15));
      was = p;
    }
  });

  it('all find a place, apart from everyone and from each other', () => {
    const spots = places();
    expect(spots.map((s) => s.who)).toEqual(CAST);
    spots.forEach((s, i) => {
      for (const p of [...party.people, ...spots.filter((_, k) => k !== i)]) expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThanOrEqual(0.85);
    });
  });

  // Straight between the winner or the plate and the camera, within a body's width of the line.
  it('stand before neither the winner nor the waffles from any view', () => {
    for (const yaw of VIEWS.map((v) => v + Math.PI / 4)) for (const s of places({ yaw })) for (const v of VIEWS) for (const [q, wide] of [[party.seat, 0.65], [party.plate, 0.75]]) {
      const x = s.x - q.x, z = s.z - q.z, a = yaw + v, nearer = x * Math.sin(a) + z * Math.cos(a);
      if (nearer > 0 && nearer < 1.7) expect(Math.abs(x * Math.cos(a) - z * Math.sin(a))).toBeGreaterThanOrEqual(wide);
    }
  });

  it('stay away where there is no floor or no way in', () => {
    expect(places({ nav: { ...nav, isBlocked: () => true } })).toEqual([]);
    expect(places({ nav: { ...nav, path: () => null } })).toEqual([]);
  });
});
