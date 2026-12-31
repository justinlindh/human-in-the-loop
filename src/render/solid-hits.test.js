import { expect, it } from 'vitest';
import * as THREE from 'three';
import { solidHits, solidTester } from './solid-hits.js';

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

it('answers the same for many rays, and lets a caller look past some', () => {
  const near = box(4), far = box(8), g = group(sprite(2), far, near), ray = along(), meets = solidTester(g);
  expect(meets(ray)).toBe(true);
  ray.far = 3;
  expect(meets(ray)).toBe(false);
  ray.far = 6;
  expect(solidTester(g, (m) => m !== near)(ray)).toBe(false);
  for (let i = 0; i < 200; i++) {
    const r = new THREE.Raycaster(new THREE.Vector3(Math.sin(i) * 3, Math.cos(i * 7) * 3, i % 12), new THREE.Vector3(Math.sin(i * 3), Math.cos(i * 5), Math.sin(i * 11)).normalize(), 0, 1 + (i % 9));
    expect(meets(r)).toBe(solidHits(r, g).length > 0);
  }
});

it('answers the same for rays near a point when it is only asked about what is around it', () => {
  const g = group(...Array.from({ length: 60 }, (_, i) => { const m = box(0); m.position.set(Math.sin(i * 5) * 6, Math.cos(i * 3) * 2, Math.sin(i * 2) * 6); return m; })), meets = solidTester(g);
  let seen = 0;
  for (let k = 0; k < 20; k++) {
    const p = new THREE.Vector3(Math.sin(k) * 5, 0, Math.cos(k * 3) * 5), near = meets.around(p, 2);
    for (let i = 0; i < 60; i++) {
      const r = new THREE.Raycaster(p, new THREE.Vector3(Math.sin(i * 3), Math.cos(i * 5), Math.sin(i * 11)).normalize(), 0, 2);
      seen += meets(r);
      expect(near(r)).toBe(meets(r));
    }
  }
  expect(seen).toBeGreaterThan(100);
  // And it has nothing else to look at.
  expect(meets.around(new THREE.Vector3(0, 40, 0), 2)(along())).toBe(false);
});

it('answers as three.js does for big models, turned, stretched, one-sided, unlisted or in parts', () => {
  const flat = (g) => g.toNonIndexed(), knot = () => new THREE.TorusKnotGeometry(0.8, 0.25, 90, 12);
  const { FrontSide, BackSide, DoubleSide } = THREE, two = new THREE.BoxGeometry(1, 1, 1, 6, 6, 6);
  const meshes = [[knot(), FrontSide], [flat(knot()), BackSide], [new THREE.SphereGeometry(1, 40, 30), DoubleSide], [new THREE.PlaneGeometry(2, 2, 20, 20), FrontSide]]
    .map(([g, side]) => new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side })));
  meshes.push(new THREE.Mesh(two, two.groups.map((_, i) => new THREE.MeshBasicMaterial({ side: i % 2 ? BackSide : FrontSide }))));
  let seen = 0;
  meshes.forEach((m, k) => {
    m.position.set(k * 0.3, -0.2, 0.4); m.rotation.set(k, k * 2, 0.5); m.scale.set(1, 1 + k * 0.4, k === 2 ? -1 : 0.7);
    const g = group(m), meets = solidTester(g);
    for (let i = 0; i < 1500; i++) {
      const r = new THREE.Raycaster(new THREE.Vector3(Math.sin(i) * 2, Math.cos(i * 7) * 2, Math.sin(i * 13) * 2), new THREE.Vector3(Math.sin(i * 3), Math.cos(i * 5), Math.sin(i * 11)).normalize(), 0, i % 3 ? 0.2 + (i % 11) / 4 : Infinity);
      const real = solidHits(r, g).length > 0;
      seen += real;
      if (meets(r) !== real) throw new Error(`mesh ${k}, ray ${i}: ${real}`);
    }
  });
  expect(seen).toBeGreaterThan(500);
});

it('sees a model whose points have moved', () => {
  const m = box(4), g = group(m), meets = solidTester(g);
  expect(meets(along())).toBe(true);
  m.geometry.translate(5, 0, 0);
  m.geometry.computeBoundingBox();
  expect(solidTester(g)(along())).toBe(false);
  m.geometry.translate(-5, 0, 0);
  m.geometry.computeBoundingBox();
  expect(solidTester(g)(along())).toBe(true);
});

it('takes a box for solid when only a guess is asked for', () => {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 8, 24), new THREE.MeshBasicMaterial());
  ring.position.z = 4;
  const meets = solidTester(group(ring));
  expect(meets(along())).toBe(false);
  expect(meets(along(), true)).toBe(true);
});

it('keeps the camera a ray already has', () => {
  const ray = along(), camera = new THREE.PerspectiveCamera();
  ray.camera = camera;
  solidHits(ray, group(sprite(2)));
  expect(ray.camera).toBe(camera);
});
