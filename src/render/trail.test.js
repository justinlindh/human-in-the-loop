import { describe, it, expect, afterEach } from 'vitest';
import * as THREE from 'three';
import { bakedMaterial } from './bake.js';
import { createTrail, hairTrail, SCARF_TRAIL, setTrailing, trailed, TRAIL_GLSL } from './trail.js';

const DT = 1 / 60;
function walker(kind = 'hair', at = [0, -0.05, -0.12], settled = true) {
  const pivot = new THREE.Object3D(), out = new THREE.Vector4(), trail = createTrail(pivot, at, kind, out);
  // Moves for `seconds` at vx, vz (metres a second) and vy, turning at `spin` (radians a second); returns every lag on the way.
  const go = (seconds, vx = 0, vz = 0, { spin = 0, vy = 0 } = {}) => {
    const all = [];
    for (let t = 0; t < seconds; t += DT) {
      pivot.position.x += vx * DT; pivot.position.z += vz * DT; pivot.position.y += vy * DT; pivot.rotation.y += spin * DT;
      pivot.updateMatrixWorld(true); trail.update(DT); all.push(out.clone());
    }
    return all;
  };
  if (settled) go(0.6);
  return { pivot, out, trail, go };
}
const reach = (o) => Math.hypot(o.x, o.z);

afterEach(() => setTrailing(() => true));

describe('trailing hair and scarves', () => {
  it('hangs well behind a walk, swings past when they stop, and settles', () => {
    const w = walker();
    const lag = w.go(1.5, 0, 1.4).at(-1);
    expect(lag.z).toBeLessThan(-0.08);
    const after = w.go(4);
    expect(Math.max(...after.map((o) => o.z))).toBeGreaterThan(0.06);            // past where it hangs
    expect(Math.max(...after.map(reach))).toBeLessThan(0.27);
    // A clear swing, then smaller ones.
    const peaks = after.map(reach).filter((r, i, a) => i && r > a[i - 1] && r >= (a[i + 1] ?? 0) && r > 0.01);
    expect(peaks.length).toBeGreaterThanOrEqual(2);
    expect(reach(after.at(-1))).toBeLessThan(0.005);
  });

  it('keeps the lag in the space of whoever wears it, whichever way they face', () => {
    const w = walker();
    w.pivot.rotation.y = Math.PI / 2;   // facing +x
    w.go(6);
    const lag = w.go(1, 1.4, 0).at(-1);
    expect(lag.z).toBeLessThan(-0.05);
    expect(Math.abs(lag.x)).toBeLessThan(0.001);
  });

  it('swirls round the neck in a sharp turn, whichever way round zero it goes', () => {
    for (const from of [0, 2.8]) {
      const w = walker();
      w.pivot.rotation.y = from;
      w.go(0.1);
      const furthest = Math.min(...w.go(0.35, 0, 0, { spin: 9 }).map((o) => o.w));
      expect(furthest).toBeLessThan(-0.4);                                       // left behind at first
      expect(furthest).toBeGreaterThan(-0.66);
      expect(Math.max(...w.go(3).map((o) => o.w))).toBeGreaterThan(0.2);         // and past
      expect(Math.abs(w.out.w)).toBeLessThan(0.02);
    }
  });

  it('lifts when they drop into a chair or land from a jump', () => {
    const w = walker();
    w.go(0.2);
    expect(Math.max(...w.go(0.3, 0, 0, { vy: -1 }).map((o) => o.y))).toBeGreaterThan(0.02);
  });

  it('never pushes a scarf into the chest', () => {
    const w = walker('scarf', [0.04, 0.16, 0.12]);
    for (const o of [...w.go(1, 0, 1.4), ...w.go(1), ...w.go(0.5, 1.4, 0), ...w.go(1)]) expect(o.z).toBeGreaterThanOrEqual(0);
  });

  it('stays put when someone is placed somewhere new, and holds while the game is paused', () => {
    const w = walker();
    w.go(0.2);
    w.pivot.position.x = 6; w.pivot.updateMatrixWorld(true); w.trail.update(DT);
    expect(w.out.length()).toBe(0);
    const moving = w.go(0.5, 0, 1.4).at(-1);
    w.trail.update(0);
    expect(w.out.equals(moving)).toBe(true);
  });

  it('holds still while someone just made eases into their pose', () => {
    const w = walker('hair', [0, -0.05, -0.12], false);
    for (const o of w.go(0.45, 0, 1.4, { spin: 5, vy: -1 })) expect(o.length()).toBe(0);
    expect(w.go(0.5, 0, 1.4).at(-1).length()).toBeGreaterThan(0.05);
  });

  it('starts at rest, and stays there when trailing was never wanted', () => {
    // A bare Vector4 has a w of 1, which here is a whole radian of twist.
    for (const { value } of bakedMaterial().userData.trail) expect(value.toArray()).toEqual([0, 0, 0, 0]);
    setTrailing(() => false);
    const w = walker('hair', undefined, false);
    expect(w.out.length()).toBe(0);
    expect(w.go(0.5, 0, 1.4).every((o) => o.length() === 0)).toBe(true);
  });

  it('is off, and at rest, when trailing is not wanted', () => {
    const w = walker();
    w.go(0.5, 0, 1.4);
    setTrailing(() => false);
    expect(w.go(0.1, 0, 1.4).at(-1).length()).toBe(0);
  });

  it('moves the ends and leaves the hair on the skull', () => {
    const long = hairTrail('hair_2').weight, tail = hairTrail('hair_3').weight;
    expect(long(0, 0.3, -0.22)).toBe(0);
    expect(long(0.1, 0.11, -0.2)).toBeLessThan(0.12);
    expect(long(0.1, -0.19, -0.2)).toBeGreaterThan(0.95);
    expect(tail(0, 0.36, -0.23)).toBe(0);
    expect(tail(0, 0.02, -0.34)).toBeGreaterThan(0.85);
    expect(hairTrail('hair_0')).toBe(null);
    expect(hairTrail(null)).toBe(null);
    expect(SCARF_TRAIL.weight(0.06, 0.29, 0.13)).toBe(0);
    expect(SCARF_TRAIL.weight(0.06, 0.04, 0.13)).toBeGreaterThan(0.85);
  });

  it('keeps the ends outside the head and the shoulders, and at about their own length', () => {
    const root = new THREE.Vector3(0.12, 0.16, -0.2), end = new THREE.Vector3(0.12, -0.2, -0.17), weight = hairTrail('hair_2').weight;
    const strand = Array.from({ length: 13 }, (_, i) => root.clone().lerp(end, i / 12));
    const length = (s) => s.reduce((n, p, i) => (i ? n + p.distanceTo(s[i - 1]) : 0), 0);
    for (const kind of ['walk', 'turn']) {
      const w = walker();
      const lags = kind === 'walk' ? [...w.go(1, 1, 1), ...w.go(1)] : [...w.go(0.1), ...w.go(0.35, 0, 0, { spin: 9 }), ...w.go(1)];
      for (const t of lags) {
        const moved = strand.map((p) => trailed(p.clone(), t, weight(p.x, p.y, p.z)));
        expect(length(moved) / length(strand)).toBeLessThan(1.2);
        for (const p of moved) if (p.y < -0.06) expect(Math.hypot(p.x / 0.25, p.z / 0.15)).toBeGreaterThan(0.99);
      }
    }
  });

  it('writes the same outlines into the shader', () => {
    for (const s of ['vec2(0.2500, 0.1500)', 'vec2(0.2550, 0.2550)', 'vec2(0.2000, 0.1300)']) expect(TRAIL_GLSL).toContain(s);
  });
});
