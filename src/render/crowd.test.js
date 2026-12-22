import { describe, expect, it } from 'vitest';
import { createCrowd } from './crowd.js';

const DT = 1 / 30, TOUCH = 0.44;

// Plays people in straight lines for `secs`. Each is { x, z, vx, vz, give, from }; vx, vz are their
// walk, which starts `from` seconds in.
function play(people, secs, { isBlocked } = {}) {
  const crowd = createCrowd({ isBlocked }), bodies = people.map((p, i) => ({ id: i, give: 1, ...p, ahead: Infinity }));
  let nearest = Infinity, side = 0, slowest = 1, prev = null;
  for (let t = 0; t < secs; t += DT) {
    for (const b of bodies) if (t >= (b.from ?? 0)) { b.x += (b.vx ?? 0) * (b.slow ?? 1) * DT; b.z += (b.vz ?? 0) * (b.slow ?? 1) * DT; }
    crowd.step(bodies, DT);
    const at = bodies.map((b) => ({ x: b.x + b.ox, z: b.z + b.oz, ox: b.ox, oz: b.oz }));
    for (let i = 0; i < at.length; i++) {
      if (prev) side = Math.max(side, Math.hypot(at[i].ox - prev[i].ox, at[i].oz - prev[i].oz) / DT);
      slowest = Math.min(slowest, bodies[i].slow);
      for (let j = i + 1; j < at.length; j++) nearest = Math.min(nearest, Math.hypot(at[i].x - at[j].x, at[i].z - at[j].z));
    }
    prev = at;
  }
  return { nearest, side, slowest, bodies };
}

describe('crowd', () => {
  it('passes two people walking straight at each other, each on their own right', () => {
    const { nearest, side, bodies } = play([{ x: -3, z: 0, vx: 1.25 }, { x: 3, z: 0, vx: -1.25 }], 2.4);
    expect(nearest).toBeGreaterThan(TOUCH);
    expect(side).toBeLessThan(1.3);
    expect(bodies[0].oz).toBeGreaterThan(0.1);
    expect(bodies[1].oz).toBeLessThan(-0.1);
  });

  it('brings both back to their own line afterwards', () => {
    const { bodies } = play([{ x: -3, z: 0, vx: 1.25 }, { x: 3, z: 0, vx: -1.25 }], 7);
    for (const b of bodies) expect(Math.hypot(b.ox, b.oz)).toBeLessThan(0.02);
  });

  // Someone waiting sets off across another's way: which side they will pass on changes as they do.
  it('hardly ever lets crossing walkers through each other, whenever one of them sets off', () => {
    const near = [];
    for (const v of [1.25, 2, 2.8]) for (let i = 0; i < 10; i++) for (let j = 0; j < 12; j++) for (const turn of [0, 0.7, -0.7]) {
      const c = Math.cos(turn), s = Math.sin(turn);
      near.push(play([{ x: 0, z: 0, vz: v, from: i / 10 }, { x: 1.4 * c, z: -0.6 + j * 0.15 + 1.4 * s, vx: -v * c, vz: -v * s }], 2).nearest);
    }
    expect(near.filter((d) => d < 0.2).length / near.length).toBeLessThan(0.007);
    expect(near.filter((d) => d < TOUCH).length / near.length).toBeLessThan(0.08);
  });

  it('walks round someone who stays put, without moving them', () => {
    const { nearest, bodies } = play([{ x: -3, z: 0.05, vx: 1.25 }, { x: 0, z: 0, give: 0 }], 5);
    expect(nearest).toBeGreaterThan(TOUCH);
    expect(Math.hypot(bodies[1].ox, bodies[1].oz)).toBe(0);
  });

  it('leaves two who both stay put where they are', () => {
    const { bodies } = play([{ x: 0, z: 0, give: 0 }, { x: 0.3, z: 0, give: 0 }], 1);
    for (const b of bodies) expect(Math.hypot(b.ox, b.oz)).toBe(0);
  });

  it('never moves anyone into furniture', () => {
    const isBlocked = (x, z) => z > 0.1;
    const { bodies } = play([{ x: -3, z: 0, vx: 1.25 }, { x: 3, z: 0, vx: -1.25 }], 2.4, { isBlocked });
    for (const b of bodies) expect(b.z + b.oz).toBeLessThanOrEqual(0.1);
  });

  it('eases back, without popping, when a walk brings an offset up against furniture', () => {
    const isBlocked = (x, z) => x > 0.2 && Math.abs(z) > 0.1;
    const { side } = play([{ x: -3, z: 0, vx: 1.25 }, { x: 3, z: 0, vx: -1.25, give: 0 }], 4, { isBlocked });
    expect(side).toBeLessThan(2.5);
  });

  it('holds its offsets still while time is stopped', () => {
    const crowd = createCrowd(), a = { id: 1, x: 0, z: 0, give: 1, ahead: Infinity }, b = { id: 2, x: 0.2, z: 0, give: 1, ahead: Infinity };
    for (let i = 0; i < 30; i++) crowd.step([a, b], DT);
    const held = [a.ox, b.ox];
    crowd.step([a, b], 0);
    expect([a.ox, b.ox]).toEqual(held);
    expect(b.x + b.ox - a.x - a.ox).toBeGreaterThan(TOUCH);
  });
});
