import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { overlaps, robotTouch, robotPlate } from '../../blender/checks/intersect.js';

const body = (kind, geo, pos) => {
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.position.set(...pos);
  mesh.updateMatrixWorld(true);
  geo.computeBoundingBox();
  return { kind, mesh, box: new THREE.Box3().setFromObject(mesh), meshes: [mesh], label: kind };
};
const robot = () => body('robot', new THREE.BoxGeometry(0.4, 0.4, 0.4), [0, 0.2, 0]);
const furniture = (h, y) => body('placed', new THREE.BoxGeometry(2, h, 2), [0, y, 0]);
const run = (list) => overlaps(list, { tol: 0.01, touch: robotTouch, skipPart: robotPlate });

// The robot rolls over what is within 0.15 m of the floor, as robot.js does, and is measured against the rest.
describe('the robot against floor plates', () => {
  it('leaves out a 1 cm mat under the robot', () => {
    expect(run([robot(), furniture(0.01, 0.005)])).toHaveLength(0);
  });

  it('leaves out a rug just under the plate height, and flags one just over it', () => {
    expect(run([robot(), furniture(0.14, 0.07)])).toHaveLength(0);
    expect(run([robot(), furniture(0.16, 0.08)])).toHaveLength(1);
  });

  it('still flags the robot through furniture above the plate height', () => {
    expect(run([robot(), furniture(0.75, 0.375)])).toHaveLength(1);
  });

  it('measures a plate against anything but the robot', () => {
    expect(run([furniture(0.01, 0.005), body('person', new THREE.BoxGeometry(0.3, 0.3, 0.3), [0, 0.1, 0])])).toHaveLength(1);
  });
});
