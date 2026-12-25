import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { boardPanel, screenPanel, hidesSomeone, stepPanel, createBoardSheets, SEEN_THROUGH } from './see-through.js';

const part = (name, w, h, y, z) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04).translate(0, y, z), new THREE.MeshStandardMaterial());
  m.material.name = name;
  return m;
};
const rolling = () => {
  const g = new THREE.Group();
  g.add(part('pal_wood_honey', 1.48, 0.92, 1, 0), part('pal_whiteboard', 1.38, 0.84, 1, 0), part('pal_marker_blue', 0.8, 0.5, 1, 0.03), part('pal_wood_dark', 1.2, 0.5, 0.3, 0), part('pal_plastic_charcoal', 1.2, 0.6, 0.3, 0));
  return g;
};
// The game's camera, looking down on the room from (x, z).
const cameraFrom = (x, z) => {
  const c = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 200);
  c.position.set(x * 20, 16, z * 20);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld(true);
  return c;
};
const names = (p) => p.meshes.map((m) => m.material.name);

describe('a board in front of the people at it', () => {
  it('gives way but for its frame and stand, or, on separate legs, all of it', () => {
    expect(names(boardPanel(rolling(), 'whiteboard', 'whiteboard', false))).toEqual(['pal_whiteboard', 'pal_marker_blue']);
    expect(names(boardPanel(rolling(), 'whiteboard_wall', 'whiteboard_wall', true))).toHaveLength(5);
    expect(boardPanel(rolling(), 'bookshelf', 'bookshelf', false)).toBe(null);
  });

  it('gives way whole when it is a fridge, but for the lunch and the note inside', () => {
    const g = new THREE.Group(), lunch = new THREE.Group();
    lunch.name = 'fridge_lunch';
    lunch.add(part('pal_marker_blue', 0.2, 0.2, 1, 0));
    g.add(part('pal_paper', 0.8, 1.6, 0.8, 0), lunch);
    g.position.set(3, 0, 2);
    g.rotation.y = 1;
    const p = boardPanel(g, 'fridge', 'fridge', false);
    expect(names(p)).toEqual(['pal_paper']);
    expect([...p.box.min.toArray(), ...p.box.max.toArray()].map((v) => +v.toFixed(2) + 0)).toEqual([-0.4, 0, -0.02, 0.4, 1.6, 0.02]);
  });

  it('hides somebody close behind it, and nobody in front, beside or far beyond it', () => {
    const obj = rolling(), { box } = boardPanel(obj, 'whiteboard', 'whiteboard', false);
    const at = (x, z) => [{ x, z }];
    const cam = cameraFrom(0, -1);
    expect(hidesSomeone(box, obj, cam, at(0, 0.5))).toBe(true);
    expect(hidesSomeone(box, obj, cam, at(0, -0.5))).toBe(false);
    // Half behind its edge counts.
    expect(hidesSomeone(box, obj, cam, at(0.8, 0.5))).toBe(true);
    expect(hidesSomeone(box, obj, cam, at(1.4, 0.5))).toBe(false);
    expect(hidesSomeone(box, obj, cam, at(0, 3))).toBe(false);
    expect(hidesSomeone(box, obj, cameraFrom(0, 1), at(0, 0.5))).toBe(false);
  });

  it('follows the board where it stands and the way it is turned', () => {
    const obj = rolling(), { box } = boardPanel(obj, 'whiteboard', 'whiteboard', false);
    obj.position.set(4, 0, -3);
    obj.rotation.y = Math.PI / 2;
    const cam = cameraFrom(-1, 0);
    expect(hidesSomeone(box, obj, cam, [{ x: 4.5, z: -3 }])).toBe(true);
    expect(hidesSomeone(box, obj, cam, [{ x: 3.5, z: -3 }])).toBe(false);
    expect(hidesSomeone(box, obj, cam, [{ x: 0.5, z: 0 }])).toBe(false);
  });

  it('takes no notice of somebody there for a moment, and is whole again after they leave', () => {
    const p = boardPanel(rolling(), 'whiteboard', 'whiteboard', false);
    const run = (hides, s) => { let less; for (let t = 0; t < s; t += 1 / 30) less = stepPanel(p, hides, 1 / 30); return less; };
    expect(run(true, 0.25)).toBe(false);
    run(false, 0.2);
    expect(run(true, 0.25)).toBe(false);
    expect(run(true, 2)).toBe(true);
    expect(p.fade).toBeCloseTo(SEEN_THROUGH, 2);
    expect(run(false, 2)).toBe(false);
    expect(p.fade).toBe(1);
  });

  it('is drawn as a sheet of its size, from a mesh that is always in the scene', () => {
    const obj = rolling(), panel = boardPanel(obj, 'whiteboard', 'whiteboard', false), sheets = createBoardSheets();
    expect([sheets.mesh.visible, sheets.mesh.count, !!sheets.mesh.instanceColor]).toEqual([true, 0, true]);
    obj.position.set(2, 0, 1);
    panel.fade = 0.5;
    sheets.show([{ obj, panel }]);
    const m = new THREE.Matrix4(), size = new THREE.Vector3(), at = new THREE.Vector3();
    sheets.mesh.getMatrixAt(0, m);
    m.decompose(at, new THREE.Quaternion(), size);
    expect(size.x).toBeCloseTo(1.38);
    expect(at.toArray().map((v) => +v.toFixed(2))).toEqual([2, 1, 1]);
    expect(sheets.mesh.geometry.attributes.aOpacity.getX(0)).toBe(0.5);
    sheets.show([]);
    expect(sheets.mesh.count).toBe(0);
  });
});

describe('the big screens at the back of an item', () => {
  const lamp = part('glow_led_red', 0.1, 0.1, 2.6, 0);
  lamp.name = 'noc_beacon_led';
  const wall = () => [part('pal_noc_panel', 2.8, 2, 1, 0), part('pal_plastic_charcoal', 1, 0.5, 1.5, 0.05), part('pal_metal_dark', 0.1, 0.3, 2.4, 0), lamp];
  const obj = () => { const g = new THREE.Group(); g.add(...wall()); return g; };

  it('give way whole, as a sheet the size of their panel, and leave the alert lamp alone', () => {
    const p = screenPanel(wall());
    expect(names(p)).toEqual(['pal_noc_panel', 'pal_plastic_charcoal', 'pal_metal_dark']);
    expect([p.box.min.y, p.box.max.y, p.box.max.x].map((v) => +v.toFixed(2) + 0)).toEqual([0, 2, 1.4]);
    expect(screenPanel([part('pal_wood_honey', 1, 1, 1, 0)])).toBe(null);
  });

  it('count somebody further off than a board does', () => {
    const p = screenPanel(wall()), far = [{ x: 0, z: 2.5 }], cam = cameraFrom(0, -1);
    expect(hidesSomeone(p.box, obj(), cam, far)).toBe(false);
    expect(hidesSomeone(p.box, obj(), cam, far, 3)).toBe(hidesSomeone(p.box, obj(), cam, far, p.reach));
  });

  it('keep an outline round the top and sides', () => {
    const o = obj(), panel = screenPanel(wall()), sheets = createBoardSheets(), m = new THREE.Matrix4(), size = new THREE.Vector3(), at = new THREE.Vector3();
    panel.fade = SEEN_THROUGH;
    sheets.show([{ obj: o, panel }]);
    expect(sheets.mesh.count).toBe(4);
    const bars = [1, 2, 3].map((i) => {
      sheets.mesh.getMatrixAt(i, m);
      m.decompose(at, new THREE.Quaternion(), size);
      expect(sheets.mesh.geometry.attributes.aOpacity.getX(i)).toBeGreaterThan(SEEN_THROUGH * 2);
      return [at.x, at.y, size.x, size.y].map((v) => +v.toFixed(3) + 0);
    });
    expect(bars).toEqual([[0, 1.975, 2.8, 0.05], [-1.375, 0.975, 0.05, 1.95], [1.375, 0.975, 0.05, 1.95]]);
  });
});
