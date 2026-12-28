import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { platePlace } from './nameplates.js';
import { cupSpot } from './tired.js';

const box = (w, h, d, x, y, z) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
  m.position.set(x, y + h / 2, z);
  return m;
};
const TOP = 0.57;
function desk(...things) {
  const screen = box(0.48, 0.4, 0.001, 0, 0.66, -0.48), obj = new THREE.Group().add(box(1.5, 0.05, 0.75, 0, TOP - 0.05, -0.33), screen, ...things);
  obj.userData.screen = screen;
  return obj;
}

describe('where a nameplate stands on a desk', () => {
  it('stands on top of a screen that is level and deep enough', () => {
    const at = platePlace(desk(box(0.6, 0.55, 0.08, 0, TOP, -0.53)));
    expect([at.x ?? 0, at.y]).toEqual([0, expect.closeTo(TOP + 0.55)]);
  });

  it('stands on the case of a deep monitor, whose cups go to the corner', () => {
    const obj = desk(box(0.52, 0.49, 0.03, 0, TOP, -0.5), box(0.3, 0.41, 0.2, 0, TOP, -0.61));
    expect(cupSpot(obj).x).toBeLessThan(-0.3);
    const at = platePlace(obj);
    expect([at.x, at.y]).toEqual([0, expect.closeTo(TOP + 0.41)]);
  });

  it('stands behind a laptop, beside the cups', () => {
    const obj = desk(box(0.5, 0.4, 0.02, 0, TOP, -0.49)), cups = cupSpot(obj), at = platePlace(obj);
    expect(at.y).toBeCloseTo(TOP);
    expect(at.x - 0.265).toBeGreaterThan(cups.x + cups.foot);
  });
});
