import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// A layer no camera looks at: the light's own mesh stays where it is, with its name and material,
// and the batch draws it instead.
const DRAWN_ELSEWHERE = 31;

const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

// Draws the small status lights, which each blink on their own, as one mesh per material.
// sync() takes the lights' meshes each frame and rebuilds a mesh only when the lights of its colour,
// or where they stand, have changed.
export function createLedBatch(parent) {
  const group = new THREE.Group();
  group.name = 'led_batch';
  parent.add(group);
  const buckets = new Map(); // material -> { mesh, lights, key }

  const build = (lights) => {
    const parts = lights.map((m) => {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      return g.applyMatrix4(m.matrixWorld);
    });
    const merged = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    return merged;
  };

  function sync(meshes) {
    for (const b of buckets.values()) b.lights.length = 0;
    for (const m of meshes) {
      m.layers.set(DRAWN_ELSEWHERE);
      if (!shown(m)) continue;
      m.updateWorldMatrix(true, false);
      let b = buckets.get(m.material);
      if (!b) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m.material);
        mesh.userData.noAO = true;
        mesh.userData.dynamic = true;
        group.add(mesh);
        buckets.set(m.material, (b = { mesh, lights: [], key: '' }));
      }
      b.lights.push(m);
    }
    for (const b of buckets.values()) {
      b.mesh.visible = b.lights.length > 0;
      if (!b.mesh.visible) continue;
      let key = '';
      for (const m of b.lights) key += `${m.id}:${m.matrixWorld.elements.join()};`;
      if (key === b.key) continue;
      b.key = key;
      b.mesh.geometry.dispose();
      b.mesh.geometry = build(b.lights);
    }
  }

  return { sync, group };
}
