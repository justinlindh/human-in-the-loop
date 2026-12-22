import { describe, expect, it } from 'vitest';
import { createCrowd } from './crowd.js';

const DT = 1 / 30, TOUCH = 0.44;

// Plays people in straight lines for `secs`. Each is { x, z, vx, vz, give, from }; vx, vz are their
// walk, which starts `from` seconds in. With `routes` the pass is told where each is going, as the
// office tells it; without, it has only their movement to go by.
function play(people, secs, { isBlocked, routes = false } = {}) {
  const crowd = createCrowd({ isBlocked }), bodies = people.map((p, i) => ({ id: i, give: 1, ...p }));
  let nearest = Infinity, side = 0, slowest = 1, prev = null;
  for (let t = 0; t < secs; t += DT) {
    for (const b of bodies) if (t >= (b.from ?? 0)) { b.x += (b.vx ?? 0) * (b.slow ?? 1) * DT; b.z += (b.vz ?? 0) * (b.slow ?? 1) * DT; }
    if (routes) for (const b of bodies) {
      b.pace = Math.hypot(b.vx ?? 0, b.vz ?? 0);
      b.path = b.pace && t >= (b.from ?? 0) ? [{ x: b.x + (b.vx ?? 0) * 9, z: b.z + (b.vz ?? 0) * 9 }] : [];
    }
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
      near.push(play([{ x: 0, z: 0, vz: v, from: i / 10 }, { x: 1.4 * c, z: -0.6 + j * 0.15 + 1.4 * s, vx: -v * c, vz: -v * s }], 2, { routes: true }).nearest);
    }
    expect(near.filter((d) => d < 0.2).length / near.length).toBeLessThan(0.007);
    expect(near.filter((d) => d < TOUCH).length / near.length).toBeLessThan(0.08);
  });

  it('walks round someone who stays put, without moving them', () => {
    const { nearest, bodies } = play([{ x: -3, z: 0.05, vx: 1.25 }, { x: 0, z: 0, give: 0 }], 5);
    expect(nearest).toBeGreaterThan(TOUCH);
    expect(Math.hypot(bodies[1].ox, bodies[1].oz)).toBe(0);
  });

  it('sees someone coming who turns off just where they would meet', () => {
    const crowd = createCrowd(), a = { id: 'a', x: -2, z: 0, give: 1 }, b = { id: 'b', x: 2, z: 0, give: 1, pace: 1.25 };
    const turn = { x: 0, z: 0 }, end = { x: 0, z: -4 };
    let nearest = Infinity;
    for (let t = 0; t < 2.6; t += DT) {
      a.x += 1.25 * (a.slow ?? 1) * DT;
      if (b.x > 0) { b.x -= 1.25 * (b.slow ?? 1) * DT; b.path = [turn, end]; } else { b.z -= 1.25 * DT; b.path = [end]; }
      crowd.step([a, b], DT);
      nearest = Math.min(nearest, Math.hypot(a.x + a.ox - b.x - b.ox, a.z + a.oz - b.z - b.oz));
    }
    expect(nearest).toBeGreaterThan(0.35);
  });

  it('has the walker go round someone standing, who stays where they are', () => {
    const { nearest, bodies } = play([{ x: -3, z: 0.05, vx: 1.25 }, { x: 0, z: 0, give: 0.5 }], 2.4);
    expect(nearest).toBeGreaterThan(TOUCH);
    expect(Math.hypot(bodies[1].ox, bodies[1].oz)).toBeLessThan(0.03);
  });

  it('says which side someone squeezes past on and where they come from, only while they pass', () => {
    const crowd = createCrowd(), a = { id: 'a', x: -4, z: 0.05, give: 1, pace: 1.25 }, b = { id: 'b', x: 0, z: 0, give: 0.5, path: [] };
    let most = 0;
    for (let t = 0; t < 6; t += DT) {
      a.x += 1.25 * (a.slow ?? 1) * DT; a.path = [{ x: 9, z: 0.05 }];
      crowd.step([a, b], DT);
      const turn = Math.hypot(b.tx, b.tz);
      expect(a.tx + b.tx).toBeCloseTo(0);
      expect(a.tz + b.tz).toBeCloseTo(0);
      expect(Math.hypot(b.fx, b.fz)).toBeCloseTo(turn);
      if (Math.abs(a.x) > 2) expect(turn).toBe(0);
      if (turn < most) continue;
      most = turn;
      expect(b.fx).toBeLessThanOrEqual(0);                                       // it comes from the -x side
      expect(Math.sign(b.tz)).toBe(Math.sign(turn && a.z + a.oz - b.z - b.oz));  // and goes by on this side
    }
    expect(most).toBeGreaterThan(0.8);
  });

  it('leaves alone two whose routes turn away from each other first', () => {
    const crowd = createCrowd();
    const a = { id: 'a', x: -1, z: 0, give: 1, pace: 1.25, path: [{ x: -0.6, z: 0 }, { x: -0.6, z: 4 }] };
    const b = { id: 'b', x: 1, z: 0, give: 1, pace: 1.25, path: [{ x: 0.6, z: 0 }, { x: 0.6, z: -4 }] };
    for (let t = 0; t < 0.3; t += DT) { a.x += 1.25 * DT; b.x -= 1.25 * DT; crowd.step([a, b], DT); }
    expect(Math.hypot(a.ox, a.oz) + Math.hypot(b.ox, b.oz)).toBe(0);
  });

  it('has a pet make all the room for a person, unless it is resting', () => {
    const pet = { r: 0.12, light: true };
    const passing = play([{ x: -3, z: 0, vx: 1.25 }, { ...pet, x: 3, z: 0, vx: -1.25 }], 4);
    expect(passing.nearest).toBeGreaterThan(0.35);
    expect(Math.hypot(passing.bodies[0].ox, passing.bodies[0].oz)).toBe(0);
    const resting = play([{ x: -3, z: 0, vx: 1.25 }, { ...pet, x: 0, z: 0, give: 0 }], 2.4);
    expect(resting.nearest).toBeGreaterThan(0.35);
    expect(resting.bodies[1].ox).toBe(0);
  });

  it('keeps pets off the robot, and leaves people to their own rules for it', () => {
    const robot = { x: 0, z: 0, give: 0, r: 0.28, petsOnly: true };
    expect(play([{ x: -3, z: 0, vx: 1.25, r: 0.12, light: true }, robot], 4).nearest).toBeGreaterThan(0.38);
    expect(play([{ x: -3, z: 0, vx: 1.25 }, robot], 4).nearest).toBeLessThan(0.05);
  });

  it('ignores a pet that is up on something', () => {
    expect(play([{ x: -3, z: 0, vx: 1.25 }, { x: 0, z: 0, give: 0, r: 0.12, light: true, up: true }], 4).nearest).toBeLessThan(0.05);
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
