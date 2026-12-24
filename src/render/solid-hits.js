import * as THREE from 'three';

// What a ray meets that can stand in the way, nearest first: the meshes among `objects` and everything
// under them. Sprites (a mark over a head, steam, a halo) never count. three.js throws on meeting one
// without a camera to turn it to, so a ray that has none borrows a still one.
const STILL = new THREE.Camera();
export function solidHits(ray, objects) {
  ray.camera ??= STILL;
  return ray.intersectObjects([].concat(objects), true).filter((h) => h.object.isMesh);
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
    solids.push({ mesh, box, small: Math.min(at.x, at.z) < SMALL_M });
  });
  return (ray, rough = false) => solids.some(({ mesh, box, small }) => {
    if (!box.containsPoint(ray.ray.origin) && !(ray.ray.intersectBox(box, at) && at.distanceTo(ray.ray.origin) <= ray.far)) return false;
    if (rough && small) return true;
    hits.length = 0;
    if (mesh.layers.test(ray.layers)) mesh.raycast(ray, hits);
    return hits.length > 0;
  });
}
