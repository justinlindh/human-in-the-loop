import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { checkPeople, TOL } from '../../blender/checks/sample.js';

// The second box is smaller across, so its corners sit inside the first by exactly the overlap.
const box = (x, w, part, side = 0.4) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, side, side), new THREE.MeshBasicMaterial());
  m.position.x = x;
  m.userData.part = part;
  return m;
};
const person = (id, x, side) => {
  const g = new THREE.Group();
  g.name = 'character';
  const torso = box(0, 0.4, 'torso', side);
  torso.userData.staffId = id;
  g.add(torso);
  g.position.x = x;
  return g;
};
// The rows for two people, or a person and a thing, sunk `depth` into each other.
const rows = (depth, other) => {
  const scene = new THREE.Scene();
  scene.add(person('a', 0));
  const list = [];
  if (other === 'person') scene.add(person('b', 0.4 - depth, 0.2));
  else {
    const obj = new THREE.Group().add(box(0.4 - depth, 0.4, 'top', 0.2));
    scene.add(obj);
    obj.updateMatrixWorld(true);
    list.push({ key: 'placed:1', kind: 'placed', label: 'desk', id: 1, obj, meshes: obj.children, box: new THREE.Box3().setFromObject(obj) });
  }
  scene.updateMatrixWorld(true);
  const out = [];
  checkPeople({ scene }, { tol: TOL, add: (R, check, t, a, b) => out.push(`${a}|${b}`) }, 0, list);
  return out;
};

describe('people inside each other', () => {
  it('counts from 4 cm between two people, and from 2 cm against a thing', () => {
    expect(rows(0.03, 'person')).toEqual([]);
    expect(rows(0.05, 'person')).toEqual(['person(still)|person(still)']);
    expect(rows(0.03, 'thing')).toEqual(['person(still)/torso|desk']);
  });

  it('reads each mesh pair at the 2 cm tolerance, so the wider limit never changes how deep a pair is', () => {
    const scene = new THREE.Scene();
    scene.add(person('a', 0), person('b', 0.37, 0.2));
    scene.updateMatrixWorld(true);
    const asked = [];
    checkPeople({ scene }, { tol: TOL, add: () => {}, measure: (a, b, tol) => { asked.push(tol); return null; } }, 0, []);
    expect(asked).toEqual([TOL.person]);
  });
});
