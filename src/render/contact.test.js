import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sinkDepth } from './contact.js';

// The same measure with three's own raycaster against every triangle.
function bySight(root, targets, { step = 3, max = 0.6 } = {}) {
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(), v = new THREE.Vector3(), hits = (y) => { ray.set(v, new THREE.Vector3(0, y, 0)); return ray.intersectObjects(targets, false); };
  for (const t of targets) { t.updateMatrixWorld(true); t.material.side = THREE.DoubleSide; }
  let depth = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += step) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      const up = hits(1);
      if (up.length % 2 && hits(-1).length % 2) depth = Math.max(depth, Math.min(max, up[0].distance));
    }
  });
  return depth;
}

const mesh = (geometry, side = THREE.FrontSide) => new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side }));
const body = (x, y, z) => { const g = new THREE.Group(), m = mesh(new THREE.SphereGeometry(0.4, 20, 14)); m.scale.set(1, 0.6, 1.4); g.add(m); g.position.set(x, y, z); g.rotation.set(0.3, 0.7, 0.1); return g; };

describe('how far a body has sunk into furniture', () => {
  const FURNITURE = {
    'a box': () => [mesh(new THREE.BoxGeometry(1.4, 0.5, 1))],
    'a flat-sided shape with no index': () => [mesh(new THREE.TorusGeometry(0.6, 0.25, 9, 16).toNonIndexed())],
    'a hollow, knotted shape': () => [mesh(new THREE.TorusKnotGeometry(0.5, 0.18, 60, 9))],
    'several parts, turned and stretched': () => [[0, 0.2], [0.5, 0.35], [-0.6, 0.1]].map(([x, y], i) => {
      const m = mesh(new THREE.CapsuleGeometry(0.3, 0.6, 6, 14)); m.position.set(x, y, i * 0.1); m.rotation.set(1.3, i, 0.4); m.scale.set(1, 1.3, 0.8); return m;
    }),
  };
  for (const [name, make] of Object.entries(FURNITURE)) {
    it(`matches a ray against every triangle of ${name}`, () => {
      const targets = make();
      let sunk = 0;
      for (const [x, z] of [[0, 0], [0.31, -0.2], [-0.5, 0.4], [0.7, 0.1]]) for (const y of [0.9, 0.55, 0.3, 0.05]) {
        const root = body(x, y, z), depth = sinkDepth(root, targets, { step: 1 });
        expect(depth).toBe(bySight(root, targets, { step: 1 }));
        if (depth > 0) sunk += 1;
      }
      expect(sunk).toBeGreaterThan(5);
    });
  }

  it('is nothing for a body that stands clear, or with no furniture at all', () => {
    expect(sinkDepth(body(0, 2, 0), [mesh(new THREE.BoxGeometry(1, 1, 1))])).toBe(0);
    expect(sinkDepth(body(0, 0, 0), [])).toBe(0);
  });

  it('is never more than the most it may lift', () => {
    expect(sinkDepth(body(0, 0, 0), [mesh(new THREE.BoxGeometry(2, 3, 2))], { step: 1 })).toBe(0.6);
  });

  it('leaves the furniture\'s material as it was', () => {
    const box = mesh(new THREE.BoxGeometry(1, 1, 1));
    sinkDepth(body(0, 0.4, 0), [box]);
    expect(box.material.side).toBe(THREE.FrontSide);
  });
});
