// Somebody low on Energy at their desk: what their body does by turns, and the cups that pile up beside them.
// Big shapes rather than small ones, so they stand out from the typists around them at normal zoom,
// also from behind.
import * as THREE from 'three';
import { roundedCylinder } from './prims.js';
import { mat } from './materials.js';
import { solidHits } from './solid-hits.js';

const TURNS = { prop: 5, nod: 3.6, start: 0.9, stretch: 4.2 };   // seconds each, in this order
export const ROUND_S = Object.values(TURNS).reduce((a, b) => a + b, 0);
const ease = (k) => { const x = Math.max(0, Math.min(1, k)); return x * x * (3 - 2 * x); };

// The turn someone is in, and how far through it (0 to 1).
export function tiredTurn(t, phase = 0) {
  let left = (t + (phase / (Math.PI * 2)) * ROUND_S) % ROUND_S;
  for (const [turn, s] of Object.entries(TURNS)) {
    if (left < s) return { turn, k: left / s, s: left };
    left -= s;
  }
  return { turn: 'prop', k: 0, s: 0 };
}

// `reach` is the shoulder angle that puts a seated hand on the keys.
export function tiredPose(out, t, phase, reach) {
  const { turn, k, s } = tiredTurn(t, phase);
  if (turn === 'prop') {
    // Tipped well over onto one elbow, away from the cups, with the chin in that hand; the other hand
    // types in short bursts.
    const typing = Math.sin(s * 1.9) > -0.1 ? Math.abs(Math.sin(t * 9)) * 0.06 : 0;
    Object.assign(out, { bodyZ: -0.05, lean: 0.26, tip: 0.3, headX: 0.16, headZ: 0.3, armRX: -1.85, armRZ: -0.68, armLX: reach - 0.4 - typing, armLZ: 0.44 });
  } else if (turn === 'nod') {
    // Going under a little at a time, sideways as much as forward, catching it once on the way. The hands
    // slide apart as the head comes down between them.
    const down = ease(k * 1.15) - 0.35 * Math.max(0, Math.sin((k - 0.4) * Math.PI / 0.2)) * (k > 0.4 && k < 0.6 ? 1 : 0);
    Object.assign(out, { bodyZ: -0.05, lean: 0.12 + down * 0.22, tip: down * 0.22, headX: 0.1 + down * 0.38, headZ: down * 0.26, armLX: reach - 0.3 + down * 0.26, armRX: reach - 0.3 + down * 0.26, armLZ: 0.22 + down * 0.8, armRZ: -0.22 - down * 0.8 });
  } else if (turn === 'start') {
    // Awake with a jolt, then a shake of the head.
    const jolt = 1 - ease(k * 1.6), shake = Math.sin(s * 22) * ease((k - 0.3) * 4) * (1 - ease((k - 0.75) * 4));
    Object.assign(out, { bodyY: out.bodyY + jolt * 0.05, bodyZ: -0.05, lean: 0.16 - 0.08 * jolt, headX: -0.06 * jolt, headY: out.headY + shake * 0.4, armLX: reach - 0.3 - jolt * 0.2, armRX: reach - 0.3 - jolt * 0.2, armLZ: 0.25 + jolt * 0.7, armRZ: -0.25 - jolt * 0.7 });
  } else {
    // A long yawn with both arms up in a wide V, past the sides of the head, which tips back and sways.
    // The arms open sideways before they rise and close last, so the hands never pass through the desk.
    const up = ease(k * 4.2) * (1 - ease((k - 0.84) * 6.5));
    Object.assign(out, { bodyZ: -0.05, lean: 0.16, headX: 0.1 - up * 0.34, headZ: Math.sin(s * 1.9) * 0.12 * up, armLX: (reach - 0.45) * (1 - up ** 4), armRX: (reach - 0.45) * (1 - up ** 4), armLZ: 0.18 - up * 2.1, armRZ: -0.18 + up * 2.1 });
  }
  return out;
}

const CUP_H = 0.15, CUP_R = 0.06;   // a cup's height, and its widest at the foot
const CUPS_MIN = 4, CUPS_MAX = 7;
// The less Energy, the taller the stack: from four cups at the limit to seven with none left.
export const cupsFor = (energy, limit) => CUPS_MIN + Math.round((CUPS_MAX - CUPS_MIN) * Math.max(0, Math.min(1, 1 - energy / limit)));

const models = new Map();   // cups in the stack -> the model; copies share its geometry
let cupModel = null;
function cup() {
  if (!cupModel) {
    cupModel = new THREE.Group();
    const body = new THREE.Mesh(roundedCylinder(0.066, 0.05, CUP_H, 0.008, 14), mat('paper'));
    const sleeve = new THREE.Mesh(roundedCylinder(0.069, CUP_R, CUP_H * 0.46, 0.004, 14), mat('fabric_terracotta'));
    for (const m of [body, sleeve]) { m.castShadow = true; cupModel.add(m); }
  }
  return cupModel.clone();
}
// A stack that starts straight and gets more crooked with every cup.
function buildCups(n) {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const c = cup(), off = i * 0.018, tilt = i * 0.07;
    c.position.set(Math.sin(i * 2.3) * off, CUP_H * 0.92 * i, -Math.cos(i * 2.3) * off);
    c.rotation.set(Math.sin(i * 1.9) * tilt, 0, Math.cos(i * 2.7) * tilt);
    g.add(c);
  }
  g.name = 'cups';
  return g;
}
// Where the cups stand while someone tired sits at a desk, in the sitter's own frame: behind the screen,
// where a tall stack shows over it from every side and hides nobody's face, or, at a desk with no room
// there (the old eras' partitions), in the far corner, smaller and no taller than leaves the face in sight.
const PLACES = [{ x: 0.18, z: 0.785, most: CUPS_MAX, size: 1.25 }, { x: 0.385, z: 0.605, most: 5, size: 1.05 }];
const LIFT = 0.002;   // a hair of room under the stack
const ray = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0);
function placeAt(desk) {
  const { seat, obj } = desk, c = Math.cos(seat.rotY), s = Math.sin(seat.rotY);
  const top = (x, z) => {
    ray.set(new THREE.Vector3(seat.x + x * c + z * s, 3, seat.z - x * s + z * c), DOWN);
    return solidHits(ray, obj)[0]?.point.y ?? 0;
  };
  for (const p of PLACES) {
    const foot = CUP_R * p.size;
    const y = [[0, 0], [foot, 0], [-foot, 0], [0, foot], [0, -foot]].map(([dx, dz]) => top(p.x + dx, p.z + dz));
    if (Math.min(...y) > 0.4 && Math.max(...y) - Math.min(...y) < 0.02) return { ...p, y: Math.max(...y) + LIFT };
  }
  return null;
}
export function createTiredDesks({ recs, office, isTired, limit }) {
  const cups = new Map();   // person id -> { r, g, n }
  const places = new WeakMap();   // a desk's object -> where cups stand on it, or null
  const placeOf = (r) => {
    const desk = office.current.desks.find((d) => d.id === r.seat);
    if (!desk) return null;
    if (!places.has(desk.obj)) places.set(desk.obj, placeAt(desk));
    return places.get(desk.obj);
  };
  function update() {
    for (const [id, c] of cups) if (recs.get(id) !== c.r) cups.delete(id);
    for (const r of recs.values()) {
      const c = cups.get(r.id);
      const on = isTired(r.staff) && r.goal?.seated && r.mode === 'placed' && r.char.seated && !r.hidden && !r.path.length && !r.temp?.goal && r.staff.training?.program !== 'workshop';
      const place = on ? placeOf(r) : null;
      const n = place ? Math.min(place.most, cupsFor(100 - (r.staff.strain ?? 0), limit)) : 0;
      if (n === (c?.n ?? 0)) continue;
      if (c) { c.g.removeFromParent(); cups.delete(r.id); }
      if (!n) continue;
      if (!models.has(n)) models.set(n, buildCups(n));
      const g = models.get(n).clone();
      g.position.set(place.x, place.y, place.z);
      g.scale.setScalar(place.size);
      r.char.root.add(g);
      cups.set(r.id, { r, g, n });
    }
  }
  return { update };
}
