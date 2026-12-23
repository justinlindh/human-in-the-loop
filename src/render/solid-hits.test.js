import { expect, it } from 'vitest';
import * as THREE from 'three';
import { solidHits } from './solid-hits.js';

const sprite = (z) => { const s = new THREE.Sprite(new THREE.SpriteMaterial()); s.position.set(0, 0, z); return s; };
const box = (z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()); m.position.set(0.1, 0.2, z); return m; };
const along = () => new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, 1));
const group = (...parts) => { const g = new THREE.Group().add(...parts); g.updateMatrixWorld(true); return g; };

it('meets what is solid, nearest first, and looks past a sprite in the way', () => {
  const near = box(4), far = box(8), g = group(sprite(2), far, sprite(6), near);
  expect(solidHits(along(), g).map((h) => h.object)).toEqual([near, far]);
  expect(solidHits(along(), [g]).length).toBe(2);
  expect(solidHits(along(), group(sprite(2)))).toEqual([]);
});

it('keeps the camera a ray already has', () => {
  const ray = along(), camera = new THREE.PerspectiveCamera();
  ray.camera = camera;
  solidHits(ray, group(sprite(2)));
  expect(ray.camera).toBe(camera);
});
