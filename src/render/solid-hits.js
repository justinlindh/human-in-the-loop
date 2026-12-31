import * as THREE from 'three';

// What a ray meets that can stand in the way, nearest first: the meshes among `objects` and everything
// under them. Sprites (a mark over a head, steam, a halo) never count. three.js throws on meeting one
// without a camera to turn it to, so a ray that has none borrows a still one.
const STILL = new THREE.Camera();
export function solidHits(ray, objects) {
  ray.camera ??= STILL;
  return ray.intersectObjects([].concat(objects), true).filter((h) => h.object.isMesh);
}

// A geometry's triangles in runs of RUN, each with its box, so that a ray tests only the runs it comes
// near. Neighbours in a model are mostly neighbours in its list too, which keeps the boxes small.
const RUN = 48;
const known = new WeakMap();
function runsOf(geometry) {
  const { index, attributes: { position } } = geometry, count = index?.count ?? position.count;
  const stamp = `${count} ${position.version} ${index?.version}`, old = known.get(geometry);
  if (old?.stamp === stamp) return old.runs;
  const runs = [], p = new THREE.Vector3();
  for (let from = 0; from < count; from += RUN * 3) {
    const to = Math.min(count, from + RUN * 3), box = new THREE.Box3();
    for (let i = from; i < to; i++) box.expandByPoint(p.fromBufferAttribute(position, index ? index.getX(i) : i));
    runs.push({ from, to, box: box.expandByScalar(1e-4) });
  }
  known.set(geometry, { stamp, runs });
  return runs;
}
// A mesh drawn just as its triangles are listed: the others are left to three.js.
const plain = (mesh) => !mesh.isInstancedMesh && !mesh.isSkinnedMesh && mesh.raycast === THREE.Mesh.prototype.raycast
  && !Array.isArray(mesh.material) && !mesh.geometry.morphAttributes.position && mesh.geometry.drawRange.count === Infinity && mesh.geometry.drawRange.start === 0;
const local = new THREE.Ray(), end = new THREE.Vector3(), reach = new THREE.Box3(), hit = new THREE.Vector3();
const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function meetsPlain(mesh, inverse, { ray, near, far }) {
  if (!mesh.material) return false;
  const { geometry, material: { side } } = mesh, { index, attributes: { position } } = geometry, short = Number.isFinite(far);
  local.copy(ray).applyMatrix4(inverse);
  if (short) reach.makeEmpty().expandByPoint(local.origin).expandByPoint(ray.at(far, end).applyMatrix4(inverse));
  for (const { from, to, box } of runsOf(geometry)) {
    if ((short && !reach.intersectsBox(box)) || !local.intersectsBox(box)) continue;
    for (let i = from; i + 2 < to; i += 3) {
      for (let k = 0; k < 3; k++) tri[k].fromBufferAttribute(position, index ? index.getX(i + k) : i + k);
      const [a, b, c] = tri;
      if (!(side === THREE.BackSide ? local.intersectTriangle(c, b, a, true, hit) : local.intersectTriangle(a, b, c, side === THREE.FrontSide, hit))) continue;
      const d = hit.applyMatrix4(mesh.matrixWorld).distanceTo(ray.origin);
      if (d >= near && d <= far) return true;
    }
  }
  return false;
}

// Whether a ray meets any of them that `counts` lets count: the same answer, for many rays through one
// still scene. Each mesh's box is measured once, and only the meshes whose box a ray meets are tested.
// rough: a box counts as solid, unless it is wide both ways (a floor, or walls round a corner).
const SMALL_M = 1.5;
export function solidTester(objects, counts = () => true) {
  const solids = [], hits = [], at = new THREE.Vector3();
  for (const o of [].concat(objects)) o.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.geometry || !counts(mesh)) return;
    const owner = mesh.isInstancedMesh || mesh.isSkinnedMesh ? mesh : mesh.geometry;
    if (!owner.boundingBox) owner.computeBoundingBox();
    const box = owner.boundingBox.clone().applyMatrix4(mesh.matrixWorld).expandByScalar(1e-4);
    box.getSize(at);
    solids.push({ mesh, box, small: Math.min(at.x, at.z) < SMALL_M, inverse: null });
  });
  const far = new THREE.Vector3();
  // Beside the stretch between the ray's two ends altogether, as nearly all of them are for a short one.
  const beside = ({ min, max }, a, b) => (a.x < min.x && b.x < min.x) || (a.x > max.x && b.x > max.x)
    || (a.z < min.z && b.z < min.z) || (a.z > max.z && b.z > max.z) || (a.y < min.y && b.y < min.y) || (a.y > max.y && b.y > max.y);
  const tester = (some) => {
    const meets = (ray, rough = false) => some.some((solid, i) => {
      const { mesh, box, small } = solid;
      if (!i && Number.isFinite(ray.far)) ray.ray.at(ray.far, far);
      if (Number.isFinite(ray.far) && beside(box, ray.ray.origin, far)) return false;
      if (!box.containsPoint(ray.ray.origin) && !(ray.ray.intersectBox(box, at) && at.distanceTo(ray.ray.origin) <= ray.far)) return false;
      if (rough && small) return true;
      if (!mesh.layers.test(ray.layers)) return false;
      if (plain(mesh)) return meetsPlain(mesh, solid.inverse ??= mesh.matrixWorld.clone().invert(), ray);
      hits.length = 0;
      mesh.raycast(ray, hits);
      return hits.length > 0;
    });
    // The same answers for rays that stay within `m` metres of a point, much sooner when there are many of them.
    meets.around = (p, m) => tester(some.filter(({ box }) => box.distanceToPoint(p) <= m));
    return meets;
  };
  return tester(solids);
}
