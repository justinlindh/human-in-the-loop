import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createLedBatch } from './led-batch.js';

const light = (material, x) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  m.position.x = x;
  return m;
};
const drawn = (group) => group.children.filter((c) => c.visible);
const camera = new THREE.PerspectiveCamera();

describe('createLedBatch', () => {
  it('draws one mesh per material and leaves the lights themselves undrawn', () => {
    const scene = new THREE.Scene();
    const batch = createLedBatch(scene);
    const green = new THREE.MeshBasicMaterial(), amber = new THREE.MeshBasicMaterial();
    const lights = [light(green, 0), light(green, 4), light(amber, 8)];
    scene.add(...lights);
    batch.sync(lights);
    expect(drawn(batch.group).map((c) => c.material)).toEqual([green, amber]);
    const g = drawn(batch.group)[0].geometry;
    g.computeBoundingBox();
    expect([g.boundingBox.min.x, g.boundingBox.max.x]).toEqual([-0.5, 4.5]);
    for (const l of lights) expect(l.layers.test(camera.layers)).toBe(false);
  });

  it('follows a light that changes colour, moves or is hidden', () => {
    const scene = new THREE.Scene();
    const batch = createLedBatch(scene);
    const green = new THREE.MeshBasicMaterial(), amber = new THREE.MeshBasicMaterial();
    const rack = new THREE.Group();
    const lights = [light(green, 0), light(green, 4)];
    rack.add(...lights);
    scene.add(rack);
    batch.sync(lights);
    const first = drawn(batch.group)[0].geometry;
    batch.sync(lights);
    expect(drawn(batch.group)[0].geometry).toBe(first);

    lights[1].material = amber;
    rack.position.x = 10;
    batch.sync(lights);
    const xs = drawn(batch.group).map((c) => { c.geometry.computeBoundingBox(); return c.geometry.boundingBox.min.x; });
    expect(xs).toEqual([9.5, 13.5]);

    rack.visible = false;
    batch.sync(lights);
    expect(drawn(batch.group)).toEqual([]);
  });
});
