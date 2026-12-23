import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { mergeStatic } from './prims.js';

describe('mergeStatic', () => {
  it('keeps meshes of one material apart when they are set to draw at different times', () => {
    const material = new THREE.MeshBasicMaterial(), root = new THREE.Group();
    const add = (order) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material); m.renderOrder = order; root.add(m); };
    add(0); add(0.5); add(0);
    const merged = mergeStatic(root).children;
    expect(merged.map((m) => [m.renderOrder, m.geometry.attributes.position.count])).toEqual([[0, 72], [0.5, 36]]);
  });
});
