import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createLighting } from './lighting.js';
import { bakedMaterial, withoutLeastLight } from './bake.js';

const NOON = 0.5, MIDNIGHT = 0.95;
const sum = (c) => c.r + c.g + c.b;

// The light people are seen by, as a character's own shader is given it.
function leastLight() {
  const sh = { uniforms: {}, vertexShader: '', fragmentShader: '' };
  bakedMaterial().onBeforeCompile(sh);
  return sh.uniforms.uLeast;
}

describe('light after dark', () => {
  it('lifts people at night, the same from every side, and leaves the day alone', () => {
    const l = createLighting(new THREE.Scene()), least = leastLight();
    l.setTimeOfDay(NOON);
    expect(sum(least.value)).toBe(0);
    l.setTimeOfDay(MIDNIGHT);
    const front = sum(least.value);
    expect(front).toBeGreaterThan(1);
    for (let turn = 1; turn < 4; turn++) {
      l.setViewYaw(Math.PI / 4 + turn * Math.PI / 2);
      expect(sum(least.value)).toBeCloseTo(front);
    }
  });

  it('stays out of scenes that bring their own lights', () => {
    const l = createLighting(new THREE.Scene()), least = leastLight();
    l.setTimeOfDay(MIDNIGHT);
    const was = sum(least.value);
    withoutLeastLight(() => expect(sum(least.value)).toBe(0));
    expect(sum(least.value)).toBe(was);
  });

  it('bounces lamplight off the office floor only, as brightly on every quality', () => {
    const l = createLighting(new THREE.Scene());
    const bounced = (q) => { l.setQuality(q); return (sum(l.hemi.groundColor) - sum(l.outside.hemi.groundColor)) * l.hemi.intensity; };
    l.setTimeOfDay(NOON);
    expect(bounced('high')).toBeCloseTo(0);
    l.setTimeOfDay(MIDNIGHT);
    expect(bounced('high')).toBeGreaterThan(0.1);
    expect(bounced('low')).toBeCloseTo(bounced('high'));
  });

  it('goes down with the rest when a scene dims the room, whatever changes meanwhile', () => {
    const l = createLighting(new THREE.Scene());
    l.setInteriorLights(Array.from({ length: 6 }, (_, i) => ({ x: i * 3, y: 2.4, z: 0 })));
    const lamps = () => l.interior.reduce((a, p) => a + (p.visible ? p.intensity : 0), 0);
    for (const count of [6, 2]) {
      l.setInteriorBudget(count);
      l.setTimeOfDay(MIDNIGHT);
      const full = lamps();
      expect(full).toBeGreaterThan(0);
      l.setSkeleton(1.9);
      const down = lamps();
      expect(down).toBeLessThan(0.2 * full);
      l.setTimeOfDay(NOON); l.setTimeOfDay(MIDNIGHT);
      expect(lamps()).toBeCloseTo(down);
      l.setSkeleton(0);
      expect(lamps()).toBeCloseTo(full);
    }
  });
});
