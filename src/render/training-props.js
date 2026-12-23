import * as THREE from 'three';
import { roundedBox } from './prims.js';
import { mat } from './materials.js';

// What someone takes to a course and brings back: a small travel bag, held or set down, and the
// graduate's cap they come home in.

const { PI } = Math;

let bagModel = null, capModel = null;   // built once; every copy shares their geometry

function buildBag() {
  const g = new THREE.Group(), body = new THREE.Mesh(roundedBox(0.34, 0.2, 0.17, 0.06, 4), mat('fabric_terracotta'));
  body.position.y = -0.2;
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.012, 6, 16, PI), mat('wood_walnut'));
  strap.position.y = -0.105;
  const band = new THREE.Mesh(roundedBox(0.05, 0.205, 0.176, 0.02, 2), mat('wood_walnut'));
  band.position.y = -0.2;
  for (const m of [body, strap, band]) { m.castShadow = true; g.add(m); }
  g.rotation.y = PI / 2;
  const hold = new THREE.Group();
  hold.add(g);
  return hold;
}

function buildCap() {
  const g = new THREE.Group();
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.175, 0.1, 20), mat('fabric_navy'));
  const board = new THREE.Mesh(roundedBox(0.46, 0.026, 0.46, 0.012, 2), mat('fabric_navy'));
  board.position.y = 0.06;
  board.rotation.y = PI / 4;
  const button = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), mat('role_marketer'));
  button.position.y = 0.078;
  const cord = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.27), mat('role_marketer'));
  cord.position.set(0.09, 0.078, 0.1);
  cord.rotation.y = 0.72;
  const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.026, 0.12, 8), mat('role_marketer'));
  tassel.position.set(0.185, 0.015, 0.2);
  for (const m of [band, board, button, cord, tassel]) { m.castShadow = true; g.add(m); }
  return g;
}

export function travelBag() { return (bagModel ??= buildBag()).clone(); }

// The cap, sized to the head and hair (or hat) under it, already on: cap.rest is its height there.
export function putOnCap(char) {
  const box = new THREE.Box3(), part = new THREE.Box3(), inv = new THREE.Matrix4(), to = new THREE.Matrix4();
  char.root.updateMatrixWorld(true);
  inv.copy(char.head.matrixWorld).invert();
  char.head.traverse((o) => { if (o.isMesh && o.visible) box.union(part.setFromBufferAttribute(o.geometry.attributes.position).applyMatrix4(to.multiplyMatrices(inv, o.matrixWorld))); });
  const cap = (capModel ??= buildCap()).clone(), k = Math.min(0.46, box.max.x - box.min.x) / 0.4;
  cap.scale.set(k, 1, k);
  cap.rest = box.max.y - 0.015;
  cap.position.set(0, cap.rest, -0.01);
  cap.rotation.x = -0.07;
  char.head.add(cap);
  return cap;
}
