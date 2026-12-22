import { describe, it, expect, afterEach } from 'vitest';
import * as THREE from 'three';
import { createTrail, hairTrail, SCARF_TRAIL, setTrailing } from './trail.js';

const DT = 1 / 60;
function walker(kind = 'hair', at = [0, 0.1, -0.2]) {
  const pivot = new THREE.Object3D(), out = new THREE.Vector3(), trail = createTrail(pivot, at, kind, out);
  // vx, vz in metres a second; returns the lag after `seconds` of it.
  const go = (seconds, vx, vz) => {
    for (let t = 0; t < seconds; t += DT) { pivot.position.x += vx * DT; pivot.position.z += vz * DT; pivot.updateMatrixWorld(true); trail.update(DT); }
    return out.clone();
  };
  return { pivot, out, trail, go };
}

afterEach(() => setTrailing(() => true));

describe('trailing hair and scarves', () => {
  it('lags behind a walk and settles where it started once they stop', () => {
    const w = walker();
    const lag = w.go(1, 0, 1.4);
    expect(lag.z).toBeLessThan(-0.02);
    expect(lag.length()).toBeLessThan(0.1);
    expect(w.go(2.5, 0, 0).length()).toBeLessThan(0.002);
  });

  it('keeps the lag in the space of whoever wears it, whichever way they face', () => {
    const w = walker();
    w.pivot.rotation.y = Math.PI / 2;   // facing +x
    const lag = w.go(1, 1.4, 0);
    expect(lag.z).toBeLessThan(-0.02);
    expect(Math.abs(lag.x)).toBeLessThan(0.001);
  });

  it('never pushes a scarf into the chest', () => {
    const w = walker('scarf', [0, 0.12, 0.14]);
    expect(w.go(1, 0, 1.4).z).toBeCloseTo(0, 5);
    expect(w.go(0.1, 0, 0).z).toBeGreaterThan(0);
  });

  it('stays put when someone is placed somewhere new, and holds while the game is paused', () => {
    const w = walker();
    w.go(0.2, 0, 0);
    w.pivot.position.x = 6; w.pivot.updateMatrixWorld(true); w.trail.update(DT);
    expect(w.out.length()).toBe(0);
    const moving = w.go(0.5, 0, 1.4);
    w.trail.update(0);
    expect(w.out.distanceTo(moving)).toBe(0);
  });

  it('is off, and at rest, when trailing is not wanted', () => {
    const w = walker();
    w.go(0.5, 0, 1.4);
    setTrailing(() => false);
    expect(w.go(0.1, 0, 1.4).length()).toBe(0);
  });

  it('moves the ends and leaves the hair on the skull', () => {
    const long = hairTrail('hair_2').weight;
    expect(long(0, 0.3, -0.22)).toBe(0);
    expect(long(0.1, 0.11, -0.2)).toBeLessThan(0.06);
    expect(long(0.1, -0.16, -0.2)).toBeGreaterThan(0.95);
    expect(hairTrail('hair_0')).toBe(null);
    expect(hairTrail(null)).toBe(null);
    expect(SCARF_TRAIL.weight(0.06, 0.29, 0.13)).toBe(0);
    expect(SCARF_TRAIL.weight(0.06, 0.08, 0.13)).toBeGreaterThan(0.9);
  });
});
