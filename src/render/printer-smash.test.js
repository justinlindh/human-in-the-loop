import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createLoose } from './loose.js';
import { PRINTER_PARTS } from './printer.js';
import { createPrinterSmash } from './printer-smash.js';
import { reset } from './rand.js';

const DT = 1 / 60, BLOWS = 4, FROM = new THREE.Vector3(1, 0, 0.6);
const at = (x, y, z, w, h, d) => new THREE.Box3(new THREE.Vector3(x - w / 2, y - h / 2, z - d / 2), new THREE.Vector3(x + w / 2, y + h / 2, z + d / 2));
// Where the printer's parts sit, near enough.
const BOXES = {
  shell: at(0, 0.18, 0, 0.6, 0.36, 0.5), lid: at(0, 0.38, -0.05, 0.6, 0.04, 0.4), panel: at(0.08, 0.41, 0.19, 0.4, 0.04, 0.1),
  side_l: at(-0.31, 0.18, 0, 0.02, 0.3, 0.46), side_r: at(0.31, 0.18, 0, 0.02, 0.3, 0.46), tray: at(0, 0.08, 0.32, 0.4, 0.03, 0.14), paper: at(0, 0.11, 0.32, 0.3, 0.03, 0.12),
  drawer: at(0, 0.05, 0.26, 0.5, 0.08, 0.03), toner: at(0, 0.28, 0, 0.4, 0.08, 0.1), roller: at(0, 0.28, 0.12, 0.44, 0.06, 0.06), gear_small: at(-0.2, 0.3, -0.12, 0.08, 0.08, 0.03), gear_big: at(0.2, 0.3, -0.12, 0.12, 0.12, 0.03), board: at(0, 0.2, -0.2, 0.24, 0.16, 0.02),
};

function smash() {
  const parent = new THREE.Group(), set = { low: false };
  const office = { navVersion: 1, current: { L: { W: 10, D: 8 } }, placed: new Map() };
  const loose = createLoose({ parent, getOffice: () => office, low: () => set.low });
  const meshes = Object.fromEntries(Object.keys(PRINTER_PARTS).map((n) => [n, new THREE.Mesh()]));
  const obj = new THREE.Group().add(...Object.values(meshes));
  const wreck = new THREE.Group(), item = new THREE.Group(), remains = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.4, 1.8));
  item.userData.remains = remains;
  parent.add(obj, wreck.add(item.add(remains)));
  parent.updateMatrixWorld(true);
  wreck.visible = false;               // until the last blow (moments.js)
  const left = [];
  const it = createPrinterSmash({ loose, obj, pieces: { meshes, boxes: BOXES, spec: PRINTER_PARTS }, wreck, leave: (places) => { left.push(places); return new THREE.Mesh(); } });
  const run = (s) => { for (let t = 0; t < s; t += DT) loose.update(DT); };
  const blow = (i) => { it.strike(i, FROM); if (i === BLOWS - 1) { wreck.visible = true; it.keep(); } };
  // How many wrecks, or printers, a player sees.
  const shown = () => [obj, remains, ...item.children.filter((o) => o !== obj && o !== remains)].filter((o) => { for (let p = o; p; p = p.parent) { if (!p.visible) return false; if (p === parent) return true; } return false; });
  return { loose, set, meshes, obj, remains, item, it, left, run, blow, shown };
}
beforeEach(reset);

describe('the printer being smashed', () => {
  it.each([1, 2, 3])('is whole again on a switch to Low after blow %i, and the last blow still leaves one wreck', (n) => {
    const g = smash();
    for (let i = 0; i < n; i++) { g.blow(i); g.run(0.8); }
    expect(g.meshes.lid.position.length() + g.meshes.lid.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.03);
    g.set.low = true;
    g.run(0.1);
    expect(g.shown()).toEqual([g.obj]);
    for (const m of Object.values(g.meshes)) expect(m.position.length() + m.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(0, 5);
    for (let i = n; i < BLOWS; i++) { g.blow(i); g.run(0.8); }
    expect(g.shown()).toEqual([g.remains]);
    expect(g.left).toHaveLength(0);
    g.it.end();
    expect(g.obj.parent).toBe(null);
    expect(g.loose.world.bodies).toHaveLength(0);
  });

  it('plays on when Low is chosen for only a moment', () => {
    const g = smash();
    g.blow(0); g.run(0.5);
    g.set.low = true; g.run(0.1); g.set.low = false;
    for (let i = 1; i < BLOWS; i++) { g.blow(i); g.run(0.8); }
    expect(g.shown()).toEqual([g.remains]);
  });

  it('leaves the wreck it always has when the last pieces are caught in the air', () => {
    const g = smash();
    for (let i = 0; i < BLOWS; i++) { g.blow(i); g.run(0.3); }
    expect(g.shown()).toEqual([g.obj]);
    g.set.low = true;
    g.run(0.1);
    expect(g.shown()).toEqual([g.remains]);
    expect(g.left).toHaveLength(0);
  });

  it('leaves the pieces where they lie once they are still', () => {
    const g = smash();
    for (let i = 0; i < BLOWS; i++) { g.blow(i); g.run(0.8); }
    g.run(12);
    g.set.low = true;
    g.run(0.1);
    expect(g.left).toHaveLength(1);
    expect(Object.keys(g.left[0])).toContain('shell');
    expect(g.shown()).toHaveLength(1);
    expect(g.shown()).not.toContain(g.remains);
    expect(g.obj.parent).toBe(null);
  });

  it('keeps every part while the last blow is still to come, however long that takes', () => {
    const g = smash();
    g.blow(0);
    g.run(45);
    expect(g.loose.world.bodies.length).toBeGreaterThan(0);
    for (let i = 1; i < BLOWS; i++) { g.blow(i); g.run(0.8); }
    expect(g.it.kept).toBe(true);
    expect(g.shown()).toEqual([g.obj]);
  });
});
