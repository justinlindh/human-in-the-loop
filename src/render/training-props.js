import * as THREE from 'three';
import { roundedBox } from './prims.js';
import { mat } from './materials.js';

// What someone takes to a course and brings back: a small travel bag, held or set down, and the
// graduate's cap they come home in. For a workshop, a book to read at the desk.

const { PI, hypot, max } = Math;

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

const BAND = { top: 0.155, foot: 0.175, h: 0.1 };   // the cap's band: how wide it is above and below, and how high
function buildCap() {
  const g = new THREE.Group();
  const band = new THREE.Mesh(new THREE.CylinderGeometry(BAND.top, BAND.foot, BAND.h, 20), mat('fabric_navy'));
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

// How the cap sits on a head: straight, and a little crooked once it has been thrown and has come down.
export const CAP_ON = [-0.07, 0, 0], CAP_LANDED = [-0.07, 0.25, 0.12];
const CAP_BACK = -0.01, SUNK = 0.015;       // where it sits on the head, and how far its middle is below the top of the hair
const WIDER = [1, 1.1, 1.2, 1.3];           // how wide its band may be made for the hair
const TAIL = { reach: -0.32, root: -0.2 };   // hair that reaches this far back is a tail: it hangs out behind the cap from here

// How far, in metres, hair at `points` (in the head's own space) comes out through the side of the cap's band,
// for a cap `k` times as wide as it is made, its band `wide` times that, `rest` up the head.
function hairOut(points, { k, wide, rest, turn }) {
  const back = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).invert(), v = new THREE.Vector3();
  let out = 0;
  for (const p of points) {
    v.set(p.x, p.y - rest, p.z - CAP_BACK).applyMatrix4(back);
    if (v.y < -BAND.h / 2 || v.y > BAND.h / 2) continue;
    out = max(out, hypot(v.x, v.z) - k * wide * (BAND.top + (BAND.foot - BAND.top) * (0.5 - v.y / BAND.h)));
  }
  return out;
}

// The cap, sized to the head and hair (or hat) under it, already on: cap.rest is its height there. Hair that
// is wide at the top gets a wider band.
export function putOnCap(char) {
  const box = new THREE.Box3(), inv = new THREE.Matrix4(), to = new THREE.Matrix4(), points = [];
  char.root.updateMatrixWorld(true);
  inv.copy(char.head.matrixWorld).invert();
  char.head.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const { position } = o.geometry.attributes;
    to.multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < position.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(to));
  });
  box.setFromPoints(points);
  const cap = (capModel ??= buildCap()).clone(), k = Math.min(0.46, box.max.x - box.min.x) / 0.4, low = box.max.y - SUNK;
  let near = points.filter((p) => p.y > low - 0.12);
  if (near.some((p) => p.z < TAIL.reach)) near = near.filter((p) => p.z > TAIL.root);
  let best = null;
  for (const wide of WIDER) {
    const out = max(...[CAP_ON, CAP_LANDED].map((turn) => hairOut(near, { k, wide, rest: low, turn })));
    const cost = max(0, out - 0.004) * 10 + (wide - 1) * 0.1;
    if (!best || cost < best.cost) best = { wide, cost };
  }
  cap.scale.set(k, 1, k);
  cap.children[0].scale.set(best.wide, 1, best.wide);
  cap.rest = low;
  cap.position.set(0, cap.rest, CAP_BACK);
  cap.rotation.set(...CAP_ON);
  char.head.add(cap);
  return cap;
}
