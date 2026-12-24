// Somebody low on Energy at their desk: what their body does by turns, and the cups that pile up beside them.
// Big shapes rather than small ones, so they stand out from the typists around them at normal zoom,
// also from behind.
import * as THREE from 'three';
import { roundedCylinder, mergeStatic } from './prims.js';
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

// Sat up for somebody, hands over the keys, from the pose `cur` they were in. The arms come up over the
// desk before they close, as a yawn's do, so the hands never pass through it. Returns whether they are
// clear of the desk, so the chair can turn.
const CLOSED = 0.18, NEARLY = 0.1;   // radians the arms point inwards at the keys, and near enough to that
export function rousedPose(out, cur, reach) {
  const closed = Math.abs(cur.armLZ - CLOSED) < NEARLY && Math.abs(cur.armRZ + CLOSED) < NEARLY;
  const high = reach - 0.45, up = cur.armLX < high + 0.25 && cur.armRX < high + 0.25;
  const armX = closed ? reach - 0.18 : high;
  Object.assign(out, { lean: 0.1, headX: 0, armLX: armX, armRX: armX, armLZ: closed || up ? CLOSED : cur.armLZ, armRZ: closed || up ? -CLOSED : cur.armRZ });
  return closed;
}

const CUP_H = 0.15, CUP_R = 0.06;  // a cup's height, and its widest at the foot
const FOOT_R = 0.05, RIM_R = 0.066;   // a cup's foot, and the rim the next one stands on
const CUPS_MIN = 4, CUPS_MAX = 7;
// The less Energy, the taller the stack: from four cups at the limit to seven at `least`, where they burn out.
export const cupsFor = (energy, limit, least) => CUPS_MIN + Math.round((CUPS_MAX - CUPS_MIN) * Math.max(0, Math.min(1, (limit - energy) / (limit - least))));

const models = new Map();   // cups in the stack -> the model; copies share its geometry
let cupModel = null;
function cup() {
  if (!cupModel) {
    cupModel = new THREE.Group();
    const body = new THREE.Mesh(roundedCylinder(RIM_R, FOOT_R, CUP_H, 0.008, 14), mat('paper'));
    const sleeve = new THREE.Mesh(roundedCylinder(0.069, CUP_R, CUP_H * 0.46, 0.004, 14), mat('fabric_terracotta'));
    for (const m of [body, sleeve]) { m.castShadow = true; cupModel.add(m); }
  }
  return cupModel.clone();
}
// How each cup sits on the one below, from the second up: tipped towards x and z (radians), and set down
// that far off its middle the same way (metres). The stack leans well out, away from the screen, and swings
// back, crooked enough to be funny from across the office. Every foot stays on the cup below; a tipped cup
// sinks SINK into the rim, which hides the gap under it.
const TIPS = [[-0.055, 0.213, 0.019], [-0.159, 0.146, 0.004], [-0.078, -0.248, 0.012], [0.102, -0.238, 0.018], [0.054, -0.255, 0.013], [-0.177, -0.191, 0.015]];
const SINK = 0.011;
export function cupStack(n) {
  const at = [new THREE.Matrix4()];
  for (const [tx, tz, off] of TIPS.slice(0, n - 1)) {
    const tip = Math.hypot(tx, tz), x = tx / tip, z = tz / tip;
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(z, 0, -x), tip);
    at.push(at.at(-1).clone().multiply(new THREE.Matrix4().makeRotationFromQuaternion(turn).setPosition(x * off, CUP_H - SINK, z * off)));
  }
  return at;
}
// How each cup but the lowest stands on the one below, in cup sizes unscaled: the share of its foot over
// the rim, and the widest gap under the foot in metres.
export function cupFooting(at) {
  const v = new THREE.Vector3();
  return at.slice(1).map((m, k) => {
    const under = at[k].clone().invert().multiply(m);
    let on = 0, all = 0, gap = 0;
    for (let ring = 1; ring <= 4; ring++) for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, r = (FOOT_R * ring) / 4;
      v.set(Math.cos(a) * r, 0, Math.sin(a) * r).applyMatrix4(under);
      all += ring;
      if (Math.hypot(v.x, v.z) <= RIM_R) on += ring;
      gap = Math.max(gap, v.y - CUP_H);
    }
    return { over: on / all, gap };
  });
}
function buildCups(n) {
  const g = new THREE.Group();
  for (const m of cupStack(n)) {
    const c = cup();
    m.decompose(c.position, c.quaternion, c.scale);
    g.add(c);
  }
  return mergeStatic(g);
}
// Where cups stand on a desk, in the desk's own frame: behind the screen, where a tall stack shows over
// it from every side and hides nobody's face, or, on a desk with no room there (the old eras'
// partitions), in the far corner, smaller and no taller than leaves the face in sight.
const PLACES = [{ x: -0.18, z: -0.605, most: CUPS_MAX, size: 1.25 }, { x: -0.385, z: -0.425, most: 5, size: 1.05 }];
const LIFT = 0.002;   // a hair of room under the stack
const ray = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0);
function placeAt(obj) {
  obj.updateMatrixWorld(true);
  const top = (x, z) => {
    ray.set(new THREE.Vector3(x, 0, z).applyMatrix4(obj.matrixWorld).setY(3), DOWN);
    return solidHits(ray, obj)[0]?.point.y ?? 0;
  };
  for (const p of PLACES) {
    const foot = CUP_R * p.size;
    const y = [[0, 0], [foot, 0], [-foot, 0], [0, foot], [0, -foot]].map(([dx, dz]) => top(p.x + dx, p.z + dz));
    if (Math.min(...y) > 0.4 && Math.max(...y) - Math.min(...y) < 0.02) return { ...p, foot, y: Math.max(...y) + LIFT };
  }
  return null;
}
const places = new WeakMap();   // a desk's object -> its cup spot, or null
// The spot kept for cups on a desk ({ x, z, foot, y, most, size } in the desk's frame), or null: other things
// put on the desk stay off it.
export function cupSpot(obj) {
  if (!places.has(obj)) places.set(obj, placeAt(obj));
  return places.get(obj);
}
// The stacks grow while their owner sits there, and stay when they get up, for as long as they are tired.
export function createTiredDesks({ recs, office, parent, isTired, limit, least }) {
  const cups = new Map();   // person id -> { r, desk, place, g, n }
  // A workshop's books take the desk over.
  const drinking = (r) => isTired(r.staff) && r.staff.training?.program !== 'workshop';
  const atDesk = (r) => r.goal?.seated && r.mode === 'placed' && r.char.seated && !r.hidden && !r.path.length && !r.temp?.goal;
  function update() {
    const desks = office.current.desks;
    for (const [id, c] of cups) {
      if (recs.get(id) === c.r && drinking(c.r) && c.r.seat === c.desk.id && desks.some((d) => d.obj === c.desk.obj)) continue;
      c.g.removeFromParent();
      cups.delete(id);
    }
    for (const r of recs.values()) {
      if (!drinking(r) || !atDesk(r)) continue;
      const desk = desks.find((d) => d.id === r.seat), place = desk && cupSpot(desk.obj);
      if (!place) continue;
      const n = Math.min(place.most, cupsFor(100 - (r.staff.strain ?? 0), limit, least)), had = cups.get(r.id);
      if (had?.n === n) continue;
      had?.g.removeFromParent();
      if (!models.has(n)) models.set(n, buildCups(n));
      const g = models.get(n).clone();
      g.name = 'cups';
      g.userData = { cupsOf: r.id, stack: cupStack(n) };
      g.scale.setScalar(place.size);
      parent.add(g);
      cups.set(r.id, { r, desk, place, g, n });
    }
    for (const { desk: { id, obj }, place, g } of cups.values()) {
      g.visible = !office.waiting?.(id);
      const c = Math.cos(obj.rotation.y), s = Math.sin(obj.rotation.y);
      g.position.set(obj.position.x + c * place.x + s * place.z, obj.position.y + place.y, obj.position.z - s * place.x + c * place.z);
      g.rotation.y = obj.rotation.y;
    }
  }
  return { update };
}
