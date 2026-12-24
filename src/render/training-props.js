import * as THREE from 'three';
import { roundedBox } from './prims.js';
import { mat } from './materials.js';

// What someone takes to a course and brings back: a small travel bag, held or set down, and the
// graduate's cap they come home in. For a workshop, a book to read at the desk.

const { PI } = Math;

let bagModel = null, capModel = null, bookModel = null, stackModel = null;   // built once; every copy shares their geometry

// An open book, its pages up and its top edge away from the reader. The loose page is `leaf`.
function buildBook() {
  const g = new THREE.Group(), W = 0.17, D = 0.23;
  for (const k of [-1, 1]) {
    const half = new THREE.Group();
    const cover = new THREE.Mesh(roundedBox(W + 0.015, 0.018, D + 0.03, 0.008, 2), mat('fabric_terracotta'));
    cover.position.x = (k * (W + 0.015)) / 2;
    const pages = new THREE.Mesh(roundedBox(W, 0.026, D, 0.01, 2), mat('paper'));
    pages.position.set((k * W) / 2, 0.02, 0);
    half.add(cover, pages);
    half.rotation.z = k * 0.2;
    for (const m of [cover, pages]) { m.castShadow = true; }
    g.add(half);
  }
  const leaf = new THREE.Group(), page = new THREE.Mesh(roundedBox(W - 0.01, 0.004, D - 0.01, 0.0015, 1), mat('paper'));
  page.position.x = (W - 0.01) / 2;
  leaf.name = 'leaf';
  leaf.position.y = 0.036;
  leaf.add(page);
  g.add(leaf);
  return g;
}
// Fat books on the corner of the desk: from behind, they are what shows.
function buildStack() {
  const g = new THREE.Group();
  [['screen_blue', 0.055, 0.12], ['screen_amber', 0.045, -0.2], ['led_red', 0.05, 0.32], ['fabric_teal', 0.045, 0.05]].reduce((y, [c, h, turn]) => {
    const cover = new THREE.Mesh(roundedBox(0.2, h, 0.27, 0.012, 2), mat(c)), pages = new THREE.Mesh(roundedBox(0.19, h - 0.018, 0.262, 0.004, 1), mat('paper'));
    pages.position.x = 0.012;
    const b = new THREE.Group();
    b.add(cover, pages);
    b.position.y = y + h / 2;
    b.rotation.y = turn;
    for (const m of [cover, pages]) m.castShadow = true;
    g.add(b);
    return y + h;
  }, 0);
  return g;
}
// otherSide: the stack goes on the other corner of the desk.
export function openBook({ standing = false, otherSide = false } = {}) {
  const g = new THREE.Group(), book = (bookModel ??= buildBook()).clone();
  // Held up in front of them, tipped towards their face. Someone sitting has their hips higher.
  book.position.set(0, standing ? 0.64 : 0.8, 0.33);
  book.rotation.x = -0.85;
  book.scale.setScalar(1.3);
  book.name = 'book';
  g.add(book);
  if (standing) return g;
  const stack = (stackModel ??= buildStack()).clone();
  stack.name = 'bookstack';
  stack.position.set(otherSide ? 0.47 : -0.47, 0.63, 0.36);
  stack.scale.setScalar(1.35);
  g.add(stack);
  return g;
}
const TURN_EVERY = 2.6, TURN_S = 0.5, LIE = 0.22;
// The reader turns a page now and then, from their right to their left.
export function turnPages(book, t) {
  const k = Math.min(1, (t % TURN_EVERY) / TURN_S), e = k * k * (3 - 2 * k);
  const leaf = book.getObjectByName('leaf');
  leaf.rotation.z = PI - LIE - e * (PI - 2 * LIE);
  // A page curls on its way over; at full length it would stand up into the reader's face.
  leaf.scale.x = 1 - 0.7 * Math.sin(PI * e);
}

// The bag and the band round it: along, up, across, and how far the edges are rounded. Their middle hangs
// BAG_DOWN under the hand.
const BAG_BODY = [0.34, 0.2, 0.17, 0.06], BAG_BAND = [0.05, 0.205, 0.176, 0.02], BAG_DOWN = 0.2;
function buildBag() {
  const g = new THREE.Group(), body = new THREE.Mesh(roundedBox(...BAG_BODY, 4), mat('fabric_terracotta'));
  body.position.y = -BAG_DOWN;
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.012, 6, 16, PI), mat('wood_walnut'));
  strap.position.y = -0.105;
  const band = new THREE.Mesh(roundedBox(...BAG_BAND, 2), mat('wood_walnut'));
  band.position.y = -BAG_DOWN;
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
// The height of its lowest point as it hangs now, tilted or not. A rounded box reaches as far down as
// a box smaller by the rounding, and the rounding itself.
export function bagLowest(bag) {
  const m = bag.matrixWorld.elements, scale = Math.hypot(m[1], m[5], m[9]);
  const reach = ([along, up, across, r]) => Math.abs(m[9]) * (along / 2 - r) + Math.abs(m[5]) * (up / 2 - r) + Math.abs(m[1]) * (across / 2 - r) + scale * r;
  return m[13] - m[5] * BAG_DOWN - Math.max(reach(BAG_BODY), reach(BAG_BAND));
}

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
