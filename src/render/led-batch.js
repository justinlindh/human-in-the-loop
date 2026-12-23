import * as THREE from 'three';

// A layer no camera looks at: the light's own mesh stays where it is, with its name and material,
// and the batch draws it instead.
const DRAWN_ELSEWHERE = 31;

const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

// Draws the small status lights, which each blink on their own, as one mesh per material. The meshes
// share one set of points, rebuilt only when the lights or where they stand change; a light changing
// colour only rewrites which points each mesh draws. sync() takes the lights' meshes each frame.
export function createLedBatch(parent) {
  const group = new THREE.Group();
  group.name = 'led_batch';
  parent.add(group);
  const buckets = new Map(); // material -> { mesh, at }
  const found = [];
  let parts = [];            // [{ light, matrix, material, index }]
  let position = null, normal = null, size = 0;

  function build() {
    for (const b of buckets.values()) { group.remove(b.mesh); b.mesh.geometry.dispose(); }
    buckets.clear();
    const points = found.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
    position = new THREE.BufferAttribute(new Float32Array(points * 3), 3);
    normal = new THREE.BufferAttribute(new Float32Array(points * 3), 3);
    const v = new THREE.Vector3(), turn = new THREE.Matrix3();
    let start = 0;
    size = 0;
    parts = found.map((light) => {
      const { attributes: a, index } = light.geometry;
      turn.getNormalMatrix(light.matrixWorld);
      for (let i = 0; i < a.position.count; i++) {
        v.fromBufferAttribute(a.position, i).applyMatrix4(light.matrixWorld).toArray(position.array, (start + i) * 3);
        v.fromBufferAttribute(a.normal, i).applyMatrix3(turn).normalize().toArray(normal.array, (start + i) * 3);
      }
      const own = Uint32Array.from({ length: index ? index.count : a.position.count }, (_, i) => start + (index ? index.getX(i) : i));
      start += a.position.count;
      size += own.length;
      return { light, matrix: light.matrixWorld.clone(), material: null, index: own };
    });
  }

  function bucket(material) {
    let b = buckets.get(material);
    if (!b) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', position);
      geometry.setAttribute('normal', normal);
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(size), 1));
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.noAO = true;
      mesh.userData.dynamic = true;
      group.add(mesh);
      buckets.set(material, (b = { mesh, at: 0 }));
    }
    return b;
  }

  function colour() {
    for (const b of buckets.values()) b.at = 0;
    for (const p of parts) {
      p.material = p.light.material;
      const b = bucket(p.material);
      b.mesh.geometry.index.array.set(p.index, b.at);
      b.at += p.index.length;
    }
    for (const b of buckets.values()) {
      b.mesh.geometry.setDrawRange(0, b.at);
      b.mesh.geometry.index.needsUpdate = true;
      b.mesh.visible = b.at > 0;
    }
  }

  function sync(meshes) {
    found.length = 0;
    let moved = false;
    for (const m of meshes) {
      m.layers.set(DRAWN_ELSEWHERE);
      if (!shown(m)) continue;
      m.updateWorldMatrix(true, false);
      const p = parts[found.length];
      if (!p || p.light !== m || !p.matrix.equals(m.matrixWorld)) moved = true;
      found.push(m);
    }
    if (moved || found.length !== parts.length) { build(); colour(); }
    else if (parts.some((p) => p.material !== p.light.material)) colour();
  }

  return { sync, group };
}
