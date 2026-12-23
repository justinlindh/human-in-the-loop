import * as THREE from 'three';

// What a ray meets that can stand in the way, nearest first: the meshes among `objects` and everything
// under them. Sprites (a mark over a head, steam, a halo) never count. three.js throws on meeting one
// without a camera to turn it to, so a ray that has none borrows a still one.
const STILL = new THREE.Camera();
export function solidHits(ray, objects) {
  ray.camera ??= STILL;
  return ray.intersectObjects([].concat(objects), true).filter((h) => h.object.isMesh);
}
