import * as THREE from 'three';

// Resting contact: how far a posed character has sunk into a piece of furniture. For each sampled
// vertex that is inside the furniture (both an upward and a downward ray cross it an odd number of
// times), the depth is the distance up to where the ray leaves it. The largest depth is how much to
// lift the character so it lies on the surface instead of in it.
//
// This runs within one frame of the game, with thousands of vertices and triangles. Both rays are
// upright, so the triangles are first sorted into upright columns, and a vertex is tested only
// against those in its own column.

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const COLUMN = 0.03;      // metres across
const MARGIN = 1e-6;      // widens a triangle's footprint, so rounding never leaves one out
const LAYERS = new THREE.Layers();     // what a ray sees: the default layer
const ray = new THREE.Ray();
const hit = new THREE.Vector3();

export function furnitureMeshes(obj) {
  const out = [];
  obj.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position && !o.material?.transparent) out.push(o); });
  return out;
}

// at(x, z) -> the triangles whose footprint may hold that point, each mesh's together, or undefined.
function columnsOf(targets) {
  const tris = [], p = new THREE.Vector3();
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const mesh of targets) {
    if (!mesh.layers.test(LAYERS)) continue;
    const { index, drawRange, attributes: { position } } = mesh.geometry;
    const world = mesh.matrixWorld, inverse = world.clone().invert();
    const part = { world, inverse, up: UP.clone().transformDirection(inverse), down: DOWN.clone().transformDirection(inverse) };
    const end = Math.min((index ?? position).count, drawRange.start + drawRange.count);
    for (let i = drawRange.start; i + 2 < end; i += 3) {
      const t = { part, corners: [], x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
      for (let j = i; j < i + 3; j++) {
        const corner = mesh.getVertexPosition(index ? index.getX(j) : j, new THREE.Vector3());
        t.corners.push(corner);
        p.copy(corner).applyMatrix4(world);
        t.x0 = Math.min(t.x0, p.x - MARGIN); t.x1 = Math.max(t.x1, p.x + MARGIN);
        t.z0 = Math.min(t.z0, p.z - MARGIN); t.z1 = Math.max(t.z1, p.z + MARGIN);
      }
      x0 = Math.min(x0, t.x0); x1 = Math.max(x1, t.x1); z0 = Math.min(z0, t.z0); z1 = Math.max(z1, t.z1);
      tris.push(t);
    }
  }
  if (!tris.length) return () => undefined;
  const across = Math.floor((x1 - x0) / COLUMN) + 1, columns = [];
  const col = (x) => Math.floor((x - x0) / COLUMN), row = (z) => Math.floor((z - z0) / COLUMN);
  for (const t of tris) {
    for (let r = row(t.z0); r <= row(t.z1); r++) for (let c = col(t.x0); c <= col(t.x1); c++) (columns[r * across + c] ??= []).push(t);
  }
  return (x, z) => (x < x0 || x > x1 || z < z0 || z > z1 ? undefined : columns[row(z) * across + col(x)]);
}

// The distance to the nearest of these triangles straight up or down from v, or 0 when the ray crosses an even number.
function insideBy(v, tris, way) {
  let part = null, count = 0, nearest = Infinity;
  for (const t of tris) {
    if (t.part !== part) {
      part = t.part;
      ray.origin.copy(v).applyMatrix4(part.inverse);
      ray.direction.copy(part[way]);
    }
    if (!ray.intersectTriangle(t.corners[0], t.corners[1], t.corners[2], false, hit)) continue;
    count += 1;
    nearest = Math.min(nearest, v.distanceTo(hit.applyMatrix4(part.world)));
  }
  return count % 2 ? nearest : 0;
}

// parts: only these body parts (userData.part, e.g. ['head']) count; soft furniture lets the rest sink.
export function sinkDepth(charRoot, targets, { step = 3, max = 0.6, parts = null } = {}) {
  charRoot.updateMatrixWorld(true);
  for (const t of targets) t.updateMatrixWorld(true);
  const at = columnsOf(targets), v = new THREE.Vector3();
  let depth = 0;
  charRoot.traverse((o) => {
    if (!o.isMesh || !o.visible || o.material?.transparent || o.userData.staffId !== undefined) return;
    if (parts && !parts.includes(o.userData.part)) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += step) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      const tris = at(v.x, v.z);
      if (!tris) continue;
      const up = Math.min(max, insideBy(v, tris, 'up'));
      if (up > depth && insideBy(v, tris, 'down')) depth = up;
    }
  });
  return depth;
}
