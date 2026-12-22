import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Hair is rigid on the head, so what it covers does not depend on the pose; only how much of the
// head the camera sees does. A style that covers the back of the head must cover all of it from the
// crown down to the nape: a band of bare skull between a cap and a long fall or tail reads, from
// behind a desk chair, as hair floating off the head.
const HEAD_C = 0.22;          // the head's centre above the neck pivot (blender/characters/chibi.py)
const NAPE_Y = HEAD_C - 0.11; // the lowest skull the hair covers at the back
const BACK = -0.6;            // surface facing back at least this much (normal z; the face looks along +z)
// Styles that cover the back of the head: short crop, bob, long, ponytail, side swoop, afro, space
// buns, buzz cut, pigtails, locs, rows, headscarf, fade, curly bob, long and wavy. Spiky, bun and
// curly leave an undercut; the mohawk a bare scalp.
const COVERING = [0, 1, 2, 3, 7, 8, 9, 11, 12, 13, 14, 15, 16, 18, 19];

let template;
beforeAll(async () => {
  const file = readFileSync(new URL('../../public/models/chibi.glb', import.meta.url));
  template = (await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')).scene;
  template.updateMatrixWorld(true);
});

// Points of the head's surface facing back, between the nape and the crown, in the space the head and
// hair share: each triangle's corners, edge midpoints and centre, with the triangle's outward normal.
function backOfSkull() {
  const head = template.getObjectByName('head');
  const out = [];
  head.traverse((m) => {
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position, idx = m.geometry.index;
    const n = idx ? idx.count : p.count;
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k).applyMatrix4(m.matrixWorld));
      const normal = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
      if (normal.z > BACK) continue;
      const mid = (u, v) => u.clone().add(v).multiplyScalar(0.5);
      for (const at of [a, b, c, mid(a, b), mid(b, c), mid(c, a), a.clone().add(b).add(c).divideScalar(3)]) {
        if (at.y >= NAPE_Y) out.push({ at, normal });
      }
    }
  });
  return out;
}

describe('hair over the back of the head', () => {
  it('finds the back of the skull to test', () => {
    expect(backOfSkull().length).toBeGreaterThan(200);
  });
  for (const style of COVERING) {
    it(`hair_${style} covers the back of the skull down to the nape`, () => {
      const hair = template.getObjectByName(`hair_${style}`);
      expect(hair, `hair_${style} in chibi.glb`).toBeTruthy();
      hair.traverse((m) => { if (m.isMesh) m.material.side = THREE.DoubleSide; });
      const ray = new THREE.Raycaster();
      ray.far = 0.2;
      const bare = backOfSkull().filter(({ at, normal }) => {
        ray.set(at.clone().addScaledVector(normal, 0.001), normal);
        return ray.intersectObject(hair, true).length === 0;
      });
      const where = bare.slice(0, 3).map(({ at }) => at.toArray().map((v) => +v.toFixed(3)));
      expect(bare.length, `bare skull at ${JSON.stringify(where)}`).toBe(0);
    });
  }
});
