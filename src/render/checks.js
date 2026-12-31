import * as THREE from 'three';
import { ITEMS } from '../data/items.js';
import { officeShape } from '../data/office.js';
import { footprintCells, frontCells } from '../sim/office.js';
import { crowdMeasure } from './crowd-measure.js';
import { emoteMaterial } from './emotes.js';
import { besideHinge } from './fridge.js';
import { HEART_BEATS, ROCKET_BEATS, TREE_BEATS, TRUST_BEATS } from './ambition-beats.js';
import { solidHits } from './solid-hits.js';
import { ROUND_S, cupFooting } from './tired.js';
import { CARD_GAP_S } from './training-beats.js';
import { ALARM, GOODBYE, RESTS_S, Y2K, askSwoop } from './swoop.js';

// Clipping checks run against the live renderer (dev builds and snaps): people are put in each
// seated or lying pose on real furniture, stepped through the animation, and measured.
//
//   hands:   on a desk, typing hands rest on the surface under them (not below it, not floating)
//   inside:  share of a person's vertices that end up inside the furniture they use
//   reach:   the person's head stays within its own bounds (nothing sticks out of it)
//
// runClipChecks(renderer, state) -> { pass, results: [{ name, pass, ...numbers }] }

const ray = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

// Exact triangle crossing, installed by the clip harness (blender/checks/clip-exact.js): (root,
// meshes, keep) -> the worst share of a mesh part's triangles crossing the meshes. Vertex counts miss
// a thin slab through a head, so a check takes the larger of the two when this is installed.
let exact = null;
export function useExactCross(fn) { exact = fn; }

function charOf(scene, staffId) {
  let root = null;
  scene.traverse((o) => { if (o.userData.staffId === staffId) root = o.parent; });
  return root;
}

function meshes(obj) {
  const out = [];
  obj.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position && !o.isSprite && o.userData.staffId === undefined) out.push(o); });
  return out;
}

// Sample world-space vertices of a character (every `step`th), skipping pick proxies and sprites.
function vertices(root, step = 3, filter = () => true) {
  root.updateMatrixWorld(true);
  const out = [];
  const v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || o.userData.staffId !== undefined || o.material?.transparent || !o.visible || !filter(o)) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += step) out.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).clone());
  });
  return out;
}

// Parity test: a point is inside a closed mesh when a ray from it crosses the surface an odd
// number of times. Furniture is closed enough (boxes, cylinders) for this to hold.
function insideCount(points, targets) {
  const saved = targets.map((m) => m.material.side);
  for (const m of targets) m.material.side = THREE.DoubleSide;
  // Each ray is vertical, so it can only hit a target whose world box spans the point's x and z:
  // the others are left out before raycasting. The box is the geometry's bounding box through the
  // same matrixWorld the raycast reads, padded a hair against rounding. Instanced, skinned and
  // morphing meshes, whose geometry box doesn't bound what is drawn, are always tested.
  const boxes = targets.map((m) => {
    if (m.isInstancedMesh || m.isSkinnedMesh || m.morphTargetInfluences || !m.geometry?.attributes?.position) return null;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    return m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld).expandByScalar(1e-6);
  });
  const near = (p, up) => targets.filter((m, i) => {
    const b = boxes[i];
    return !b || (p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z && (up ? b.max.y >= p.y : b.min.y <= p.y));
  });
  // Inside only if both an upward and a downward ray cross an odd number of surfaces, so open
  // shells (a nap pod canopy, a lamp shade) do not count as solid.
  let n = 0;
  for (const p of points) {
    ray.set(p, UP);
    if (ray.intersectObjects(near(p, true), false).length % 2 === 0) continue;
    ray.set(p, DOWN);
    if (ray.intersectObjects(near(p, false), false).length % 2 === 1) n++;
  }
  targets.forEach((m, i) => { m.material.side = saved[i]; });
  return n;
}

function surfaceBelow(p, targets) {
  ray.set(new THREE.Vector3(p.x, p.y + 0.5, p.z), DOWN);
  const h = ray.intersectObjects(targets, false)[0];
  return h ? h.point.y : null;
}

// What can hide somebody: the office, and the agents' stations, which scenes choose their floor without.
function inTheWay(R) {
  const all = R.office.sightBlockers({ shell: true });
  if (R.agents?.bodies) all.targets.push(R.agents.bodies);
  return all;
}

const isArm = (o) => o.userData.part === 'armL' || o.userData.part === 'armR';
// The body above the hips: legs are meant to sit in chairs and on cushions.
const isUpper = (o) => ['head', 'torso', 'armL', 'armR'].includes(o.userData.part);
const HEAD_C = 0.22;               // head centre above the neck pivot (chibi.py)

function headCentre(root) {
  let head = null;
  root.traverse((o) => { if (!head && o.userData.part === 'head') head = o; });
  return head;
}

// The standard failure detail for an actor at the worst sample: where they stand and face, their
// walk (path, goal, the temp and who set it) and their last lines in the ownership trace.
function actorAt(R, id) {
  const root = charOf(R.scene, id);
  if (!root) return { id };
  return { id, pos: [+root.position.x.toFixed(2), +root.position.z.toFixed(2)], yaw: +root.rotation.y.toFixed(2), walk: R.walkOf?.(id) ?? null, trace: R.trace?.on ? R.trace.lines(600).filter((l) => l.id === id).slice(-8) : [] };
}

export async function runClipChecks(R, S, { frames = 24, dt = 0.07 } = {}) {
  const results = [];
  const scene = R.scene;
  const office = R.office;
  const step = (n) => { for (let i = 0; i < n; i++) R.advance(dt); };

  // 1. Seated desk poses: every sitter, over an animation cycle.
  const desks = office.current.desks;
  for (const d of desks) {
    const s = S.staff.find((p) => R.perks.peek(p.id)?.seat === d.id);
    if (!s) continue;
    const root = charOf(scene, s.id);
    if (!root) continue;
    // Measure only while they sit at the desk: someone off on a break is waited for, and a person
    // who never comes back is a failed check rather than a silently skipped one.
    const away = () => Math.hypot(root.position.x - d.seat.x, root.position.z - d.seat.z) > 0.2 || R.perks.peek(s.id)?.temp;
    for (let i = 0; i < 400 && away(); i++) step(1);
    if (away()) { results.push({ name: `desk:${d.id}`, pass: false, reason: 'never back at the desk' }); continue; }
    const furniture = meshes(d.obj);
    let lowGap = Infinity, highGap = -Infinity, inside = 0, total = 0;
    const byPart = {};
    for (let f = 0; f < frames; f++) {
      step(1);
      const arms = vertices(root, 1, isArm);
      // Hands: the lowest arm points, compared with the surface right under them.
      arms.sort((a, b) => a.y - b.y);
      const low = arms.slice(0, 12);
      for (const p of low) {
        const y = surfaceBelow(p, furniture);
        if (y === null) continue;
        lowGap = Math.min(lowGap, p.y - y);
        highGap = Math.max(highGap, p.y - y);
      }
      if (f % 6 === 0) {
        for (const part of ['head', 'torso', 'armL', 'armR']) {
          const pts = vertices(root, 4, (o) => o.userData.part === part);
          const n = Math.max(insideCount(pts, furniture), exact ? Math.ceil(exact(root, furniture, (o) => o.userData.part === part) * pts.length) : 0);
          inside += n; total += pts.length;
          byPart[part] = (byPart[part] ?? 0) + n;
        }
      }
    }
    const anim = R.perks.peek(s.id)?.temp?.anim ?? (s.strain >= 60 && s.mood !== 'burnout' && s.mood !== 'away' ? 'tired' : { ok: 'typing', coasting: 'slumped', burnout: 'burnout' }[s.mood]);
    const insidePct = total ? (100 * inside) / total : 0;
    // Resting hands sit on the surface: never more than 1 cm into it, and burnout arms lie on the desk.
    const pass = lowGap > -0.012 && insidePct < 1;
    results.push({ name: `desk:${d.id}:${anim}`, pass, handGapMin: +lowGap.toFixed(3), handGapMax: +highGap.toFixed(3), insidePct: +insidePct.toFixed(2), byPart });
  }

  // 2. Heads stay within their own bounds (hair, hats, glasses do not stick out).
  for (const s of S.staff.slice(0, 12)) {
    const root = charOf(scene, s.id);
    const head = root && headCentre(root);
    if (!head) continue;
    head.updateMatrixWorld(true);
    // In the head's own frame (front is +z): nothing sticks out sideways, forward, or up much past
    // the widest designed parts (a headset boom, a cap bill, a beanie pom); long hair down the back is fine.
    let side = 0, front = 0, top = 0;
    const p = head.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      side = Math.max(side, Math.abs(p.getX(i)));
      front = Math.max(front, p.getZ(i));
      top = Math.max(top, p.getY(i) - HEAD_C);
    }
    results.push({ name: `head:${s.id}:${s.appearance?.accessory ?? 'none'}:${s.appearance?.hair}`, pass: side < 0.35 && front < 0.34 && top < 0.36,
      side: +side.toFixed(3), front: +front.toFixed(3), top: +top.toFixed(3) });
  }

  return { pass: results.every((r) => r.pass), results };
}

// Float gap: how far the body hangs above the furniture under it. Any sampled point inside the
// furniture is contact (0); otherwise the smallest drop from a point to the surface below it.
function floatGap(points, targets) {
  const saved = targets.map((m) => m.material.side);
  for (const m of targets) m.material.side = THREE.DoubleSide;
  let gap = Infinity;
  for (const p of points) {
    ray.set(p, UP);
    const up = ray.intersectObjects(targets, false).length;
    ray.set(p, DOWN);
    const down = ray.intersectObjects(targets, false);
    if (up % 2 === 1 && down.length % 2 === 1) { gap = 0; break; }
    if (down.length) gap = Math.min(gap, down[0].distance);
  }
  targets.forEach((m, i) => { m.material.side = saved[i]; });
  return gap;
}

const FLOAT_MAX = 0.03;           // resting on furniture: the body comes within 3 cm of it
const SOFT_SINK = 0.35;           // soft furniture (a beanbag): the body sinks this far below its top
const BED_MAX = 0.11;             // asleep on a bed: the sloping back and each leg come this near it
const ASLEEP = new Set(['lie', 'nap']);

// The largest gap under a sleeper's back or either leg, each measured on its own, so a body propped up
// at one end or across a backrest shows. Glass does not count as something to lie on.
function bedGap(root, furniture) {
  const bed = furniture.filter((m) => ![m.material].flat().every((x) => x.transparent));
  return Math.max(...['torso', 'legL', 'legR'].map((part) => floatGap(vertices(root, 2, (o) => o.userData.part === part), bed)));
}

// Everybody in the office worn out at their desk through one whole round of what they do by turns
// (tired.js): head, body and arms stay out of the desk, the screen and the cups, the arms stay out of
// the head but for a shoulder under long hair or a cheek in a hand (ARM_IN_HAIR), and the cups stand
// on the desk, clear of what is on it, each with its foot on the one below. Somebody asleep on their arms has their head on them, so a nap and
// getting up from one count for the cups only here; the desk cases above measure it against the desk.
// BRUSH is how much of a part may touch the chair's back or the desk's edge: hair, or a coat.
const ARM_IN_HAIR = 0.15, WAKING_S = 0.5, BRUSH = 0.06;
export async function runTiredChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  R.perks.hold = true;
  // Nobody mentors: a mentor's visit would keep them from their own desk for the whole round.
  for (const p of S.staff) { p.mood = 'ok'; p.strain = 100; p.assignment = { type: 'project', targetId: null }; p.menteeId = null; }
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.advance(dt); };
  for (let i = 0; i < 420; i++) frame();   // until everybody has sat down
  const people = R.office.current.desks.flatMap((d) => {
    const s = S.staff.find((p) => R.perks.peek(p.id)?.seat === d.id);
    const root = s && charOf(R.scene, s.id);
    return root ? [{ id: s.id, root, desk: d, furniture: meshes(d.obj), worst: { desk: 0, cups: 0, head: 0 }, cupsIn: 0, cupGap: 0, cups: 0, footing: [], seated: 0, awake: 0 }] : [];
  });
  const part = (names) => (o) => names.includes(o.userData.part);
  const STEP = 4;
  const share = (pts, targets) => (pts.length && targets.length ? insideCount(pts, targets) / pts.length : 0);
  const measure = () => {
    for (const p of people) {
      p.awake = R.perks.peek(p.id)?.temp ? 0 : p.awake + STEP * dt;
      if (Math.hypot(p.root.position.x - p.desk.seat.x, p.root.position.z - p.desk.seat.z) > 0.2) continue;
      p.seated++;
      let stack = null;
      R.scene.traverse((o) => { if (o.userData.cupsOf === p.id) stack = o; });
      const cups = stack ? meshes(stack) : [];
      const heads = []; p.root.traverse((o) => { if (o.isMesh && o.userData.part === 'head' && !o.material?.transparent) heads.push(o); });
      if (stack && stack.userData.stack.length > p.cups) { p.cups = stack.userData.stack.length; p.footing = cupFooting(stack.userData.stack); }
      for (const name of ['head', 'torso', 'armL', 'armR']) {
        const pts = vertices(p.root, 3, part([name]));
        const inDesk = Math.max(share(pts, p.furniture), exact ? exact(p.root, p.furniture, part([name])) : 0);
        if (inDesk > p.worst.desk && p.awake > WAKING_S) { p.worst.desk = inDesk; p.deskBy = name; }
        const inCups = share(pts, cups);
        if (inCups > p.worst.cups) { p.worst.cups = inCups; p.cupsBy = `${name}${p.awake ? '' : ' (nap)'}`; }
        if (name.startsWith('arm') && p.awake > WAKING_S) p.worst.head = Math.max(p.worst.head, share(pts, heads));
      }
      if (!cups.length) continue;
      const pts = cups.flatMap((m) => vertices(m, 2)), foot = Math.min(...pts.map((v) => v.y));
      p.cupsIn = Math.max(p.cupsIn, share(pts, p.furniture));
      // Whatever stands lowest has the desk right under it, not the floor beside it.
      for (const v of pts) if (v.y < foot + 0.01) p.cupGap = Math.max(p.cupGap, v.y - (surfaceBelow(v, p.furniture) ?? 0));
    }
  };
  for (let i = 0; i < ROUND_S / dt; i++) { frame(); if (i % STEP === 0) measure(); }
  const num = (v) => +(100 * v).toFixed(1);
  results.push(await tiredTurns(R, S, people, frame, (p, name) => {
    const pts = vertices(p.root, 3, part([name]));
    return Math.max(share(pts, p.furniture), exact ? exact(p.root, p.furniture, part([name])) : 0);
  }));
  for (const p of people) {
    const over = Math.min(1, ...p.footing.map((f) => f.over)), gap = Math.max(0, ...p.footing.map((f) => f.gap));
    const stands = over > 0.9 && gap < 0.004;
    const pass = p.seated > 0 && p.cups > 0 && stands && p.worst.desk < BRUSH && p.worst.cups < 0.01 && p.worst.head < ARM_IN_HAIR && p.cupsIn < 0.01 && p.cupGap < 0.03;
    results.push({ name: `tired:${p.desk.id}`, pass, cups: p.cups, footOnCupPct: num(over), who: p.id, inDeskPct: num(p.worst.desk), deskBy: p.deskBy, inCupsPct: num(p.worst.cups), cupsBy: p.cupsBy, armInHeadPct: num(p.worst.head), cupsInDeskPct: num(p.cupsIn), cupGapM: +p.cupGap.toFixed(3), samples: p.seated });
  }
  return results;
}

// Tired people told something by a colleague on their left and then by one on their right: turning in the
// chair and back, they keep their head, body and arms out of their own desk.
async function tiredTurns(R, S, people, frame, inDesk) {
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const home = (p) => R.perks.peek(p.id)?.temp == null && Math.hypot(p.root.position.x - p.desk.seat.x, p.root.position.z - p.desk.seat.z) < 0.2;
  let worst = 0, worstWho = null, turns = 0, turned = 0, lines = 0;
  for (const side of [1, -1]) for (const p of people) {
    const off = (o) => wrap(Math.atan2(o.desk.seat.x - p.desk.seat.x, o.desk.seat.z - p.desk.seat.z) - p.desk.seat.rotY);
    const by = people.find((o) => o !== p && off(o) * side > 0.6);
    if (!by) continue;
    for (let i = 0; i < 300 && !home(p); i++) frame();
    R.handleEvents([{ type: 'say', id: `tired-turn-${lines++}`, week: S.week, staffId: by.id, toId: p.id, text: 'Did you sleep here?' }], S);
    let most = 0;
    for (let i = 0; i < 135; i++) {
      frame();
      if (!home(p)) break;   // nodded off: measured with the naps
      most = Math.max(most, Math.abs(wrap(p.root.rotation.y - p.desk.seat.rotY)));
      if (i % 2 || (most < 0.05)) continue;
      for (const name of ['head', 'torso', 'armL', 'armR']) {
        const v = inDesk(p, name);
        if (v > worst) { worst = v; worstWho = `${p.id} (${name}) at ${p.desk.id}, ${(i / 30).toFixed(1)} s after the line`; }
      }
    }
    turns++;
    if (most > 0.3) turned++;
  }
  return { name: 'tired:turned', pass: turned > people.length && worst < BRUSH, lines: turns, turned, inDeskPct: +(100 * worst).toFixed(1), worstWho };
}

// A sleeper on each bed at every turn. Beds go up one at a time on the same tiles.
export async function runBedChecks(R, S, { x = 4, y = 9 } = {}) {
  const results = [], placed = S.office.placed;
  for (const level of [2, 3]) for (const rot of [0, 1, 2, 3]) {
    const id = `bed_${level}_${rot}`;
    S.office.placed = [...placed, { id, itemId: 'nap_pod', level, x, y, rot }];
    for (let i = 0; i < 10; i++) { R.sync(S); R.advance(1 / 30); }
    results.push(...(await runPerkChecks(R, S, [{ id, label: `bed:nap_pod-${level}-turn${rot}` }], { first: results.length })).results);
  }
  S.office.placed = placed;
  R.sync(S);
  return results;
}

// Furniture poses: send one person to each item and measure how much of them sinks into it.
// Items with soft: true may swallow the body; only the head must stay clear, and the body must sink.
export async function runPerkChecks(R, S, items, { settle = 12, frames = 12, dt = 0.1, first = 0 } = {}) {
  const results = [];
  const staff = S.staff.filter((p) => p.mood !== 'away').map((p) => p.id);
  let k = first;
  for (const { id, slot = 0, nap = false, soft = false, label } of items) {
    const who = staff[k++ % staff.length];
    if (!R.perks.send([who], id, { dur: 60, slot, nap })) { results.push({ name: label, pass: false, reason: 'not sent' }); continue; }
    const e = R.office.placed.get(id);
    const root = charOf(R.scene, who);
    const furniture = meshes(e.obj);
    // The approach: nothing of the body goes through the item on the walk there, and getting onto
    // it (the slide from its front) keeps the upper body out of it.
    let walkIn = 0, enterIn = 0;
    for (let i = 0; i < 400 && R.perks.peek(who)?.path; i++) {
      R.advance(0.1);
      const pts = vertices(root, 6);
      walkIn = Math.max(walkIn, insideCount(pts, furniture) / pts.length);
    }
    for (let i = 0; i < 10; i++) {
      R.advance(0.08);
      const pts = vertices(root, 6, isUpper);
      enterIn = Math.max(enterIn, insideCount(pts, furniture) / pts.length);
    }
    for (let i = 0; i < settle; i++) R.advance(dt);
    let inside = 0, total = 0, headIn = 0, headTotal = 0, gap = 0, low = Infinity;
    const headHits = {};
    const top = new THREE.Box3().setFromObject(e.obj).max.y;
    for (let f = 0; f < frames; f++) {
      R.advance(dt);
      const body = vertices(root, 4);
      gap = Math.max(gap, floatGap(body, furniture));
      for (const p of body) low = Math.min(low, p.y);
      const pts = vertices(root, 4, isUpper);
      inside += insideCount(pts, furniture);
      total += pts.length;
      const head = headCentre(root);
      if (head) {
        const hp = vertices(head.parent, 3);
        const frameHits = [];
        headIn += Math.max(insideCount(hp, furniture), exact ? Math.ceil(exact(head.parent, furniture, undefined, frameHits) * hp.length) : 0);
        for (const h of frameHits) { const k = `${h.part} x ${h.target}`; const cur = headHits[k] ?? { frames: 0, maxPct: 0 }; cur.frames++; cur.maxPct = Math.max(cur.maxPct, +(100 * h.frac).toFixed(1)); headHits[k] = cur; }
        headTotal += hp.length;
      }
    }
    const pct = total ? (100 * inside) / total : 0;
    const headPct = headTotal ? (100 * headIn) / headTotal : 0;
    const sunk = top - low;
    const bed = ASLEEP.has(R.perks.peek(who)?.temp?.anim) ? bedGap(root, furniture) : null;
    const pass = headPct < 1 && gap < FLOAT_MAX && (bed === null || bed < BED_MAX) && (soft ? sunk > SOFT_SINK : pct < 2) && walkIn === 0 && (soft || enterIn < 0.05);
    results.push({ name: label, anim: R.perks.peek(who)?.temp?.anim, pass, insidePct: +pct.toFixed(2), headInsidePct: +headPct.toFixed(2),
      floatGap: +gap.toFixed(3), ...(bed === null ? {} : { bedGap: +bed.toFixed(3) }), walkInsidePct: +(100 * walkIn).toFixed(2), enterUpperInsidePct: +(100 * enterIn).toFixed(2),
      ...(!pass && Object.keys(headHits).length ? { who, look: S.staff.find((p) => p.id === who)?.look, headHits } : {}), ...(soft ? { sunkBelowTop: +sunk.toFixed(2) } : {}) });
  }
  return { pass: results.every((r) => r.pass), results };
}

// Music night: during the dance no dancer's body is inside any furniture or another dancer's space,
// and once the break ends everyone is back at their desk.
export async function runDanceCheck(R, S, genre, { dt = 1 / 30 } = {}) {
  const ids = S.staff.map((p) => p.id);
  R.handleEvents([{ type: 'incentive', staffId: ids[0], reward: 'music_night', genre, dancers: ids.slice(1, 4) }], S);
  const d = R.incentives?.dance;
  const dancers = (d?.dancers ?? ids.slice(0, 4)).map((id) => charOf(R.scene, id)).filter(Boolean);
  const furniture = [];
  for (const e of R.office.placed.values()) furniture.push(...meshes(e.obj));
  let inside = 0, total = 0, minGap = Infinity;
  for (let f = 0; f < 18 * 30; f++) {
    R.advance(dt);
    if (f < 120 || f > 440 || f % 15) continue;
    for (const root of dancers) {
      const pts = vertices(root, 8);
      inside += insideCount(pts, furniture);
      total += pts.length;
    }
    for (let i = 0; i < dancers.length; i++) for (let j = i + 1; j < dancers.length; j++) {
      minGap = Math.min(minGap, Math.hypot(dancers[i].position.x - dancers[j].position.x, dancers[i].position.z - dancers[j].position.z));
    }
  }
  const desks = R.office.current.desks;
  const involved = new Set([...(d?.dancers ?? []), ...(d?.crowd ?? [])]);
  const notBack = () => S.staff.filter((p) => involved.has(p.id)).filter((p) => {
    const seat = R.perks.peek(p.id)?.seat;
    const desk = desks.find((x) => x.id === seat);
    const root = charOf(R.scene, p.id);
    return desk && root && Math.hypot(root.position.x - desk.seat.x, root.position.z - desk.seat.z) > 0.2;
  }).map((p) => p.id);
  // Give the walk home up to 30 s (a water break on the way back is allowed).
  for (let i = 0; i < 900 && notBack().length; i++) R.advance(dt);
  const away = notBack();
  const insidePct = total ? (100 * inside) / total : 0;
  return { name: `dance:${genre}`, pass: dancers.length >= 4 && insidePct < 0.5 && minGap > 0.55 && away.length === 0,
    dancers: dancers.length, insidePct: +insidePct.toFixed(2), minGap: +minGap.toFixed(2), notBackAtDesk: away };
}

// Walking among furniture (issue #134):
//   dropOnWalk: a desk placed across someone's walk; they re-path and never pass through it.
//   dropOnStand: a desk placed where someone stands; they step out of it.
//   walkers: over a stretch of normal office life, nobody's body (arms aside) enters furniture other
//            than their own desk or the item they are getting on or off.
//   use:<item>: someone using a counter or wall item stands within USE_MAX of its front, inside nothing.
const USE_MAX = 0.45;
// arms: false leaves out swinging arms (a walker's arm may brush an edge they walk past).
// Whether a mesh shows: it and every group above it up to `root` are visible.
function shown(o, root) {
  for (let p = o; p && p !== root; p = p.parent) if (!p.visible) return false;
  return true;
}
function bodyInside(root, targets, arms = true) {
  const keep = (o) => shown(o, root) && (arms || !isArm(o));
  const pts = vertices(root, 8, keep);
  const v = pts.length ? insideCount(pts, targets) / pts.length : 0;
  return exact ? Math.max(v, exact(root, targets, keep)) : v;
}
// Test hooks for the clip harness's planted controls.
export const probe = { insideCount, vertices, bodyInside, meshes };
// The id of the placed desk whose centre is nearest (x, z).
function nearestDesk(R, x, z) {
  let best = null, d = Infinity;
  for (const e of R.office.placed.values()) {
    if (!/desk/.test(e.itemId ?? '')) continue;
    const p = e.obj.getWorldPosition(new THREE.Vector3()), k = Math.hypot(p.x - x, p.z - z);
    if (k < d) { d = k; best = e.id; }
  }
  return best;
}
function furnitureOf(R, skip = new Set()) {
  const out = [];
  for (const e of R.office.placed.values()) if (!skip.has(e.id)) out.push(...meshes(e.obj));
  return out;
}

// Nothing stays in mid-air when the camera turns and a near wall is cut away. The office is hung with
// everything there is: the era's pieces, wall props, the rival's dartboard, and a wall board on every
// wall. In each of the four views, whatever is up high against a cut-away wall and has nothing under it
// fails; what hangs on the walls still standing has to show.
export async function runCutawayChecks(R, S) {
  const results = [], L = () => R.office.current.L;
  const step = (n) => { for (let i = 0; i < n; i++) { R.sync(S); R.render(1 / 30, { draw: false }); } };
  const { footprint, placedTransform } = await import('./layout.js');
  const WALLS = { x: [-1, 0], z: [0, -1], px: [1, 0], pz: [0, 1] };
  S.rival = { name: 'Mockly', status: 'active', logoColor: '#4f8cff' };
  S.pendingDecision = null;
  S.office.props = ['photo_lake', 'war_skull', 'mug_typo'].map((prop, i) => ({ id: `hung_${i}`, prop, x: i % 2 ? 0 : 3, y: i % 2 ? 3 : 0, since: S.week, until: { weeks: 99 } }));
  step(1);
  const grid = L().grid, boards = {};
  S.office.placed = S.office.placed.filter((p) => p.itemId === 'desk').slice(0, 2);
  for (const rot of [0, 1, 2, 3]) {
    // Against the wall behind it, at the far end of it.
    const f = footprint('whiteboard_wall', rot), back = placedTransform(L(), { itemId: 'whiteboard_wall', x: 0, y: 0, rot }).rotY;
    const key = Object.keys(WALLS).find((k) => -Math.sin(back) * WALLS[k][0] - Math.cos(back) * WALLS[k][1] > 0.5);
    const x = key === 'x' ? 0 : key === 'px' ? grid.w - f.w : grid.w - f.w - 1, y = key === 'z' ? 0 : key === 'pz' ? grid.h - f.h : grid.h - f.h - 1;
    boards[key] = `hung_board_${key}`;
    S.office.placed.push({ id: boards[key], itemId: 'whiteboard_wall', level: rot % 2 ? 3 : 2, x, y, rot });
  }
  S.office.placed.push({ id: 'standing_board', itemId: 'whiteboard', level: 1, x: 4, y: 4, rot: 0 });
  // A coffee bar stands on the floor, but its shelf of cups hangs on the wall behind it: against the
  // back wall, and one out in the room with nothing to hang it on.
  if (grid.w > 8) S.office.placed.push({ id: 'bar_wall', itemId: 'espresso', level: 3, x: 3, y: 0, rot: 0 }, { id: 'bar_room', itemId: 'espresso', level: 3, x: 6, y: 5, rot: 0 });
  step(90);
  const shelfUp = (id) => R.office.placed.get(id).hung.some((m) => m.visible || m.userData.drawnByBatch);
  const barsRight = () => !(grid.w > 8) || (shelfUp('bar_wall') === R.office.current.walls.z.visible && !shelfUp('bar_room') && shown(R.office.placed.get('bar_wall').obj));

  const box = new THREE.Box3();
  const shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  // High things within reach of a wall, by wall: [name, ...]; `drawnByBatch` meshes show through the batch.
  const highBy = () => {
    const cur = R.office.current, out = { x: [], z: [], px: [], pz: [] };
    cur.root.updateMatrixWorld(true);
    const skip = new Set([cur.furniture, cur.ceiling, ...Object.values(cur.walls)]);
    const boardIds = new Set(Object.values(boards));
    // A thing whose lowest part is near the floor stands on it (a column, the water heater). The era's
    // group also holds the low bands, so its pieces count one by one.
    const stands = (o) => o.name !== 'era' && box.setFromObject(o).min.y < 0.5;
    const visit = (o) => {
      if (!o.visible && !o.userData.drawnByBatch) return;
      if (o.isMesh && o.geometry?.attributes?.position) {
        box.setFromObject(o);
        // How far its face toward the room is from each wall: it hangs on the nearest.
        const reach = (k) => { const [ox, oz] = WALLS[k], half = (ox ? L().W : L().D) / 2; return ox + oz > 0 ? half - (ox ? box.min.x : box.min.z) : half + (ox ? box.max.x : box.max.z); };
        if (!box.isEmpty() && box.min.y > 1.02) {
          const k = Object.keys(WALLS).reduce((a, b) => (reach(b) < reach(a) ? b : a));
          if (reach(k) < 0.5) out[k].push(`${o.name || o.parent?.name || o.type}/${[].concat(o.material)[0]?.name ?? ''}@${box.min.toArray().map((v) => v.toFixed(1))}`);
        }
      }
      for (const c of o.children) visit(c);
    };
    for (const c of cur.root.children) if (!skip.has(c) && !stands(c)) visit(c);
    for (const e of R.office.placed.values()) if (boardIds.has(e.id) && shown(e.obj)) out[e.id.slice('hung_board_'.length)].push(e.id);
    return out;
  };
  for (let turn = 0; turn < 4; turn++) {
    const cur = R.office.current, high = highBy();
    const down = Object.keys(WALLS).filter((k) => !cur.walls[k].visible), up = Object.keys(WALLS).filter((k) => cur.walls[k].visible);
    const floating = down.flatMap((k) => high[k].map((n) => `${k}:${n}`));
    // The two decorated walls carry several things each, the others only their board.
    const missing = up.filter((k) => high[k].length < (k === 'x' || k === 'z' ? 2 : 1));
    const standing = shown(R.office.placed.get('standing_board').obj);
    const bars = barsRight();
    results.push({ name: `cutaway:view-${turn}`, pass: down.length === 2 && !floating.length && !missing.length && standing && bars, down, floating, missing, standing, bars, hangs: Object.fromEntries(up.map((k) => [k, high[k].length])) });
    if (turn === 2) {
      // Build mode brings the boards back to be found; without it a click where one hangs misses it.
      const id = boards[down[0]], e = R.office.placed.get(id);
      R.setBuildMode({ select: true }); step(3);
      const inBuild = shown(e.obj), at = R.screenRectOf({ kind: 'item', id });
      R.setBuildMode(null); step(3);
      const hit = at ? R.pick(at.left + at.width / 2, at.top + at.height / 2) : null;
      results.push({ name: 'cutaway:build-mode', pass: inBuild && !shown(e.obj) && !!hit && hit.id !== id, inBuild, hidden: !shown(e.obj), clicked: hit?.id ?? null });
      R.firstPerson.walk(); step(3);
      const all = highBy(), gone = Object.keys(WALLS).filter((k) => !all[k].length);
      R.firstPerson.exit(); step(3);
      results.push({ name: 'cutaway:first-person', pass: !gone.length, gone });
    }
    R.rotateView(1); step(60);
  }
  if (grid.w >= 12) results.push(...tallChecks(R, S, { step, shown }), ...crewChecks(R, S, { step }), ...boardChecks(R, S, { step }), ...partChecks(R, S, { step }), ...await pieceChecks(R, S, { step }));
  return results;
}

// People at work at a wall-sized board out in the room. In every view nothing solid of the board stands
// between the camera and their hands or faces; it gives way in the views from behind only, never in build
// mode, and is whole again once they have gone. A camera shot being planned counts it as solid throughout.
function boardChecks(R, S, { step }) {
  const results = [], ray = new THREE.Raycaster(), dir = new THREE.Vector3(), keep = { staff: S.staff, placed: S.office.placed };
  S.office.props = [];
  S.staff = S.staff.slice(0, 4).map((p) => ({ ...p, mood: 'ok', strain: 0, remote: false, deskId: null, assignment: { type: 'hardProblem', targetId: null } }));
  S.office.placed = [{ id: 'seen_board', itemId: 'whiteboard_wall', level: 3, x: 6, y: 5, rot: 0 }];
  step(1100);
  const e = R.office.placed.get('seen_board'), there = (m) => m.visible || m.userData.drawnByBatch;
  const whole = () => e.panel.meshes.every(there);
  for (let turn = 0; turn < 4; turn++) {
    const hidden = [], front = new THREE.Vector3(0, 0, 1).applyQuaternion(e.obj.quaternion);
    R.office.current.root.updateMatrixWorld(true);
    R.camera.updateMatrixWorld(true);
    R.camera.getWorldDirection(dir).negate();
    const behind = front.dot(dir) < 0, solid = e.obj.children.filter((m) => m.isMesh && there(m)), was = solid.map((m) => m.visible);
    const at = S.staff.map((p) => charOf(R.scene, p.id)?.position).filter((p) => p && p.distanceTo(e.obj.position) < 2.6);
    for (const m of solid) m.visible = true;
    at.forEach((p, i) => { for (const h of [0.6, 0.95, 1.15]) { ray.set(new THREE.Vector3(p.x, h, p.z), dir); if (ray.intersectObjects(solid, false).length) hidden.push(`${i}@${h}`); } });
    solid.forEach((m, k) => { m.visible = was[k]; });
    // A shot being planned counts the board as solid in either state.
    const { targets, drawn } = inTheWay(R), middle = e.obj.localToWorld(e.panel.box.getCenter(new THREE.Vector3()));
    ray.set(middle.addScaledVector(front, 0.6), front.clone().negate());
    const blocks = solidHits(ray, targets).some((h) => h.distance < 1.2 && drawn(h.object) && e.panel.meshes.includes(h.object));
    const out = { behind, whole: whole(), at: at.length, hidden, blocks };
    results.push({ name: `cutaway:board-${turn}`, pass: at.length >= 3 && !hidden.length && blocks && out.whole === !behind, ...out });
    if (behind && !results.some((r) => r.name === 'cutaway:board-build')) {
      R.setBuildMode({ select: true }); step(3);
      const inBuild = whole();
      R.setBuildMode(null); step(60);
      results.push({ name: 'cutaway:board-build', pass: inBuild && !whole(), inBuild, after: !whole() });
      S.staff = S.staff.map((p) => ({ ...p, remote: true })); step(600);
      const left = whole();
      S.staff = S.staff.map((p) => ({ ...p, remote: false })); step(1100);
      results.push({ name: 'cutaway:board-left', pass: left && !whole(), left });
    }
    R.rotateView(1); step(60);
  }
  S.staff = keep.staff; S.office.placed = keep.placed; step(60);
  return results;
}

// People at the big screens of a NOC and a monitoring wall out in the room, at both levels that have them. In
// the views from behind, the screens give way to a see-through sheet and nothing solid of the item stands
// between the camera and anyone's hands or face; from the front, in build mode and once everybody has gone
// they are whole.
function crewChecks(R, S, { step }) {
  const results = [], ray = new THREE.Raycaster(), dir = new THREE.Vector3(), keep = { staff: S.staff, placed: S.office.placed, ops: S.ops, outage: S.outage };
  const there = (m) => m.visible || m.userData.drawnByBatch, sheets = () => R.office.current.sheets.mesh.count;
  S.office.props = []; S.outage = null; S.ops = { ...S.ops, noc: 'humans' };
  const crew = S.staff.slice(0, 5).map((p, i) => ({ ...p, mood: 'ok', strain: 0, remote: false, deskId: null, assignment: { type: i < 2 ? 'security' : 'oversight', targetId: null } }));
  for (const level of [2, 3]) {
    S.staff = crew;
    S.office.placed = [{ id: `crew_noc${level}`, itemId: 'noc', level, x: 2, y: 4, rot: 0 }, { id: `crew_wall${level}`, itemId: 'monitoring_wall', level, x: 7, y: 4, rot: 0 }];
    step(1100);
    const entries = S.office.placed.map((p) => R.office.placed.get(p.id)), whole = (e) => e.panel.meshes.every(there);
    let tried = false;
    for (let turn = 0; turn < 4; turn++) {
      const wrong = [], hidden = [], at = [];
      let up = 0;
      R.office.current.root.updateMatrixWorld(true);
      R.camera.updateMatrixWorld(true);
      R.camera.getWorldDirection(dir).negate();
      const behind = new THREE.Vector3(0, 0, 1).applyQuaternion(entries[0].obj.quaternion).dot(dir) < 0;
      for (const e of entries) {
        if (whole(e)) up++; else if (!behind) wrong.push(e.id);
        const people = S.staff.map((p) => charOf(R.scene, p.id)?.position).filter((p) => p && p.distanceTo(e.obj.position) < 1.9);
        at.push(people.length);
        const solid = e.hung.filter(there), was = solid.map((m) => m.visible);
        for (const m of solid) m.visible = true;
        people.forEach((p, i) => { for (const h of [0.6, 0.95, 1.15]) { ray.set(new THREE.Vector3(p.x, h, p.z), dir); if (ray.intersectObjects(solid, false).length) hidden.push(`${e.id}/${i}@${h}`); } });
        solid.forEach((m, k) => { m.visible = was[k]; });
      }
      // One that nobody is hidden by stays up; of two with people at them, at least one hides somebody.
      const drawn = sheets(), given = entries.length - up;
      results.push({ name: `cutaway:screens-l${level}-${turn}`, pass: at.every((n) => n > 0) && !wrong.length && !hidden.length && given > 0 === behind && drawn === given * 4, behind, at, up, wrong, hidden, sheets: drawn });
      if (behind && !tried) {
        tried = true;
        R.setBuildMode({ select: true }); step(3);
        const inBuild = entries.every(whole);
        R.setBuildMode(null); step(60);
        const after = entries.every(whole);
        S.staff = crew.map((p) => ({ ...p, remote: true })); step(900);
        const left = entries.every(whole) && !sheets();
        S.staff = crew; step(1100);
        results.push({ name: `cutaway:screens-l${level}-whole`, pass: inBuild && !after && left, inBuild, after, left });
      }
      R.rotateView(1); step(60);
    }
  }
  Object.assign(S, { staff: keep.staff, ops: keep.ops, outage: keep.outage }); S.office.placed = keep.placed; step(60);
  return results;
}

// What the company is for (ambition.js), finished and out in the room, with somebody at a desk on each of its four
// corners. In every view nothing solid of it stands between the camera and a face, its foot stays, and the heart
// faces the camera. It is whole in build mode and once everybody has gone.
async function pieceChecks(R, S, { step }) {
  const { PIECE, ambitionModels } = await import('./ambition.js'), { loadModels } = await import('./models.js');
  const results = [], ray = new THREE.Raycaster(), dir = new THREE.Vector3(), keep = { staff: S.staff, placed: S.office.placed, ambition: S.ambition };
  const there = (m) => m.visible || m.userData.drawnByBatch;
  const desks = [[4, 2, 0], [7, 2, 0], [4, 6, 2], [7, 6, 2]].map(([x, y, rot], i) => ({ id: `piece_desk${i}`, itemId: 'desk', level: 1, x, y, rot }));
  const crew = S.staff.slice(0, 4).map((p, i) => ({ ...p, mood: 'ok', strain: 0, remote: false, deskId: desks[i].id, assignment: { type: 'idle', targetId: null } }));
  S.office.props = [];
  for (const id of ['people', 'growth', 'trust', 'craft']) {
    S.ambition = { id, stage: 3, finished: [], steps: [] };
    await loadModels(ambitionModels(S));
    S.staff = crew;
    S.office.placed = [...desks, { id: `piece_${id}`, itemId: PIECE, level: 1, x: 5, y: 4, rot: 0 }];
    step(1100);
    const e = R.office.placed.get(`piece_${id}`), whole = () => e.panel.meshes.every(there), wrong = [], gave = [];
    let build = null;
    for (let turn = 0; turn < 4; turn++) {
      R.office.current.root.updateMatrixWorld(true);
      R.camera.updateMatrixWorld(true);
      R.camera.getWorldDirection(dir).negate();
      const solid = e.panel.meshes.filter(there), was = solid.map((m) => m.visible);
      for (const m of solid) m.visible = true;
      for (const p of crew) {
        const at = charOf(R.scene, p.id)?.position;
        if (!at || at.distanceTo(e.obj.position) > 3.2) { wrong.push(`${turn}: ${p.id} is not there`); continue; }
        ray.set(new THREE.Vector3(at.x, 0.95, at.z), dir);
        if (ray.intersectObjects(solid, false).length) wrong.push(`${turn}: hides ${p.id}`);
      }
      solid.forEach((m, k) => { m.visible = was[k]; });
      if (!whole()) gave.push(turn);
      if (!e.obj.children.some((m) => m.isMesh && !e.panel.meshes.includes(m) && there(m))) wrong.push(`${turn}: no foot`);
      const heart = e.obj.getObjectByName('piece_heart');
      if (heart && new THREE.Vector3(0, 0, 1).transformDirection(heart.matrixWorld).dot(dir.clone().setY(0).normalize()) < 0.99) wrong.push(`${turn}: turned away`);
      if (!whole() && build === null) {
        R.setBuildMode({ select: true }); step(3);
        build = whole();
        R.setBuildMode(null); step(60);
      }
      R.rotateView(1); step(60);
    }
    S.staff = crew.map((p) => ({ ...p, remote: true })); step(900);
    const left = [];
    for (let turn = 0; turn < 4; turn++) { left.push(whole()); R.rotateView(1); step(60); }
    // The two big ones do hide somebody at these desks.
    const must = id === 'people' || id === 'growth';
    results.push({ name: `cutaway:piece-${id}`, pass: !wrong.length && build !== false && (!must || gave.length > 0) && left.every(Boolean), wrong, gave, build, left });
  }
  Object.assign(S, { staff: keep.staff, ambition: keep.ambition }); S.office.placed = keep.placed; step(60);
  return results;
}

// No item loses a part when the camera turns, against a wall or out in the room. Only what hangs on a wall
// goes, with that wall: the coffee bar's shelf of cups, and a wall board.
const GOES = new Set(['espresso_l3', 'whiteboard_wall_l2', 'whiteboard_wall_l3']);
function partChecks(R, S, { step }) {
  const results = [], keep = { staff: S.staff, placed: S.office.placed }, items = Object.values(ITEMS);
  S.office.props = []; S.staff = [];
  const lost = new Map();
  for (const level of [1, 2, 3]) for (const item of items) for (const y of [0, 4]) {
    if (item.costs.length < level) continue;
    const id = `part_${item.id}_${level}_${y}`, seen = [];
    S.office.placed = [{ id, itemId: item.id, level, x: 4, y, rot: 0 }];
    step(4);
    const e = R.office.placed.get(id);
    for (let turn = 0; turn < 4; turn++) {
      R.rotateView(1); step(30);
      const at = [];
      if (e.obj.visible) e.obj.traverse((m) => { if (m.isMesh && (m.visible || m.userData.drawnByBatch)) at.push(m.name || m.material.name); });
      seen.push(at.length);
    }
    if (Math.min(...seen) < Math.max(...seen)) lost.set(`${item.id}_l${level}`, seen);
  }
  const extra = [...lost.keys()].filter((k) => !GOES.has(k));
  results.push({ name: 'cutaway:parts', pass: !extra.length && [...GOES].every((k) => lost.has(k)), extra, lost: Object.fromEntries(lost) });
  Object.assign(S, { staff: keep.staff }); S.office.placed = keep.placed; step(60);
  return results;
}

// Tall screens and turned boards. Two NOCs and a monitoring wall stand in one row by the back wall or out
// in the room, with nobody at them: their screens and desks show in every view. A wall board hangs on the
// wall behind it and goes with it; out in the room, or turned round to face the wall, it stands on its legs
// and stays.
function tallChecks(R, S, { step, shown }) {
  const results = [], there = (m) => m.visible || m.userData.drawnByBatch, staff = S.staff;
  S.office.props = []; S.staff = staff.map((p) => ({ ...p, remote: true }));
  for (const y of [0, 3]) {
    S.office.placed = [
      { id: 'tall_noc2', itemId: 'noc', level: 2, x: 0, y, rot: 0 }, { id: 'tall_noc3', itemId: 'noc', level: 3, x: 3, y, rot: 0 },
      { id: 'tall_wall', itemId: 'monitoring_wall', level: 3, x: 6, y, rot: 0 }, { id: 'turned_board', itemId: 'whiteboard_wall', level: 3, x: 9, y: 0, rot: 2 },
      { id: 'room_board', itemId: 'whiteboard_wall', level: 2, x: 9, y: 6, rot: 0 }, { id: 'hung_board', itemId: 'whiteboard_wall', level: 2, x: 12, y: 0, rot: 0 }];
    step(y ? 90 : 900);      // the first time, until everybody has gone home
    for (let turn = 0; turn < 4; turn++) {
      const cur = R.office.current, wallUp = cur.walls.z.visible, wrong = [];
      cur.root.updateMatrixWorld(true);
      for (const id of ['tall_noc2', 'tall_noc3', 'tall_wall']) {
        const e = R.office.placed.get(id);
        if (!e.panel.meshes.every(there)) wrong.push(id);
        if (!e.obj.children.some((m) => m.isMesh && !e.hung.includes(m) && there(m))) wrong.push(`${id} desk`);
      }
      // Hung on the wall behind it, or on its legs down to the floor with none behind it.
      for (const [id, hangs] of [['turned_board', false], ['room_board', false], ['hung_board', true]]) {
        const e = R.office.placed.get(id), legs = !!e.legs?.some((m) => m.visible || m.userData.drawnByBatch);
        const floor = legs ? Math.min(...e.legs.map((m) => new THREE.Box3().setFromObject(m).min.y)) : 1;
        if (legs === hangs || (legs && floor > 0.01) || shown(e.obj) !== (!hangs || wallUp)) wrong.push(id);
      }
      results.push({ name: `cutaway:tall-${y ? 'room' : 'wall'}-${turn}`, pass: !wrong.length, wallUp, wrong });
      R.rotateView(1); step(60);
    }
  }
  S.staff = staff;
  return results;
}

// Room to stand. Eight people on hard problems at a whiteboard with desks facing it: every place clear
// of the others and of whoever sits near, and nobody sent to a new one when a colleague leaves. Then
// company parties while people are walking to and from the board: no two stay inside each other.
function runBoardChecks(R, S, step) {
  const results = [], keep = { staff: S.staff, placed: S.office.placed };
  const NEAR_M = 0.45, INSIDE_M = 0.36, LONG = 15;   // centres nearer than this; two bodies into each other; half a second of frames
  const at = (id) => charOf(R.scene, id)?.position;
  const donor = S.staff[0];
  S.staff = Array.from({ length: 12 }, (_, i) => ({ ...structuredClone(S.staff[i] ?? donor), id: `board_${i}`, mood: 'ok', strain: 0, remote: false, deskId: `board_d${i}`, assignment: { type: i < 8 ? 'hardProblem' : 'project', targetId: null } }));
  const desks = S.staff.map((p, i) => ({ id: p.deskId, itemId: 'desk', level: 1, ...(i > 7 ? { x: 4 + (i - 8), y: 3 } : { x: 1 + i, y: 8 }), rot: 0 }));
  S.office.placed = [{ id: 'board_w', itemId: 'whiteboard', level: 1, x: 5, y: 1, rot: 0 }, ...desks];
  step(900);
  const spots = () => Object.fromEntries(S.staff.map((p) => [p.id, at(p.id).clone()]));
  const thinkers = S.staff.slice(0, 8).map((p) => p.id), up = thinkers.filter((id) => !R.isSeated(id));
  let nearest = Infinity, pair = null;
  const first = spots();
  for (const a of up) for (const p of S.staff) if (p.id !== a) { const d = first[a].distanceTo(first[p.id]); if (d < nearest) { nearest = d; pair = [a, p.id]; } }
  results.push({ name: 'walk:board-room', pass: up.length >= 3 && nearest >= NEAR_M, standing: up.length, nearest: +nearest.toFixed(2), pair });
  // The rest think at their desks, and now and then show it.
  const waiting = thinkers.filter((id) => !up.includes(id)), bulb = emoteMaterial('lightbulb');
  const shows = (id) => { let on = false; charOf(R.scene, id).traverse((o) => { on ||= o.isSprite && o.visible && o.material === bulb; }); return on; };
  const shown = new Set();
  for (let i = 0; i < 400 && shown.size < waiting.length; i++) { step(6); for (const id of waiting) if (shows(id)) shown.add(id); }
  results.push({ name: 'walk:board-bulb', pass: waiting.length > 0 && shown.size === waiting.length, waiting: waiting.length, shown: shown.size });
  // One of them goes back to their desk.
  S.staff[1].assignment = { type: 'project', targetId: null };
  step(600);
  const then = spots(), moved = up.filter((id) => id !== 'board_1' && first[id].distanceTo(then[id]) > 0.15);
  results.push({ name: 'walk:board-keep', pass: up.includes('board_1') && R.isSeated('board_1') && !moved.length, moved });
  // Back on a hard problem, they wait at their desk for the place a colleague took. A plant put down
  // across the room changes the walking map, and still nobody at the board loses their place to them.
  S.staff[1].assignment = { type: 'hardProblem', targetId: null };
  step(600);
  const before = spots(), waits = R.isSeated('board_1');
  S.office.placed.push({ id: 'board_plant', itemId: 'plant', level: 1, x: 11, y: 5, rot: 0 });
  step(600);
  const after = spots(), shuffled = thinkers.filter((id) => before[id].distanceTo(after[id]) > 0.15);
  results.push({ name: 'walk:board-plant', pass: waits && !shuffled.length && !!R.office.placed.get('board_plant'), waits, shuffled });
  S.office.placed = S.office.placed.filter((p) => p.id !== 'board_plant');
  // Parties at different points of people's walks.
  let worst = 0, who = null;
  for (let n = 0; n < 12; n++) {
    for (const i of [2, 3, 8 + (n % 4)]) S.staff[i].assignment = { type: S.staff[i].assignment.type === 'project' ? 'hardProblem' : 'project', targetId: null };
    step(20 + n * 9);
    R.handleEvents([{ type: 'celebrate', id: `board_party_${n}`, week: S.week, cause: 'Product 5 launched' }], S);
    const run = new Map();
    for (let f = 0; f < 150; f++) {
      step(1);
      const now = spots(), ids = Object.keys(now);
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const key = `${ids[i]},${ids[j]}`, k = now[ids[i]].distanceTo(now[ids[j]]) < INSIDE_M ? (run.get(key) ?? 0) + 1 : 0;
        run.set(key, k);
        if (k > worst) { worst = k; who = `${key} in party ${n}`; }
      }
    }
    step(120);
  }
  results.push({ name: 'walk:party-room', pass: worst <= LONG, longestSeconds: +(worst / 30).toFixed(2), who });
  S.staff = keep.staff; S.office.placed = keep.placed;
  step(900);
  return results;
}

// Dozing at the monitoring desks, which seat people closer than any other. With every seat taken and
// one more person standing at each end, everyone seated nods off in turn (a tired person now and then,
// the first of a quiet crew for good), and no part of a sleeper's head may be inside a neighbour's or
// the desk. The people standing, and the quiet crew's sleeper, have the widest hair.
function runDozeChecks(R, S, step) {
  const results = [], keep = { staff: S.staff, placed: S.office.placed, log: S.incidentLog };
  const donor = S.staff[0], isHead = (o) => o.userData.part === 'head';
  const SETTLE = 6, BREATH = 30;   // looks, five frames apart
  const headOf = (id) => { const root = charOf(R.scene, id); root.updateMatrixWorld(true); return { root, meshes: meshes(root).filter(isHead) }; };
  const into = (a, targets) => {
    const pts = vertices(a.root, 6, isHead);
    return Math.max(insideCount(pts, targets) / Math.max(1, pts.length), exact ? exact(a.root, targets, isHead) : 0);
  };
  for (const level of [2, 3]) for (const quiet of [false, true]) {
    S.staff = Array.from({ length: level + 2 }, (_, i) => ({ ...structuredClone(S.staff[i] ?? donor), id: `doze_${level}${quiet ? 'q' : 't'}_${i}`, mood: 'ok', ...((i >= level || (quiet && i === 0)) && { appearance: { ...donor.appearance, style: 8, accessory: 'none' } }), strain: quiet || i >= level ? 0 : 90, remote: false, deskId: null, assignment: { type: 'security', targetId: null } }));
    S.office.placed = [{ id: `doze_noc_${level}`, itemId: 'noc', level, x: 5, y: 4, rot: 0 }];
    S.incidentLog = quiet ? [] : [{ week: S.week - 1 }];
    step(900);
    const ids = S.staff.map((p) => p.id), seated = ids.slice(0, level), napped = new Set(), desk = meshes(R.office.placed.get(`doze_noc_${level}`).obj);
    const at = (id) => charOf(R.scene, id).getWorldPosition(new THREE.Vector3());
    // How many of the two extra people stand within reach of the end seats.
    const ends = ids.slice(level).filter((id) => !R.isSeated(id) && seated.some((s) => at(s).distanceTo(at(id)) < 1)).length;
    let head = 0, inDesk = 0, pair = null;
    // A tired crew until everyone has nodded off; a quiet one's sleeper through more than a whole breath,
    // since a head may touch the next one for only part of it.
    for (let i = 0; quiet ? i < SETTLE + BREATH : i < 1800 && napped.size < level; i++) {
      step(5);
      for (const id of seated) {
        const nap = R.perks.peek(id)?.temp;
        if (quiet ? id !== ids[0] || i < SETTLE : nap?.anim !== 'desknap' || nap.t > 1.5) continue;
        napped.add(id);
        const me = headOf(id);
        inDesk = Math.max(inDesk, into(me, desk));
        for (const other of ids) if (other !== id) { const v = into(me, headOf(other).meshes); if (v > head) { head = v; pair = [id, other]; } }
      }
    }
    results.push({ name: `walk:doze-${level}-${quiet ? 'quiet' : 'tired'}`, pass: ends === 2 && napped.size === (quiet ? 1 : level) && head === 0 && inDesk === 0, ends, napped: napped.size, headPct: +(100 * head).toFixed(2), deskPct: +(100 * inDesk).toFixed(2), pair });
  }
  S.staff = keep.staff; S.office.placed = keep.placed; S.incidentLog = keep.log;
  step(900);
  return results;
}

export async function runWalkChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const step = (n = 1) => { for (let i = 0; i < n; i++) { R.sync(S); R.advance(dt); } };
  const ids = S.staff.map((p) => p.id);
  const deskOf = (id) => R.perks.peek(id)?.seat;

  // 1. A desk dropped across an active walk.
  {
    const who = ids[0];
    const root = charOf(R.scene, who);
    const L = R.office.current.L;
    const target = R.office.current.zones.door;
    // Walk to the far corner area, then drop a desk on the path a couple of meters ahead.
    const perks = [...R.office.placed.values()].filter((e) => ['couch', 'nap_pod', 'arcade', 'library', 'espresso'].includes(e.itemId));
    const far = perks.sort((a, b) => Math.hypot(b.target.x - root.position.x, b.target.z - root.position.z) - Math.hypot(a.target.x - root.position.x, a.target.z - root.position.z))[0];
    R.perks.send([who], far.id, { dur: 20 });
    step(15);
    const pos = root.position;
    const dir = { x: far.target.x - pos.x, z: far.target.z - pos.z };
    const len = Math.hypot(dir.x, dir.z) || 1;
    const ahead = { x: pos.x + (dir.x / len) * 1.6, z: pos.z + (dir.z / len) * 1.6 };
    const tx = Math.floor(ahead.x + L.W / 2), ty = Math.floor(ahead.z + L.D / 2);
    S.office.placed.push({ id: 'walk_drop', itemId: 'desk', level: 1, x: tx, y: Math.min(ty, L.D - 2), rot: 0 });
    step(2);
    const drop = R.office.placed.get('walk_drop');
    const targets = meshes(drop.obj);
    let worst = 0;
    for (let i = 0; i < 400 && R.perks.peek(who)?.path; i++) { step(1); if (i % 3 === 0) worst = Math.max(worst, bodyInside(root, targets)); }
    results.push({ name: 'walk:dropOnWalk', pass: worst === 0, insidePct: +(100 * worst).toFixed(2), tile: [tx, ty], void: target && 0 });
    S.office.placed = S.office.placed.filter((p) => p.id !== 'walk_drop');
    step(10);
  }

  // 2. A desk dropped where someone stands.
  {
    const who = ids[1];
    const root = charOf(R.scene, who);
    const L = R.office.current.L;
    // Stand them on open floor: a 1x2 spot with nothing on it or next to it.
    R.perks.hold = true;
    const nav = R.office.nav();
    let tx = -1, ty = -1;
    for (let y = 1; y < L.grid.h - 3 && tx < 0; y++) for (let x = 1; x < L.grid.w - 1 && tx < 0; x++) {
      let ok = true;
      for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 2 && ok; j++) if (nav.isBlocked(x + i - L.W / 2 + 0.5, y + j - L.D / 2 + 0.5)) ok = false;
      if (ok) { tx = x; ty = y; }
    }
    step(1);
    R.standAt(who, tx - L.W / 2 + 0.5, ty - L.D / 2 + 0.3);
    step(1);
    const rec = R.perks.peek(who);
    S.office.placed.push({ id: 'stand_drop', itemId: 'desk', level: 1, x: tx, y: ty, rot: 0 });
    step(2);
    const drop = R.office.placed.get('stand_drop');
    let inside = 1;
    const before = { x: +root.position.x.toFixed(2), z: +root.position.z.toFixed(2), blocked: nav.isBlocked(root.position.x, root.position.z, 0.2), path: R.perks.peek(who)?.path };
    for (let i = 0; i < 90; i++) step(1);
    globalThis.__dbgStand = { before, after: { x: +root.position.x.toFixed(2), z: +root.position.z.toFixed(2), path: R.perks.peek(who)?.path, temp: R.perks.peek(who)?.temp?.anim } };
    inside = bodyInside(root, meshes(drop.obj));
    results.push({ name: 'walk:dropOnStand', pass: inside === 0, insidePct: +(100 * inside).toFixed(2), ...globalThis.__dbgStand });
    S.office.placed = S.office.placed.filter((p) => p.id !== 'stand_drop');
    S.staff[1].assignment = { type: 'project', targetId: null };
    step(10);
  }

  // 3. Normal office life: walkers never inside furniture (a sitter's own desk excepted).
  {
    R.perks.hold = false;
    let worst = 0, worstWho = null, worstAt = null, samples = 0;
    for (let f = 0; f < 30 * 40; f++) {
      step(1);
      if (f % 10) continue;
      for (const id of ids) {
        const pk = R.perks.peek(id);
        if (!pk?.path) continue;
        const root = charOf(R.scene, id);
        if (!root) continue;
        const own = new Set([deskOf(id)]);
        // The item they are heading onto (a couch) is theirs too while they get on it.
        if (pk.temp?.key) own.add(pk.temp.key.split(':')[0]);
        if (pk.exitFrom) own.add(pk.exitFrom);
        samples++;
        for (const e of R.office.placed.values()) {
          if (own.has(e.id)) continue;
          const v = bodyInside(root, meshes(e.obj), false);
          if (v > worst) { worst = v; worstWho = `${id} in ${e.itemId}:${e.id} (${pk.temp?.key ?? 'goal'}) at ${root.position.x.toFixed(2)},${root.position.z.toFixed(2)} own ${deskOf(id)} item at ${e.target.x.toFixed(2)},${e.target.z.toFixed(2)} path ${pk.path}`; worstAt = actorAt(R, id); }
        }
      }
    }
    R.perks.hold = true;
    results.push({ name: 'walk:walkers', pass: worst < 0.01 && samples > 20, worstInsidePct: +(100 * worst).toFixed(2), worstWho, worstAt, samples });
  }

  results.push(...runBoardChecks(R, S, step), ...runDozeChecks(R, S, step));

  // 4. Opening a chat: from a chair the line is said sitting down, however close the next one is. On
  //    their feet, with open floor between, someone still strolls over.
  {
    const say = (id, from, to) => R.handleEvents([{ type: 'say', id, week: S.week, staffId: from, toId: to, text: 'The label said Dimitry. Very clearly.' }], S);
    S.staff = S.staff.filter((p) => p.mood === 'ok' && p.assignment?.type !== 'hardProblem').slice(0, 2);
    const [a, b] = S.staff.map((p) => p.id);
    // Facing away, facing the camera, and along the back wall as a new company's desks stand, where the
    // hop from chair to chair is short.
    for (const [rot, y] of [[0, 5], [2, 5], [2, 0]]) {
      S.office.placed = [5, 7].map((x, i) => ({ id: `chat_${rot}_${y}_${i}`, itemId: 'desk', level: 1, x, y, rot }));
      // One direction leaves the chair on the open side and the other round the desk. Each waits long
      // enough for the desks to fill and the speech budget to let the next line through.
      for (const [way, from, to] of [['there', a, b], ['back', b, a]]) {
        step(900);
        const apart = charOf(R.scene, a).position.distanceTo(charOf(R.scene, b).position), sat = R.isSeated(a) && R.isSeated(b);
        say(`chat-${rot}-${y}-${way}`, from, to);
        let up = 0, spoke = false;
        for (let i = 0; i < 90; i++) { step(1); if (!R.isSeated(a) || !R.isSeated(b)) up++; spoke ||= R.isSpeaking(from); }
        results.push({ name: `walk:chat-from-chair:${rot}-${y}-${way}`, pass: sat && up === 0 && spoke, sat, framesUp: up, spoke, seatsApart: +apart.toFixed(2) });
      }
    }
    S.office.placed = [];
    step(900);
    const at = charOf(R.scene, b).position.clone(), far = 2.05;
    // On a side of the speaker with nothing in between.
    const nav = R.office.nav();
    const [sx, sz] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([x, z]) => [0.35, 0.7, 1.05, 1.4, 1.75, 2.05].every((k) => !nav.isBlocked(at.x + x * k, at.z + z * k, 0.3)));
    R.standAt(a, at.x + sx * far, at.z + sz * far);
    step(2);
    say('chat-open', b, a);
    let near = Infinity, spoke = false;
    for (let i = 0; i < 120; i++) { step(1); near = Math.min(near, charOf(R.scene, a).position.distanceTo(charOf(R.scene, b).position)); spoke ||= R.isSpeaking(b); }
    results.push({ name: 'walk:chat-stroll', pass: near < 1.3 && spoke, cameWithin: +near.toFixed(2), startedAt: far, spoke });
  }
  return results;
}

// Use spots for counters and wall items: send someone to each placed item id, measure after arrival.
export async function runUseChecks(R, S, itemIds, { dt = 1 / 30 } = {}) {
  const results = [];
  const step = (n = 1) => { for (let i = 0; i < n; i++) { R.sync(S); R.advance(dt); } };
  const ids = S.staff.map((p) => p.id);
  let k = 0;
  const THREEv = new THREE.Vector3();
  for (const pid of itemIds) {
    const e = R.office.placed.get(pid);
    // One person, or two for an item used in pairs (the water cooler's chat).
    let group = [ids[k++ % ids.length]];
    if (!R.perks.send(group, pid, { dur: 30 })) {
      group = [group[0], ids[k++ % ids.length]];
      if (!R.perks.send(group, pid, { dur: 30 })) { results.push({ name: `use:${e?.itemId ?? pid}`, pass: false, reason: 'not sent' }); continue; }
    }
    // Up to 40 s: one of a pair may first wait for the other to pass, then walk the length of the office.
    for (let i = 0; i < 1200 && group.some((w) => R.perks.peek(w)?.path); i++) step(1);
    step(20);
    // Distance from each person to the model's front face, in the item's frame; the worst one counts.
    e.obj.updateMatrixWorld(true);
    const inv = e.obj.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    e.obj.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld.clone().premultiply(inv))); } });
    const each = group.map((w) => {
      const root = charOf(R.scene, w);
      const local = THREEv.copy(root.position).applyMatrix4(inv);
      const gap = local.z - box.max.z, inOther = bodyInside(root, furnitureOf(R));
      return { gap, across: local.x, inOther, ok: gap > 0 && gap < USE_MAX && inOther === 0 && Math.abs(local.x) < (box.max.x - box.min.x) / 2 + 0.3 };
    });
    const worst = each.find((x) => !x.ok) ?? each[0];
    results.push({ name: `use:${e.itemId}_l${e.level}`, pass: each.every((x) => x.ok), people: group.length,
      frontGap: +worst.gap.toFixed(2), across: +worst.across.toFixed(2), insidePct: +(100 * worst.inOther).toFixed(2) });
    R.perks.send(group, pid, { dur: 0.01 });
    step(5);
  }
  return results;
}

// The next Waffle Party, with the waffle, the syrup and the butter in the crowd (mascots.js). All three
// reach a place. There, and on the way in and out, each stays out of the furniture, clear of everyone
// and of the others, with its soles on the floor. In its place it hides neither the winner nor the
// waffles from any of the four views. They leave after the crowd, and are then gone.
// Two guests may brush for a moment as they pass each other at the door: it is a few pixels at the game's zoom.
// Longer than that and they are walking through each other.
const GUEST_BRUSH_MAX = 0.08, BRUSH_MAX_S = 1;
const GUEST_IN_MAX = 0.01, GUEST_GAP = 0.45, SOLE_MIN = -0.03, GUESTS_GONE_S = 40;
async function guestsAtParty(R, S, dt) {
  // Loaded here: a test may import this file before the studio engine is set up to load models.
  const { CAST, MODEL } = await import('./mascots.js'), { loadModels } = await import('./models.js');
  await loadModels([MODEL]);
  R.incentives.bringGuests(true);
  R.handleEvents([{ type: 'incentive', staffId: S.staff[0].id, reward: 'waffle_party' }], S);
  R.incentives.bringGuests(null);
  const furniture = [...R.office.placed.values()].flatMap((e) => meshes(e.obj));
  const worst = { furniture: 0, each: 0 }, brushed = new Set(), stood = new Set(), hid = new Set(), ray = new THREE.Raycaster();
  let sole = Infinity, gap = Infinity, nearest = null, t = 0, group = null;
  for (let n = 0; t < GUESTS_GONE_S && (R.incentives.guests || R.incentives.party); n++, t += dt) {
    R.sync(S); R.advance(dt);
    const g = R.incentives.guests, p = R.incentives.party;
    if (n % 5 || !g?.cast.length) continue;
    const out = g.cast.filter((m) => m.root.visible), people = S.staff.map((q) => charOf(R.scene, q.id)).filter((o) => o?.visible);
    group ??= g.cast[0].root.parent;
    // All of them first: each is held against the others where they stand on this same frame.
    group.updateWorldMatrix(true, true);
    for (const m of out) {
      const pts = vertices(m.root, 6);
      sole = Math.min(sole, ...pts.map((q) => q.y));
      worst.furniture = Math.max(worst.furniture, insideCount(pts, furniture) / pts.length);
      const each = insideCount(pts, out.filter((q) => q !== m).flatMap((q) => meshes(q.root))) / pts.length;
      worst.each = Math.max(worst.each, each);
      if (each >= GUEST_IN_MAX) brushed.add(n);
      for (const q of people) {
        const d = Math.hypot(q.position.x - m.x, q.position.z - m.z);
        if (d < gap) { gap = d; nearest = `${m.who} (${m.state}) at ${t.toFixed(1)} s`; }
      }
      if (m.state !== 'stay' || !p) continue;
      stood.add(m.who);
      const head = charOf(R.scene, p.winner).position;
      for (let k = 0; k < 4; k++) for (const [what, from] of [['winner', [head.x, 0.85, head.z]], ['waffles', [p.plate.x, 0.95, p.plate.z]]]) {
        const a = p.yaw + k * Math.PI / 2;
        ray.set(new THREE.Vector3(...from), new THREE.Vector3(Math.sin(a), Math.SQRT1_2, Math.cos(a)).normalize());
        if (ray.intersectObjects(meshes(m.root), false).length) hid.add(`${m.who} hides the ${what}, view ${k}`);
      }
    }
  }
  const left = !!group?.parent;
  return { pass: stood.size === CAST.length && !hid.size && !left && t < GUESTS_GONE_S && sole > SOLE_MIN && gap > GUEST_GAP && worst.furniture < GUEST_IN_MAX && worst.each < GUEST_BRUSH_MAX && brushed.size * 5 * dt <= BRUSH_MAX_S,
    stood: [...stood], hid: [...hid], left, goneS: +t.toFixed(1), sole: +sole.toFixed(3), peopleGap: +gap.toFixed(2), nearest, furniturePct: +(100 * worst.furniture).toFixed(2), eachOtherPct: +(100 * worst.each).toFixed(2), brushS: +(brushed.size * 5 * dt).toFixed(2) };
}

// Waffle party (issue #150): the watchers crowd in on the camera side of the table, outside furniture.
// Then another party, with the guests.
export async function runPartyCheck(R, S, { dt = 1 / 30 } = {}) {
  R.incentives?.bringGuests(false);
  R.handleEvents([{ type: 'incentive', staffId: S.staff[0].id, reward: 'waffle_party' }], S);
  for (let i = 0; i < 8 * 30; i++) { R.sync(S); R.advance(dt); }
  const p = R.incentives?.party;
  if (!p) return { name: 'waffle:crowd', pass: false, reason: 'no party' };
  // On the camera side: at least 0.3 m nearer the camera than the table, along the camera's heading.
  const cam = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
  const all = [];
  for (const e of R.office.placed.values()) all.push(...meshes(e.obj));
  let behind = 0, inside = 0;
  for (const id of p.watchers) {
    const root = charOf(R.scene, id);
    const toward = (root.position.x - p.center.x) * cam.x + (root.position.z - p.center.z) * cam.z;
    if (toward < 0.3) behind++;
    const pts = vertices(root, 8, (o) => !isArm(o));
    if (insideCount(pts, all) / pts.length > 0.01) inside++;
  }
  for (let i = 0; i < 12 * 30; i++) { R.sync(S); R.advance(dt); }
  const guests = await guestsAtParty(R, S, dt);
  return { name: 'waffle:crowd', pass: p.watchers.length === 3 && behind === 0 && inside === 0 && guests.pass, watchers: p.watchers.length, behindTable: behind, insideFurniture: inside, guests };
}

// The cart of a Waffle Party and the speakers of a music night, from the door to their place, in each of
// the four views, for two winners a view. On every frame nobody is in the cart, on foot, on a chair, a
// guest or the office robot, while it rolls and once it stands. No corner of it is in any furniture, it is
// in its place soon, and everyone called reaches theirs in time. The second of a view starts right after the
// first ends, while everyone is on their way back. pops: the scenes ('party', 'music') whose cart has no way
// into this office, so that it has to pop up in its place; any other has to roll. Finding its place and its way takes CART_STEPS steps in
// one frame at most, so that no frame waits for them, and the scene begins within CART_START_S.
// brushes: a limit of its own for one case, by its name without 'moment:cart:'.
const CART_STEPS = 3300, CART_START_S = 1.6;
const CART_BODY_M = 0.17, CART_BRUSH_M = 0.1, CART_GRAZE_M = 0.01;     // half a body's width, how much of it a sleeve may take, and how deep a corner may be in furniture
const CART_LATE_S = 9, CART_WATCH_S = 12, CART_PARKED_S = 4.2, CART_AGAIN_S = 1;
export async function runCartChecks(R, S, { dt = 1 / 30, brush = CART_BRUSH_M, brushes = {}, pops = [] } = {}) {
  const { MODEL } = await import('./mascots.js'), { loadModels } = await import('./models.js'), { offCart, cartGap, searched } = await import('./cart-way.js');
  await loadModels([MODEL]);
  const step = (n) => { for (let i = 0; i < n; i++) { window.__tick?.(dt * 1000); R.sync(S); R.render(dt, { draw: false }); } };
  step(30);
  const results = [], roots = new Map(S.staff.map((p) => [p.id, charOf(R.scene, p.id)]));
  for (let view = 0; view < 4; view++) {
    for (const [name, reward] of [['party', 'waffle_party'], ['music', 'music_night']]) for (let k = 0; k < 2; k++) {
      const free = S.staff.filter((p) => !p.remote && p.mood !== 'away' && roots.get(p.id)?.visible), winner = free[(view + 3 * k) % free.length];
      R.incentives.bringGuests(true);
      let before = searched.steps, steps = 0, startS = 0;
      const most = () => { steps = Math.max(steps, searched.steps - before); before = searched.steps; };
      R.handleEvents([{ type: 'incentive', staffId: winner.id, reward, genre: 'sad_lofi', dancers: free.filter((p) => p !== winner).slice(k, k + 3).map((p) => p.id) }], S);
      R.incentives.bringGuests(null);
      const scene = () => (name === 'party' ? R.incentives.party : R.incentives.dance);
      for (most(); !scene() && R.incentives.on && startS < CART_WATCH_S; startS += dt) { step(1); most(); }
      const out = { steps, startS: +startS.toFixed(2), rolls: scene()?.roll.rolls, inCart: 0, by: null, desks: 0, inDesk: 0, parkedS: null, last: 0 }, there = {}, furniture = R.office.obstacles().filter((o) => !['prop', 'floor'].includes(o.by));
      if (!scene()) { results.push({ name: `moment:cart:${name}-${view}-${k}`, pass: false, reason: 'no scene' }); continue; }
      const calls = scene().goals.map((g) => g.id);
      for (let i = 0; i < CART_WATCH_S / dt && scene(); i++) {
        step(1);
        const s = scene();
        if (!s) break;
        const { roll, cart } = s, at = { x: cart.position.x, z: cart.position.z }, yaw = cart.rotation.y;
        const everyone = !roll.size ? [] : [...S.staff.map((p) => ({ who: p.id, o: roots.get(p.id) })), ...(R.incentives.guests?.cast ?? []).map((g) => ({ who: g.who, o: g.root })), { who: 'robot', o: R.robot?.root }].filter((q) => q.o?.visible);
        for (const { who, o } of everyone) {
          const deep = CART_BODY_M - offCart(o.position, at, yaw, roll.half);
          if (deep > out.inCart) { out.inCart = deep; out.by = `${who} at ${s.t.toFixed(1)} s, ${roll.parked ? 'parked' : 'rolling'}`; }
        }
        if (roll.parked) out.parkedS ??= +s.t.toFixed(1);
        const deep = Math.max(...furniture.map((o) => -cartGap(at, yaw, roll.half, o)));
        if (deep > CART_GRAZE_M) out.desks++;
        out.inDesk = Math.max(out.inDesk, +deep.toFixed(3));
        for (const g of s.goals) if (g.goal && there[g.id] === undefined && Math.hypot(roots.get(g.id).position.x - g.goal.x, roots.get(g.id).position.z - g.goal.z) < 0.3) there[g.id] = s.t;
      }
      out.last = +Math.max(...calls.map((id) => there[id] ?? Infinity)).toFixed(1);
      results.push({ name: `moment:cart:${name}-${view}-${k}`, pass: out.rolls === !pops.includes(name) && out.steps <= CART_STEPS && startS <= CART_START_S && out.inCart <= (brushes[`${name}-${view}-${k}`] ?? brush) && !out.desks && out.parkedS !== null && out.parkedS <= CART_PARKED_S && out.last <= CART_LATE_S, ...out, inCart: +out.inCart.toFixed(3) });
      if (k) { R.incentives.reset(); step(16 / dt); } else { for (let i = 0; i < 30 / dt && scene(); i++) step(1); step(CART_AGAIN_S / dt); }
    }
    R.rotateView(1);
    step(45);
  }
  return results;
}

// A music night that takes many frames to begin (its office leaves the speakers little room), and something
// happens on the way: the office is reset on any of those frames, its winner leaves, or `add`, the furniture
// in the way, is sold. Nothing of it stays behind, and the next one plays; without the furniture it rolls.
export async function runCartStartChecks(R, S, { add, dt = 1 / 30 }) {
  const { cartGap } = await import('./cart-way.js'), results = [], keep = { staff: S.staff, placed: S.office.placed };
  const step = (n) => { for (let i = 0; i < n; i++) { window.__tick?.(dt * 1000); R.sync(S); R.render(dt, { draw: false }); } };
  const winner = S.staff.find((p) => !p.founder && !p.remote && p.mood !== 'away');
  const start = () => R.handleEvents([{ type: 'incentive', staffId: winner.id, reward: 'music_night', genre: 'sad_lofi', dancers: S.staff.filter((p) => p !== winner).slice(0, 3).map((p) => p.id) }], S);
  const until = (done) => { let n = 0; for (; !done() && n < CART_WATCH_S / dt; n++) step(1); return n; };
  const things = () => R.scene.children.reduce((n, o) => n + o.children.length, 0), held = () => R.office.obstacles().filter((r) => r.by === 'floor').length;
  step(30);
  start();
  const frames = until(() => R.incentives.dance);
  R.incentives.reset(); step(16 / dt);
  const was = things(), left = [];
  for (let n = 0; n < frames; n++) {
    start(); step(n);
    const on = R.incentives.on && !R.incentives.dance;
    R.incentives.reset();
    if (!on || R.incentives.on || things() !== was || held()) left.push({ frame: n, on, things: things() - was, held: held() });
    step(1);
  }
  start(); until(() => R.incentives.dance);
  results.push({ name: 'moment:cart:start-reset', pass: frames > 5 && !left.length && !!R.incentives.dance, frames, left });
  R.incentives.reset(); step(16 / dt);

  start(); step(3);
  S.staff = keep.staff.filter((p) => p !== winner); step(2);
  results.push({ name: 'moment:cart:start-gone', pass: !R.incentives.on && !held(), on: R.incentives.on, held: held() });
  S.staff = keep.staff; step(16 / dt);

  // Something else that wants the floor, in the same moment and a few frames later: from its first frame on the
  // music night has the spotlight, which is what every other scene asks before it starts.
  const over = [], others = {
    standup: () => [{ type: 'standup', mode: 'daily', lines: S.staff.slice(0, 5).map((p) => ({ staffId: p.id, text: 'On track.' })) }],
    launch: () => [{ type: 'launch', productId: S.products[0].id }],
    outage: () => { S.outage = { since: S.week, productId: S.products[0].id, kind: 'db_wipe', severity: 3 }; return [{ type: 'incident', kind: 'db_wipe', productId: S.products[0].id, caught: false, severity: 3 }]; },
  };
  for (const [name, events] of Object.entries(others)) for (const late of [0, 9]) {
    start(); step(late); R.handleEvents(events(), S);
    const seen = new Set();
    for (let n = late; n < frames + 60; n++) {
      step(1);
      const kind = R.spotlight()?.kind ?? 'nothing';
      if (kind !== 'music_night') seen.add(kind);
    }
    if (seen.size || !R.incentives.dance) over.push({ name, late, seen: [...seen], played: !!R.incentives.dance });
    S.outage = null; R.incentives.reset();
    for (let n = 0; n < 60 / dt && (n < 5 / dt || R.spotlight()); n++) { step(1); if (n % 30 === 0) R.endSpotlight(); }
  }
  results.push({ name: 'moment:cart:start-alone', pass: !over.length, over });

  start(); step(3);
  S.office.placed = keep.placed.filter((p) => !add.includes(p)); step(1);
  const again = until(() => R.incentives.dance), roll = R.incentives.dance?.roll, furniture = R.office.obstacles().filter((o) => !['prop', 'floor'].includes(o.by));
  let deep = 0;
  until(() => { const s = R.incentives.dance; if (s) deep = Math.max(deep, ...furniture.map((o) => -cartGap(s.cart.position, s.cart.rotation.y, roll.half, o))); return !s || roll.parked; });
  results.push({ name: 'moment:cart:start-sold', pass: !!roll?.rolls && roll.parked && again < frames && deep <= CART_GRAZE_M, frames: again, rolls: roll?.rolls, inDesk: +deep.toFixed(3) });
  R.incentives.reset();
  S.office.placed = keep.placed;
  return results;
}

// A Waffle Party, a music night and a lockdown each dim the room, by day and after dark, on every
// quality: every light that was on before the scene goes down by at least its share, and comes back
// once it is over.
const DIMMED = { party: 0.35, dance: 0.35, lockdown: 0.7 };      // the most of a light that may be left
export async function runDimCheck(R, S, { dt = 1 / 30 } = {}) {
  const lights = [];
  R.scene.traverse((o) => { if (o.isLight) lights.push(o); });
  const step = (s) => { for (let t = 0; t < s; t += dt) { R.sync(S); R.advance(dt); } };
  const read = () => lights.map((l) => (l.visible ? l.intensity : 0));
  const scenes = {
    party: [() => R.handleEvents([{ type: 'incentive', staffId: S.staff[0].id, reward: 'waffle_party' }], S), () => R.incentives.reset()],
    dance: [() => R.handleEvents([{ type: 'incentive', staffId: S.staff[0].id, reward: 'music_night' }], S), () => R.incentives.reset()],
    lockdown: [() => { S.lockdown = { since: S.week, until: S.week + 9 }; }, () => { S.lockdown = null; }],
  };
  const was = S.lockdown, bad = [], left = {};
  for (const quality of ['low', 'medium', 'high']) for (const [when, hour] of [['day', 0.45], ['night', 0.95]]) for (const [name, [start, end]] of Object.entries(scenes)) {
    R.setQuality(quality); R.setTimeOfDay(hour); step(0.2);
    const lit = read();
    start(); step(5);
    const now = read(), share = Math.max(...lit.map((v, i) => (v > 0 ? now[i] / v : 0)));
    end(); step(0.2);
    const back = read().every((v, i) => Math.abs(v - lit[i]) < 0.01);
    left[`${name} ${when} ${quality}`] = +share.toFixed(2);
    if (!(share <= DIMMED[name]) || !back) bad.push(`${name}, ${when}, ${quality}: ${Math.round(100 * share)}% of a light left${back ? '' : ', and the lights stay down'}`);
  }
  S.lockdown = was;
  return { name: 'dim:room', pass: !bad.length, bad, left };
}

// Music night follows the track (audio's hitl:musicTrack { genre, seconds, startsIn }): the dance
// lasts until the music ends, and 15 s without an announcement.
export async function runDanceLengthCheck(R, S, { dt = 1 / 30 } = {}) {
  const ids = S.staff.map((p) => p.id);
  const run = (announce) => {
    R.handleEvents([{ type: 'incentive', staffId: ids[0], reward: 'music_night', genre: 'sad_lofi', dancers: ids.slice(1, 4) }], S);
    if (announce) dispatchEvent(new CustomEvent('hitl:musicTrack', { detail: { genre: 'sad_lofi', ...announce } }));
    let t = 0;
    while (R.incentives?.dance && t < 40) { R.sync(S); R.advance(dt); t += dt; }
    for (let i = 0; i < 400; i++) { R.sync(S); R.advance(dt); }
    return t;
  };
  const plain = run(null);
  const long = run({ seconds: 18.85, startsIn: 0.4 });
  // The break ends a second after the music (the lights come up over that second).
  const ok = (t, want) => Math.abs(t - want) < 0.2;
  return { name: 'dance:trackLength', pass: ok(plain, 16) && ok(long, 18.85 + 0.4 + 1), noTrackS: +plain.toFixed(2), withTrackS: +long.toFixed(2) };
}

// Steps until everyone called to a standup is in place, and returns how many seconds that took, or
// null when someone hasn't made it in GATHER_MAX_S or was given a speed above a run.
const GATHER_MAX_S = 12, RUN_MAX = 2.8;
function gather(R, lines, step, dt) {
  let fast = false;
  for (let t = 0; t < GATHER_MAX_S; t += dt) {
    step(1);
    const walks = lines.map((l) => R.walkOf(l.staffId)).filter((w) => w?.path.length);
    fast ||= walks.some((w) => w.speed > RUN_MAX + 1e-6);
    if (walks.length) continue;
    // Then the slide onto a chair.
    step(30);
    return fast ? null : +t.toFixed(1);
  }
  return null;
}

// A staged standup (issue #149): once everyone has gathered, nobody stands outside the walls, inside
// furniture, or on top of someone else.
export async function runStandupCheck(R, S, { dt = 1 / 30 } = {}) {
  const lines = S.staff.filter((p) => !p.remote && p.mood !== 'away').slice(0, 8).map((p, i) => ({ staffId: p.id, text: i < 2 ? 'Shipping it today.' : null }));
  R.handleEvents([{ type: 'standup', mode: 'daily', lines }], S);
  const arrivedS = gather(R, lines, (n) => { for (let i = 0; i < n; i++) { R.sync(S); R.advance(dt); } }, dt);
  const L = R.office.current.L;
  const all = [];
  for (const e of R.office.placed.values()) all.push(...meshes(e.obj));
  let outside = 0, inside = 0, gathered = 0, minGap = Infinity;
  const at = [];
  for (const l of lines) {
    const root = charOf(R.scene, l.staffId);
    if (!root) continue;
    gathered++;
    const p = root.position;
    for (const q of at) minGap = Math.min(minGap, Math.hypot(p.x - q.x, p.z - q.z));
    at.push(p.clone());
    if (Math.abs(p.x) > L.W / 2 - 0.2 || Math.abs(p.z) > L.D / 2 - 0.2) outside++;
    if (bodyInside(root, all, false) > 0.01) inside++;
  }
  // Nobody piles onto one spot: people in a ring stand at least 0.4 m apart.
  return { pass: arrivedS !== null && gathered === lines.length && outside === 0 && inside === 0 && minGap > 0.4, arrivedS, people: gathered, outside, insideFurniture: inside, minGap: +minGap.toFixed(2) };
}

// A staged standup at a meeting table (issue #974): attendees fill its chairs, speakers first,
// seated in place with those chairs pulled out and the rest tucked; the others stand clear of the
// chairs, the furniture and each other; a seated face reads in the default and the turned view; and
// when it ends everyone gets up and leaves the table. On Low nobody sits: all stand round the table
// with every chair tucked.
export async function runStandupTableCheck(R, S, { dt = 1 / 30, low = false } = {}) {
  const step = (n = 1) => { for (let i = 0; i < n; i++) { R.sync(S); R.advance(dt); } };
  const L = R.office.current.L;
  if (!R.office.current.zones.meeting) {
    const nav = R.office.nav();
    let tile = null;
    for (let y = 1; y < L.grid.h - 2 && !tile; y++) for (let x = 1; x < L.grid.w - 3 && !tile; x++) {
      let ok = true;
      for (let i = 0; i <= 2 && ok; i++) for (let j = 0; j <= 1 && ok; j++) if (nav.isBlocked(x + i - L.W / 2 + 0.5, y + j - L.D / 2 + 0.5)) ok = false;
      if (ok) tile = { x, y };
    }
    if (!tile) return { pass: false, reason: 'no room for a meeting table' };
    S.office.placed.push({ id: 'standup_table', itemId: 'meeting_table', level: 1, x: tile.x, y: tile.y, rot: 0 });
    step(20);
  }
  const M = R.office.current.zones.meeting;
  const lines = S.staff.filter((p) => !p.remote && p.mood !== 'away').slice(0, 8).map((p, i) => ({ staffId: p.id, text: i < 2 ? 'Shipping it today.' : null }));
  R.handleEvents([{ type: 'standup', mode: 'daily', lines }], S);
  const arrivedS = gather(R, lines, step, dt);
  const want = low ? 0 : Math.min(M.seats.length, lines.length);
  const chairs = new Set(M.seats.map((st) => st.chair));
  const standingIn = [];
  for (const e of R.office.placed.values()) standingIn.push(...meshes(e.obj));
  let seated = 0, offSeat = 0, outside = 0, inside = 0, minGap = Infinity, speakersSeated = 0;
  const at = [], used = new Set();
  for (const l of lines) {
    const root = charOf(R.scene, l.staffId);
    if (!root) continue;
    const p = root.position;
    for (const q of at) minGap = Math.min(minGap, Math.hypot(p.x - q.x, p.z - q.z));
    at.push(p.clone());
    if (Math.abs(p.x) > L.W / 2 - 0.2 || Math.abs(p.z) > L.D / 2 - 0.2) outside++;
    if (R.isSeated(l.staffId)) {
      seated++;
      if (l.text) speakersSeated++;
      const st = M.seats.reduce((b, x) => (Math.hypot(x.x - p.x, x.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? x : b));
      if (Math.hypot(st.x - p.x, st.z - p.z) > 0.1) offSeat++;
      used.add(st.chair);
    } else if (bodyInside(root, standingIn, false) > 0.01) inside++;
  }
  // Pulled out where someone sits, tucked where nobody does.
  let chairsWrong = 0;
  for (const ch of chairs) {
    const want = used.has(ch) ? ch.userData.home : ch.userData.tucked;
    if (ch.position.distanceTo(want) > 0.05) chairsWrong++;
  }
  // Readability: at least one seated face turned to the camera, in this view and a quarter turn.
  const faces = [];
  // Full frame updates (camera and world matrices) for the probe, without drawing.
  const frame = (n) => { for (let i = 0; i < n; i++) { R.sync(S); R.render(dt, { draw: false }); } };
  for (const turn of low ? [] : [0, 1]) {
    if (turn) R.rotateView(1);
    frame(40);
    faces.push(lines.filter((l) => R.isSeated(l.staffId)).map((l) => R.probe(l.staffId)).filter((q) => q && q.faceCam < 70 && q.visible > 0.4).length);
  }
  if (!low) { R.rotateView(-1); frame(40); }
  // It ends: everyone gets up and leaves the table.
  let t = 0;
  while (R.stats.standup && t < 90) { step(30); t += 1; }
  step(4 * 30);
  const stillSeated = lines.filter((l) => {
    const root = charOf(R.scene, l.staffId);
    return root && M.seats.some((st) => Math.hypot(st.x - root.position.x, st.z - root.position.z) < 0.2);
  }).length;
  const pass = arrivedS !== null && seated === want && offSeat === 0 && outside === 0 && inside === 0 && minGap > 0.4 && chairsWrong === 0 &&
    (low || (speakersSeated === Math.min(2, want) && faces.every((n) => n >= 1))) && !R.stats.standup && stillSeated === 0;
  return { pass, arrivedS, seated, want, speakersSeated, offSeat, outside, insideFurniture: inside, minGap: +minGap.toFixed(2), chairsWrong, facesRead: faces, endedAfterS: t, stillAtTable: stillSeated };
}

// The rollover has its own scene so its cast and random draws cannot alter other moment fixtures.
export async function runY2kChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const step = (n = 1) => { for (let i = 0; i < n; i++) { R.sync(S); R.advance(dt); } };
  const ordinary = () => R.props.current().find((p) => p.prop === 'printer')?.obj;
  const kitchen = ordinary();
  const position = kitchen?.position.clone(), rotation = kitchen?.rotation.clone();
  const unchanged = () => ordinary() === kitchen && kitchen?.visible === true &&
    kitchen.position.equals(position) && kitchen.rotation.equals(rotation);
  let kitchenUntouched = !!kitchen;
  R.moments.full = true;
  const prior = S.flags.y2k;
  S.office.props ??= [];
  S.flags.y2k = { stage: 'rollover', rolloverWeek: S.week, printerId: 'y2k-printer' };
  S.office.props.push({ id: 'y2k-printer', prop: 'printer', x: 1, y: 1, since: S.week });
  let worst = 0, samples = 0, worstWho = null, worstAt = null;
  const beats = new Set();
  for (let i = 0; i < 30 * 20; i++) {
    step(1);
    kitchenUntouched &&= unchanged();
    for (const [id, kind] of R.moments.active) if (kind === 'y2k') {
      const stage = R.moments.staging(id);
      beats.add(stage.beat);
      if (R.isSeated(id)) continue;
      samples++;
      const own = R.perks.peek(id)?.seat;
      const root = charOf(R.scene, id);
      for (const e of R.office.placed.values()) {
        if (e.id === own) continue;
        const v = bodyInside(root, meshes(e.obj), false);
        if (v > worst) { worst = v; worstWho = `${id} in ${e.itemId}:${e.id}`; worstAt = actorAt(R, id); }
      }
    }
  }
  const complete = ['countdown', 'nothing', 'invoice'].every((b) => beats.has(b));
  results.push({ name: 'moment:y2k', pass: complete && samples > 0 && worst < 0.01, beats: [...beats], samples, insidePct: +(100 * worst).toFixed(2), worstWho, worstAt });
  step(30);
  const source = R.props.objectOf('y2k-printer');
  const ended = !R.spotlight() && !R.moments.active.some(([, kind]) => kind === 'y2k');
  // A kitchen jam and its replacement must not replace, move or hide the rollover prop.
  S.pendingDecision = { eventId: 'printer_jam', subjectId: S.staff[0].id,
    stage: { prop: 'printer_jammed', anchor: 'kitchen', x: 1, y: 1 } };
  step(30);
  const jammed = R.props.current().find((p) => p.prop === 'printer_jammed')?.obj;
  const independent = !!source && source !== kitchen && source.visible && R.props.objectOf('y2k-printer') === source;
  S.flags.y2k = { stage: 'rollover', rolloverWeek: S.week, printerId: 'y2k-printer' };
  step();
  const replayed = R.spotlight()?.kind === 'y2k_rollover' && source?.visible === false;
  const skipped = R.endSpotlight() === true;
  const restored = source?.visible === true && R.props.current().find((p) => p.prop === 'printer_jammed')?.obj === jammed;
  S.office.props = S.office.props.filter((p) => p.id !== 'y2k-printer');
  step(30);
  const removedOnlyY2k = !R.props.objectOf('y2k-printer') && !!jammed &&
    R.props.current().find((p) => p.prop === 'printer_jammed')?.obj === jammed && jammed.visible;
  S.pendingDecision = null;
  step(30);
  const kitchenReturned = !!ordinary() && ordinary().position.equals(position) && ordinary().rotation.equals(rotation);
  results.push({ name: 'prop:y2k-printer-isolation',
    pass: kitchenUntouched && ended && independent && replayed && skipped && restored && removedOnlyY2k && kitchenReturned,
    kitchenUntouched, ended, independent, replayed, skipped, restored, removedOnlyY2k, kitchenReturned });
  S.flags.y2k = prior;
  R.moments.full = false;
  return results;
}

// The rollover in an office with the countdown clock on its wall, and floor in front of it: the mock's
// espresso machine would leave no room for a row.
export function setupY2kClock(R, S) {
  S.office.placed = S.office.placed.filter((p) => p.itemId !== 'espresso');
  R.perks.hold = true;
  S.pendingDecision = null;
  S.outage = null;
  S.era = { ...S.era, id: 'dotcom' };
  S.founding = { ...S.founding, startEra: 'dotcom' };
  S.flags.dotcom ??= { phase: 'boom' };
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }));
  S.office.props = [...(S.office.props ?? []).filter((p) => p.id !== 'y2k-printer'), { id: 'y2k-printer', prop: 'printer', x: 1, y: 1, since: S.week }];
  S.flags.y2k = { stage: 'rollover', rolloverWeek: S.week, printerId: 'y2k-printer' };
}

// The countdown at the wall clock from all four views. The close camera goes through nothing on its way,
// nobody's head fills the picture, it sees the faces of the row, the clock is in the clear as it turns,
// three or more are seen from head to toe while they are down, from behind and from the front, and nobody
// stands in furniture, also from the views that cut the clock's wall away. Night falls for it, and it is
// day again after it.
export async function runY2kClockChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 240; i++) frame();
  const pos = new THREE.Vector3(), was = new THREE.Vector3(), way = new THREE.Vector3(), ahead = new THREE.Vector3(), dial = new THREE.Vector3(), cast = new THREE.Raycaster();
  R.setQuality('medium');   // nobody films it on Low, where these checks run
  for (let view = 0; view < 4; view++) {
    R.swoop.setGame('y2k' + view);   // a game has one of these
    setupY2kClock(R, S);
    frame();
    const c = R.office.clock, faces = {};
    if (c) dial.set(c.x + Math.sin(c.rotY) * 0.2, c.y + 0.2, c.z + Math.cos(c.rotY) * 0.2);
    const out = { frames: 0, worst: 0, row: null, filmed: null, through: null, headNear: Infinity, covered: null, night: 0, whole: Infinity };
    for (let i = 0, down = false; i < 30 * 26; i++) {
      frame();
      const run = R.moments.y2k, team = R.moments.active.filter(([, kind]) => kind === 'y2k').map(([id]) => id);
      if (run) {
        out.row = run.row ?? out.row;
        out.filmed = run.filmed ?? out.filmed;
        out.night = Math.max(out.night, R.moments.hour(0.5));
      }
      // Once they are up from their chairs.
      if (i % 3 === 0 && run?.t > 2) for (const id of team) if (!R.isSeated(id)) out.worst = Math.max(out.worst, bodyInside(charOf(R.scene, id), furnitureOf(R, new Set()), false));
      if (R.swoop.debug?.kind !== 'y2k') { down = false; continue; }
      const t = ++out.frames * dt, { targets, drawn } = R.office.sightBlockers({ shell: true });
      const between = (from, to) => {
        way.subVectors(to, from);
        cast.far = way.length();
        cast.set(from, way.normalize());
        const hit = cast.far > 1e-4 && solidHits(cast, targets).find((h) => drawn(h.object));
        return hit ? hit.object.material?.name || hit.object.name || 'mesh' : null;
      };
      R.swoop.camera.getWorldPosition(pos);
      if (down && pos.y < 4) { const hit = between(was, pos); if (hit) out.through ??= `${hit} at ${t.toFixed(2)} s`; }
      down = true;
      was.copy(pos);
      // Heads it is looking toward: it flies in past a neighbour's.
      R.swoop.camera.getWorldDirection(ahead);
      for (const p of S.staff) if (!R.walkOf(p.id)?.hidden) {
        way.set(...R.eyesOf(p.id)).sub(pos);
        if (way.angleTo(ahead) < Math.PI / 4) out.headNear = Math.min(out.headNear, way.length());
      }
      if (t > Y2K.in && t < Y2K.faces) for (const id of team) {
        const { film } = R.probe(id);
        if (film?.visible >= 0.5) faces[id] = Math.min(faces[id] ?? 180, film.faceCam);
      }
      if (t > Y2K.clock && t < Y2K.turn) out.covered ??= R.office.clock?.up ? between(pos, dial) : 'no wall';
      if ((t > Y2K.duck + 0.4 && t < Y2K.turn) || (t > Y2K.front && t < Y2K.peek)) {
        const cam = R.swoop.camera, p = new THREE.Vector3();
        const shown = (x, y, z) => { p.set(x, y, z).project(cam); return Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1; };
        out.whole = Math.min(out.whole, team.filter((id) => {
          const { at: { x, z }, temp } = R.walkOf(id);
          return temp?.anim === 'cower' && shown(x, 0, z) && shown(x, 0.85, z) && !between(pos, p.set(x, 0.45, z));
        }).length);
      }
    }
    const seen = Object.values(faces).filter((a) => a <= 60).length, day = Math.abs(R.moments.hour(0.5) - 0.5) < 0.01;
    const shot = !!out.row && !!out.filmed && Math.abs(out.frames * dt - Y2K.seconds) < 0.2 && seen >= 3 && !out.through && out.headNear > 0.45 && !out.covered && out.whole >= 3;
    results.push({ name: `moment:y2k_clock:${view}`, pass: shot && out.worst < 0.01 && out.night > 0.99 && day,
      wallShows: !!c?.up, row: out.row, filmed: out.filmed, seconds: +(out.frames * dt).toFixed(2), facesSeen: seen, insidePct: +(100 * out.worst).toFixed(2), cameraThrough: out.through, nearestHeadM: +out.headNear.toFixed(2), clockCovered: out.covered, wholeWhileDown: out.whole, night: +out.night.toFixed(2), dayAfter: day });
    // The view turns, which keeps swoops away for four seconds.
    R.rotateView(1);
    for (let i = 0; i < 150; i++) frame();
  }
  R.setQuality('low');
  S.flags.y2k = null;
  return results;
}

// Staged props standing on the floor block walking like furniture: one dropped ahead of a walker
// is walked around, and one dropped where someone stands steps them aside.
export async function runPropChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const step = (n = 1) => { for (let i = 0; i < n; i++) { R.sync(S); R.advance(dt); } };
  const ids = S.staff.map((p) => p.id);
  const L = R.office.current.L;
  S.office.props ??= [];

  // 1. A curtain dropped across an active walk, on the walker's own path a little ahead.
  {
    const who = ids[2];
    const root = charOf(R.scene, who);
    const perks = [...R.office.placed.values()].filter((e) => ['couch', 'nap_pod', 'arcade', 'library', 'espresso'].includes(e.itemId));
    const far = perks.sort((a, b) => Math.hypot(b.target.x - root.position.x, b.target.z - root.position.z) - Math.hypot(a.target.x - root.position.x, a.target.z - root.position.z))[0];
    R.perks.hold = true;
    R.perks.send([who], far.id, { dur: 20 });
    step(15);
    // The point on the remaining path about 1.2 m ahead of the walker.
    const goal = R.perks.peek(who)?.temp?.goal ?? far.target;
    const path = R.office.nav().path({ x: root.position.x, z: root.position.z }, goal) ?? [];
    let prev = { x: root.position.x, z: root.position.z }, run = 0, at = path[path.length - 1] ?? prev;
    for (const p of path) { run += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p; if (run >= 1.2) { at = p; break; } }
    const tx = Math.floor(at.x + L.W / 2), ty = Math.floor(at.z + L.D / 2);
    S.office.props.push({ id: 'walk_prop', prop: 'curtain', x: tx, y: ty, since: S.week, until: { weeks: 4 } });
    step(2);
    const obj = R.props.objectOf('walk_prop');
    const targets = obj ? meshes(obj) : [];
    let worst = 0;
    for (let i = 0; i < 400 && R.perks.peek(who)?.path; i++) { step(1); if (i % 3 === 0) worst = Math.max(worst, bodyInside(root, targets)); }
    results.push({ name: 'prop:dropOnWalk', pass: !!obj && worst === 0, insidePct: +(100 * worst).toFixed(2), tile: [tx, ty] });
    S.office.props = S.office.props.filter((p) => p.id !== 'walk_prop');
    step(10);
  }

  // 2. A pet carrier dropped where someone stands.
  {
    const who = ids[3];
    const root = charOf(R.scene, who);
    const nav = R.office.nav();
    let tx = -1, ty = -1;
    for (let y = 1; y < L.grid.h - 3 && tx < 0; y++) for (let x = 2; x < L.grid.w - 2 && tx < 0; x++) {
      let ok = true;
      for (let i = -2; i <= 2 && ok; i++) for (let j = -1; j <= 1 && ok; j++) if (nav.isBlocked(x + i - L.W / 2 + 0.5, y + j - L.D / 2 + 0.5)) ok = false;
      if (ok) { tx = x; ty = y; }
    }
    step(1);
    R.standAt(who, tx - L.W / 2 + 0.5, ty - L.D / 2 + 0.5);
    step(1);
    S.office.props.push({ id: 'stand_prop', prop: 'pet_carrier', x: tx, y: ty, since: S.week, until: { weeks: 4 } });
    step(2);
    const obj = R.props.objectOf('stand_prop');
    for (let i = 0; i < 90; i++) step(1);
    const inside = obj ? bodyInside(root, meshes(obj)) : 1;
    results.push({ name: 'prop:dropOnStand', pass: !!obj && inside === 0, insidePct: +(100 * inside).toFixed(2), tile: [tx, ty] });
    S.office.props = S.office.props.filter((p) => p.id !== 'stand_prop');
    S.staff[3].assignment = { type: 'project', targetId: null };
    step(10);
  }
  // 3. Pizza on a desk: the people who gather to eat stand clear of every piece of furniture and prop.
  {
    R.moments.full = true;
    const desk = [...R.office.placed.values()].find((e) => e.desk);
    S.office.props.push({ id: 'pizza_prop', prop: 'pizza_boxes', x: desk.x, y: desk.y, since: S.week, until: { weeks: 2 } });
    let worst = 0, worstWho = null, worstAt = null;
    const eaters = new Set();
    for (let i = 0; i < 30 * 20; i++) {
      step(1);
      if (i % 5) continue;
      for (const [id, what] of R.moments.active) {
        if (what !== 'pizza') continue;
        eaters.add(id);
        const root = charOf(R.scene, id);
        // Their own desk (they get up from it) and the pizza desk (they stand at it) are theirs.
        const own = new Set([R.perks.peek(id)?.seat, desk.id]);
        for (const e of R.office.placed.values()) {
          if (own.has(e.id)) continue;
          const v = bodyInside(root, meshes(e.obj), false);
          if (v > worst) { worst = v; worstWho = `${id} in ${e.itemId}:${e.id} at ${root.position.x.toFixed(2)},${root.position.z.toFixed(2)}`; worstAt = actorAt(R, id); }
        }
        for (const p of R.props.current()) {
          if (p.prop === 'pizza_boxes') continue;
          const v = bodyInside(root, meshes(p.obj), false);
          if (v > worst) { worst = v; worstWho = `${id} in ${p.prop}`; worstAt = actorAt(R, id); }
        }
      }
    }
    results.push({ name: 'moment:pizza', pass: eaters.size > 0 && worst < 0.01, eaters: eaters.size, insidePct: +(100 * worst).toFixed(2), worstWho, worstAt });
    S.office.props = S.office.props.filter((p) => p.id !== 'pizza_prop');
    R.moments.full = false;
    step(10);
  }
  // 3b. A group prop with every desk full goes on a table, and on the same table's new spot after
  // it is moved in build mode (the same object slides there).
  {
    const tile = (() => {
      const nav = R.office.nav();
      // The table's 3 x 2 tiles clear, and one tile to the right for the move.
      for (let y = 1; y < L.grid.h - 3; y++) for (let x = 1; x < L.grid.w - 5; x++) {
        let ok = true;
        for (let i = 0; i <= 3 && ok; i++) for (let j = 0; j <= 1 && ok; j++) if (nav.isBlocked(x + i - L.W / 2 + 0.5, y + j - L.D / 2 + 0.5)) ok = false;
        if (ok) return { x, y };
      }
      return null;
    })();
    const saved = S.office.props;
    const table = tile && { id: 'counter_table', itemId: 'meeting_table', level: 1, x: tile.x, y: tile.y, rot: 0 };
    const where = [];
    if (table) {
      S.office.placed.push(table);
      step(20);
      const desks = [...R.office.placed.values()].filter((e) => e.desk);
      S.office.props = desks.flatMap((e, i) => [0, 1, 2, 3, 4, 5].map((j) => ({ id: `full${i}_${j}`, prop: 'binder', x: e.x, y: e.y, since: S.week, until: { weeks: 9 } })));
      step(10);
      for (const shift of [0, 1]) {
        if (shift) { table.x = tile.x + 1; step(60); }
        S.office.props.push({ id: 'group_prop', prop: 'pizza_boxes', x: desks[0].x, y: desks[0].y, since: S.week, until: { weeks: 2 } });
        step(2);
        const p = R.props.objectOf('group_prop'), t = R.office.placed.get(table.id);
        const box = new THREE.Box3().setFromObject(t.obj), c = p ? new THREE.Box3().setFromObject(p).getCenter(new THREE.Vector3()) : null;
        where.push(!!c && c.x > box.min.x && c.x < box.max.x && c.z > box.min.z && c.z < box.max.z && p.position.y > 0.5);
        S.office.props = S.office.props.filter((q) => q.id !== 'group_prop');
        step(2);
      }
      S.office.placed = S.office.placed.filter((q) => q.id !== table.id);
    }
    S.office.props = saved;
    step(10);
    results.push({ name: 'prop:groupOnMovedTable', pass: where.length === 2 && where.every(Boolean), onTable: where, tile });
  }
  // 4. The sledgehammer: whoever fetches it, carries it, runs in and throws it at the all-hands
  // screen, and the colleagues who stand up to watch, stay clear of furniture and props; the
  // walls-down choice (decisionResolved) ends in the throw and then a swing.
  {
    R.moments.full = true;
    S.pendingDecision = { eventId: 'open_plan_office', subjectId: ids[0], stage: { prop: 'sledgehammer', anchor: 'wall', x: 4, y: 0 } };
    let worst = 0, worstWho = null, worstAt = null, phases = new Set();
    for (let i = 0; i < 30 * 40; i++) {
      if (i === 30 * 20) { S.pendingDecision = null; R.handleEvents([{ type: 'decisionResolved', eventId: 'open_plan_office', choice: 0, subjectId: ids[0] }], S); }
      step(1);
      const h = R.moments.hammer;
      if (!h || i % 5) continue;
      phases.add(h.phase);
      for (const id of [h.id, ...h.watchers]) {
        const root = charOf(R.scene, id);
        const own = new Set([R.perks.peek(id)?.seat]);
        for (const e of R.office.placed.values()) {
          if (own.has(e.id)) continue;
          const v = bodyInside(root, meshes(e.obj), false);
          if (v > worst) { worst = v; worstWho = `${id} (${h.phase}) in ${e.itemId}:${e.id}`; worstAt = actorAt(R, id); }
        }
      }
    }
    results.push({ name: 'moment:hammer', pass: phases.has('hold') && phases.has('spin') && phases.has('swing') && worst < 0.01, phases: [...phases], insidePct: +(100 * worst).toFixed(2), worstWho, worstAt });
    R.moments.full = false;
    step(10);
  }
  // 5. A letter on a desk: its sitter gets up (rolling the chair back), reads it in the aisle and sits
  // down again, clear of every piece of furniture the whole way, their own desk and chair included.
  {
    R.moments.full = true;
    R.perks.hold = true;
    step(90);
    const occupied = [...R.office.placed.values()].filter((e) => e.desk && S.staff.some((p) => R.perks.peek(p.id)?.seat === e.id && p.assignment?.type !== 'hardProblem' && p.mood !== 'away'));
    let worst = 0, worstWho = null, worstAt = null, stood = 0;
    const actors = new Set();
    for (const desk of occupied.slice(0, 4)) {
      S.office.props.push({ id: 'letter_prop', prop: 'envelope', x: desk.x, y: desk.y, since: S.week, until: { weeks: 2 } });
      // Until everyone who got up has sat down again (at most 25 s), sampling every frame.
      let seen = false;
      for (let i = 0; i < 30 * 25; i++) {
        step(1);
        if (i === 30 * 12) S.office.props = S.office.props.filter((p) => p.id !== 'letter_prop');
        if (actors.size) seen = true;
        if (seen && !actors.size) break;
        // Everyone in the moment, from getting up until they are seated again, walking back included;
        // not the seated pose itself (a sitter is meant to be in their chair).
        for (const [id, what] of R.moments.active) if (what === 'letter') actors.add(id);
        for (const id of actors) {
          if (R.isSeated(id)) { if (!R.moments.active.some(([x]) => x === id)) actors.delete(id); continue; }
          stood++;
          const root = charOf(R.scene, id);
          for (const e of R.office.placed.values()) {
            const ms = meshes(e.obj);
            const v = bodyInside(root, ms, false);
            if (v > worst) {
              worst = v;
              const parts = ms.map((m) => [m.material.name, bodyInside(root, [m], false)]).filter(([, x]) => x > 0).map(([n, x]) => `${n}:${(100 * x).toFixed(1)}`);
              worstWho = `${id} in ${e.itemId}:${e.id} [${parts.join(' ')}] path ${R.perks.peek(id)?.path}`; worstAt = actorAt(R, id);
            }
          }
        }
      }
      S.office.props = S.office.props.filter((p) => p.id !== 'letter_prop');
      step(30);
    }
    results.push({ name: 'moment:letter', pass: stood > 0 && worst < 0.01, desks: occupied.length, samples: stood, insidePct: +(100 * worst).toFixed(2), worstWho, worstAt });
    R.moments.full = false;
  }
  // 6. The printer taken out back (printer_jam, choice 0): the carriers, the one with the bat and the
  // printer itself stay clear of furniture and props from the lift to the walk-off, and the printer is
  // carried low, its top under each carrier's chin. A week's events land mid-carry (a launch party, an
  // incident, a standup) and must not call anyone away: the moment still plays to the end.
  {
    R.moments.full = true;
    S.pendingDecision = { eventId: 'printer_jam', subjectId: ids[0], stage: { prop: 'printer_jammed', anchor: 'kitchen', x: 1, y: 1 } };
    step(30);
    S.pendingDecision = null;
    S.office.props.push({ id: 'wreck_prop', prop: 'printer_wrecked', x: 1, y: 1, since: S.week, until: { weeks: 2 } });
    R.handleEvents([{ type: 'decisionResolved', eventId: 'printer_jam', choice: 0, subjectId: ids[0] }], S);
    let worst = 0, worstWho = null, worstAt = null, samples = 0, chin = Infinity, chinWho = null;
    const phases = new Set();
    const box = new THREE.Box3(), pbox = new THREE.Box3();
    // Each blow announces itself (hitl:moment 'hit', numbered from 0), for the sound to land on.
    const hits = [];
    const onHit = (e) => { if (e.detail?.phase === 'hit' && e.detail.key === 'printer_jam') hits.push(e.detail.hit); };
    addEventListener('hitl:moment', onHit);
    // It is a spotlight: announced on start and end with one key, and current while it plays.
    const spots = [];
    const onSpot = (e) => spots.push(e.detail);
    addEventListener('hitl:spotlight', onSpot);
    let spotSeen = false, quiet = null, cast = null;
    for (let i = 0; i < 30 * 30; i++) {
      step(1);
      const pm = R.moments.printerState;
      if (!pm) { if (phases.size) break; continue; }
      phases.add(pm.phase);
      // The three of them against each other, from the lift on.
      if (pm.phase !== 'gather' && pm.phase !== 'off') (cast ??= crowdMeasure(R, S, { ids: pm.people.map((r) => r.id) })).sample(dt);
      if (pm.phase === 'carry') spotSeen ||= R.spotlight?.()?.kind === 'printer_jam' && R.spotlight().expectedSeconds > 10;
      // Mid-carry: an unrelated line from a carrier is dropped, the moment's own line shows.
      if (pm.phase === 'carry' && pm.cue > 2 && quiet === null) {
        const id = pm.people[0].id;
        R.handleEvents([{ type: 'say', id: 'q-amb', week: S.week, staffId: id, text: 'Hello? Did I freeze?' }], S);
        step(2);
        const ambient = R.isSpeaking(id);
        R.handleEvents([{ type: 'say', id: 'q-mom', week: S.week, staffId: id, text: 'The printer has promoted itself to blocker.', moment: 'printer_jam' }], S);
        step(35);
        quiet = !ambient && R.isSpeaking(id);
      }
      if (pm.phase === 'carry' && pm.cue > 1 && !pm.interrupted) {
        pm.interrupted = true;
        R.handleEvents([{ type: 'celebrate', staffId: null, cause: 'Check launched' }, { type: 'incident', caught: false }, { type: 'standup', mode: 'daily', lines: S.staff.map((p) => ({ staffId: p.id, text: 'Busy.' })) }], S);
      }
      if (i % 2 || pm.phase === 'off') continue;
      samples++;
      pbox.setFromObject(pm.obj);
      pm.people.forEach((r, k) => {
        const root = charOf(R.scene, r.id);
        // Their own desk only while they are getting up from it.
        const own = new Set(pm.phase === 'gather' ? [R.perks.peek(r.id)?.seat] : []);
        for (const e of R.office.placed.values()) {
          if (own.has(e.id)) continue;
          const v = bodyInside(root, meshes(e.obj), false);
          if (v > worst) { worst = v; const ms = meshes(e.obj); worstWho = `${r.id} (${k < 2 ? `carrier ${k + 1}` : 'bat'}, ${pm.phase} at ${pm.s.toFixed(2)} of ${pm.len.toFixed(2)} m, twist ${pm.twists?.[Math.round(pm.s / 0.1)]?.toFixed(2)}, clear ${pm.clear}, pos ${root.position.x.toFixed(2)},${root.position.z.toFixed(2)}) in ${e.itemId}:${e.id} [${ms.map((m) => [m.material.name, bodyInside(root, [m], false)]).filter(([, x]) => x > 0).map(([n, x]) => `${n}:${(100 * x).toFixed(1)}`).join(' ')}]`; worstAt = actorAt(R, r.id); }
        }
        for (const p of R.props.current()) {
          if (p.prop === 'printer_wrecked') continue;
          const v = bodyInside(root, meshes(p.obj), false);
          if (v > worst) { worst = v; worstWho = `${r.id} (${pm.phase}) in ${p.prop}`; worstAt = actorAt(R, r.id); }
        }
        // The chin: the head is the top 45% of a character.
        if (k < 2 && (pm.phase === 'lift' || pm.phase === 'carry') && pm.obj.visible) {
          box.setFromObject(root);
          const gap = box.min.y + (box.max.y - box.min.y) * 0.55 - pbox.max.y;
          if (gap < chin) { chin = gap; chinWho = `${r.id} (${pm.phase})`; }
        }
      });
    }
    S.office.props = S.office.props.filter((p) => p.id !== 'wreck_prop');
    removeEventListener('hitl:moment', onHit);
    removeEventListener('hitl:spotlight', onSpot);
    const done = ['carry', 'down', 'smash', 'off'].every((x) => phases.has(x));
    const hitsOk = hits.join() === '0,1,2,3';
    const printerSpots = spots.filter((x) => x.kind === 'printer_jam');
    const spotOk = spotSeen && printerSpots.length === 2 && printerSpots[0].active && !printerSpots[1].active && printerSpots[0].key === printerSpots[1].key && !R.spotlight();
    const apart = cast?.result();
    results.push({ name: 'moment:printer', pass: done && worst < 0.01 && chin > 0 && hitsOk && spotOk && quiet === true && apart?.pairS === 0, phases: [...phases], castOverlapS: apart?.pairS ?? null, castNearest: apart?.nearest ?? null, hits, quiet, spotlight: { seen: spotSeen, events: spots.map((x) => `${x.active ? 'start' : 'end'} ${x.kind}`) }, samples, insidePct: +(100 * worst).toFixed(2), worstWho, worstAt, chinGap: +chin.toFixed(3), chinWho });
    R.moments.full = false;
    step(30);
  }
  // 6a. A chat at the water cooler: two people meet in front of it, turn to each other, paper cups in
  // hand, clear of furniture the whole time, and go back to their desks.
  {
    const host = S.office.placed.find((p) => p.itemId === 'espresso');
    const was = host && { itemId: host.itemId, level: host.level };
    let pass = false, info = { reason: 'no espresso to swap for a cooler' };
    if (host) {
      Object.assign(host, { itemId: 'water_cooler', level: 1 });
      step(30);
      const [a, b] = S.staff.map((p) => p.id);
      const sent = R.perks.send([a, b], host.id, { dur: 9 });
      let worst = 0, facing = 1, cups = 0, chatted = 0, goals = null;
      for (let i = 0; sent && i < 30 * 30; i++) {
        step(1);
        const ra = R.perks.peek(a), rb = R.perks.peek(b);
        if (!ra?.temp && !rb?.temp && chatted) break;
        if (ra?.temp?.anim !== 'cupsip' && rb?.temp?.anim !== 'cupsip') continue;
        chatted++;
        goals ??= [R.perks.peek(a).temp.goal, R.perks.peek(b).temp.goal];
        const roots = [charOf(R.scene, a), charOf(R.scene, b)];
        for (const r of roots) worst = Math.max(worst, bodyInside(r, furnitureOf(R)));
        // Each one's facing toward the other (1 straight at them), once they've turned from the walk in.
        // One turns well out toward the camera, so above 0.3 counts: turned to each other, not away.
        const [pa, pb] = roots.map((r) => r.position);
        if (chatted > 30) for (const [r, o] of [[roots[0], pb], [roots[1], pa]]) {
          const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(r.getWorldQuaternion(new THREE.Quaternion()));
          const to = new THREE.Vector3(o.x - r.position.x, 0, o.z - r.position.z).normalize();
          facing = Math.min(facing, fwd.x * to.x + fwd.z * to.z);
        }
        let seen = 0;
        for (const r of roots) r.traverse((m) => { if (m.isMesh && m.geometry?.parameters?.radiusTop === 0.03 && m.parent && m.visible) seen++; });
        cups = Math.max(cups, seen);
      }
      // Someone standing just in front of a chat spot, on the visitors' side: the pair never walks
      // into them (the chat doesn't start, or they keep clear).
      for (let i = 0; i < 30 * 15 && (R.perks.peek(a)?.temp || R.perks.peek(b)?.temp); i++) step(1);
      const c = S.staff[2]?.id;
      let closest = Infinity, standerSent = null;
      if (c && goals) {
        const [g0, g1] = goals;
        const from = charOf(R.scene, a).position;
        const ux = g1.x - g0.x, uz = g1.z - g0.z, ul = Math.hypot(ux, uz) || 1;
        let nx = -uz / ul, nz = ux / ul;
        if ((from.x - g0.x) * nx + (from.z - g0.z) * nz < 0) { nx = -nx; nz = -nz; }
        const sx = g0.x + nx * 0.5, sz = g0.z + nz * 0.5;
        R.standAt(c, sx, sz);
        R.catchFor(c, { anim: 'idle', t: Infinity, goal: { x: sx, z: sz, yaw: 0, anim: 'idle' }, back: true });
        step(5);
        standerSent = R.perks.send([a, b], host.id, { dur: 6 });
        for (let i = 0; standerSent && i < 30 * 20; i++) {
          step(1);
          const pc = charOf(R.scene, c).position;
          for (const w of [a, b]) {
            const p = charOf(R.scene, w).position;
            closest = Math.min(closest, Math.hypot(p.x - pc.x, p.z - pc.z));
          }
          if (!R.perks.peek(a)?.temp && !R.perks.peek(b)?.temp) break;
        }
        R.catchFor(c, null, { walk: true });
      }
      pass = sent && chatted > 30 && worst < 0.01 && facing > 0.3 && cups === 2 && standerSent !== null && closest >= 0.45;
      info = { sent, chatSamples: chatted, insidePct: +(100 * worst).toFixed(2), facing: +facing.toFixed(2), cups, standerSent, standerGap: closest === Infinity ? null : +closest.toFixed(2) };
      Object.assign(host, was);
      step(30);
    }
    results.push({ name: 'moment:cooler', pass, ...info });
  }
  // 6b. The same events resolved with no card (quietEvent): a ping-pong picture's stage shows for 15 s
  // of running play, through a pause, and goes; the jammed printer shows, goes, and is carried out
  // back to the end of the moment.
  {
    R.moments.full = true;
    const staged = (prop) => R.props.current().some((p) => p.prop === prop);
    R.handleEvents([{ type: 'quietEvent', eventId: 'ping_pong', subjectId: null, choice: 0, stage: { prop: 'picture_pingpong', anchor: 'wall', x: 3, y: 0, staffId: null } }], S);
    step(30);
    const pingShown = staged('picture_pingpong');
    // Its hold counts running play: 20 s paused leaves it up, then 15 s of play takes it down.
    R.setSpeed(0);
    step(30 * 20);
    R.setSpeed(1);
    step(30 * 10);
    const pingHeld = staged('picture_pingpong');
    step(30 * 6);
    const pingGone = !staged('picture_pingpong');
    S.office.props = S.office.props.filter((p) => p.prop !== 'printer_wrecked');
    S.office.props.push({ id: 'wreck_quiet', prop: 'printer_wrecked', x: 1, y: 1, since: S.week, until: { weeks: 2 } });
    R.handleEvents([{ type: 'quietEvent', eventId: 'printer_jam', subjectId: ids[0], choice: 0, stage: { prop: 'printer_jammed', anchor: 'kitchen', x: 1, y: 1, staffId: ids[0] } }], S);
    step(30);
    const jamShown = staged('printer_jammed');
    const phases = new Set();
    for (let i = 0; i < 30 * 40; i++) {
      step(1);
      const pm = R.moments.printerState;
      if (pm) phases.add(pm.phase);
      else if (phases.size) break;
    }
    S.office.props = S.office.props.filter((p) => p.id !== 'wreck_quiet');
    const carried = ['gather', 'lift', 'carry', 'down', 'smash', 'off'].every((p) => phases.has(p));
    results.push({ name: 'moment:quiet', pass: pingShown && pingHeld && pingGone && jamShown && carried, pingShown, pingHeld, pingGone, jamShown, phases: [...phases] });
    R.moments.full = false;
    step(30);
  }
  // 7. The visitor chair (first user test) in the current office: the founders crouch out of sight
  // and one goes to the visitor's shoulder, clear of furniture and props the whole way.
  {
    R.moments.full = true;
    const desk = [...R.office.placed.values()].find((e) => e.desk);
    for (const choice of [0, 1]) {
      S.pendingDecision = { eventId: 'first_user_test', subjectId: ids[0], stage: { prop: 'visitor_chair', anchor: 'subjectDesk', x: desk.x, y: desk.y } };
      let worst = 0, worstWho = null, worstAt = null, samples = 0;
      const beats = new Set();
      for (let i = 0; i < 30 * 16; i++) {
        if (i === 30 * 8) { S.pendingDecision = null; R.handleEvents([{ type: 'decisionResolved', eventId: 'first_user_test', choice, subjectId: ids[0] }], S); }
        step(1);
        if (i % 3) continue;
        for (const [id, what] of R.moments.active) {
          if (what !== 'visitor') continue;
          samples++;
          beats.add(R.moments.staging(id)?.beat);
          const root = charOf(R.scene, id);
          const own = new Set([R.perks.peek(id)?.seat]);
          for (const e of R.office.placed.values()) {
            if (own.has(e.id)) continue;
            const v = bodyInside(root, meshes(e.obj), false);
            if (v > worst) { worst = v; worstWho = `${id} (${R.moments.staging(id)?.beat}) in ${e.itemId}:${e.id} at ${root.position.x.toFixed(2)},${root.position.z.toFixed(2)} t ${i} path ${JSON.stringify(R.perks.peek(id)?.path)} goal ${JSON.stringify(R.perks.peek(id)?.temp?.goal)} seat ${R.perks.peek(id)?.seat} vseat ${JSON.stringify(R.moments.visitorState?.seat)} desk ${desk.id}`; worstAt = actorAt(R, id); }
          }
          for (const p of R.props.current()) {
            if (!p.obj.visible) continue;
            const v = bodyInside(root, meshes(p.obj), false);
            if (v > worst) { worst = v; worstWho = `${id} (${R.moments.staging(id)?.beat}) in ${p.prop} at ${root.position.x.toFixed(2)},${root.position.z.toFixed(2)}; prop at ${p.obj.position.x.toFixed(2)},${p.obj.position.z.toFixed(2)}; path ${JSON.stringify(R.perks.peek(id)?.path)}; t ${i}`; worstAt = actorAt(R, id); }
          }
        }
      }
      const want = choice === 0 ? 'flinch' : 'explain';
      results.push({ name: `moment:visitor:${want}`, pass: samples > 0 && beats.has('hide') && beats.has(want) && worst < 0.01, samples, beats: [...beats], insidePct: +(100 * worst).toFixed(2), worstWho, worstAt });
      step(30 * 8);
    }
    // With a real problem in it (project.userTest): the card is held for eight seconds and no longer, the
    // stranger comes and goes by the door, nobody walks through furniture or each other, the result is
    // told once, and the desk gets its own picture back.
    const told = [];
    const hear = (e) => { if (e.detail?.phase === 'beat' && e.detail.beat === 'result') told.push(e.detail.key); };
    addEventListener('hitl:moment', hear);
    const projects = S.projects;
    for (const [choice, name, want] of [[0, 'watch', ['hide', 'flinch', 'out']], [1, 'explain', ['hide', 'explain']], [2, 'skip', ['hide']]]) {
      const test = { problem: ['save_button', 'ok_cancel', 'logo_click'][choice], fixed: null };
      S.projects = [{ id: 'usertest', kind: 'new', name: 'Clippy Returns', progress: 5, pointsNeeded: 10, userTest: test }];
      S.pendingDecision = { eventId: 'first_user_test', subjectId: ids[0], stage: { prop: 'visitor_chair', anchor: 'subjectDesk', x: desk.x, y: desk.y } };
      told.length = 0;
      let worst = 0, worstWho = null, worstAt = null, met = 0, metWho = null, held = 0, seated = false, big = 0;
      const beats = new Set();
      for (let i = 0; i < 30 * 26; i++) {
        if (R.cardHold()) held = i / 30;
        if (i === 30 * 9) { test.fixed = choice === 0; S.pendingDecision = null; R.handleEvents([{ type: 'decisionResolved', eventId: 'first_user_test', choice, subjectId: ids[0] }], S); }
        step(1);
        const v = R.moments.visitorState, guest = v?.guest ?? R.moments.guests[0] ?? null;
        seated ||= guest?.state === 'seated';
        if (v?.stuck?.frame.visible) big++;
        if (i % 3) continue;
        const people = R.moments.active.filter(([, what]) => what === 'visitor').map(([id]) => ({ id, root: charOf(R.scene, id), own: R.perks.peek(id)?.seat, at: () => actorAt(R, id) }));
        for (const p of people) beats.add(R.moments.staging(p.id)?.beat);
        if (guest) people.push({ id: 'stranger', root: guest.char.root, own: guest.state === 'in' || guest.state === 'waiting' ? null : v?.desk?.id ?? desk.id, at: () => ({ x: guest.pos.x, z: guest.pos.z }) });
        for (const p of people) {
          for (const e of R.office.placed.values()) {
            if (p.own === e.id) continue;
            const inside = bodyInside(p.root, meshes(e.obj), false);
            if (inside > worst) { worst = inside; worstWho = `${p.id} in ${e.itemId}:${e.id} t ${(i / 30).toFixed(1)}`; worstAt = p.at(); }
          }
          for (const q of people) {
            if (q === p || q.id !== 'stranger') continue;
            if (Math.hypot(p.root.position.x - q.root.position.x, p.root.position.z - q.root.position.z) > 0.8) continue;
            const inside = bodyInside(p.root, meshes(q.root), false);
            if (inside > met) { met = inside; const a = p.root.position, b = q.root.position; metWho = `${p.id} t ${(i / 30).toFixed(1)} at ${a.x.toFixed(2)},${a.z.toFixed(2)}; stranger at ${b.x.toFixed(2)},${b.z.toFixed(2)} (${guest.state}); ${p.id} ${JSON.stringify(R.perks.peek(p.id))}`; }
          }
        }
      }
      const gone = !R.moments.visitorState && !R.moments.guests.length, screen = R.office.deskById(desk.id)?.screenKind;
      const pass = seated && gone && told.length === 1 && Math.abs(held - 8) < 0.2 && big > 30 && !screen?.isMaterial && want.every((b) => beats.has(b)) && worst < 0.01 && met < 0.01;
      results.push({ name: `moment:usertest:${name}`, pass, heldS: +held.toFixed(2), seated, gone, told: told.length, bigS: +(big / 30).toFixed(1), beats: [...beats], insidePct: +(100 * worst).toFixed(2), worstWho, worstAt, metPct: +(100 * met).toFixed(2), metWho });
      step(30 * 6);
    }
    removeEventListener('hitl:moment', hear);
    S.projects = projects;
    R.moments.full = false;
  }
  // 8. Behind a decision card: the game freezes the office while a decision is open (main.js calls
  // setPaused), and the moment the decision stages still plays through it; everyone else holds
  // still. Paused outright (speed 0), the moment holds still too. Stepped through render(), which
  // is where the freeze applies.
  {
    R.moments.full = true;
    const frame = (n) => { for (let i = 0; i < n; i++) { R.sync(S); R.render(1 / 30); } };
    // A desk whose sitter is at it (seated, not off on a hard problem).
    frame(30 * 3);
    const occupied = [...R.office.placed.values()].find((e) => e.desk && S.staff.some((p) => R.perks.peek(p.id)?.seat === e.id && p.mood !== 'away' && p.assignment?.type !== 'hardProblem' && R.isSeated(p.id)));
    const sitter = S.staff.find((p) => R.perks.peek(p.id)?.seat === occupied?.id);
    S.pendingDecision = { eventId: 'resignation_letter', subjectId: sitter?.id, stage: { prop: 'envelope', anchor: 'subjectDesk', x: occupied?.x, y: occupied?.y } };
    R.setPaused(true);
    const where = () => new Map([...S.staff].map((p) => { const root = charOf(R.scene, p.id); return [p.id, root ? root.position.clone() : null]; }));
    frame(1);
    const before = where();
    // The letter's poses seen (readpaper is the read beat).
    const actors = new Set(), beats = new Set();
    for (let i = 0; i < 30 * 14; i++) {
      frame(1);
      for (const [id, what] of R.moments.active) if (what === 'letter') { actors.add(id); beats.add(R.perks.peek(id)?.temp?.anim); }
    }
    const after = where();
    const moved = [...before].filter(([id, p]) => p && after.get(id) && p.distanceTo(after.get(id)) > 0.01).map(([id]) => id);
    const strays = moved.filter((id) => !actors.has(id));
    // Paused outright: whoever is in the moment holds still.
    R.setSpeed(0);
    const held = where();
    frame(60);
    const late = where();
    const drift = [...actors].filter((id) => held.get(id) && held.get(id).distanceTo(late.get(id)) > 0.001);
    R.setSpeed(1);
    R.setPaused(false);
    S.pendingDecision = null;
    frame(30 * 4);
    results.push({ name: 'moment:behind-card', pass: actors.size > 0 && beats.has('readpaper') && strays.length === 0 && drift.length === 0, desk: occupied?.id ?? null, sitter: sitter?.id ?? null, actors: [...actors], beats: [...beats], strays, drift });
    R.moments.full = false;
  }
  // 9. A Yak prompt that delivers an event stages it as a card would, without pausing anything: the
  // prop is drawn and its moment plays while the prompt is open (the fumes get fanned), and
  // answering it (chatPromptResolved) acts on the choice (the walls-down swing).
  {
    R.moments.full = true;
    const prompt = (id, kind, stage) => ({ id, kind, chatId: null, channel: 'general', fromId: null, week: S.week, expiresWeek: S.week + 4, options: [], resolved: null, stage, subjectId: ids[0] });
    S.chatPrompts = [prompt('cp900', 'coffee_machine_broke', { prop: 'smoke_puff', anchor: 'kitchen', x: 1, y: 1 })];
    let drawn = false, fanned = false;
    for (let i = 0; i < 30 * 30 && !fanned; i++) {
      step(1);
      drawn ||= R.props.current().some((x) => x.prop === 'smoke_puff');
      fanned ||= R.moments.active.some(([, what]) => what === 'fumes');
    }
    S.chatPrompts = [prompt('cp901', 'open_plan_office', { prop: 'sledgehammer', anchor: 'wall', x: 4, y: 0 })];
    // Answered once the hammer is up at the wall (or after 40 s), then given time to swing.
    const phases = new Set();
    let answeredAt = null;
    for (let i = 0; i < 30 * 60 && !phases.has('swing'); i++) {
      if (answeredAt === null && (R.moments.hammer?.phase === 'hold' || i === 30 * 40)) {
        answeredAt = i;
        S.chatPrompts[0].resolved = { choice: 0, week: S.week, replyId: null };
        R.handleEvents([{ type: 'chatPromptResolved', promptId: 'cp901', choice: 0 }], S);
      }
      step(1);
      if (R.moments.hammer) phases.add(R.moments.hammer.phase);
    }
    // The swing is a spotlight, and Skip (endSpotlight) cuts it short cleanly.
    const swingSpot = R.spotlight?.()?.kind ?? null;
    const skipped = R.endSpotlight?.() === true && !R.moments.hammer && !R.spotlight();
    S.chatPrompts = [];
    results.push({ name: 'moment:prompt-stage', pass: drawn && fanned && phases.has('swing') && swingSpot === 'open_plan_office' && skipped, drawn, fanned, phases: [...phases], swingSpot, skipped });
    R.moments.full = false;
    step(30 * 4);
  }
  // 10. A desk-staged prop names whose desk it is (stage.staffId): it goes on that person's desk even
  // when the anchor tile points at another one.
  {
    // The mock's staff have no deskId: two of them get the desks they sit at.
    const withDesk = S.staff.filter((p) => R.perks.peek(p.id)?.seat && R.office.placed.get(R.perks.peek(p.id).seat));
    const [a, b] = withDesk;
    const saved = [a, b].map((p) => p && [p, p.deskId]);
    for (const p of [a, b]) if (p) p.deskId = R.perks.peek(p.id).seat;
    let onTheirs = false;
    if (a && b) {
      const other = R.office.placed.get(a.deskId);
      S.pendingDecision = { eventId: 'resignation_letter', subjectId: b.id, stage: { prop: 'envelope', anchor: 'subjectDesk', x: other.x, y: other.y, staffId: b.id } };
      step(10);
      const env = R.props.current().find((x) => x.prop === 'envelope');
      onTheirs = env?.obj.userData.follow?.deskId === b.deskId && env?.staffId === b.id;
      S.pendingDecision = null;
      step(30 * 3);
    }
    for (const x of saved) if (x) { if (x[1] === undefined) delete x[0].deskId; else x[0].deskId = x[1]; }
    results.push({ name: 'prop:stageStaff', pass: onTheirs, staffId: b?.id ?? null, desk: b ? R.perks.peek(b.id)?.seat ?? null : null });
  }
  // 11. The pivot board's writing reads from the default camera and faces the room. A whiteboard
  // standing at the cut-away front edge doesn't get it (the camera would see the face against that
  // wall): the writing goes up on a back wall instead. A board by a back wall keeps it.
  {
    const { footprint } = await import('./layout.js');
    const L = R.office.current.L, f = footprint('whiteboard', 0);
    const used = new Set();
    for (const p of S.office.placed) { const g = footprint(p.itemId, p.rot ?? 0); for (let x = 0; x < g.w; x++) for (let y = 0; y < g.h; y++) used.add(`${p.x + x},${p.y + y}`); }
    for (const [x, y] of L.blocked) used.add(`${x},${y}`);
    const free = (x, y) => { for (let i = 0; i < f.w; i++) for (let j = 0; j < f.h; j++) if (used.has(`${x + i},${y + j}`)) return false; return true; };
    const row = (y) => { for (let x = 1; x < L.grid.w - f.w - 1; x++) if (free(x, y)) return { x, y }; return null; };
    R.spotTrace = true;
    const scrawlOn = (at) => {
      S.office.placed = S.office.placed.filter((p) => p.id !== 'wb_test');
      S.office.placed.push({ id: 'wb_test', itemId: 'whiteboard', level: 1, ...at, rot: 0 });
      S.pendingDecision = { eventId: 'pivot_pitch', subjectId: ids[0], stage: { prop: 'whiteboard_scrawl', anchor: 'whiteboard', x: at.x, y: at.y } };
      step(10);
      const o = R.props.current().find((x) => x.prop === 'whiteboard_scrawl')?.obj;
      const onWall = !!o?.userData.span;
      const search = R.debug.spots.whiteboard_scrawl?.face;
      const reasons = search?.candidates.flatMap((q) => q.reasons) ?? [];
      const recorded = search?.selected != null && search.fallback === onWall && (onWall
        ? reasons.includes('face points away from camera') && reasons.includes('insufficient room in front of face')
        : search.selectedIndex >= 0 && search.candidates[search.selectedIndex].reasons.length === 0);
      S.pendingDecision = null;
      S.office.placed = S.office.placed.filter((p) => p.id !== 'wb_test');
      step(20);
      return { onWall, recorded, reasons };
    };
    const front = row(L.grid.h - f.h), back = row(1);
    const frontResult = front ? scrawlOn(front) : null, backResult = back ? scrawlOn(back) : null;
    results.push({ name: 'prop:pivotBoard', pass: frontResult?.onWall === true && backResult?.onWall === false && frontResult.recorded && backResult.recorded, front, frontResult, back, backResult });
  }
  // 12. The letter's named reader is always castable under the decision freeze: caught in a
  // standup, a party pose, mid-walk or at work somewhere else, they go to their seat and read it.
  // From the letter finding them there until the chair has rolled back, offSeat is the furthest they are
  // from it, and sat is whether they stay seated.
  {
    R.moments.full = true;
    const frame = (n) => { for (let i = 0; i < n; i++) { R.sync(S); R.render(1 / 30); } };
    frame(30 * 2);
    const cases = {};
    for (const [name, catchThem] of [
      ['standup', (id) => R.catchFor(id, { anim: 'idle', t: Infinity, standup: true }, { walk: true })],
      ['party', (id) => R.catchFor(id, { anim: 'celebrate', t: 1.8, keepPos: true }, { walk: false })],
      ['walking', (id) => R.catchFor(id, null, { walk: true })],
      // A hard problem is worked at the whiteboard, so their own place is not their seat. This one plays
      // with the clock running, when people also step aside for furniture that moves.
      ['whiteboard', (id) => { S.staff.find((p) => p.id === id).assignment = { type: 'hardProblem', targetId: null }; frame(30 * 12); }],
    ]) {
      // Someone new each time: a chair still out from the last letter would not move again.
      const who = S.staff.find((p) => !Object.values(cases).some((c) => c.id === p.id) && R.perks.peek(p.id)?.seat && R.isSeated(p.id) && p.mood !== 'away' && !R.walkOf(p.id)?.temp?.moment);
      if (!who) { cases[name] = { id: null, read: false }; continue; }
      const job = who.assignment;
      const deskId = R.perks.peek(who.id).seat, d = R.office.placed.get(deskId);
      catchThem(who.id);
      S.pendingDecision = { eventId: 'hearing_summons', subjectId: who.id, stage: { prop: 'envelope', anchor: 'subjectDesk', x: d.x, y: d.y, staffId: who.id } };
      R.setPaused(name !== 'whiteboard');
      let read = false;
      for (let i = 0; i < 30 * 25 && !read; i++) { frame(1); read = R.perks.peek(who.id)?.temp?.anim === 'readpaper'; }
      let offSeat = 0, sat = true;
      const root = charOf(R.scene, who.id), seat = d.desk.seat;
      for (let i = 0; read && i < 60 && !(R.walkOf(who.id)?.temp?.delay === 0); i++) {
        offSeat = Math.max(offSeat, Math.hypot(root.position.x - seat.x, root.position.z - seat.z));
        sat &&= R.isSeated(who.id);
        frame(1);
      }
      R.setPaused(false);
      S.pendingDecision = null;
      who.assignment = job;
      frame(30 * 8);
      cases[name] = { id: who.id, read, offSeat: +offSeat.toFixed(2), sat };
    }
    results.push({ name: 'moment:letter-claim', pass: Object.values(cases).every((c) => c.read && c.sat && c.offSeat < 0.2), ...cases });
    const lifecycle = {};
    const waitFor = (test, frames = 900) => { for (let i = 0; i < frames; i++) { frame(1); if (test()) return true; } return false; };
    for (const name of ['cancel', 'low', 'away', 'away-read', 'cancel-away', 'fallback']) {
      R.moments.full = name !== 'low';
      const who = S.staff.find((p) => R.perks.peek(p.id)?.seat && p.mood !== 'away' && !R.walkOf(p.id)?.temp?.moment);
      if (!who) { lifecycle[name] = { pass: false, why: 'no reader' }; continue; }
      const mood = who.mood, desk = R.office.placed.get(R.perks.peek(who.id).seat);
      R.catchFor(who.id, { anim: 'idle', t: Infinity, standup: true }, { walk: true });
      S.pendingDecision = { eventId: 'hearing_summons', subjectId: who.id, stage: { prop: 'envelope', anchor: 'subjectDesk', x: desk.x, y: desk.y, staffId: who.id } };
      R.setPaused(true);
      const claimed = waitFor(() => R.moments.staging(who.id)?.moment === 'letter');
      const nav = R.office.nav(), blocked = nav.isBlocked;
      let fallback = false, read = false, slump = false, returned = false, released = false, hidden = false;
      try {
        if (name === 'fallback') {
          nav.isBlocked = (x, z, radius) => radius != null || blocked(x, z, radius);
          read = waitFor(() => R.moments.staging(who.id)?.beat === 'read');
          fallback = R.trace.lines(200).some((x) => x.id === who.id && x.what === 'fallback');
          nav.isBlocked = blocked;
          slump = waitFor(() => R.moments.staging(who.id)?.beat === 'slump');
          returned = waitFor(() => !R.walkOf(who.id)?.temp?.moment && !R.walkOf(who.id)?.path.length && R.isSeated(who.id));
        } else {
          if (name.startsWith('cancel')) S.pendingDecision = null;
          if (name === 'away-read') read = waitFor(() => R.moments.staging(who.id)?.beat === 'read');
          if (name === 'away' || name === 'away-read') who.mood = 'away';
          released = waitFor(() => R.walkOf(who.id)?.temp?.moment !== 'letter');
          if (name === 'low') {
            for (let i = 0; i < 900; i++) {
              frame(1);
              released &&= !R.walkOf(who.id)?.temp?.moment && !R.walkOf(who.id)?.path.length;
            }
          }
          if (name === 'cancel-away') who.mood = 'away';
          if (name.includes('away')) { R.setPaused(false); hidden = waitFor(() => R.walkOf(who.id)?.hidden); }
        }
      } finally {
        nav.isBlocked = blocked;
        S.pendingDecision = null;
        who.mood = mood;
        R.setPaused(false);
        frame(30 * 12);
      }
      const pass = claimed && (name === 'fallback' ? fallback && read && slump && returned : released && (!name.includes('away') || hidden) && (name !== 'away-read' || read));
      lifecycle[name] = { pass, claimed, released, hidden, fallback, read, slump, returned };
    }
    results.push({ name: 'moment:letter-lifecycle', pass: Object.values(lifecycle).every((c) => c.pass), ...lifecycle });
    R.moments.full = false;
  }
  await letterAtWalls(R, S, results);
  R.perks.hold = false;
  return results;
}

// A letter at a desk with a wall close behind its chair: along the side wall, along the back wall, and
// in the corner between them. Its sitter gets into the seat in the first place, reads the letter and sits
// down again; they and the chair stay out of the walls and they stay clear of all furniture.
//   seatOff:   metres from the seat once everyone has settled
//   sheetPct:  share of the letter in hand that is inside their desk or what stands on it
//   chairWall: how far into a wall the chair gets (its star base may touch the skirting)
//   bodyWall:  how far into a wall the reader gets
async function letterAtWalls(R, S, results) {
  const LAYOUTS = { side: [1, [[0, 5], [0, 3], [0, 7]]], back: [2, [[6, 0], [3, 0], [9, 0]]], corner: [1, [[0, 0], [0, 3]]] };
  const frame = (n) => { for (let i = 0; i < n; i++) { R.sync(S); R.render(1 / 30); } };
  const keep = { placed: S.office.placed, staff: S.staff, props: S.office.props };
  const cases = {}, box = new THREE.Box3();
  R.moments.full = true;
  for (const [name, [rot, spots]] of Object.entries(LAYOUTS)) {
    S.office.placed = spots.map(([x, y], i) => ({ id: `wall_${name}_${i}`, itemId: 'desk', level: 1, x, y, rot }));
    S.staff = keep.staff.filter((p) => p.mood !== 'away' && p.assignment?.type !== 'hardProblem').slice(0, spots.length);
    S.office.props = [];
    frame(30 * 30);
    const id = `wall_${name}_0`, e = R.office.placed.get(id), who = S.staff.find((p) => R.perks.peek(p.id)?.seat === id);
    if (!who) { cases[name] = { id: null, pass: false }; continue; }
    const root = charOf(R.scene, who.id), seat = e.desk.seat, L = R.office.current.L, outside = (b) => Math.max(0, -L.W / 2 - b.min.x, -L.D / 2 - b.min.z);
    const seatOff = Math.hypot(root.position.x - seat.x, root.position.z - seat.z);
    who.deskId = id;       // where the envelope goes
    S.office.props = [{ id: 'letter_prop', prop: 'envelope', anchor: 'subjectDesk', staffId: who.id, x: e.x, y: e.y, since: S.week, until: { weeks: 2 } }];
    let read = false, back = false, inside = 0, worst = null, sheet = 0, chairWall = 0, bodyWall = 0;
    for (let i = 0; i < 30 * 25 && !back; i++) {
      frame(1);
      const temp = R.walkOf(who.id)?.temp, up = temp?.moment === 'letter', chair = R.office.placed.get(id).chair;
      if (chair) chairWall = Math.max(chairWall, outside(box.setFromObject(chair)));
      if (!up) { back = read && R.isSeated(who.id); continue; }
      if (R.moments.staging(who.id)?.beat === 'read') { read = true; S.office.props = []; }
      const body = new THREE.Box3().setFromPoints(vertices(root, 8, (o) => shown(o, root)));
      bodyWall = Math.max(bodyWall, outside(body));
      const held = R.moments.staging(who.id)?.held;
      if (held) { const pts = vertices(held, 1); sheet = Math.max(sheet, insideCount(pts, meshes(R.office.placed.get(id).obj)) / pts.length, exact?.(held, meshes(R.office.placed.get(id).obj), () => true) ?? 0); }
      if (R.isSeated(who.id)) continue;
      for (const p of R.office.placed.values()) for (const m of meshes(p.obj)) {
        const v = bodyInside(root, [m], false);
        if (v > inside) { inside = v; worst = `${p.id} ${m.material.name}`; }
      }
    }
    delete who.deskId;
    cases[name] = { id: who.id, pass: seatOff < 0.1 && read && back && inside < 0.01 && sheet < 0.01 && chairWall < 0.03 && bodyWall < 0.03, seatOff: +seatOff.toFixed(2), read, back, insidePct: +(100 * inside).toFixed(2), worst, sheetPct: +(100 * sheet).toFixed(2), chairWall: +chairWall.toFixed(2), bodyWall: +bodyWall.toFixed(2) };
  }
  results.push({ name: 'moment:letter-wall', pass: Object.values(cases).every((c) => c.pass), ...cases });
  Object.assign(S.office, { placed: keep.placed, props: keep.props });
  S.staff = keep.staff;
  R.moments.full = false;
  frame(30);
}

// Pair perks in a small office: a foosball table on a free tile with room round it. The start rules
// must allow a pair game there (perks.pairReady) within a minute of settling, and two people sent to
// the table must get as far as playing. Random visits are held off, so nothing depends on a pick.
// Growth walks to a clear spot; company cheers stay at each participant's own desk.
export async function runCelebrationChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  R.perks.hold = true;
  const step = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  const promoted = S.staff.find((p) => p.id === 's6');
  promoted.path = null;
  for (let i = 0; i < 180; i++) step();
  // 'farewell' and 'fired' go last: each takes the person leaving out of the state.
  for (const kind of ['growth', 'company_party', 'deal', 'ambition_step', 'click', 'ai_interview', 'game', 'farewell', 'fired']) {
    // A career path that isn't due a scene of its own (growth-scene.js).
    if (kind === 'growth') promoted.path = 'tech_lead';
    else if (kind === 'game') setupGame(R, S, { seconds: 8, walker: false });
    else if (kind === 'deal') setupDeal(R, S);
    else if (kind === 'ambition_step') await setupAmbitionStep(R, S, { passer: true });
    else if (kind === 'click') setupClick(R, S);
    else if (kind === 'ai_interview') setupAiInterview(R, S, { settle: 0 });
    else if (kind === 'farewell') setupFired(R, S, { reason: 'moved_on' });
    else if (kind === 'fired') setupFired(R, S);
    else R.handleEvents([{ type: 'celebrate', staffId: null }], S);
    let worst = 0, worstWho = null, samples = 0, seen = false, ended = false, cast = null;
    for (let i = 0; i < 30 * 25; i++) {
      step();
      const actors = R.moments.active.filter(([, m]) => m === kind);
      if (actors.length) seen = true;
      // Everyone at a company party gets up at once, from desks side by side and back to back.
      if ((kind === 'company_party' || kind === 'ambition_step') && actors.length) (cast ??= crowdMeasure(R, S, { ids: actors.map(([id]) => id) })).sample(dt);
      if (seen && !actors.length) { ended = true; break; }
      if (i % 3) continue;
      for (const [id] of actors) {
        const root = charOf(R.scene, id), st = R.moments.staging(id), rec = R.perks.peek(id);
        // Seated cheers and the first steps away from a seat may occupy their own chair.
        const leaving = kind === 'fired' || kind === 'farewell';
        const own = kind === 'company_party' || kind === 'deal' || kind === 'ambition_step' || kind === 'click' || kind === 'game' || leaving || st.role === 'coworker' || st.beat === 'walk' ? new Set([rec.seat]) : new Set();
        // A seated bystander stays in the chair they were in while desks are reassigned round them.
        if (leaving && R.isSeated(id)) own.add(nearestDesk(R, root.position.x, root.position.z));
        // The interview sits at the meeting table, in its chair, until they get up from it.
        if (kind === 'ai_interview' && st.beat !== 'walk') own.add(R.office.current.zones.meeting?.id);
        const overlap = bodyInside(root, furnitureOf(R, own), false);
        samples++;
        if (overlap > worst) { worst = overlap; worstWho = id; }
      }
    }
    const apart = cast?.result();
    results.push({ name: 'moment:' + kind, pass: seen && ended && samples > 0 && worst < 0.01 && !(apart?.pairS > 0), ...(apart && { castOverlapS: apart.pairS, castNearest: apart.nearest }), seen, ended, samples, insidePct: +(100 * worst).toFixed(2), worstWho });
    for (let i = 0; i < 180; i++) step();
  }
  return results;
}

// A new product goes out: the company's first, or a later one's short scene (launch.js). `rest` is
// seconds of play to count since the last staged moment.
export function setupLaunch(R, S, { first = false, rest = 301 } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  const p = { ...S.products[0], id: `launch_${S.products.length}_${first}`, name: 'Yak Tracker', version: 1, launchedWeek: S.week, alive: true };
  S.products = first ? [p] : [...S.products, p];
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }));
  // A game has one first launch.
  if (first) R.swoop.setGame(p.id + Math.random());
  R.swoop.step(0, rest);
  R.handleEvents([{ type: 'launch', productId: p.id }], S);
  return R.moments.active.find(([, m]) => m === 'launch')?.[0] ?? null;
}

// What the sim adds as somebody at that desk leaves: one of the three things on it.
function leaveBehind(S, p, deskId) {
  const things = ['duck', 'cactus', 'globe'], thing = things[[...p.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 3];
  S.leftBehind = [...(S.leftBehind ?? []).filter((l) => l.deskId !== deskId), ...(deskId ? [{ deskId, staffId: p.id, thing, untilWeek: S.week + 26 }] : [])];
}

// Staff member `who` leaves after nine years (goodbye.js); without `who`, the first one the scene can
// film at once. With `wait`, one it films a little later will do. -> their id, or null when nobody could be.
export function setupGoodbye(R, S, { who = null, reason = 'moved_on', rest = 601, wait = false } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }));
  // Everyone keeps the desk they are at: without one of their own, all those after a leaver move up.
  for (const p of S.staff) p.deskId ??= R.perks.peek(p.id)?.seat ?? null;
  for (const p of S.staff.filter((q) => (who ? q.id === who : !q.founder))) {
    // A game has one of these.
    R.swoop.setGame(p.id + Math.random());
    R.swoop.step(0, rest);
    p.hiredWeek = S.week - 9 * 52;
    const left = S.leftBehind;
    leaveBehind(S, p, p.deskId);
    R.handleEvents([{ type: 'resign', staffId: p.id, name: p.name, fired: false, reason }], S);
    if (!R.goodbyes.active && !(wait && R.goodbyes.waiting)) S.leftBehind = left;
    if (!R.goodbyes.active && !(wait && R.goodbyes.waiting)) { R.goodbyes.forget(); continue; }
    S.staff = S.staff.filter((q) => q !== p);
    R.sync(S);
    return p.id;
  }
  return null;
}

// Somebody up from their desk leaves: they go back to it for their things, and the scene films them from
// there. `frame` plays one frame. -> their id, or null when nobody was filmed.
function goodbyeFromAway(R, S, frame) {
  for (let i = 0; i < 30 * 90; i++) {
    R.perks.hold = false;
    frame();
    if (i % 15) continue;
    const p = S.staff.find((q) => {
      const w = R.walkOf(q.id), desk = R.office.current.desks.find((d) => d.id === R.perks.peek(q.id)?.seat);
      if (q.founder || !w || w.hidden || !desk) return false;
      const far = Math.hypot(w.at.x - desk.seat.x, w.at.z - desk.seat.z);
      return far > 2 && far < 9;
    });
    if (!p || !setupGoodbye(R, S, { who: p.id, wait: true })) continue;
    for (let j = 0; j < 30 * 15 && R.goodbyes.waiting; j++) frame();
    if (R.goodbyes.active) return p.id;
  }
  return null;
}

// Puts a fridge on open floor, turned `rot`, and sends whoever is nearest to it. narrow: a plant stands on
// the tile beside its hinge, so its door only opens straight out. gone: they find their lunch gone. Takes
// the one before it away. -> { id, who }, or null without room for it.
export async function setupFridge(R, S, { rot = 0, narrow = false, gone = false } = {}) {
  const { footprint, worldToTile } = await import('./layout.js');
  R.perks.hold = true;
  S.pendingDecision = null;
  S.office.placed = S.office.placed.filter((p) => !p.id.startsWith('check_fridge'));
  R.sync(S);
  const { L } = R.office.current, used = new Set(L.blocked.map(([x, y]) => `${x},${y}`));
  for (const p of S.office.placed) { const f = footprint(p.itemId, p.rot); for (let x = 0; x < f.w; x++) for (let y = 0; y < f.h; y++) used.add(`${p.x + x},${p.y + y}`); }
  const open = (x, y) => [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => x + i >= 0 && y + j >= 0 && x + i < L.grid.w && y + j < L.grid.h && !used.has(`${x + i},${y + j}`)));
  let at = null, near = Infinity;
  for (let x = 1; x < L.grid.w - 1; x++) for (let y = 1; y < L.grid.h - 1; y++) {
    const d = Math.hypot(x - L.grid.w / 2, y - L.grid.h / 2);
    if (d < near && open(x, y)) { near = d; at = { x, y }; }
  }
  if (!at) return null;
  const id = `check_fridge_${rot}${narrow ? 'n' : ''}${gone ? 'g' : ''}`;
  S.office.placed = [...S.office.placed, { id, itemId: 'fridge', level: 1, ...at, rot }];
  R.sync(S);
  const e = R.office.placed.get(id);
  if (narrow) {
    const p = besideHinge(e), t = worldToTile(L, p.x, p.z);
    S.office.placed = [...S.office.placed, { id: 'check_fridge_plant', itemId: 'plant', level: 1, x: t.x, y: t.y, rot: 0 }];
    R.sync(S);
  }
  // It finishes putting itself together first.
  for (let i = 0; i < 60; i++) R.advance(1 / 30);
  const far = (p) => { const c = charOf(R.scene, p.id); return c ? Math.hypot(c.position.x - e.target.x, c.position.z - e.target.z) : Infinity; };
  const who = S.staff.filter((p) => p.mood !== 'away' && !p.remote).sort((a, b) => far(a) - far(b))[0].id;
  return R.perks.send([who], id, { gone }) ? { id, who } : null;
}

// Somebody at the fridge from arriving to walking off, turned each way, with room for the door to swing
// wide and without, taking a drink and finding their lunch gone. They never stand in the fridge, its door
// or the plant beside it; the door goes through nothing; the carton stays out of their head; it ends shut.
export async function runFridgeChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.advance(dt); };
  for (const narrow of [false, true]) for (const gone of [false, true]) for (const rot of [0, 1, 2, 3]) {
    const name = `moment:fridge:${narrow ? 'narrow' : 'wide'}:${gone ? 'gone' : 'drink'}-turn${rot}`;
    const set = await setupFridge(R, S, { rot, narrow, gone });
    if (!set) { results.push({ name, pass: false, reason: 'no room for it, or not sent' }); continue; }
    const { id, who } = set, root = charOf(R.scene, who), door = () => R.perks.fridges.debug.find((d) => d.id === id);
    const at = () => { const st = R.moments.staging(who); return st?.moment === 'fridge' ? st : null; };
    for (let i = 0; i < 30 * 40 && !at(); i++) frame();
    const out = { frames: 0, body: 0, worst: null, leaf: 0, carton: 0, wide: null, beats: [] };
    for (let st; out.frames < 30 * 14 && (st = at()); out.frames++) {
      if (out.beats.at(-1) !== st.beat) out.beats.push(st.beat);
      if (door().ajar > 0.5) out.wide = door().wide;
      // Every frame while the door moves: it is past somebody in two.
      const moving = door().ajar > 0 && door().ajar < 1;
      if (moving || out.frames % 3 === 0) {
        const body = bodyInside(root, furnitureOf(R), false);
        if (body > out.body) { out.body = body; out.worst = `${st.beat} at ${(out.frames * dt).toFixed(2)} s, door ${door().ajar}`; }
        const leaf = vertices(R.office.placed.get(id).obj.getObjectByName('fridge_door'), 2);
        out.leaf = Math.max(out.leaf, insideCount(leaf, furnitureOf(R, new Set([id]))) / leaf.length);
        if (st.held) out.carton = Math.max(out.carton, bodyInside(st.held, meshes(headCentre(root).parent)));
      }
      frame();
    }
    for (let i = 0; i < 30; i++) frame();
    const beats = out.beats.join(), ends = door().ajar;
    const pass = beats === (gone ? 'open,stare,take,missing,suspect,mourn,shut,leave' : 'open,stare,take,shut,drink')
      && out.body < 0.01 && out.leaf === 0 && out.carton === 0 && out.wide === !narrow && ends === 0;
    results.push({ name, pass, who, beats, insidePct: +(100 * out.body).toFixed(2), worst: out.worst, doorInsidePct: +(100 * out.leaf).toFixed(2), cartonInHeadPct: +(100 * out.carton).toFixed(2), swungWide: out.wide, endsAjar: ends });
  }
  return results;
}

// A game's first incident of the worst kind (first-alarm.js), with the product down unless `down` is false.
// -> the id of whoever sees it first, or null when it isn't filmed.
export function setupFirstAlarm(R, S, { down = true, rest = 601 } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  S.outage = null;
  R.sync(S);
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }));
  // A game has one of these.
  R.swoop.setGame('alarm' + Math.random());
  S.incidentLog = [];
  R.firstAlarm.meet(S);
  R.swoop.step(0, rest);
  const e = { kind: 'db_wipe', productId: S.products[0]?.id ?? null, caught: false, severity: 5 };
  S.incidentLog.push({ week: S.week, ...e });
  if (down) S.outage = { productId: e.productId, kind: e.kind, severity: 5, weeks: 0, unrecoverable: false, responderIds: S.staff.slice(0, 3).map((p) => p.id), etaWeeks: 2, cost: { cash: 0, brand: 0, customers: 0 }, cause: '' };
  R.sync(S);
  R.handleEvents([{ type: 'incident', ...e }], S);
  return R.firstAlarm.debug?.who ?? null;
}

// That close-up from all four views. The camera goes through nothing on its way in or out, and
// nobody's head fills the picture; it sees their face, half turned to it, as they start back; they are in no furniture; and every screen in the
// office has turned red by the time the incident begins.
export async function runFirstAlarmChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 240; i++) frame();
  const pos = new THREE.Vector3(), was = new THREE.Vector3(), way = new THREE.Vector3(), ahead = new THREE.Vector3(), cast = new THREE.Raycaster();
  const desks = () => R.office.current.desks.filter((d) => d.screen);
  R.setQuality('medium');   // nobody films it on Low, where these checks run
  for (let view = 0; view < 4; view++) {
    const id = setupFirstAlarm(R, S), seat = R.firstAlarm.debug?.desk ?? null;
    const out = { frames: 0, worst: 0, face: 180, seen: 1, looked: 0, through: null, headNear: Infinity, early: 0, reds: null };
    const { targets, drawn } = inTheWay(R);
    for (let i = 0; id && i < 30 * 6 && R.swoop.active; i++) {
      frame();
      const run = R.firstAlarm.debug, reds = desks().filter((d) => d.screenKind === 'red').length;
      out.frames++;
      if (run && run.t < ALARM.red - dt) out.early = Math.max(out.early, reds);
      if (!run) out.reds ??= reds;
      // Their face, from the shock to when the camera starts back.
      if (run && run.t > ALARM.dread && run.t < ALARM.leave) {
        const { film } = R.probe(id);
        out.looked++;
        out.face = Math.min(out.face, film?.faceCam ?? 180);
        out.seen = Math.min(out.seen, film?.visible ?? 0);
      }
      if (!R.swoop.active) break;
      R.swoop.camera.getWorldPosition(pos);
      if (i && pos.y < 4) {
        way.subVectors(pos, was);
        cast.set(was, way.clone().normalize());
        cast.far = way.length() + 0.05;
        const hit = way.length() > 1e-4 && solidHits(cast, targets).find((h) => drawn(h.object));
        if (hit) out.through ??= `${hit.object.material?.name || hit.object.name || 'mesh'} at ${(out.frames * dt).toFixed(2)} s`;
      }
      // Heads it is looking toward: it flies in past a neighbour's.
      R.swoop.camera.getWorldDirection(ahead);
      for (const p of S.staff) if (!R.walkOf(p.id)?.hidden) {
        way.set(...R.eyesOf(p.id)).sub(pos);
        if (way.angleTo(ahead) < Math.PI / 4) out.headNear = Math.min(out.headNear, way.length());
      }
      was.copy(pos);
      if (run && i % 3 === 0) out.worst = Math.max(out.worst, bodyInside(charOf(R.scene, id), furnitureOf(R, new Set([seat])), false));
    }
    const all = desks().length;
    const pass = !!id && out.frames * dt > ALARM.land && out.looked > 10 && out.face <= 60 && out.seen >= 0.6 && out.worst < 0.01 && !out.through && out.headNear > 0.45 && out.early === 0 && out.reds === all;
    results.push({ name: `moment:first_alarm:${view}`, pass, who: id, refused: R.firstAlarm.refused, seconds: +(out.frames * dt).toFixed(2), insidePct: +(100 * out.worst).toFixed(2), cameraThrough: out.through, nearestHeadM: +out.headNear.toFixed(2), faceDeg: out.face, seen: out.seen, redEarly: out.early, red: out.reds, desks: all });
    // It plays out, the lights come back, and the view turns, which keeps swoops away for four seconds.
    S.outage = null;
    for (let i = 0; i < 30 * 27; i++) frame();
    results.push(...flightCases(R, S, 'first_alarm', view));
    R.rotateView(1);
    for (let i = 0; i < 150; i++) frame();
  }
  R.setQuality('low');
  return results;
}

// What people leave on their desks. It shows only once they are up from their chair; it stays while
// somebody new sits there and works; it moves with the desk and goes with it. Then every desk has one,
// each of the three things in turn, while everybody at them is worn out and tries every way of sitting:
// nobody's body or arms go into it.
export async function runLeftBehindChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [], add = (name, pass, more) => results.push({ name: `moment:left_behind:${name}`, pass, ...more });
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  const run = (seconds, each = () => {}) => { for (let i = 0; i < seconds / dt; i++) { frame(); each(i); } };
  const place = (o) => [o.position.x, o.position.z].map((v) => +v.toFixed(3));
  run(8);
  for (const p of S.staff) p.deskId ??= R.perks.peek(p.id)?.seat ?? null;
  const donor = structuredClone(S.staff.find((p) => !p.founder));
  const who = setupFired(R, S), entry = S.leftBehind?.at(-1), desk = entry?.deskId, seat = R.office.current.desks.find((d) => d.id === desk)?.seat;
  if (!who || !seat) { add('fired', false, { why: 'nobody could be let go' }); return results; }
  const out = { early: 0, shownAt: null, insidePct: 0 };
  run(12, (i) => {
    const o = R.props.leftOn(desk), root = charOf(R.scene, who);
    if (!o?.visible) return;
    out.shownAt ??= +(i * dt).toFixed(2);
    if (!root) return;
    if (Math.hypot(root.position.x - seat.x, root.position.z - seat.z) < 0.5) out.early++;
    if (i % 3 === 0) out.insidePct = Math.max(out.insidePct, +(100 * bodyInside(root, meshes(o))).toFixed(2));
  });
  add('fired', out.shownAt !== null && !out.early && out.insidePct < 1, { who, thing: entry.thing, ...out });

  const newcomer = { ...donor, id: 'left_behind_new', name: 'Kit New', deskId: desk, mood: 'ok', strain: 0, remote: false, menteeId: null, training: null, assignment: { type: 'project', targetId: null } };
  S.staff.push(newcomer);
  let sat = null, inside = 0;
  const before = place(R.props.leftOn(desk));
  run(50, (i) => {
    const root = charOf(R.scene, newcomer.id), w = R.walkOf(newcomer.id);
    if (!root || !w || w.path.length || Math.hypot(w.at.x - seat.x, w.at.z - seat.z) > 0.3) return;
    sat ??= +(i * dt).toFixed(1);
    if (i % 6 === 0) inside = Math.max(inside, bodyInside(root, meshes(R.props.leftOn(desk))));
  });
  const still = R.props.leftOn(desk);
  add('newcomer', sat !== null && !!still?.visible && place(still).join() === before.join() && inside < 0.01, { sat, insidePct: +(100 * inside).toFixed(2) });

  // Two desks change places.
  const mine = S.office.placed.find((p) => p.id === desk), other = S.office.placed.find((p) => p.itemId === 'desk' && p.id !== desk);
  const inDesk = (o) => { const d = R.office.placed.get(desk).obj, r = d.rotation.y, x = o.position.x - d.position.x, z = o.position.z - d.position.z; return [x * Math.cos(r) - z * Math.sin(r), x * Math.sin(r) + z * Math.cos(r)]; };
  const was = inDesk(still), spot = place(still);
  for (const k of ['x', 'y', 'rot']) [mine[k], other[k]] = [other[k], mine[k]];
  run(3);
  const moved = R.props.leftOn(desk), now = moved && inDesk(moved);
  add('moved', !!moved?.visible && place(moved).join() !== spot.join() && Math.hypot(now[0] - was[0], now[1] - was[1]) < 0.01, { from: spot, to: moved && place(moved) });

  S.staff = S.staff.filter((p) => p !== newcomer);
  S.office.placed = S.office.placed.filter((p) => p !== mine);
  run(2);
  add('sold', !R.props.leftOn(desk), {});

  // The first and last of its weeks are the sim's: gone from the list, it goes from the desk.
  R.perks.hold = true;
  for (const p of S.staff) Object.assign(p, { mood: 'ok', strain: 100, menteeId: null, assignment: { type: 'project', targetId: null } });
  const desks = R.office.current.desks;
  for (const [k, thing] of ['duck', 'cactus', 'globe'].entries()) {
    S.leftBehind = desks.map((d) => ({ deskId: d.id, staffId: `before_${k}`, thing, untilWeek: S.week + 26 }));
    run(k ? 1 : 14);
    const missing = desks.filter((d) => !R.props.leftOn(d.id)?.visible).map((d) => d.id);
    let worst = 0, whose = null, least = 1;
    for (const d of desks) least = Math.min(least, R.props.leftOn(d.id)?.children[0].scale.x ?? 0);
    run(24, (i) => {
      if (i % 9) return;
      for (const d of desks) {
        const p = S.staff.find((q) => R.perks.peek(q.id)?.seat === d.id), root = p && charOf(R.scene, p.id), o = R.props.leftOn(d.id);
        if (!root || !o) continue;
        const v = bodyInside(root, meshes(o));
        if (v > worst) { worst = v; whose = `${p.id} on ${d.id}`; }
      }
    });
    add(`every_desk:${thing}`, !missing.length && worst < 0.01, { desks: desks.length, missing, insidePct: +(100 * worst).toFixed(2), whose, smallest: +least.toFixed(2) });
  }
  S.leftBehind = [];
  run(1);
  add('over', desks.every((d) => !R.props.leftOn(d.id)), {});
  return results;
}

// The goodbye from all four views, and once of somebody who was up from their desk. They stop and look
// back at their desk, seen from it with nobody in between; nobody walks into furniture; the camera goes through nothing on its way in or out, and
// nobody's head fills the picture; their screen goes dark, and they leave by the door.
export async function runGoodbyeChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 240; i++) frame();
  const pos = new THREE.Vector3(), was = new THREE.Vector3(), way = new THREE.Vector3(), cast = new THREE.Raycaster();
  for (const view of [0, 1, 2, 3, 'away']) {
    const id = view === 'away' ? goodbyeFromAway(R, S, frame) : setupGoodbye(R, S), seat = R.goodbyes.debug?.desk ?? null;
    const out = { frames: 0, worst: 0, face: 180, seen: 1, framed: 1, looked: 0, through: null, headNear: Infinity, ownHead: Infinity, dark: false, rests: 0, thing: 0 };
    const { targets, drawn } = inTheWay(R);
    for (let i = 0; id && i < 30 * 8 && R.goodbyes.active; i++) {
      frame();
      const run = R.goodbyes.debug;
      if (!run) break;
      out.frames++;
      out.dark ||= run.dark;
      const { goer } = R.goodbyes;
      // The middle of the look back, once they have turned round.
      if (goer.stage.beat === 'look' && run.t > GOODBYE.go - 0.8) {
        const { film } = R.probe(goer.id);
        out.looked++;
        out.face = Math.min(out.face, film?.faceCam ?? 180);
        out.seen = Math.min(out.seen, film?.visible ?? 0);
        out.framed = Math.min(out.framed, film?.framed ?? 0);
      }
      R.swoop.camera.getWorldPosition(pos);
      if (R.swoop.active) {
        if (i && pos.y < 4) {
          way.subVectors(pos, was);
          cast.set(was, way.clone().normalize());
          cast.far = way.length() + 0.05;
          const hit = way.length() > 1e-4 && solidHits(cast, targets).find((h) => drawn(h.object));
          if (hit) out.through ??= `${hit.object.material?.name || hit.object.name || 'mesh'} at ${run.t.toFixed(2)} s`;
        }
        if (run.t >= GOODBYE.in && run.t < GOODBYE.go) out.ownHead = Math.min(out.ownHead, Math.hypot(...R.eyesOf(goer.id).map((v, k) => v - pos.getComponent(k))));
        for (const p of S.staff) if (!R.walkOf(p.id)?.hidden) out.headNear = Math.min(out.headNear, Math.hypot(...R.eyesOf(p.id).map((v, k) => v - pos.getComponent(k))));
        was.copy(pos);
      }
      if (i % 3 === 0) out.worst = Math.max(out.worst, bodyInside(goer.char.root, furnitureOf(R, new Set([seat])), false));
      // While the camera rests at the end, what they left is in the middle of the picture with nothing in front.
      if (R.swoop.active && run.t > GOODBYE.desk + 0.1 && run.t < GOODBYE.leave + RESTS_S - 0.1) {
        const left = R.props.leftOn(seat), at = left && new THREE.Box3().setFromObject(left.children[0]).getCenter(new THREE.Vector3());
        way.copy(at ?? pos).sub(pos);
        cast.set(pos, way.clone().normalize());
        cast.far = Math.max(0, way.length() - 0.28);   // up to the thing itself
        const p = at?.clone().project(R.swoop.camera);
        out.rests++;
        if (left?.visible && Math.max(Math.abs(p.x), Math.abs(p.y)) < 0.4 && !solidHits(cast, targets).some((h) => drawn(h.object))) out.thing++;
      }
    }
    let gone = false;
    for (let i = 0; i < 30 * 40 && !gone; i++) { frame(); gone = R.stats.leavers === 0; }
    const pass = !!id && out.frames / 30 > 4.8 && out.looked > 10 && out.face <= 50 && out.seen >= 0.5 && out.framed >= 0.6 && out.worst < 0.01 && !out.through && out.headNear > 0.45 && out.ownHead > 1 && out.dark && out.rests > 20 && out.thing === out.rests && gone;
    results.push({ name: `moment:goodbye:${view}`, pass, who: id, thingSeen: `${out.thing}/${out.rests}`, seconds: +(out.frames / 30).toFixed(2), insidePct: +(100 * out.worst).toFixed(2), cameraThrough: out.through, nearestHeadM: +out.headNear.toFixed(2), ownHeadM: +out.ownHead.toFixed(2), faceDeg: out.face, seen: out.seen, framed: out.framed, dark: out.dark, gone });
    // Turning the view counts as steering the camera, which keeps swoops away for four seconds.
    R.rotateView(1);
    for (let i = 0; i < 150; i++) frame();
  }
  return results;
}

// The camera's whole flight for a close-up at every desk somebody sits at, from the view as it is, without
// the scene itself: what it goes through, and any pillar near the lens, in the picture, that hasn't
// cleared away while it flies. Which desks have a shot at all is counted too.
const PILLAR_NEAR_M = 0.6, PILLAR_LEFT = 0.35, FLYING = 0.99;   // metres; how much of it may show; the pace it is on its way at
const LENS_M = 0.06, LENS_AT = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];   // how near the lens counts as through it, and where it is tested
function flyPast(R, S, kind) {
  const out = { asked: 0, flew: 0, through: [], pillars: [], passed: 0 };
  const people = S.staff.map((p) => ({ id: p.id, w: R.walkOf(p.id) })).filter(({ w }) => w && !w.hidden);
  const eyes = people.map(({ id }) => ({ id, at: new THREE.Vector3(...R.eyesOf(id)) }));
  const pos = new THREE.Vector3(), was = new THREE.Vector3(), way = new THREE.Vector3(), to = new THREE.Vector3(), cast = new THREE.Raycaster(), box = new THREE.Box3();
  const { targets, drawn } = R.office.sightBlockers({ shell: true, pillars: false, plates: true }), columns = R.office.current.columns ?? [];
  for (const { id, w } of people) {
    const desk = R.office.current.desks.find((d) => d.screen && Math.hypot(d.seat.x - w.at.x, d.seat.z - w.at.z) < 0.4);
    if (!desk) continue;
    const seat = { x: w.at.x, z: w.at.z }, screen = box.setFromObject(desk.screen).getCenter(new THREE.Vector3());
    const star = { seat, screen, head: 1.02, facing: Math.atan2(screen.x - seat.x, screen.z - seat.z), heads: eyes.filter((e) => e.id !== id).map((e) => e.at) };
    R.swoop.setGame(`fly${Math.random()}`);
    R.swoop.step(0, 700);
    out.asked++;
    if (!askSwoop(kind, kind === 'first_alarm' ? { stars: [star] } : star)) continue;
    out.flew++;
    let hit = null, pillar = null;
    for (let i = 0; R.swoop.step(1 / 60) && R.swoop.active; i++) {
      const camera = R.swoop.camera;
      camera.getWorldPosition(pos);
      R.office.fadeColumns(camera, [], 1 / 60, R.swoop.passing);
      if (i % 3 === 0) {
        way.subVectors(pos, was);
        cast.far = way.length();
        way.normalize();
        if (i && Math.min(pos.y, was.y) < 4 && !hit && cast.far > 1e-4) for (const [x, y] of LENS_AT) {
          cast.set(to.set(x, y, 0).transformDirection(camera.matrixWorld).multiplyScalar(x || y ? LENS_M : 0).add(was), way);
          const h = solidHits(cast, targets).find((q) => drawn(q.object));
          if (h) { hit = `${id} at ${R.swoop.debug.t} s: ${h.object.material?.name || h.object.name || 'mesh'}`; break; }
        }
        was.copy(pos);
      }
      for (const c of columns) {
        const gap = Math.hypot(pos.x - c.x, Math.max(0, pos.y - c.h), pos.z - c.z);
        if (gap > PILLAR_NEAR_M || R.swoop.pace < FLYING) continue;
        out.passed++;
        to.set(c.x, Math.min(pos.y, c.h), c.z).sub(pos);
        if (c.fade > PILLAR_LEFT && to.angleTo(camera.getWorldDirection(way)) < 1) pillar ??= `${id} at ${R.swoop.debug.t} s: ${c.fade.toFixed(2)}`;
      }
    }
    if (hit) out.through.push(hit);
    if (pillar) out.pillars.push(pillar);
  }
  return out;
}

// Those flights for both launches and for the first of the worst incidents, from the view as it is.
const flightCases = (R, S, moment, view) => ['launch', 'launch_again', 'first_alarm'].map((kind) => {
  const f = flyPast(R, S, kind);
  return { name: `moment:${moment}:flights-${kind}-${view}`, pass: f.flew > 0 && !f.through.length && !f.pillars.length, asked: f.asked, flew: f.flew, cameraThrough: f.through, pillarsInPicture: f.pillars, framesByPillars: f.passed };
});

// The launch scenes from all four views, a first launch and a later one in each. The hand lands on
// the button as the screen goes live, with the button well inside the picture; nobody in it stands in
// furniture; the camera never goes through anything on its way in or out; and it sees the face for the cheer, and nobody's head fills the picture.
// Then the flights alone, at every desk, for both launches and for the first of the worst incidents.
export async function runLaunchChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 240; i++) frame();
  const pos = new THREE.Vector3(), was = new THREE.Vector3(), way = new THREE.Vector3(), cast = new THREE.Raycaster();
  for (let view = 0; view < 4; view++) {
    for (const first of [true, false]) {
      let detail = null;
      const heard = (e) => { if (e.detail.active) detail = e.detail; };
      addEventListener('hitl:launchScene', heard);
      const id = setupLaunch(R, S, { first });
      removeEventListener('hitl:launchScene', heard);
      const out = { hand: Infinity, worst: 0, who: null, face: 180, seen: 0, framed: 0, through: null, headNear: Infinity, frames: 0, edge: 0 };
      const { targets, drawn } = inTheWay(R);
      for (let i = 0; id && i < 30 * 8 && R.spotlight()?.kind.startsWith('launch'); i++) {
        frame();
        const run = R.launches.debug;
        if (!run) break;
        out.frames++;
        const { film, hands } = R.probe(id);
        const button = R.scene.getObjectByName('launch_button');
        if (button && Math.abs(run.t - detail.press) <= 0.1) for (const h of hands) out.hand = Math.min(out.hand, Math.hypot(h[0] - button.position.x, h[1] - button.position.y - 0.04, h[2] - button.position.z));
        // How near the edge of the picture (1) the button gets while the hand is on it.
        if (button && run.t >= detail.press - 0.1 && !run.cheered) {
          way.copy(button.position).setY(button.position.y + 0.02).project(R.swoop.camera);
          out.edge = R.swoop.active ? Math.max(out.edge, Math.abs(way.x), Math.abs(way.y)) : Infinity;
        }
        if (film && run.cheered && film.faceCam < out.face) { out.face = film.faceCam; out.seen = film.visible; out.framed = film.framed; }
        R.swoop.camera.getWorldPosition(pos);
        if (R.swoop.active) {
          // Between the overhead view and the first close key it comes down through the open top.
          if (i && pos.y < 4) {
            way.subVectors(pos, was);
            cast.set(was, way.clone().normalize());
            cast.far = way.length() + 0.05;
            const hit = way.length() > 1e-4 && solidHits(cast, targets).find((h) => drawn(h.object));
            if (hit) out.through ??= `${hit.object.material?.name || hit.object.name || 'mesh'} at ${run.t.toFixed(2)} s`;
          }
          for (const p of S.staff) if (p.id !== id && !R.walkOf(p.id)?.hidden) out.headNear = Math.min(out.headNear, Math.hypot(...R.eyesOf(p.id).map((v, k) => v - pos.getComponent(k))));
          was.copy(pos);
        }
        if (i % 3) continue;
        for (const [who, m] of R.moments.active) {
          if (m !== 'launch') continue;
          const v = bodyInside(charOf(R.scene, who), furnitureOf(R, new Set([R.perks.peek(who)?.seat])), false);
          if (v > out.worst) { out.worst = v; out.who = who; }
        }
      }
      for (let i = 0; i < 90; i++) frame();
      const left = !!R.scene.getObjectByName('launch_button') || R.moments.active.some(([, m]) => m === 'launch');
      const pass = !!id && detail?.first === first && out.frames / 30 > detail.seconds - 0.2 && out.hand < 0.06 && out.edge > 0 && out.edge <= 0.9 && out.worst < 0.01 && !out.through && out.headNear > 0.45
        && out.face <= 60 && out.seen >= 0.6 && !left;
      results.push({ name: `moment:launch:${first ? 'first' : 'again'}-${view}`, pass, who: id, seconds: +(out.frames / 30).toFixed(2), handToButtonM: +out.hand.toFixed(3), buttonEdge: +out.edge.toFixed(2), insidePct: +(100 * out.worst).toFixed(2), worstWho: out.who,
        cameraThrough: out.through, nearestHeadM: +out.headNear.toFixed(2), faceDeg: out.face, seen: out.seen, framed: out.framed, left });
    }
    results.push(...flightCases(R, S, 'launch', view));
    // Turning the view counts as steering the camera, which keeps swoops away for four seconds.
    R.rotateView(1);
    for (let i = 0; i < 150; i++) frame();
  }
  return results;
}

// Someone at their own desk picks a career path, or is a legend (growth-scene.js): `nth` counts the
// people sitting at one, and the next is asked when the camera has no place to film them from; small: the
// small card instead, for a promotion. -> who it is about, or null.
export function setupGrowthScene(R, S, { kind = 'path', nth = 0, small = false, rest = 301 } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }));
  R.swoop.step(0, rest);
  const at = S.staff.filter((p) => R.walkOf(p.id)?.anim === 'typing' && !R.walkOf(p.id).path.length);
  for (let i = 0; i < at.length; i++) {
    const p = at[(nth + i) % at.length];
    // The first person on their path and nobody a legend yet, whatever played before.
    R.growthScenes.reset();
    for (const q of S.staff) q.path = null;
    Object.assign(p, { seniority: 'senior', legend: false });
    R.sync(S);
    if (small) {
      R.handleEvents([{ type: 'promoted', staffId: p.id, seniority: 'senior', salary: { from: 2000, to: 2600 } }], S);
      return p.id;
    }
    p.path = Object.entries({ engineer: 'incident_commander' }).find(([role]) => role === p.role)?.[1] ?? 'brand_designer';
    if (kind === 'legend') p.legend = true;
    R.sync(S);
    dispatchEvent(new CustomEvent(kind === 'legend' ? 'hitl:stopOver' : 'hitl:pathPicked', { detail: kind === 'legend' ? {} : { staffId: p.id, pathId: p.path } }));
    if (R.growthScenes.debug?.id === p.id) return p.id;
    p.legend = false;
  }
  return null;
}

// The first month with $1M in income (million.js), as if it had just been reached.
export function setupMillion(R, S) {
  const goal = (done) => { S.goals = { ...S.goals, mrr_1m: { done, week: S.week } }; R.sync(S); };
  R.perks.hold = true;
  S.pendingDecision = null;
  R.million.reset();
  goal(false);
  goal(true);
  R.handleEvents([{ type: 'goal', goalId: 'mrr_1m' }], S);
}

// The giant check held up in each of the four views. The two of them stand in no furniture and in nobody,
// the check is in nothing and nobody, both keep hold of it, and the camera sees it over whatever is in front.
export async function runMillionChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [], cast = new THREE.Raycaster(), eye = new THREE.Vector3(), from = new THREE.Vector3();
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 240; i++) frame();
  for (let view = 0; view < 4; view++) {
    setupMillion(R, S);
    const out = { frames: 0, inside: 0, pair: 0, prop: 0, seen: 1, grip: 0, by: null, hides: null }, { targets, drawn } = inTheWay(R);
    // The scene keeps its distance from the one before it, so the later views wait a minute for theirs.
    for (let i = 0; i < 30 * 110 && !(out.frames && R.million.debug.phase !== 'show'); i++) {
      frame();
      const d = R.million.debug;
      if (d.phase !== 'show') continue;
      out.frames++;
      if (out.frames % 5 || d.held.scale.x < 0.99) continue;
      const pair = R.million.cast, bodies = S.staff.filter((p) => !R.walkOf(p.id)?.hidden).map((p) => [p.id, charOf(R.scene, p.id)]).filter(([, b]) => b);
      const close = bodies.filter(([, b]) => Math.hypot(b.position.x - d.held.position.x, b.position.z - d.held.position.z) < 2);
      const near = [...R.office.placed.entries()].filter(([, e]) => Math.hypot(e.obj.position.x - d.held.position.x, e.obj.position.z - d.held.position.z) < 2.2);
      const worst = (key, value, who) => { if (value > out[key]) { out[key] = value; out.by = who; } };
      for (const { id } of pair) {
        const body = bodies.find(([q]) => q === id)[1];
        for (const [item, e] of near) worst('inside', bodyInside(body, meshes(e.obj)), `${id} in ${item}`);
        for (const [q, b] of close) if (q !== id) worst('pair', bodyInside(body, meshes(b), false), `${id} in ${q}`);
      }
      d.held.updateMatrixWorld(true);
      const pts = vertices(d.held, 1);
      for (const [item, e] of near) worst('prop', insideCount(pts, meshes(e.obj)) / pts.length, `check in ${item}`);
      for (const [q, b] of close) {
        // Their hands are on its edge.
        const solid = meshes(b).filter((m) => !/arm|hand/i.test(m.userData.part ?? m.name));
        worst('prop', insideCount(pts, solid) / pts.length, `check in ${q}`);
      }
      // The first one alone until the other has taken an end.
      out.grip = Math.max(out.grip, ...(d.t > 1.8 ? pair : pair.slice(0, 1)).flatMap((c) => c.hands.map((h) => Math.abs(d.held.worldToLocal(from.set(h.x, h.y, h.z)).y - 0.31))));
      // How much of its face the overhead camera sees, which it is turned to.
      eye.set(Math.sin(d.held.rotation.y), Math.SQRT1_2, Math.cos(d.held.rotation.y)).normalize();
      const all = [...targets, ...bodies.map(([, b]) => b)];
      let clear = 0, n = 0;
      for (const x of [-0.7, -0.35, 0, 0.35, 0.7]) for (const y of [-0.27, 0, 0.27]) {
        cast.set(d.held.localToWorld(from.set(x, y, 0.03)), eye); cast.far = 40; n++;
        const hit = solidHits(cast, all).find((h) => drawn(h.object));
        if (hit) out.hides = hit.object.material?.name || hit.object.name || 'mesh'; else clear++;
      }
      out.seen = Math.min(out.seen, clear / n);
    }
    for (let i = 0; i < 60; i++) frame();
    const hung = !!R.million.debug.hung;
    const pass = out.frames > 120 && out.inside < 0.01 && out.pair < 0.01 && out.prop < 0.01 && out.grip < 0.1 && out.seen >= 0.8 && hung;
    results.push({ name: `moment:million:${view}`, pass, seconds: +(out.frames / 30).toFixed(2), insidePct: +(100 * out.inside).toFixed(1), pairPct: +(100 * out.pair).toFixed(1), checkInsidePct: +(100 * out.prop).toFixed(1), by: out.by, gripM: +out.grip.toFixed(3), checkSeen: +out.seen.toFixed(2), hides: out.hides, hung });
    R.rotateView(1);
    for (let i = 0; i < 150; i++) frame();
  }
  return results;
}

// The tiles the piece of what the company is for goes on, by the contract's rule: the free 2 x 2 nearest the
// back corner whose tiles along the two sides facing the starting camera are free too, else the nearest free
// one. { x, y }, or null in an office without room.
export function pieceTiles(R) {
  const { W, D } = R.office.current.L, nav = R.office.nav(), spots = [];
  const free = (x, y) => x < W && y < D && [0.3, 0.7].every((dx) => [0.3, 0.7].every((dy) => !nav.isBlocked(x + dx - W / 2, y + dy - D / 2, 0.25)));
  for (let x = 0; x < W - 1; x++) for (let y = 0; y < D - 1; y++) {
    if (![0, 1].every((i) => [0, 1].every((k) => free(x + i, y + k)))) continue;
    spots.push({ x, y, open: [0, 1].every((i) => free(x + 2, y + i) && free(x + i, y + 2)) });
  }
  const [best] = spots.sort((a, b) => b.open - a.open || a.x + a.y - b.x - b.y);
  return best ? { x: best.x, y: best.y } : null;
}

// Whether the player really sees somebody cheer in this frame, arms included: { good, visible, why }. visible: the
// share of their body with nothing in front of it. A hand counts when it is up, inside the window, and has no
// furniture and nobody else in front of it.
export function cheersSeen(R, id) {
  const root = charOf(R.scene, id), { visible, hands, eyes } = R.probe(id), why = [];
  if (visible < 0.75) why.push(`body ${visible}`);
  const ray = new THREE.Raycaster(), solid = [];
  R.scene.traverseVisible((o) => { if (o.isMesh && !o.userData.pickProxy) solid.push(o); });
  const own = (o) => { for (let x = o; x; x = x.parent) if (x === root) return true; return false; };
  const clearly = (m) => m?.visible !== false && !(m?.transparent && m.opacity < 0.5);
  for (const hand of hands) {
    const to = new THREE.Vector3(...hand), px = to.clone().project(R.camera);
    if (to.y < eyes[1] - 0.12) why.push('hand down');
    if (Math.abs(px.x) > 1 || Math.abs(px.y) > 1) { why.push('hand off screen'); continue; }
    const from = new THREE.Vector3(px.x, px.y, -1).unproject(R.camera);
    ray.set(from, to.clone().sub(from).normalize());
    ray.far = from.distanceTo(to) - 0.02;
    ray.layers.mask = R.camera.layers.mask;
    const hit = ray.intersectObjects(solid, false).find((h) => !own(h.object) && clearly(Array.isArray(h.object.material) ? h.object.material[h.face?.materialIndex ?? 0] : h.object.material));
    if (hit) why.push(`hand behind ${hit.object.name || hit.object.parent?.name || 'something'}`);
  }
  return { good: !why.length, visible, why };
}

// The first or second step of what the company is for (ambition-step.js), as if it had just been reached: its piece
// stands in the office as that step leaves it, and the nearest cheer. passer: whether somebody is just walking past it.
export async function setupAmbitionStep(R, S, { id = 'craft', stage = 1, passer = false } = {}) {
  const { loadModels } = await import('./models.js'), { PIECE, ambitionModels } = await import('./ambition.js');
  await loadModels(ambitionModels({ ambition: { id } }));
  if (!S.office.placed.some((p) => p.itemId === PIECE)) {
    const tiles = pieceTiles(R);
    if (tiles) S.office.placed = [...S.office.placed, { id: 'ambition', itemId: PIECE, level: 1, rot: 0, ...tiles }];
  }
  R.perks.hold = true;
  S.pendingDecision = null;
  S.ambition = { id, stage, steps: [], finished: [], paidSteps: [], closing: null };
  R.sync(S);
  if (passer) {
    const at = R.office.current.ambition.group.position, nav = R.office.nav();
    const beside = Array.from({ length: 12 }, (_, i) => nav.freePoint(at.x + Math.cos(i * Math.PI / 6) * 2, at.z + Math.sin(i * Math.PI / 6) * 2));
    // The two places beside it with the longest way between them, and somebody who has no chair to be in.
    const ways = beside.flatMap((a) => beside.map((b) => ({ a, b, far: Math.hypot(a.x - b.x, a.z - b.z), way: nav.path(a, b) }))).filter((w) => w.way?.length && w.far < 6);
    const { a, b } = ways.sort((p, q) => q.far - p.far)[0];
    const who = S.staff.find((p) => { const w = R.walkOf(p.id); return w && !w.hidden && !w.temp && !p.remote && p.mood !== 'away' && p.mood !== 'burnout'; }).id;
    R.standAt(who, a.x, a.z);
    R.walkTo(who, b.x, b.z);
    window.__advance(6);
  }
  R.handleEvents([{ type: 'ambitionStep', id, step: stage - 1, stage, name: '', paid: 0 }], S);
}

// The last step of what the company is for (ambition-scene.js), as if it had just been reached, with its piece
// in the office; close: whether the close camera films it.
export async function setupAmbition(R, S, { id = 'growth', close = true } = {}) {
  const { loadModels } = await import('./models.js'), { PIECE, ambitionModels } = await import('./ambition.js');
  if (!S.office.placed.some((p) => p.itemId === PIECE)) {
    const tiles = pieceTiles(R);
    if (tiles) S.office.placed = [...S.office.placed, { id: 'ambition', itemId: PIECE, level: 1, rot: 0, ...tiles }];
  }
  await loadModels(ambitionModels({ ambition: { id } }));
  R.perks.hold = true;
  S.pendingDecision = null;
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: close } }));
  R.ambition.reset();
  const closing = { id, line: '', staffIds: [], productId: null, canFail: false };
  S.ambition = { id, stage: 3, steps: [], finished: [], paidSteps: [], closing };
  R.sync(S);
  R.handleEvents([{ type: 'ambitionDone', id, step: 2, name: '', paid: 0, closing }], S);
}

// What a closing scene has of its own to check, by what the company is for. now(): what it measures, for one
// play. frame(out, { R, scene, d, people }): every frame; `d` is ambition-scene.js's debug. last(out, { R,
// scene, lens }): in the last picture; lens(p) points from p toward whoever looks at it. row(out): what is
// reported, and `ok`. bodies(scene): whoever else is in it. together(d): whether the star and their partner
// hold each other. left: objects that must be gone once the ending is answered.
const ways = { a: new THREE.Vector3(), b: new THREE.Vector3() };
const CLOSING_CHECKS = {
  // The star's hand comes down on the button; the rocket goes up and is back on its pad with its lights out;
  // the agent's screen is turned to whoever watches the last picture.
  growth: {
    now: () => ({ hand: Infinity, high: 0, screen: 180, back: false, dark: false }),
    bodies: ({ parts: { agent } }) => (agent.scale.x > 0.99 ? [['the agent', agent]] : []),
    frame(out, { scene, d, people }) {
      out.high = Math.max(out.high, scene.ship.position.y);
      if (Math.abs(d.t - ROCKET_BEATS.press) >= 0.1) return;
      for (const h of people.find((c) => c.role === 'star').hands) out.hand = Math.min(out.hand, scene.button.distanceTo(ways.a.set(h.x, h.y, h.z)));
    },
    last(out, { scene, lens }) {
      const { agent } = scene.parts, to = lens(agent.position), off = Math.atan2(to.x, to.z) - agent.rotation.y, lamps = meshes(scene.ship).filter((m) => m.name === 'ship_light');
      out.screen = Math.round((Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) * 180) / Math.PI);
      out.back = scene.ship.position.y < 0.01;
      out.dark = lamps.length > 0 && lamps.every((m) => m.material.emissiveIntensity === 0);
    },
    row: ({ hand, high, screen, back, dark }, { RISE }) => ({
      ok: hand < 0.09 && Math.abs(high - RISE) < 0.01 && back && dark && screen <= 60,
      handToButtonM: +hand.toFixed(3), rocketM: +high.toFixed(2), back, dark, screenDeg: screen,
    }),
    left: ['ambition_agent', 'ambition_smoke'],
  },
  // The pixel stays by the star's hands until it goes in, straight into its gap; the rows go dull and are all
  // bright again in the last picture, in which the heart is seen from the front.
  craft: {
    now: () => ({ held: 0, gap: Infinity, first: null, dull: 1, bright: 0, front: 180, filled: false }),
    bodies: () => [],
    together: (d) => d.t >= HEART_BEATS.come && d.t < HEART_BEATS.cheer,
    rows: (R) => [1, 2, 3, 4, 5].map((n) => { const { r, g, b } = meshes(R.office.current.ambition.parts[`stage3_row${n}`])[0].material.color; return r + g + b; }),
    frame(out, { R, scene, d, people }) {
      const rows = this.rows(R), { pixel } = scene;
      out.first ??= rows;
      out.dull = Math.min(out.dull, Math.max(...rows.map((v, i) => v / out.first[i])));
      if (!pixel) return;
      out.gap = scene.gap.distanceTo(pixel);
      const { hands } = people.find((c) => c.role === 'star');
      if (d.t < HEART_BEATS.click - 0.2) out.held = Math.max(out.held, Math.min(...hands.map((h) => pixel.distanceTo(ways.a.set(h.x, h.y, h.z)))));
    },
    last(out, { R, scene, lens }) {
      out.bright = Math.min(...this.rows(R).map((v, i) => v / out.first[i]));
      const { heart } = R.office.current.ambition.parts, face = heart.getWorldDirection(ways.a), to = lens(heart.getWorldPosition(ways.b)), l = Math.hypot(to.x, to.z) * Math.hypot(face.x, face.z);
      // Its two sides are alike but for where the gap is.
      out.front = Math.round((Math.acos(Math.min(1, Math.abs(to.x * face.x + to.z * face.z) / l)) * 180) / Math.PI);
      out.filled = !scene.pixel;
    },
    row: ({ held, gap, dull, bright, front, filled }) => ({
      ok: held < 0.2 && gap < 0.05 && dull < 0.8 && bright > 0.97 && filled && front <= 50,
      pixelToHandM: +held.toFixed(3), pixelToGapM: +gap.toFixed(3), rowsDull: +dull.toFixed(2), rowsBright: +bright.toFixed(2), filled, frontDeg: front,
    }),
    left: [],
  },
  // The room goes dark and is as light as before in the last picture; whoever watches sees the whole note and
  // its front, on the back of the star's head for as long as the beam rests on it and in both hands at the end.
  trust: {
    now: () => ({ first: null, dark: 1, lit: false, found: 1, foundDeg: 0, held: 0, heldDeg: 180, hand: Infinity }),
    bodies: () => [],
    lights(R) { const out = []; R.scene.traverse((o) => { if (o.isLight) out.push(o.intensity); }); return out; },
    // The share of six points on the note that nothing solid stands before, and how far its front is turned away.
    note(R, note, lens) {
      const shows = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
      const solid = meshes(R.scene).filter((o) => o !== note && !o.material?.transparent && shows(o)), ray = new THREE.Raycaster();
      note.updateWorldMatrix(true, false);
      let seen = 0;
      for (const x of [-0.1, 0, 0.1]) for (const y of [-0.08, 0.08]) {
        const from = note.localToWorld(new THREE.Vector3(x, y, 0.01)), to = lens(from).clone();
        ray.far = R.swoop.active ? to.length() : 40;
        ray.set(from, to.normalize());
        if (!ray.intersectObjects(solid, false).length) seen++;
      }
      const to = lens(note.getWorldPosition(new THREE.Vector3())).clone().normalize(), front = new THREE.Vector3(0, 0, 1).transformDirection(note.matrixWorld);
      return { seen: seen / 6, deg: Math.round((Math.acos(Math.min(1, front.dot(to))) * 180) / Math.PI) };
    },
    frame(out, { R, scene, d }) {
      const lights = this.lights(R), sum = (l) => l.reduce((a, b) => a + b, 0);
      out.first ??= lights;
      if (d.t > TRUST_BEATS.dark + 0.1 && d.t < TRUST_BEATS.lamp) out.dark = Math.min(out.dark, sum(lights) / sum(out.first));
      if (out.frames % 3 || d.t < TRUST_BEATS.back + 0.15 || d.t > TRUST_BEATS.round) return;
      const cam = R.swoop.active ? R.swoop.camera : null;
      const { seen, deg } = scene.note ? this.note(R, scene.note, (p) => (cam ? cam.getWorldPosition(new THREE.Vector3()).sub(p) : R.camera.getWorldDirection(new THREE.Vector3()).negate())) : { seen: 0, deg: 180 };
      out.found = Math.min(out.found, seen); out.foundDeg = Math.max(out.foundDeg, deg);
    },
    last(out, { R, scene, lens }) {
      const now = this.lights(R);
      out.lit = now.length === out.first.length && now.every((v, i) => Math.abs(v - out.first[i]) < 0.02);
      if (!scene.note) return;
      const { seen, deg } = this.note(R, scene.note, lens), at = scene.note.getWorldPosition(ways.a);
      // From overhead a plant or a lamp of the office may stand before a corner of it.
      out.held = R.swoop.active || seen < 0.6 ? seen : 1; out.heldDeg = deg;
      out.hand = Math.max(...R.ambition.cast.find((c) => c.role === 'star').hands.map((h) => at.distanceTo(ways.b.set(h.x, h.y, h.z))));
    },
    row: ({ dark, lit, found, foundDeg, held, heldDeg, hand }) => ({
      ok: dark < 0.6 && lit && found === 1 && foundDeg <= 55 && held === 1 && heldDeg <= 50 && hand < 0.35,
      dark: +dark.toFixed(2), lit, noteFound: +found.toFixed(2), foundDeg, noteHeld: +held.toFixed(2), heldDeg, noteToHandsM: +hand.toFixed(3),
    }),
    left: ['ambition_beam', 'ambition_note'],
  },
};

// One play of a closing scene, from the event to the last picture, and what it measured. blocked: a bookcase
// is put between that picture's camera and the piece while it plays.
async function playClosing(R, S, { id, close, dt, blocked = false }) {
  const own = CLOSING_CHECKS[id], pos = new THREE.Vector3(), was = new THREE.Vector3(), way = new THREE.Vector3(), cast = new THREE.Raycaster();
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  const { placedTransform } = await import('./layout.js');
  await setupAmbition(R, S, { id, close });
  const out = { frames: 0, inside: 0, pair: 0, piece: 0, through: null, by: null, shelf: null, walled: [], ...own.now() }, { targets, drawn } = inTheWay(R);
  const worst = (key, value, who) => { if (value > out[key]) { out[key] = value; if (value >= 0.01) out.by = `${who} at ${R.ambition.debug.t} s`; } };
  let people = [];
  for (let i = 0; i < 30 * 110 && R.ambition.debug.phase !== 'settled' && R.ambition.wanted; i++) {
    frame();
    const d = R.ambition.debug, scene = R.ambition.scene;
    if (d.phase !== 'play' && d.phase !== 'settled') continue;
    out.frames++;
    const { piece } = scene.parts;
    people = R.ambition.cast;
    if (blocked && !out.shelf && d.lens) out.shelf = shelfBefore(R, S, placedTransform, d.lens, piece.getWorldPosition(new THREE.Vector3()), people);
    own.frame(out, { R, scene, d, people });
    if (R.swoop.active) {
      R.swoop.camera.getWorldPosition(pos);
      if (out.frames > 1 && pos.y < 4) {
        way.subVectors(pos, was);
        cast.set(was, way.clone().normalize());
        cast.far = way.length() + 0.05;
        const hit = way.length() > 1e-4 && solidHits(cast, targets).find((h) => drawn(h.object));
        if (hit) out.through ??= `${hit.object.material?.name || hit.object.name || 'mesh'} at ${d.t.toFixed(2)} s`;
      }
      was.copy(pos);
    }
    if (out.frames % 6 || blocked) continue;
    // A mat under a desk is there to be stood on.
    const box = new THREE.Box3(), stand = piece.parent, near = (e) => e.obj !== stand && Math.hypot(e.obj.position.x - stand.position.x, e.obj.position.z - stand.position.z) < 5;
    const furniture = [...R.office.placed.values()].filter(near).flatMap((e) => meshes(e.obj)).filter((m) => box.setFromObject(m).max.y > 0.03);
    const bodies = people.map((c) => [c.id, charOf(R.scene, c.id), c.role]), holding = ['star', 'partner'];
    // Not the ring on the floor under them, which is no part of a body.
    const solid = (b) => meshes(b).filter((m) => !isArm(m) && m.userData.part);
    for (const [who, body, role] of [...bodies, ...own.bodies(scene)]) {
      worst('inside', bodyInside(body, furniture, false), `${who} in furniture`);
      worst('piece', bodyInside(body, meshes(piece), false), `${who} in the piece`);
      for (const [other, b, its] of bodies) {
        if (other === who || (own.together?.(d) && holding.includes(role) && holding.includes(its))) continue;
        worst('pair', bodyInside(body, solid(b), false), `${who} in ${other}`);
      }
    }
  }
  const { phase, filmed } = R.ambition.debug, scene = R.ambition.scene;
  if (phase === 'settled') {
    out.hanging = leftHanging(R, S, people.map((c) => c.id));
    const cam = filmed && R.swoop.active ? R.swoop.camera : R.camera;
    own.last(out, { R, scene, lens: (at) => (cam === R.camera ? R.camera.getWorldDirection(new THREE.Vector3()).negate() : cam.getWorldPosition(new THREE.Vector3()).sub(at)) });
    if (cam !== R.camera) out.walled = behindPanelling(R, cam, people);
  }
  return { out, phase, filmed, people: people.length, frame };
}

// Whose feet ({ id, x, z }) the panelling of a back wall covers from `cam`: it stands on when the wall itself is cut away.
function behindPanelling(R, cam, feet) {
  const bands = R.office.current.root.getObjectByName('era'), from = cam.getWorldPosition(new THREE.Vector3()), cast = new THREE.Raycaster();
  return !bands ? [] : feet.filter((c) => {
    const way = new THREE.Vector3(c.x, 0.1, c.z).sub(from);
    cast.far = way.length();
    cast.set(from, way.normalize());
    return solidHits(cast, bands).length > 0;
  }).map((c) => c.id);
}

// Who still shows at furniture that has given way for a picture, but for the `cast`, and whose nameplate.
function leftHanging(R, S, cast) {
  const gone = [...R.office.placed.values()].filter((e) => e.yields).map((e) => e.target), plates = R.scene.getObjectByName('nameplates'), at = new THREE.Vector3();
  const near = ({ x, z }, m) => gone.some((t) => Math.abs(x - t.x) < t.w / 2 + m && Math.abs(z - t.z) < t.h / 2 + m);
  const who = S.staff.filter((p) => { const root = cast.includes(p.id) ? null : charOf(R.scene, p.id); return root?.visible && near(root.position, 0.5); }).map((p) => p.id);
  const pts = plates?.geometry.attributes.position;
  for (let i = 0; i < (pts?.count ?? 0); i++) if (near(at.fromBufferAttribute(pts, i), 0)) return [...who, 'a nameplate'];
  return who;
}

// The ending is answered: whether anything of the scene is still there three seconds later, or anybody missing.
function answerClosing(R, S, id, frame) {
  S.ambition = { ...S.ambition, closing: null };
  for (let i = 0; i < 90; i++) frame();
  return S.staff.some((p) => { const w = R.walkOf(p.id); return w && !w.hidden && charOf(R.scene, p.id)?.visible === false; }) || CLOSING_CHECKS[id].left.some((name) => R.scene.getObjectByName(name)) || S.staff.some((p) => R.walkOf(p.id)?.temp?.moment === 'ambition') || !!R.spotlight() || !!R.office.current.ambition?.parts;
}

// Puts a bookcase as near half way between a camera and the piece as there is room for one that stands in its
// line of sight and in nobody. Its id, or null.
function shelfBefore(R, S, placedTransform, lens, at, people) {
  const { L } = R.office.current, nav = R.office.nav(), dx = at.x - lens[0], dz = at.z - lens[2], l = Math.hypot(dx, dz), spots = [];
  for (const rot of [0, 1]) for (let x = 0; x < L.W - 1; x++) for (let y = 0; y < L.D - 1; y++) {
    const p = { itemId: 'bookshelf', level: 1, rot, x, y }, c = placedTransform(L, p), k = ((c.x - lens[0]) * dx + (c.z - lens[2]) * dz) / (l * l);
    const off = Math.abs((c.x - lens[0]) * dz - (c.z - lens[2]) * dx) / l;
    if (k < 0.15 || k > 0.85 || off > 0.35 || people.some((q) => Math.abs(q.x - c.x) < c.w / 2 + 0.3 && Math.abs(q.z - c.z) < c.h / 2 + 0.3)) continue;
    if ([-0.25, 0.25].some((i) => [-0.25, 0.25].some((j) => nav.isBlocked(c.x + i * c.w, c.z + j * c.h, 0.1)))) continue;
    spots.push({ p: { ...p, id: 'in_the_way' }, miss: Math.abs(k - 0.5) });
  }
  const [best] = spots.sort((a, b) => a.miss - b.miss);
  if (!best) return null;
  S.office.placed = [...S.office.placed, best.p];
  return best.p.id;
}

// A closing scene in each of the four views, with the close camera and without. Nobody in the scene stands in
// furniture, in the piece or in each other; the close camera goes through nothing, and no low wall stands
// before anybody's feet in its last picture; nobody is left sitting on air where a desk gave way to it; once
// the ending is answered nothing of it is left and the piece is the office's again; and what CLOSING_CHECKS
// asks of it holds. Then once more with a bookcase in front of the last picture, which gives way and is whole
// again afterwards.
export async function runAmbitionChecks(R, S, { id = 'growth', dt = 1 / 30 } = {}) {
  const extra = id === 'growth' ? await import('./ambition-rocket.js') : {}, results = [], pct = (v) => +(100 * v).toFixed(1);
  for (let i = 0; i < 240; i++) { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); }
  for (let view = 0; view < 4; view++) for (const close of [true, false]) {
    const { out, phase, filmed, people, frame } = await playClosing(R, S, { id, close, dt }), { ok, ...own } = CLOSING_CHECKS[id].row(out, extra), left = answerClosing(R, S, id, frame);
    const pass = phase === 'settled' && filmed === close && people >= 3 && out.inside < 0.01 && out.piece < 0.01 && out.pair < 0.01 && !out.through && !out.walled.length && !out.hanging?.length && !left && ok;
    results.push({ name: `moment:ambition:${id}-${close ? 'close' : 'overhead'}-${view}`, pass, phase, filmed, seconds: +(out.frames / 30).toFixed(2), people, insidePct: pct(out.inside), piecePct: pct(out.piece), pairPct: pct(out.pair), by: out.by, ...own, cameraThrough: out.through, behindWall: out.walled, hanging: out.hanging, left });
    if (close) continue;
    R.rotateView(1);
    for (let i = 0; i < 150; i++) frame();
  }
  const before = S.office.placed, { out, phase, filmed, frame } = await playClosing(R, S, { id, close: true, dt, blocked: true });
  for (let i = 0; i < 30; i++) frame();
  const shelf = () => R.office.placed.get(out.shelf), gives = !!shelf()?.yields && shelf().panel?.whole === false;
  const left = answerClosing(R, S, id, frame), whole = !!shelf() && !shelf().yields && shelf().panel?.whole !== false;
  results.push({ name: `moment:ambition:${id}-in-the-way`, pass: phase === 'settled' && filmed && !!out.shelf && gives && whole && !left, phase, filmed, shelf: out.shelf, gives, whole, left });
  S.office.placed = before;
  for (let i = 0; i < 30; i++) frame();
  return results;
}

// The treehouse in each of the four views, with the close camera and without, and then in a company of five. At
// the end as many heads look out as there are people for, and the founder's on top; none of them is to be seen
// anywhere else in the office once their head is out, nor the founder once the house creaks; whoever watches stands in no
// furniture, nor in the tree; the close camera goes through nothing; and once the ending is answered everybody
// is back and nothing of it is left.
export async function runTreeChecks(R, S, { dt = 1 / 30, few = 5 } = {}) {
  const { HEADS } = await import('./ambition-tree.js'), results = [], pos = new THREE.Vector3(), was = new THREE.Vector3(), way = new THREE.Vector3(), cast = new THREE.Raycaster(), all = S.staff;
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  const seen = (id) => { for (let o = charOf(R.scene, id); o; o = o.parent) if (!o.visible) return false; return !!charOf(R.scene, id); };
  for (let i = 0; i < 240; i++) frame();
  const cases = [0, 1, 2, 3].flatMap((view) => [[view, true, all.length], [view, false, all.length]]).concat([[4, true, few]]);
  for (const [view, close, most] of cases) {
    if (S.staff.length !== most) { S.staff = all.slice(0, most); for (let i = 0; i < 300; i++) frame(); }
    const there = S.staff.filter((p) => seen(p.id)).map((p) => p.id);
    await setupAmbition(R, S, { id: 'people', close });
    const out = { frames: 0, inside: 0, piece: 0, through: null, twice: null, by: null }, { targets, drawn } = inTheWay(R), box = new THREE.Box3();
    const worst = (key, value, who) => { if (value > out[key]) { out[key] = value; if (value >= 0.01) out.by = who; } };
    const inside = new Set();   // the extras who have looked out of the house
    let watchers = [], star = null, extras = 0, jumped = false;
    for (let i = 0; i < 30 * 110 && R.ambition.debug.phase !== 'settled' && R.ambition.wanted; i++) {
      frame();
      const d = R.ambition.debug;
      if (d.phase !== 'play' && d.phase !== 'settled') continue;
      out.frames++;
      watchers = R.ambition.cast.filter((c) => c.role === 'watcher'); star = R.ambition.cast.find((c) => c.role === 'star').id; extras = R.ambition.extras.length;
      for (const { who } of R.ambition.scene.heads) if (who !== 'top') inside.add(who);
      R.ambition.extras.forEach((r, i) => { if (inside.has(i) && seen(r.id)) out.twice ??= `${r.id} at ${d.t.toFixed(2)} s`; });
      if (d.t > TREE_BEATS.creak + dt && seen(star)) out.twice ??= `the founder at ${d.t.toFixed(2)} s`;
      if (R.swoop.active) {
        R.swoop.camera.getWorldPosition(pos);
        // The cut is no flight.
        const cut = !jumped && d.t >= TREE_BEATS.creak;
        jumped ||= cut;
        if (out.frames > 1 && pos.y < 4 && !cut) {
          way.subVectors(pos, was);
          cast.set(was, way.clone().normalize());
          cast.far = way.length() + 0.05;
          const hit = way.length() > 1e-4 && solidHits(cast, targets).find((h) => drawn(h.object));
          if (hit) out.through ??= `${hit.object.material?.name || hit.object.name || 'mesh'} at ${d.t.toFixed(2)} s`;
        }
        was.copy(pos);
      }
      if (out.frames % 10) continue;
      const stand = R.office.current.ambition.group, near = (e) => e.obj !== stand && Math.hypot(e.obj.position.x - stand.position.x, e.obj.position.z - stand.position.z) < 5;
      const furniture = [...R.office.placed.values()].filter(near).flatMap((e) => meshes(e.obj)).filter((m) => box.setFromObject(m).max.y > 0.03);
      for (const c of watchers) {
        const body = charOf(R.scene, c.id);
        worst('inside', bodyInside(body, furniture, false), `${c.id} in furniture`);
        worst('piece', bodyInside(body, meshes(stand).filter((m) => m.visible), false), `${c.id} in the tree`);
      }
    }
    // Whoever is here goes into the house, and only who is left over watches.
    const { phase, filmed } = R.ambition.debug, heads = (R.ambition.scene?.heads ?? []).map((h) => h.who), wants = Math.min(HEADS, extras + watchers.length) + 1;
    const tree = R.office.current.ambition.group.position, walled = filmed && R.swoop.active ? behindPanelling(R, R.swoop.camera, [...watchers, { id: 'the tree', x: tree.x, z: tree.z }]) : [];
    S.ambition = { ...S.ambition, closing: null };
    for (let i = 0; i < 90; i++) frame();
    const missing = there.filter((id) => S.staff.some((p) => p.id === id) && !seen(id)), left = !!R.scene.getObjectByName('ambition_heads') || !!R.spotlight() || !!R.office.current.ambition?.parts;
    const pass = phase === 'settled' && filmed === close && heads.length === wants && heads.at(-1) === 'top' && extras > 0 && !out.twice && !out.through && !walled.length && out.inside < 0.01 && out.piece < 0.01 && !missing.length && !left;
    results.push({ name: `moment:ambition:people-${view > 3 ? `few-${most}` : `${close ? 'close' : 'overhead'}-${view}`}`, pass, phase, filmed, seconds: +(out.frames / 30).toFixed(2), heads: heads.length, extras, watchers: watchers.length, twice: out.twice, insidePct: +(100 * out.inside).toFixed(1), piecePct: +(100 * out.piece).toFixed(1), by: out.by, cameraThrough: out.through, behindWall: walled, missing, left });
    if (close) continue;
    R.rotateView(1);
    for (let i = 0; i < 150; i++) frame();
  }
  S.staff = all;
  return results;
}

// Both full scenes, for two people in each of the four views. Nobody in them stands in furniture, in their
// rolled-out chair or in each other; both hands are on the plate while it is held up, and it is in the
// picture and in nobody's body; the camera goes through nothing, sees the face on the last cheer, and nobody's head fills the picture.
export async function runGrowthSceneChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [], pos = new THREE.Vector3(), was = new THREE.Vector3(), way = new THREE.Vector3(), cast = new THREE.Raycaster();
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 240; i++) frame();
  for (let view = 0; view < 4; view++) {
    for (const [kind, nth] of [['path', 0], ['path', 3], ['legend', 1]]) {
      const id = setupGrowthScene(R, S, { kind, nth: nth + view }), out = { inside: 0, chair: 0, pair: 0, shown: 0, hand: 0, plateIn: 0,plateOut: 0, face: 180, seen: 0, through: null, headNear: Infinity, frames: 0 };
      const { targets, drawn } = inTheWay(R);
      for (let i = 0; id && i < 30 * 10; i++) {
        frame();
        const run = R.growthScenes.debug;
        if (!run) break;
        out.frames++;
        const { film, hands } = R.probe(id), root = charOf(R.scene, id);
        if (film && run.t > run.beats.stats?.at(-1) || run.t > run.beats.halo + 0.5) if (film && run.t < run.beats.close && film.faceCam < out.face) { out.face = film.faceCam; out.seen = film.visible; }
        R.swoop.camera.getWorldPosition(pos);
        if (R.swoop.active) {
          if (i && pos.y < 4) {
            way.subVectors(pos, was);
            cast.set(was, way.clone().normalize());
            cast.far = way.length() + 0.05;
            const hit = way.length() > 1e-4 && solidHits(cast, targets).find((h) => drawn(h.object));
            if (hit) out.through ??= `${hit.object.material?.name || hit.object.name || 'mesh'} at ${run.t.toFixed(2)} s`;
          }
          for (const p of S.staff) if (p.id !== id && !R.walkOf(p.id)?.hidden) out.headNear = Math.min(out.headNear, Math.hypot(...R.eyesOf(p.id).map((v, k) => v - pos.getComponent(k))));
          was.copy(pos);
        }
        if (i % 3) continue;
        const plate = R.scene.getObjectByName('nameplate');
        if (plate?.parent === root && plate.scale.x > 0.99) {
          const pts = vertices(plate, 1), box = new THREE.Box3().setFromObject(plate);
          out.shown++;
          out.plateIn = Math.max(out.plateIn, insideCount(pts, meshes(root).filter((m) => !plateOf(m))) / pts.length);
          for (const h of hands) out.hand = Math.max(out.hand, box.distanceToPoint(way.set(...h)));
          if (R.swoop.active && run.t > 0.9) for (const v of pts) { way.copy(v).project(R.swoop.camera); out.plateOut = Math.max(out.plateOut, Math.abs(way.x), Math.abs(way.y)); }
        }
        // Whoever is still on the way over is the walkers' check's.
        const people = run.cast.filter((who) => R.moments.active.some(([w, m]) => w === who && m === 'growth_scene') && !R.walkOf(who).path.length && !['walk', 'run'].includes(R.walkOf(who).anim));
        for (const who of people) {
          const body = charOf(R.scene, who), own = R.perks.peek(who)?.seat;
          // Piece by piece: a foot on the mat under a desk counts as inside when everything is taken together.
          const inside = (list) => Math.max(0, ...list.map((m) => bodyInside(body, [m], false)));
          const at = body.position, near = [...R.office.placed.values()].filter((e) => e.id !== own && Math.hypot(e.obj.position.x - at.x, e.obj.position.z - at.z) < 1.6);
          const v = inside(near.flatMap((e) => meshes(e.obj)));
          if (v > out.inside) { out.inside = v; out.who = who; }
          // Once the chair has rolled out from behind them.
          if (who === id && run.t > 0.6 && run.t < run.beats.close) out.chair = Math.max(out.chair, inside(meshes(R.office.placed.get(own).obj)));
          if (kind === 'path') for (const o of people) if (o > who) out.pair = Math.max(out.pair, bodyInside(body, meshes(charOf(R.scene, o)), false));
        }
      }
      for (let i = 0; i < 90; i++) frame();
      const left = !!R.scene.getObjectByName('nameplate') || R.moments.active.some(([, m]) => m === 'growth_scene');
      const held = kind !== 'path' || (out.shown > 5 && out.hand < 0.03 && out.plateIn < 0.01 && out.plateOut > 0 && out.plateOut < 0.97);
      const pass = !!id && out.frames > 150 && held && out.inside < 0.01 && out.chair < 0.02 && out.pair < 0.01 && !out.through && out.headNear > 0.45 && out.face <= 40 && out.seen >= 0.5 && !left;
      results.push({ name: `moment:growth_scene:${kind}-${view}-${nth}`, pass, who: id, seconds: +(out.frames / 30).toFixed(2), insidePct: +(100 * out.inside).toFixed(1), insideBy: out.who, chairPct: +(100 * out.chair).toFixed(1), pairPct: +(100 * out.pair).toFixed(1),
        handToPlateM: +out.hand.toFixed(3), plateInBodyPct: +(100 * out.plateIn).toFixed(1), plateEdge: +out.plateOut.toFixed(2), cameraThrough: out.through, nearestHeadM: +out.headNear.toFixed(2), faceDeg: out.face, seen: out.seen, left });
    }
    R.rotateView(1);
    for (let i = 0; i < 150; i++) frame();
  }
  return results;
}
const plateOf = (o) => { for (let p = o; p; p = p.parent) if (p.name === 'nameplate') return true; return false; };

// The run ends, won or lost, with the camera at a founder's desk (swoops.js ending). -> who it films.
export function setupEnding(R, S, { won = true, reason = won ? 'anniversary' : 'bankrupt', week = [] } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }));
  S.gameOver = { won, reason, score: 1000, epilogue: [] };
  R.handleEvents([...week, { type: 'gameOver', won }], S);
  return R.moments.active.find(([, m]) => m === 'ending')?.[0] ?? null;
}

// The company collapses, always with an outage running: a founder leads the repair at their desk, two
// more have just been called to it, and something launched the same week. step() draws one frame.
// -> who leads it.
export function setupCollapse(R, S, step) {
  R.perks.hold = true;
  S.pendingDecision = null;
  S.office.placed = S.office.placed.filter((p) => p.itemId !== 'server_rack');
  const lead = S.staff.find((p) => p.founder && !R.walkOf(p.id)?.hidden).id;
  S.outage = { productId: S.products[0]?.id ?? null, kind: 'db_wipe', severity: 3, weeks: 9, unrecoverable: true, responderIds: [lead], etaWeeks: 2, cost: { cash: 0, brand: 0, customers: 0 }, cause: '' };
  const leads = () => R.moments.active.some(([id, m]) => id === lead && m === 'respond');
  for (let i = 0; i < 600 && !leads(); i++) step();
  if (!leads()) return null;
  S.outage.responderIds = [lead, ...S.staff.filter((p) => p.id !== lead && !p.remote && p.mood !== 'away').slice(0, 2).map((p) => p.id)];
  for (let i = 0; i < 12; i++) step();
  return lead;
}
export const endCollapse = (R, S) => setupEnding(R, S, { won: false, reason: 'collapse', week: [{ type: 'celebrate', staffId: null, cause: 'Product launched' }] });

// The end of a run from all four views in each: won, lost, and lost with an outage running. The camera
// never goes through anything and nobody's head fills the picture; while it is in close the founder
// looks into it with the right face, nobody walks and every column is solid; it says each beat once,
// in order; and Keep playing brings the player's own view back.
export async function runEndingChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 240; i++) frame();
  const pos = new THREE.Vector3(), was = new THREE.Vector3(), way = new THREE.Vector3(), cast = new THREE.Raycaster();
  const told = [], hear = (e) => told.push(e.detail);
  addEventListener('hitl:ending', hear);
  for (let view = 0; view < 4; view++) {
    for (const how of ['won', 'lost', 'collapse']) {
      const won = how === 'won', kept = S.office.placed, lead = how === 'collapse' ? setupCollapse(R, S, frame) : null;
      told.length = 0;
      const id = how === 'collapse' ? endCollapse(R, S) : setupEnding(R, S, { won }), start = told[0];
      const out = { through: null, headNear: Infinity, face: 180, seen: 0, framed: 0, look: null, ghost: 1, walked: 0 };
      const spots = new Map();
      const { targets, drawn } = inTheWay(R);
      for (let i = 0; id && start && i / 30 < start.wide + 1; i++) {
        frame();
        const t = R.swoop.debug?.t ?? 0;
        R.swoop.camera.getWorldPosition(pos);
        if (pos.y < 4) {
          if (i) {
            way.subVectors(pos, was);
            cast.set(was, way.clone().normalize());
            cast.far = way.length() + 0.05;
            const hit = way.length() > 1e-4 && solidHits(cast, targets).find((h) => drawn(h.object));
            if (hit) out.through ??= `${hit.object.material?.name || hit.object.name || 'mesh'} at ${t.toFixed(2)} s`;
          }
          for (const p of S.staff) if (p.id !== id && !R.walkOf(p.id)?.hidden) out.headNear = Math.min(out.headNear, Math.hypot(...R.eyesOf(p.id).map((v, k) => v - pos.getComponent(k))));
        }
        // One that the camera flies right by clears away for that moment.
        if (t > start.face && t < start.leave) for (const c of R.office.current.columns ?? []) out.ghost = Math.min(out.ghost, c.fade);
        was.copy(pos);
        for (const p of S.staff) {
          const w = R.walkOf(p.id), at = spots.get(p.id);
          if (!w || w.hidden) continue;
          if (at && t > start.face && t < start.leave) out.walked = Math.max(out.walked, Math.hypot(w.at.x - at.x, w.at.z - at.z));
          if (t <= start.face) spots.set(p.id, { ...w.at });
        }
        // The middle of the time it holds still beside them.
        if (Math.abs(t - (start.face + start.leave) / 2) < dt) {
          const { film, face } = R.probe(id);
          out.face = film.faceCam; out.seen = film.visible; out.framed = film.framed; out.look = face;
        }
      }
      const wide = R.swoop.kind === 'ending';
      S.gameOver = null;
      if (how === 'collapse') { S.outage = null; S.office.placed = kept; }
      for (let i = 0; i < 90; i++) frame();
      const beats = told.map((d) => d.phase).join(' '), left = R.swoop.active || R.moments.active.some(([, m]) => m === 'ending');
      const pass = !!id && beats === 'start face leave wide end' && wide && !left && !out.through && out.headNear > 0.45 && out.ghost > 0.99
        && out.face <= 35 && out.seen >= 0.6 && out.framed >= 0.8 && out.look === (won ? 'beaming' : 'worried') && out.walked < 0.05 && (how !== 'collapse' || !!lead);
      results.push({ name: `moment:ending:${how}-${view}`, pass, who: id, lead, walkedM: +out.walked.toFixed(2), beats, cameraThrough: out.through, nearestHeadM: +out.headNear.toFixed(2), columnSolid: +out.ghost.toFixed(2), look: out.look, faceDeg: out.face, seen: out.seen, framed: out.framed, stays: wide, left });
    }
    R.rotateView(1);
    for (let i = 0; i < 150; i++) frame();
  }
  removeEventListener('hitl:ending', hear);
  return results;
}

// An outage's named responders, at the floor's rack and then, with the rack taken away, round a
// desk: at least two gather, nobody stands in furniture (the lead sits in their own chair), and at
// the all-clear every one of them shows how it went and lets go within ten seconds. Then the same for
// an outage nobody can fix, an incident that took nothing down, and one caught early.
export async function runRespondChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  R.perks.hold = true;
  const step = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 180; i++) step();
  const productId = S.products[0].id;
  // shows: the beat its people end on. outage: the product goes down, and is up again after 20 seconds.
  const run = (name, shows, { least = 2, outage = true, unrecoverable = false, caught = false, severity = 3 } = {}) => {
    if (outage) S.outage = { productId, kind: 'db_wipe', severity, weeks: 0, unrecoverable, responderIds: ['s1', 's2', 's3'], etaWeeks: 2, cost: { cash: 0, brand: 0, customers: 0 }, cause: '' };
    R.sync(S);
    R.handleEvents([{ type: 'incident', kind: 'db_wipe', productId, caught, severity }], S);
    let worst = 0, worstWho = null, samples = 0, most = 0, n = 0;
    const beats = new Set();
    const watch = () => {
      step();
      const actors = R.moments.active.filter(([, m]) => m === 'respond');
      most = Math.max(most, actors.length);
      const look = n++ % 3 === 0;
      for (const [id] of actors) {
        const st = R.moments.staging(id);
        beats.add(st.beat);
        if (!look) continue;
        const root = charOf(R.scene, id), rec = R.perks.peek(id);
        const own = st.role === 'lead' || st.beat === 'walk' ? new Set([rec.seat]) : new Set();
        const overlap = bodyInside(root, furnitureOf(R, own), false);
        samples++;
        if (overlap > worst) { worst = overlap; worstWho = `${id} ${st.beat}`; }
      }
      return actors.length;
    };
    for (let i = 0; i < 30 * 20; i++) watch();
    S.outage = null;
    R.sync(S);
    let ended = false;
    for (let i = 0; i < 30 * 10 && !ended; i++) ended = watch() === 0;
    results.push({ name: `moment:respond:${name}`, pass: most >= least && samples > 0 && worst < 0.01 && ended && beats.has(shows), gathered: most, ended, beats: [...beats].join(), samples, insidePct: +(100 * worst).toFixed(2), worstWho });
    for (let i = 0; i < 180; i++) step();
  };
  run('rack', 'cheer');
  const rack = S.office.placed.find((p) => p.itemId === 'server_rack');
  S.office.placed = S.office.placed.filter((p) => p !== rack);
  R.sync(S);
  for (let i = 0; i < 30; i++) step();
  run('desk', 'cheer');
  if (rack) { S.office.placed.push(rack); R.sync(S); }
  run('stuck', 'stuck', { unrecoverable: true, severity: 5 });
  run('through', 'relief', { outage: false, severity: 2 });
  run('caught', 'relief', { least: 1, outage: false, caught: true, severity: 2 });
  return results;
}

export async function runPairCheck(R, S, label, { dt = 1 / 30 } = {}) {
  const { footprint } = await import('./layout.js');
  const L = R.office.current.L;
  const used = new Set();
  const mark = (p) => { const f = footprint(p.itemId, p.rot ?? 0); for (let x = 0; x < f.w; x++) for (let y = 0; y < f.h; y++) used.add(`${p.x + x},${p.y + y}`); };
  S.office.placed.forEach(mark);
  for (const [x, y] of L.blocked) used.add(`${x},${y}`);
  const f = footprint('foosball', 0);
  let spot = null;
  for (let y = 2; y < L.grid.h - f.h - 1 && !spot; y++) for (let x = 1; x < L.grid.w - f.w - 1 && !spot; x++) {
    let ok = true;
    for (let i = -1; i <= f.w && ok; i++) for (let j = -1; j <= f.h && ok; j++) if (used.has(`${x + i},${y + j}`)) ok = false;
    if (ok) spot = { x, y };
  }
  if (!spot) return { name: `pairs:${label}`, pass: false, why: 'no free tile for the table' };
  S.office.placed.push({ id: 'pair_table', itemId: 'foosball', level: 1, ...spot, rot: 0 });
  const step = (n) => { for (let i = 0; i < n; i++) { R.sync(S); R.advance(dt); } };
  R.perks.hold = true;
  let readyAt = null;
  for (let t = 0; t < 60 && readyAt === null; t += dt * 5) { step(5); if (R.perks.pairReady(S)) readyAt = +t.toFixed(1); }
  const ids = S.staff.filter((p) => p.mood !== 'away' && !p.remote).slice(0, 2).map((p) => p.id);
  const before = R.perks.played;
  R.perks.send(ids, 'pair_table', { dur: 6 });
  let playedAt = null;
  for (let t = 0; t < 30 && playedAt === null; t += dt * 5) { step(5); if (R.perks.played > before) playedAt = +t.toFixed(1); }
  // The game on the table: the ball travels and stays on the pitch, and the rods turn.
  const obj = R.office.placed.get('pair_table')?.obj;
  const rods = [0, 1, 2, 3].map((i) => obj?.getObjectByName(`foosball_rod${i}`));
  let travel = 0, off = 0, turn = 0, prev = null;
  for (let i = 0; i < 30 * 5 && playedAt !== null; i++) {
    step(1);
    const ball = rods[0]?.parent.children.map((c) => c.children.find((b) => b.isMesh && b.geometry.type === 'SphereGeometry')).find(Boolean);
    if (!ball) continue;
    if (prev) travel += Math.hypot(ball.position.x - prev.x, ball.position.z - prev.z);
    prev = ball.position.clone();
    if (Math.abs(ball.position.x) > 0.43 || Math.abs(ball.position.z) > 0.24) off++;
    turn = Math.max(turn, ...rods.map((r) => (r ? 2 * Math.acos(Math.min(1, Math.abs(r.quaternion.dot(r.userData.q0 ??= r.quaternion.clone())))) : 0)));
  }
  // Foosball is played from the two long sides only: with a plant against one, no game starts there.
  // The hint says so: in the preview of the plant, and on the placed table once it stands there.
  const hintPreview = R.perks.playHint({ itemId: 'plant', x: spot.x, y: spot.y + 1, rot: 0 })?.ids?.includes('pair_table') === true && R.perks.playHint({ placedId: 'pair_table' }) === null;
  S.office.placed.push({ id: 'pair_block', itemId: 'plant', level: 1, x: spot.x, y: spot.y + 1, rot: 0 });
  step(30);
  const blockedSide = !R.perks.send(ids, 'pair_table', { dur: 6 }) && hintPreview && R.perks.playHint({ placedId: 'pair_table' })?.self === true;
  S.office.placed = S.office.placed.filter((p) => p.id !== 'pair_table' && p.id !== 'pair_block');
  step(60);
  // A new toy: the same table placed live (visits not held) draws two people as soon as two are free
  // (at once in a full office; a two-person garage waits for them to get back from the last game).
  R.perks.hold = false;
  S.office.placed.push({ id: 'new_table', itemId: 'foosball', level: 1, ...spot, rot: 0 });
  let newToy = null;
  for (let t = 0; t < 12 && newToy === null; t += dt) { step(1); if (R.perks.sessions > 0) newToy = +t.toFixed(2); }
  S.office.placed = S.office.placed.filter((p) => p.id !== 'new_table');
  step(60);
  R.perks.hold = true;
  // Whole games at each table, standing each way, with somebody talking to the players all through: both
  // keep facing the table, and the ball is there.
  const talker = S.staff.find((p) => p.mood !== 'away' && !p.remote && !ids.includes(p.id));
  const facing = [];
  for (const itemId of ['foosball', 'pingpong']) for (const rot of [0, 1, 2, 3]) {
    const g = footprint(itemId, rot), pose = itemId === 'foosball' ? 'play' : 'paddle', free = [];
    for (let y = 1; y < L.grid.h - g.h; y++) for (let x = 1; x < L.grid.w - g.w; x++) {
      let ok = true;
      for (let i = -1; i <= g.w && ok; i++) for (let j = -1; j <= g.h && ok; j++) if (used.has(`${x + i},${y + j}`)) ok = false;
      if (ok) free.push({ x, y });
    }
    const row = { itemId, rot, frames: 0, worst: 0, noBall: 0 };
    facing.push(row);
    // Not every free tile has a way in for two, so a table nobody reaches is tried a few tiles on.
    for (let k = 0; k < free.length && k < 20 && !row.frames; k += 5) {
      S.office.placed.push({ id: 'turned_table', itemId, level: 1, ...free[k], rot });
      step(30);
      const sent = R.perks.send(ids, 'turned_table', { dur: 8 }), e = R.office.placed.get('turned_table');
      for (let i = 0; i < 40 * 30 && sent; i++) {
        if (talker && i % 60 === 0) R.handleEvents([{ type: 'say', id: `pair-say-${itemId}-${rot}-${k}-${i}`, week: S.week, staffId: talker.id, toId: ids[(i / 60) % 2], text: 'Is anyone looking at the build?' }], S);
        step(1);
        if (!ids.every((id) => R.perks.peek(id).temp?.anim === pose)) { if (row.frames || !R.perks.sessions) break; continue; }
        // The first half second is the turn from the walk to the table.
        if (++row.frames <= 15) continue;
        for (const id of ids) {
          const root = charOf(R.scene, id), want = Math.atan2(e.target.x - root.position.x, e.target.z - root.position.z);
          row.worst = Math.max(row.worst, Math.abs(Math.atan2(Math.sin(root.rotation.y - want), Math.cos(root.rotation.y - want))));
        }
        let ball = false;
        R.scene.traverse((o) => { ball ||= o.isMesh && o.geometry.type === 'SphereGeometry' && o.material.name === (itemId === 'foosball' ? 'pal_marker_orange' : 'pal_paper'); });
        if (!ball) row.noBall++;
      }
      S.office.placed = S.office.placed.filter((p) => p.id !== 'turned_table');
      step(60);
    }
    row.worst = +row.worst.toFixed(2);
    if (!row.frames) row.why = free.length ? 'no game' : 'no room';
  }
  const faced = facing.every((g) => !g.why && g.frames > 60 && g.worst < 0.35 && !g.noBall);
  const game = travel > 1 && off === 0 && turn > 0.3 && newToy !== null;
  return { name: `pairs:${label}`, pass: readyAt !== null && playedAt !== null && game && blockedSide && faced, staff: S.staff.length, talkedTo: !!talker, facing: facing.map((g) => `${g.itemId} ${g.rot}: ${g.why ?? `off by at most ${g.worst} in ${g.frames} frames${g.noBall ? `, no ball in ${g.noBall}` : ''}`}`), readyAt, playedAt, table: spot, ballTravel: +travel.toFixed(2), offPitch: off, rodTurn: +turn.toFixed(2), newToyAt: newToy, blockedSide };
}

// The sky backdrop redraws at most a few times a second; a change inside that window must still be
// drawn when it ends, so the sky settles on the last time of day asked for even if time then stops.
export async function runSkyCheck() {
  const { createBackdrop } = await import('./lighting.js');
  const b = createBackdrop();
  const px = () => [...b.texture.image.getContext('2d').getImageData(128, 20, 1, 1).data].slice(0, 3);
  b.update({ daylight: 1, dusk: 0 });
  const day = px();
  b.update({ daylight: 0.5, dusk: 1 });
  b.update({ daylight: 0, dusk: 0 });
  await new Promise((r) => setTimeout(r, 400));
  window.__tick?.(400);
  const last = px();
  const fresh = createBackdrop();
  fresh.update({ daylight: 0, dusk: 0 });
  const night = [...fresh.texture.image.getContext('2d').getImageData(128, 20, 1, 1).data].slice(0, 3);
  return { name: 'sky:trailing', pass: last.join() === night.join() && day.join() !== night.join(), day: day.join(), last: last.join(), night: night.join() };
}

// A notable deal (`first`: the company's first) for the seated person with the most seated
// neighbours within `near` metres, once people have settled at their desks (at most `maxFrames`).
// Returns the seller's id, or null.
// `boxed`: a boxed-software sale instead, with the picked person made the product's owner.
// A boxed sale goes to the product's owner, or with `via: 'project'` to an ownerless product's
// project crew (the pick is put on a project for it).
export function setupDeal(R, S, { near = 3, maxFrames = 600, first = false, boxed = false, via = 'owner' } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  const settled = (id) => { const w = R.walkOf(id); return w && !w.hidden && !w.path.length && !w.temp && w.goal?.seated && w.goal; };
  let pick = null;
  for (let f = 0; f < maxFrames && !pick; f++) {
    const seated = S.staff.map((p) => [p.id, settled(p.id)]).filter(([, g]) => g);
    const ranked = seated.map(([id, g]) => [id, seated.filter(([o, h]) => o !== id && Math.hypot(h.x - g.x, h.z - g.z) < near).length]).sort((a, b) => b[1] - a[1]);
    if (ranked[0]?.[1] >= 2) pick = ranked[0][0];
    else window.__advance(1);
  }
  if (!pick) return null;
  if (boxed) {
    const product = S.products[0];
    if (!product) return null;
    if (via === 'project') {
      product.ownerId = null;
      let job = S.projects.find((j) => j.productId === product.id);
      if (!job) { job = { ...(S.projects[0] ?? {}), id: 'jbox', productId: product.id }; S.projects.push(job); }
      S.staff.find((p) => p.id === pick).assignment = { type: 'project', targetId: job.id };
    } else product.ownerId = pick;
    R.sync(S);
    R.handleEvents([{ type: 'deal', productId: product.id, units: 40, revenue: 7000, week: S.week, boxed: true, first, notable: true }], S);
    return pick;
  }
  R.handleEvents([{ type: 'deal', productId: S.products[0]?.id ?? null, customer: 'Initech Labs', customers: 3, mrr: 2400, week: S.week, sellerId: pick, first, notable: true }], S);
  return pick;
}

// Clicks the first `count` people settled at their spots (staff order), as ui does with
// hitl:characterClick, once that many have settled (at most `maxFrames`). Returns their ids.
export function setupClick(R, S, { count = 4, maxFrames = 600, voice = false } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  const settled = (id) => { const w = R.walkOf(id); return w && !w.hidden && !w.path.length && !w.temp && w.goal; };
  let ids = [];
  for (let f = 0; f < maxFrames; f++) {
    ids = S.staff.filter((p) => p.mood !== 'away' && settled(p.id)).map((p) => p.id).slice(0, count);
    if (ids.length >= count) break;
    window.__advance(1);
  }
  for (const id of ids) dispatchEvent(new CustomEvent('hitl:characterClick', { detail: { staffId: id } }));
  // With voice, each clicked person barks (audio's hitl:voice), one emotion each, on a 1.5 s
  // envelope that opens and closes about four times a second.
  if (voice) {
    ids.forEach((id, i) => {
      const loudness = Array.from({ length: 45 }, (_, k) => +(0.5 + 0.5 * Math.sin(k / 30 * Math.PI * 8)).toFixed(3));
      dispatchEvent(new CustomEvent('hitl:voice', { detail: { staffId: id, emotion: VOICE_EMOTIONS[i % VOICE_EMOTIONS.length], take: 0, startsIn: 0.2, seconds: 1.5, rate: 30, loudness } }));
    });
  }
  return ids;
}
const VOICE_EMOTIONS = ['annoyed', 'happy', 'tired', 'questioning', 'sighing'];

// Fires the settled person with the most settled colleagues within `near` metres, then drops
// them from the state so they wave and walk out. Returns the fired person's id, or null. Another
// `reason` ('moved_on', 'poached', 'exposed') has them resign instead (the farewell moment).
export function setupFired(R, S, { near = 4, maxFrames = 600, reason = 'fired' } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  const settled = (id) => { const w = R.walkOf(id); return w && !w.hidden && !w.path.length && !w.temp && w.goal; };
  let pick = null;
  for (let f = 0; f < maxFrames && !pick; f++) {
    const here = S.staff.filter((p) => !p.founder).map((p) => [p.id, settled(p.id)]).filter(([, g]) => g);
    const all = S.staff.map((p) => [p.id, settled(p.id)]).filter(([, g]) => g);
    const ranked = here.map(([id, g]) => [id, all.filter(([o, h]) => o !== id && Math.hypot(h.x - g.x, h.z - g.z) < near).length]).sort((a, b) => b[1] - a[1]);
    if (ranked[0]?.[1] >= 2) pick = ranked[0][0];
    else window.__advance(1);
  }
  if (!pick) return null;
  const p = S.staff.find((x) => x.id === pick);
  if (reason !== 'exposed') leaveBehind(S, p, R.perks.peek(pick)?.seat);
  R.handleEvents([{ type: 'resign', staffId: pick, name: p.name, fired: reason === 'fired', reason }], S);
  S.staff = S.staff.filter((x) => x.id !== pick);
  return pick;
}

// Someone off on a course, and back from it two weeks later (training.js).
const TRAINED = { program: 'course', focus: null, first: true, stats: [{ key: 'reliability', from: 47, to: 49 }, { key: 'features', from: 65, to: 71 }], level: null, promoted: null, salary: null, legend: false, breakthrough: null, idea: null };
export function sendTraining(R, S, id) {
  const p = S.staff.find((x) => x.id === id);
  p.training = { program: 'course', startWeek: S.week, landsWeek: S.week + 2, focus: null };
  p.mood = 'away';
}
export function landTraining(R, S, id, detail = {}) {
  const p = S.staff.find((x) => x.id === id);
  S.week += 2;
  p.training = null;
  p.mood = 'ok';
  R.handleEvents([{ type: 'trainingLanded', staffId: id, ...TRAINED, ...detail }], S);
}

// Someone settled at a desk comes back from a course, for the staging probe: with the camera moving in
// (`full`), or small, beside them. Returns their id, or null when they never got out of the door.
export function setupTraining(R, S, { full = false, maxFrames = 1200 } = {}) {
  const p = S.staff.find((x) => !x.founder && R.isSeated(x.id));
  if (!p) return null;
  sendTraining(R, S, p.id);
  let f = 0;
  while (f++ < maxFrames && !R.walkOf(p.id)?.hidden) window.__advance(1);
  if (f > maxFrames) return null;
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: false, swoops: full } }));
  landTraining(R, S, p.id);
  return p.id;
}

// Several people off to a big training together, and back from it six weeks later (training-group.js).
// Whoever is last on the list has the most to tell.
export function sendGroup(R, S, ids, trainingId) {
  for (const id of ids) {
    const p = S.staff.find((x) => x.id === id);
    p.training = { program: trainingId, startWeek: S.week, landsWeek: S.week + 6, focus: null };
    p.mood = 'away';
  }
}
export function landGroup(R, S, ids, trainingId, { idea = false } = {}) {
  S.week += 6;
  R.handleEvents(ids.map((id, i) => {
    const p = S.staff.find((x) => x.id === id);
    p.training = null;
    p.mood = 'ok';
    p.bigTrainedWeek = S.week;
    return { type: 'trainingLanded', staffId: id, ...TRAINED, program: trainingId, group: trainingId, stats: [{ key: 'polish', from: 50, to: 60 + i }], idea: idea && i === ids.length - 1 ? { category: 'crm', angle: 'simple' } : null };
  }), S);
}
// People settled at their desks, for a group.
const groupOf = (R, S, n) => S.staff.filter((p) => !p.founder && R.isSeated(p.id)).slice(0, n).map((p) => p.id);
// The return for the staging probe: with the camera moving in (`full`), or seen from above. Returns their
// ids, or null when they never got out of the door.
export function setupGroup(R, S, { n = 4, trainingId = 'design_school', full = true, maxFrames = 1200 } = {}) {
  const ids = groupOf(R, S, n);
  if (ids.length < n) return null;
  sendGroup(R, S, ids, trainingId);
  let f = 0;
  while (f++ < maxFrames && ids.some((id) => !R.walkOf(id)?.hidden)) window.__advance(1);
  if (f > maxFrames) return null;
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: false, swoops: full } }));
  landGroup(R, S, ids, trainingId);
  return ids;
}

// Groups of every size off to a big training and back, one for each of the six, with the view turned
// between them. On the whole way nobody walks into another of the group or stands in furniture; what they
// hold up stays out of every head and body; and the close camera sees all of them until the caps go up.
export async function runGroupChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [], pc = (v) => +(100 * v).toFixed(2), isHead = (o) => o.userData.part === 'head';
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 240; i++) frame();
  R.perks.hold = true;
  const CASES = [[4, 'shipping_school', true], [4, 'design_school', true], [3, 'reliability_camp', true], [4, 'idea_lab', false], [1, 'masterclass', true], [2, 'grand_tour', true]];
  for (const [k, [n, trainingId, full]] of CASES.entries()) {
    const ids = groupOf(R, S, n), all = furnitureOf(R);
    dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: full } }));
    const out = { inside: 0, who: null, prizeIn: 0, prizeHead: 0, prizeWho: null, seen: 1, held: 0, waved: new Set(), sizes: new Set(), near: Infinity, nearAt: null };
    let phase = 'leave', f = 0;
    const watch = () => {
      const run = R.training.debug, on = ids.filter((id) => R.moments.staging(id)?.moment === 'training' && !R.walkOf(id).hidden);
      f++;
      if (run) out.sizes.add(run.size);
      for (const id of on) if (R.walkOf(id).anim === 'wave') out.waved.add(id);
      for (const [i, a] of on.entries()) for (const b of on.slice(i + 1)) {
        // Where they are drawn, which is beside each other when their ways are the same.
        const p = charOf(R.scene, a).position, q = charOf(R.scene, b).position, d = Math.hypot(p.x - q.x, p.z - q.z);
        // Two who sit side by side get up side by side.
        if (d < out.near && !nearSeat(a) && !nearSeat(b)) { out.near = d; out.nearAt = `${a} and ${b}, ${phase} ${(f * dt).toFixed(1)} s`; }
      }
      if (f % 4) return;
      for (const id of on) {
        const me = charOf(R.scene, id);
        if (!nearSeat(id)) {
          const v = bodyInside(me, all, false);
          if (v > out.inside) { out.inside = v; out.who = `${id} ${phase}, ${R.walkOf(id).anim} at ${actorAt(R, id).pos} in ${[...R.office.placed.values()].filter((e) => bodyInside(me, meshes(e.obj), false) > 0).map((e) => e.itemId).join(', ')}`; }
        }
        const prize = me.getObjectByName('prize') ?? null;
        if (!prize) continue;
        out.held++;
        const pts = vertices(prize, 3);
        for (const o of on) {
          const them = charOf(R.scene, o), head = insideCount(pts, meshes(them).filter(isHead)) / pts.length;
          if (head > out.prizeHead) { out.prizeHead = head; out.prizeWho = `${id}'s in ${o}'s head, ${R.walkOf(id).anim} ${run?.t}`; }
          const body = o === id ? 0 : bodyInside(them, meshes(prize), false);
          if (body > out.prizeIn) { out.prizeIn = body; out.prizeBody = `${id}'s in ${o}, ${R.walkOf(id).anim} ${run?.phase} ${run?.t}`; }
        }
      }
      // While the numbers count, every face is free for the close camera: both eyes and the mouth, clear of
      // everything anybody holds and of everybody else.
      const turns = run?.beats?.turns ?? run?.beats?.stats;
      if (run?.size === 'full' && run.phase === 'scene' && run.t > turns[0] && run.t < run.beats.close) for (const id of ids) {
        const p = R.probe(id), eyes = new THREE.Vector3(...p.eyes), side = new THREE.Vector3(p.forward[2], 0, -p.forward[0]).normalize(), from = R.swoop.camera.getWorldPosition(new THREE.Vector3());
        const before = ids.flatMap((o) => (o === id ? meshes(charOf(R.scene, o).getObjectByName('prize') ?? new THREE.Group()) : meshes(charOf(R.scene, o))));
        for (const [w, h] of [[-0.1, 0], [0.1, 0], [0, -0.13]]) {
          const way = eyes.clone().addScaledVector(side, w).add(new THREE.Vector3(0, h, 0)).sub(from), ray = new THREE.Raycaster(from, way.clone().normalize(), 0, way.length() - 0.05);
          out.faces = (out.faces ?? 0) + 1;
          if (ray.intersectObjects(before, false).length) { out.hid = (out.hid ?? 0) + 1; out.hidWho ??= `${id}'s ${h ? 'mouth' : 'eye'} at ${run.t} s`; }
        }
      }
      if (run?.size === 'full' && run.phase === 'scene' && run.t > 1.2 && run.t < run.beats.means) for (const id of run.cast) {
        const film = R.probe(id).film;
        // One person throws the cap at the last number, out of the top of the picture.
        if (film && run.t < (run.beats.stats?.at(-1) ?? Infinity) && film.framed < (out.framed ?? 1)) { out.framed = film.framed; out.cutOff = `${id} at ${run.t} s`; }
        if (film && film.visible < out.seen) { out.seen = film.visible; out.hiddenBy = `${id} behind ${film.occluder}`; }
      }
    };
    const nearSeat = (id) => { const e = R.office.placed.get(R.perks.peek(id)?.seat), at = R.walkOf(id)?.at; return !!e?.desk && Math.hypot(e.desk.seat.x - at.x, e.desk.seat.z - at.z) < 1; };
    sendGroup(R, S, ids, trainingId);
    let i = 0;
    for (; i < 1200 && ids.some((id) => !R.walkOf(id)?.hidden); i++) { frame(); watch(); }
    const left = i < 1200;
    phase = 'back';
    f = 0;
    landGroup(R, S, ids, trainingId, { idea: k % 2 === 0 });
    let played = false;
    for (i = 0; i < 2400 && !(played && !R.training.debug && ids.every((id) => !R.walkOf(id)?.path.length && !R.walkOf(id).hidden)); i++) { frame(); watch(); played ||= !!R.training.debug; }
    results.push({
      name: `moment:big_training:${trainingId}-${n}${full ? '' : '-above'}`,
      pass: ids.length === n && left && out.waved.size === n && played && [...out.sizes].join() === (full ? 'full' : 'medium') && out.held > 0
        && (n === 1 || out.near >= 0.45) && out.inside < 0.01 && out.prizeHead === 0 && out.prizeIn < 0.02 && (!full || (out.faces > 0 && !out.hid)) && out.seen >= 0.6 &&(out.framed ?? 1) >= 0.85,
      people: ids.length, left, waved: out.waved.size, sizes: [...out.sizes], asked: R.training.asked, held: out.held,
      nearest: Number.isFinite(out.near) ? +out.near.toFixed(2) : null, nearestAt: out.nearAt, insidePct: pc(out.inside), who: out.who,
      prizeInHeadPct: pc(out.prizeHead), prizeInBodyPct: pc(out.prizeIn), prizeWho: out.prizeWho, prizeBody: out.prizeBody ?? null, faceHiddenPct: pc((out.hid ?? 0) / Math.max(1, out.faces ?? 0)), faceHidden: out.hidWho ?? null, seen: out.seen, hiddenBy: out.hiddenBy ?? null, framed: out.framed ?? null, cutOff: out.cutOff ?? null,
    });
    for (let q = 0; q < 65 / dt; q++) frame();
    R.rotateView(1);
    for (let q = 0; q < 60; q++) frame();
  }
  return results;
}

// Someone settled at a desk starts a workshop there, and finishes it.
export function startWorkshop(R, S, id) {
  S.staff.find((x) => x.id === id).training = { program: 'workshop', startWeek: S.week, landsWeek: S.week + 1, focus: null };
}
export function landWorkshop(R, S, id) {
  S.week += 1;
  S.staff.find((x) => x.id === id).training = null;
  R.handleEvents([{ type: 'trainingLanded', staffId: id, ...TRAINED, program: 'workshop' }], S);
}
// The same for the staging probe, as far as the end of the week. Returns their id.
export function setupWorkshop(R, S) {
  const p = S.staff.find((x) => !x.founder && R.isSeated(x.id));
  if (!p) return null;
  startWorkshop(R, S, p.id);
  window.__advance(150);
  landWorkshop(R, S, p.id);
  return p.id;
}

// A workshop at four people's desks, with the view turned between them. The book stays out of the
// reader's head and out of the desk, and the pile stands on the desk rather than in what is on it. Then
// the cheer: on open floor, clear of furniture and colleagues, in the camera's view.
async function runWorkshopChecks(R, S, frame) {
  const results = [], pc = (v) => +(100 * v).toFixed(2), isHead = (o) => o.userData.part === 'head';
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: false, swoops: false } }));
  for (const [n, p] of S.staff.filter((x) => !x.founder && R.isSeated(x.id)).slice(0, 4).entries()) {
    const all = furnitureOf(R), out = { read: 0, bookHead: 0, bookIn: 0, pileIn: 0, cheered: 0, worst: 0, seen: 1, hiddenBy: null };
    startWorkshop(R, S, p.id);
    let cast = null;
    for (let i = 0; i < 240; i++) {
      frame();
      const root = charOf(R.scene, p.id), book = root.getObjectByName('book'), pile = root.getObjectByName('bookstack');
      if (i % 10 || !book || !pile) continue;
      out.read++;
      root.updateMatrixWorld(true);
      const pts = vertices(book, 2), stack = vertices(pile, 2), foot = Math.min(...stack.map((v) => v.y));
      out.bookHead = Math.max(out.bookHead, insideCount(pts, meshes(root).filter(isHead)) / pts.length);
      out.bookIn = Math.max(out.bookIn, insideCount(pts, all) / pts.length);
      // The lowest book rests on the desk's surface, so only what is above it counts.
      const above = stack.filter((v) => v.y > foot + 0.03);
      out.pileIn = Math.max(out.pileIn, insideCount(above, all) / above.length);
    }
    landWorkshop(R, S, p.id);
    let played = false;
    for (let i = 0; i < 1200 && !(played && !R.training.debug); i++) {
      frame();
      const run = R.training.debug, st = R.moments.staging(p.id);
      played ||= !!run;
      if (run?.phase !== 'scene') continue;
      (cast ??= crowdMeasure(R, S, { ids: [p.id] })).sample(1 / 30);
      // From when they have come to a stop: the last step of the way there may still brush a desk's leg.
      if (i % 3 || st?.beat !== 'small' || run.t < 0.2) continue;
      out.cheered++;
      // With no open floor near they cheer in the chair, where their legs belong under the desk.
      const me = charOf(R.scene, p.id), sat = R.isSeated(p.id), trunk = sat ? vertices(me, 8, (o) => isUpper(o) && !isArm(o)) : null;
      const v = sat ? insideCount(trunk, all) / trunk.length : bodyInside(me, all, false), sight = R.probeViews(p.id, [0])?.[0];
      if (sat) out.sat = true;
      if (v > out.worst) {
        out.worst = v;
        out.who = `in ${[...R.office.placed.values()].filter((e) => bodyInside(charOf(R.scene, p.id), meshes(e.obj), false) > 0).map((e) => `${e.itemId}:${e.id}`).join(', ')} at ${actorAt(R, p.id).pos}, ${R.training.debug.t} s`;
        const hit = [];
        me.traverse((o) => { if (o.isMesh && !isArm(o) && exact?.(me, all, (x) => x === o && shown(x, me)) > 0) hit.push(o.userData.part ?? o.name ?? o.parent?.name); });
        out.who += ` (${hit.join(', ')})`;
      }
      if (sight && sight.visible < out.seen) { out.seen = sight.visible; out.hiddenBy = sight.occluder; }
    }
    const apart = cast?.result();
    results.push({
      name: `moment:training:workshop-${n}`,
      pass: out.read > 10 && out.bookHead === 0 && out.bookIn < 0.01 && out.pileIn < 0.01 && out.cheered > 10 && out.worst < 0.01 && apart?.pairS === 0 && out.seen >= 0.8,
      read: out.read, bookInHeadPct: pc(out.bookHead), bookInFurniturePct: pc(out.bookIn), pileInFurniturePct: pc(out.pileIn),
      cheered: out.cheered, sat: !!out.sat, insidePct: pc(out.worst), who: out.who ?? null, overlapS: apart?.pairS ?? null, nearest: apart?.nearest ?? null, seen: out.seen, hiddenBy: out.hiddenBy,
    });
    for (let k = 0; k < 120; k++) frame();
    R.rotateView(1);
    for (let k = 0; k < 60; k++) frame();
  }
  if (results.length < 4) results.push({ name: 'moment:training:workshop-cast', pass: false, reason: `only ${results.length} people at desks` });
  return results;
}

// Training as a moment, from four people's desks, with the view turned between them: the wave, the way
// in, and the scene with the camera in close or the small one, in turn. Nobody in it, nor the bag set
// down beside them, stands in furniture; the three of them stay clear of each other and of the bag;
// and the camera sees all three of them.
export async function runTrainingChecks(R, S, { dt = 1 / 30 } = {}) {
  const results = [];
  const frame = () => { window.__tick(dt * 1000); R.sync(S); R.render(dt, { draw: false }); };
  for (let i = 0; i < 240; i++) frame();
  R.perks.hold = true;
  const goers = S.staff.filter((p) => !p.founder && R.isSeated(p.id)).slice(0, 4);
  for (const [n, p] of goers.entries()) {
    const full = n % 2 === 0, all = furnitureOf(R), out = { worst: 0, who: null, bagIn: 0, bagOn: 0, seen: 1, framed: 1, passerNear: Infinity, samples: 0, sizes: new Set() };
    dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: full } }));
    let cast = null, ids = [p.id], waved = false, passer = null;
    const watch = (i) => {
      const run = R.training.debug, mine = R.moments.staging(p.id);
      if (mine?.beat === 'leave') waved = true;
      if (run) { out.sizes.add(run.size); ids = run.cast; }
      if (run?.phase === 'scene') (cast ??= crowdMeasure(R, S, { ids })).sample(dt);
      // Somebody else sets off for the door, right by the scene, as it starts.
      if (run?.size === 'full' && !passer) {
        passer = S.staff.find((x) => !ids.includes(x.id) && !goers.includes(x) && R.isSeated(x.id)) ?? null;
        if (passer) sendTraining(R, S, passer.id);
      }
      const by = passer && run?.phase === 'scene' ? R.walkOf(passer.id) : null;
      if (by && !by.hidden) for (const id of ids) {
        const { at } = R.walkOf(id), d = Math.hypot(at.x - by.at.x, at.z - by.at.z);
        if (d < out.passerNear) out.passerNear = d;
      }
      if (i % 3) return;
      for (const id of ids) {
        const st = R.moments.staging(id);
        // Getting up from their own desk is the seated poses' own case.
        if (st?.moment !== 'training' || (st.beat === 'walk' && R.walkOf(id)?.path.length && nearSeat(id))) continue;
        out.samples++;
        const v = bodyInside(charOf(R.scene, id), all, false);
        if (v > out.worst) {
          const hit = [...R.office.placed.values()].filter((e) => bodyInside(charOf(R.scene, id), meshes(e.obj), false) > 0).map((e) => `${e.itemId}:${e.id}`);
          out.worst = v;
          out.who = `${id} (${st.role}, ${st.beat}) in ${hit.join(', ')} at ${actorAt(R, id).pos}`;
        }
      }
      const bag = R.training.bagDown(p.id);
      if (bag) {
        const pts = vertices(bag, 2);
        out.bagIn = Math.max(out.bagIn, insideCount(pts, all) / pts.length);
        // Their own hand reaches for its strap.
        for (const id of ids) out.bagOn = Math.max(out.bagOn, bodyInside(charOf(R.scene, id), meshes(bag), id !== p.id));
      }
      if (run?.size === 'full' && run.phase === 'scene' && run.t > 1.2 && run.t < run.beats.close) for (const id of ids) {
        const film = R.probe(id).film;
        if (film && film.visible < out.seen) { out.seen = film.visible; out.hiddenBy = `${id} behind ${film.occluder}`; }
        // Until the cap goes up, out of the top of the picture.
        if (film && run.t < run.beats.stats.at(-1) && film.framed < out.framed) { out.framed = film.framed; out.cutOff = `${id} at ${run.t} s`; }
      }
    };
    const nearSeat = (id) => { const e = R.office.placed.get(R.perks.peek(id)?.seat), at = R.walkOf(id)?.at; return !!e?.desk && Math.hypot(e.desk.seat.x - at.x, e.desk.seat.z - at.z) < 1; };
    sendTraining(R, S, p.id);
    let i = 0;
    for (; i < 1200 && !R.walkOf(p.id)?.hidden; i++) { frame(); watch(i); }
    const left = i < 1200;
    landTraining(R, S, p.id);
    let played = false;
    for (i = 0; i < 1500 && !(played && !R.training.debug && !R.walkOf(p.id)?.path.length); i++) { frame(); watch(i); played ||= !!R.training.debug; }
    const apart = cast?.result(), pc = (v) => +(100 * v).toFixed(2);
    results.push({
      name: `moment:training:${full ? 'full' : 'small'}-${n}`,
      pass: left && waved && played && [...out.sizes].join() === (full ? 'full' : 'medium') && out.samples > 0 && out.worst < 0.01 && out.bagIn < 0.01 && out.bagOn < 0.01 && apart?.pairS === 0 && out.seen >= 0.8 && out.framed >= 0.8 && (!full || (ids.length === 3 && !!passer && out.passerNear > 0.7)),
      passer: passer?.id ?? null, passerNear: Number.isFinite(out.passerNear) ? +out.passerNear.toFixed(2) : null,
      sizes: [...out.sizes], asked: R.training.asked, people: ids.length, left, waved, insidePct: pc(out.worst), who: out.who, bagInFurniturePct: pc(out.bagIn), bagInPersonPct: pc(out.bagOn),
      overlapS: apart?.pairS ?? null, nearest: apart?.nearest ?? null, seen: out.seen, hiddenBy: out.hiddenBy ?? null, framed: out.framed, cutOff: out.cutOff ?? null, aspect: +R.swoop.camera.aspect.toFixed(2),
    });
    if (passer) { for (i = 0; i < 900 && !R.walkOf(passer.id)?.hidden; i++) frame(); passer.training = null; passer.mood = 'ok'; }
    // An ordinary card shows only when the last one closed long enough ago.
    for (let k = 0; k < (CARD_GAP_S + 1) / dt; k++) frame();
    R.rotateView(1);
    for (let k = 0; k < 60; k++) frame();
  }
  if (goers.length < 4) results.push({ name: 'moment:training:cast', pass: false, reason: `only ${goers.length} people at desks` });
  return [...results, ...await runWorkshopChecks(R, S, frame)];
}

// The game moment: someone (not a founder) settled at a desk with a mouse plays the factory game
// for `seconds`, or stares at it burnt out with `stall`. With `walker`, after `walkAfter` frames a
// founder steps into the aisle 4.5 m to one side and walks to just behind their chair, catching them. Returns { id, walker } or null when
// nobody at a monitor desk can play.
export function setupGame(R, S, { seconds = 20, stall = false, walker = true, walkAfter = 90, maxFrames = 600 } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  const settled = (id) => { const w = R.walkOf(id); return w && !w.hidden && !w.path.length && !w.temp && w.goal; };
  let id = null;
  for (let f = 0; f < maxFrames && !id; f++) {
    // The game picks players whose screen the camera sees; so does the check, waiting up to half
    // of maxFrames for one to sit down before it takes anyone.
    const can = S.staff.filter((p) => !p.founder && settled(p.id)?.seated && R.office.deskMouse(R.seatOf(p.id))).map((p) => p.id);
    const shown = can.filter((x) => R.game?.shows(x));
    id = (shown.length || f < maxFrames / 2 ? shown : can).find((x) => R.playGame(x, seconds, { stall })) ?? null;
    if (!id) window.__advance(1);
  }
  if (!id) return null;
  if (!walker) return { id, walker: null };
  window.__advance(walkAfter);
  const g = R.walkOf(id).goal;
  const founders = S.staff.filter((p) => p.founder).map((p) => [p.id, R.walkOf(p.id)]).filter(([, w]) => w && !w.hidden && !w.temp?.moment);
  const far = founders[0]?.[0];
  if (!far) return { id, walker: null };
  // The founder starts on free floor about 5 m of walking from behind the chair, then walks there.
  const nav = R.office.nav();
  const bx = g.x - Math.sin(g.yaw) * 1.1, bz = g.z - Math.cos(g.yaw) * 1.1;
  const walked = (p) => { const q = nav.path(p, { x: bx, z: bz }); let n = 0, a = p; for (const b of q ?? []) { n += Math.hypot(b.x - a.x, b.z - a.z); a = b; } return q?.length ? n : Infinity; };
  const from = Array.from({ length: 16 }, (_, i) => nav.freePoint(bx + Math.cos(i * Math.PI / 8) * 4, bz + Math.sin(i * Math.PI / 8) * 4))
    .map((p) => ({ ...p, d: Math.hypot(p.x - g.x, p.z - g.z), w: walked(p) })).filter((p) => p.d > 3 && p.w < 8)
    .sort((a, b) => Math.abs(a.w - 5) - Math.abs(b.w - 5))[0];
  if (from) { R.standAt(far, from.x, from.z); window.__advance(1); }
  R.walkTo(far, bx, bz);
  return { id, walker: far };
}

// The ai_interview moment: hires the first candidate under the AI interview policy, as the sim
// reports it (a hire and a staged aiInterview in one tick), once the office has settled for
// `settle` frames. Returns the new hire's id, or null when the office has no free meeting chair.
export function setupAiInterview(R, S, { settle = 60 } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  if (!R.office.current.zones.meeting) {
    const L = R.office.current.L, nav = R.office.nav();
    let tile = null;
    for (let y = 1; y < L.grid.h - 2 && !tile; y++) for (let x = 1; x < L.grid.w - 3 && !tile; x++) {
      let ok = true;
      for (let i = -1; i <= 3 && ok; i++) for (let j = -1; j <= 2 && ok; j++) if (nav.isBlocked(x + i - L.W / 2 + 0.5, y + j - L.D / 2 + 0.5)) ok = false;
      if (ok) tile = { x, y };
    }
    if (tile) S.office.placed.push({ id: 'interview_table', itemId: 'meeting_table', level: 1, x: tile.x, y: tile.y, rot: 0 });
    R.sync(S);
  }
  window.__advance?.(settle);
  const c = S.candidates?.shift();
  if (!c || !R.office.current.zones.meeting) return null;
  S.staff.push(c);
  R.handleEvents([{ type: 'hire', staffId: c.id }, { type: 'aiInterview', candidateId: c.id, staffId: c.id, staged: true }], S);
  R.sync(S);
  return R.walkOf(c.id)?.temp?.moment === 'ai_interview' ? c.id : null;
}

// A passer on open floor beside an idle pet. Only the fixture positions actors; the
// production greeting must notice the walker and release them back to their goal.
export function setupPetPasser(R, S, species = 'dog', yaw = null, distance = 0.65, petYaw = 0) {
  R.perks.hold = true;
  S.pendingDecision = null;
  S.pets = [{ id: 'check_pet', species, name: 'Kernel', ownerId: null }];
  R.sync(S);
  const nav = R.office.nav(), L = R.office.current.L;
  let at = null;
  for (let z = 0; z < L.D / 2 - 1 && !at; z += 0.5) for (let x = L.W / 2 - 1.5; x > 0; x -= 0.5) {
    if ([-0.8, 0, 0.8].every(dx => [-0.8, 0, 0.8].every(dz => !nav.isBlocked(x + dx, z + dz)))) { at = { x, z }; break; }
  }
  if (!at) throw new Error('pet fixture needs open floor');
  const id = S.staff.find(s => s.mood !== 'away' && !s.remote).id;
  R.standAt(id, at.x, at.z);
  R.catchFor(id, null, { walk: true });
  window.__advance(1);
  // From their walk, not where they are drawn: someone passing can have moved them aside a little.
  const pos = R.walkOf(id).at;
  R.pets.standAt('check_pet', pos.x, pos.z + distance, { id, yaw, petYaw });
  return { id, at };
}

// A check dock at tile (x, y), or at the free tile nearest it when that one is under another item,
// in another item's front zone, blocked or the door: a default tile picked for the floor mock holds
// furniture in a bigger office.
function checkDock(S, others, x, y, rot) {
  const { grid, blocked, door } = officeShape(S.officeStage ?? 0, S.office.expansion ?? 0);
  const taken = new Set([...blocked.map(([bx, by]) => `${bx},${by}`), `${door.x},${door.y}`]);
  for (const p of others) {
    for (const [cx, cy] of [...footprintCells(p.itemId, p.x, p.y, p.rot), ...frontCells(p.itemId, p.x, p.y, p.rot, p.level)]) taken.add(`${cx},${cy}`);
  }
  let best = null;
  for (let ty = 0; ty < grid.h; ty++) for (let tx = 0; tx < grid.w; tx++) {
    const d = (tx - x) ** 2 + (ty - y) ** 2;
    if (!taken.has(`${tx},${ty}`) && (!best || d < best.d)) best = { x: tx, y: ty, d };
  }
  if (!best) throw new Error('robot fixture: no free tile for the dock');
  return { id: 'check_robot', itemId: 'office_robot', level: 2, x: best.x, y: best.y, rot };
}

// A working office robot at a waffle party or a music night ('waffle_party' or 'music_night'),
// thrown for the first staffer with three more dancing; the robot joins it at once. The dock's
// default tile in the floor mock is one it reaches both posts from, in either camera view.
export function setupRobotParty(R, S, reward, { x = 4, y = 11, rot = 0 } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  R.incentives?.reset();
  // A fix still under way from an earlier case is dropped: the robot starts again on its dock.
  R.robot?.reset();
  // A dock an earlier case placed elsewhere moves to this case's tile.
  const placed = S.office.placed.filter((p) => p.id !== 'check_robot');
  if (!placed.some((p) => p.itemId === 'office_robot')) S.office.placed = [...placed, checkDock(S, placed, x, y, rot)];
  S.robot = { status: 'ok', since: S.week, breakdowns: 0, sabotages: 0, calmUntil: 0, googly: false };
  R.sync(S);
  window.__advance(2);
  const ids = S.staff.filter((p) => p.mood !== 'away' && !p.remote).map((p) => p.id);
  R.handleEvents([{ type: 'incentive', staffId: ids[0], reward, ...(reward === 'music_night' ? { genre: 'corporate_synthwave', dancers: ids.slice(1, 4) } : {}) }], S);
}

// A music night for the first staffer with three more dancing and the rest free to watch. With
// `standup`, a daily standup gathers first and is still standing when the music starts; with no
// meeting table or whiteboard to gather at, its ring stands on the open floor the dance takes.
export function setupMusic(R, S, { standup = false } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  R.incentives?.reset();
  if (standup) S.office.placed = S.office.placed.filter((p) => p.itemId !== 'meeting_table' && p.itemId !== 'whiteboard');
  R.sync(S);
  const ids = S.staff.filter((p) => p.mood !== 'away' && !p.remote).map((p) => p.id);
  if (standup) {
    R.handleEvents([{ type: 'standup', mode: 'daily', lines: ids.map((staffId) => ({ staffId, text: 'On track.' })) }], S);
    window.__advance(6);
  } else window.__advance(2);
  R.handleEvents([{ type: 'incentive', staffId: ids[0], reward: 'music_night', genre: 'corporate_synthwave', dancers: ids.slice(1, 4) }], S);
}

// The office robot broken by `cause` at its spot, then fixed by the nearest free person in the
// office: the robot slap moment. Places a dock at tile (x, y) when the office has none.
export function setupRobotFix(R, S, { cause = 'spin', x = 13, y = 0, rot = 0 } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  if (!S.office.placed.some((p) => p.itemId === 'office_robot')) S.office.placed = [...S.office.placed, checkDock(S, S.office.placed, x, y, rot)];
  S.robot = { status: 'broken', cause, since: S.week, breakdowns: 1, sabotages: 0, calmUntil: 0, googly: false };
  R.sync(S);
  window.__advance(2);
  R.robot.force(`broken:${cause}`);
  R.robot.arriveNow();
  window.__advance(30);
  const rp = R.robot.root.position;
  const far = (id) => { const w = R.walkOf(id); return w?.goal ? Math.hypot(w.goal.x - rp.x, w.goal.z - rp.z) : Infinity; };
  const ids = S.staff.filter((p) => p.mood !== 'away' && !p.remote).map((p) => p.id).filter((id) => R.walkOf(id)?.mode === 'placed' && !R.walkOf(id).temp);
  ids.sort((a, b) => far(a) - far(b));
  const id = ids[0];
  S.robot = { ...S.robot, status: 'ok', cause: null };
  R.handleEvents([{ type: 'robot', kind: 'fixed', fixerId: id, sameWeek: false }], S);
  R.sync(S);
  return { id };
}

// Someone walking from beside the robot's dock to the door finds the robot parked where their walk
// ends and waits at its edge; then it is sent home, back the way they came. Returns { id }.
export function setupRobotPass(R, S, { x = 4, y = 11, rot = 0 } = {}) {
  R.perks.hold = true;
  S.pendingDecision = null;
  R.incentives?.reset();
  R.robot?.reset();
  const placed = S.office.placed.filter((p) => p.id !== 'check_robot');
  if (!placed.some((p) => p.itemId === 'office_robot')) S.office.placed = [...placed, checkDock(S, placed, x, y, rot)];
  S.robot = { status: 'ok', since: S.week, breakdowns: 0, sabotages: 0, calmUntil: 0, googly: false };
  R.sync(S);
  window.__advance(2);
  const nav = R.office.nav(), [dx, dz] = R.robot.peek().pos;
  const ids = S.staff.filter((p) => p.mood !== 'away' && !p.remote).map((p) => p.id);
  const id = ids.find((i) => R.walkOf(i)?.mode === 'placed') ?? ids[0];
  const from = nav.freePoint(dx, dz + 1.2);
  R.standAt(id, from.x, from.z);
  R.catchFor(id, null, { walk: true });
  window.__advance(1);
  const path = R.walkDebug(id)?.path ?? [];
  if (!path.length) throw new Error('robot pass fixture: the walker has no path to the door');
  const [ex, ez] = path[path.length - 1];
  R.robot.holdAt(ex, ez);
  return { id, end: { x: ex, z: ez } };
}

// The robot's body radius plus a standing person's (robot.js and sync.js BODY_R): closer than this
// while it drives past, their bodies touch.
const ROBOT_PASS_CLEAR_M = 0.44;
// The pass-by: the walker waits at the parked robot's edge, it drives off through where they stand,
// and they step out of its way. The two never come closer than their footprints, and the walker's
// whole step (not only where it ends) keeps out of furniture.
function robotPassAside(R, S) {
  R.setQuality('medium');
  const { id, end } = setupRobotPass(R, S);
  const root = charOf(R.scene, id), at = new THREE.Vector3();
  let held = 0, sent = false, aside = false, home = false, closest = Infinity, closestFrame = null, worst = 0, worstFrame = null, inRobot = 0, inRobotFrame = null;
  for (let f = 0; f < 30 * 40 && !home; f++) {
    // Held on the walker's last turn until they have waited a second, then sent home.
    window.__advance(1);
    const dbg = R.walkDebug(id), hold = dbg?.robotHold ?? 0;
    held = Math.max(held, hold);
    if (!sent && hold >= 1) { R.robot.force('home'); sent = true; continue; }
    const p = R.robot.peek();
    if (sent && p.docked) { home = true; break; }
    root.getWorldPosition(at);
    const rp = R.robot.root.position;
    const inFurniture = bodyInside(root, furnitureOf(R, new Set(['check_robot', R.perks.peek(id)?.seat])));
    if (inFurniture > worst) { worst = inFurniture; worstFrame = { f, at: [+at.x.toFixed(3), +at.z.toFixed(3)], anim: R.walkOf(id)?.anim ?? null, path: dbg?.path ?? null }; }
    const v = bodyInside(root, meshes(R.robot.root), false);
    if (v > inRobot) { inRobot = v; inRobotFrame = { f, sent, d: +Math.hypot(at.x - rp.x, at.z - rp.z).toFixed(3), walker: [+at.x.toFixed(3), +at.z.toFixed(3)], robot: [+rp.x.toFixed(3), +rp.z.toFixed(3)], hits: (() => { const h = []; exact?.(root, meshes(R.robot.root), (o) => !isArm(o), h); return h.map((x) => `${x.part} x ${x.target}`); })() }; }
    if (dbg?.steppingAside) aside = true;
    // The wait at its edge is KEEP_OFF_R's business; the pass starts once it has moved off its spot.
    if (!sent || Math.hypot(rp.x - end.x, rp.z - end.z) < 0.01) continue;
    const d = Math.hypot(at.x - rp.x, at.z - rp.z);
    if (d < closest) { closest = d; closestFrame = { f, walker: [+at.x.toFixed(3), +at.z.toFixed(3)], robot: [+rp.x.toFixed(3), +rp.z.toFixed(3)], hold, aside: !!dbg?.steppingAside, way: R.robot.peek().way.slice(0, 2) }; }
  }
  return { name: 'moment:robot:pass-aside', pass: held >= 1 && sent && aside && home && closest >= ROBOT_PASS_CLEAR_M && worst < 0.01 && inRobot < 0.01,
    held: +held.toFixed(2), sent, aside, home, closest: +closest.toFixed(3), clearM: ROBOT_PASS_CLEAR_M, insidePct: +(worst * 100).toFixed(2), inRobotPct: +(inRobot * 100).toFixed(2), closestFrame, worstFrame, inRobotFrame };
}

// The robot standing across a walk to the door: the route goes round it. Once it drives off, the
// walker takes a fresh way that no longer goes round where it stood, and a route planned while it is
// on the move ignores it.
function robotDetour(R, S) {
  R.setQuality('medium');
  const { id, end } = setupRobotPass(R, S);
  R.robot.force('home');
  R.robot.arriveNow();
  window.__advance(1);
  R.catchFor(id, null, { walk: true });
  const direct = R.walkDebug(id)?.path ?? [];
  const mid = direct[Math.floor(direct.length / 2)];
  if (!mid) return { name: 'moment:robot:detour', pass: false, error: 'the walker has no path to the door', end };
  R.robot.holdAt(mid[0], mid[1]);
  R.catchFor(id, null, { walk: true });
  const round = R.walkDebug(id);
  const near = (path) => Math.min(...path.map(([x, z]) => Math.hypot(x - mid[0], z - mid[1])));
  R.robot.force('home');
  window.__advance(1);
  const after = R.walkDebug(id);
  const moving = R.robot.peek().way.length > 0;
  R.catchFor(id, null, { walk: true });
  const onTheMove = R.walkDebug(id);
  const planned = !!round?.roundedAt, replanned = !!after && !after.roundedAt && near(after.path) < near(round.path), ignored = moving && !!onTheMove && !onTheMove.roundedAt;
  return { name: 'moment:robot:detour', pass: planned && replanned && ignored, planned, replanned, ignored,
    robotAt: mid, roundNearM: round ? +near(round.path).toFixed(3) : null, afterNearM: after ? +near(after.path).toFixed(3) : null };
}

// The robot slap from each breakdown: the fixer reaches it, slaps it, and walks off; nobody stands in
// furniture or in the robot, and the robot keeps out of furniture (except the chair it is stuck on).
export async function runRobotChecks(R, S) {
  const results = [];
  const savedPlaced = S.office.placed, savedRobot = S.robot;
  for (const cause of ['spin', 'stuck', 'cone', 'emptyDesk', 'unplug']) {
    R.setQuality('medium');
    const { id } = setupRobotFix(R, S, { cause });
    const root = charOf(R.scene, id), robot = R.robot.root;
    let worst = 0, inRobot = 0, robotIn = 0, slapped = false, ended = false, worstFrame = null, robotHits = null;
    for (let f = 0; f < 30 * 24 && !ended; f++) {
      window.__advance(1);
      const p = R.robot.peek();
      if (p.fix?.slapped) slapped = true;
      // Their own desk and chair are theirs while they get up; the robot counts once they stand by it.
      const w = R.walkOf(id);
      const inFurniture = bodyInside(root, furnitureOf(R, new Set([R.perks.peek(id)?.seat])));
      if (inFurniture > worst) { worst = inFurniture; worstFrame = f; }
      if (w?.temp?.moment === 'robot' && !w.path.length) {
        const v = bodyInside(root, meshes(robot), false);
        // What crosses at the worst frame, for the failure detail.
        if (v > inRobot && exact) { const hits = []; exact(root, meshes(robot), (o) => !isArm(o), hits); const at = root.getWorldPosition(new THREE.Vector3()); robotHits = { frame: f, beat: w.temp.stage?.beat ?? null, dist: +Math.hypot(at.x - p.pos[0], at.z - p.pos[1]).toFixed(3), parts: hits.map((h) => `${h.part} x ${h.target} ${(100 * h.frac).toFixed(1)}%`) }; }
        inRobot = Math.max(inRobot, v);
      }
      // Stuck, it noses into one empty desk's chair: that desk (the chair is part of it) is left out.
      if (!p.fix?.slapped) robotIn = Math.max(robotIn, bodyInside(robot, furnitureOf(R, new Set(['check_robot', p.stop?.desk])), false));
      ended = slapped && !p.fix && R.walkOf(id)?.temp?.moment !== 'robot';
    }
    results.push({ name: `moment:robot:${cause}`, pass: slapped && ended && worst < 0.01 && inRobot < 0.01 && robotIn < 0.01,
      slapped, ended, insidePct: +(worst * 100).toFixed(2), worstFrame, inRobotPct: +(inRobot * 100).toFixed(2), robotInsidePct: +(robotIn * 100).toFixed(2),
      ...(inRobot >= 0.01 && robotHits ? { robotHits } : {}) });
  }
  results.push(robotPassAside(R, S));
  results.push(robotDetour(R, S));
  // At a waffle party it serves, at a music night it plays DJ: it gets to its post, keeps out of
  // furniture and people on the way there, while it's there and on the way home, and goes home after.
  // After the music it and a dancer may brush for a moment, both on their way home: a few pixels at the game's zoom.
  const ROBOT_BRUSH_MAX = 0.08;
  for (const reward of ['waffle_party', 'music_night']) {
    R.setQuality('medium');
    setupRobotParty(R, S, reward);
    const robot = R.robot.root;
    const people = S.staff.map((p) => charOf(R.scene, p.id)).filter(Boolean);
    let robotIn = 0, peopleIn = 0, brushS = 0, posted = false, home = false, worstFrame = null, robotHits = null;
    const joined = !!R.robot.peek().party;
    // A minute covers the party, the hold after it and the way home from any post.
    for (let f = 0; f < 30 * 60 && !home; f++) {
      window.__advance(1);
      const p = R.robot.peek();
      if (p.party && !p.path) posted = true;
      if (p.docked) { home = posted; continue; }
      const v = bodyInside(robot, furnitureOf(R, new Set(['check_robot'])), false);
      if (v > robotIn) {
        robotIn = v; worstFrame = f;
        // Which furniture it crosses, and where, for the failure detail.
        if (v >= 0.01) robotHits = { pos: p.pos, plan: p.plan, path: p.path, party: p.party, items: [...R.office.placed.values()].filter((e) => e.id !== 'check_robot' && bodyInside(robot, meshes(e.obj), false) > 0).map((e) => {
          const hits = [];
          exact?.(robot, meshes(e.obj), (o) => shown(o, robot), hits);
          return `${e.id} ${hits.map((h) => `${h.part} x ${h.target}`).join(', ')}`;
        }) };
      }
      if (f % 3 === 0) {
        const deepest = Math.max(...people.map((root) => bodyInside(root, meshes(robot), false)));
        peopleIn = Math.max(peopleIn, deepest);
        if (deepest >= 0.01) brushS += 3 / 30;
      }
    }
    results.push({ name: `moment:robot:${reward}`, pass: joined && posted && home && robotIn < 0.01 && peopleIn < (reward === 'music_night' ? ROBOT_BRUSH_MAX : 0.01) && brushS <= BRUSH_MAX_S,
      joined, posted, home, robotInsidePct: +(robotIn * 100).toFixed(2), worstFrame, peopleInRobotPct: +(peopleIn * 100).toFixed(2), brushS: +brushS.toFixed(1),
      ...(home ? {} : { end: (({ plan, pos, path, party }) => ({ plan, pos, path, party }))(R.robot.peek()), partyLeft: !!(R.incentives?.party || R.incentives?.dance) }), ...(robotHits ? { robotHits } : {}) });
  }
  S.office.placed = savedPlaced; S.robot = savedRobot; R.sync(S); R.setQuality('low');
  window.__advance(30);
  return results;
}

// The pet moment's cases, in one fixed order. `part` of `parts` plays every parts-th case starting
// at index `part`, so separate pages can share the run; each case sets up its own passer and pet.
export async function runPetChecks(R, S, { part = 0, parts = 1 } = {}) {
  const results = [];
  const todo = [];
  const headings = [null, 2.104, ...Array.from({ length: 24 }, (_, i) => i * Math.PI / 12)];
  const cases = headings.map((yaw, i) => ({ name: `heading-${i}`, yaw }));
  cases.push({ name: 'approach', distance: 1.35 }, { name: 'near', yaw: 2.104, distance: 0.56 });
  cases.push({ name: 'near-side-turn', yaw: 2.104, petYaw: -Math.PI / 2 });
  for (const petYaw of [Math.PI / 2, Math.PI, -Math.PI / 2]) cases.push({ name: `pet-turn-${petYaw}`, yaw: 2.104, petYaw, distance: 1.0 });
  for (const species of ['dog', 'cat']) for (const { name, yaw = null, distance = 0.65, petYaw = 0 } of cases) todo.push(() => {
    R.pets.reset(); R.setQuality('medium');
    const { id } = setupPetPasser(R, S, species, yaw, distance, petYaw);
    const root = charOf(R.scene, id);
    let samples = 0, worst = 0, petInside = 0, firstInside = null, resumed = false, stroke = 0, resumedDistance = 0;
    let lastGreeting = null;
    let petRoot = null; R.scene.traverse(o => { if (o.name === 'pet') petRoot = o; });
    let worstActor = null, worstFrame = null;
    for (let f = 0; f < 180; f++) {
      window.__advance(1);
      const greeting = R.walkOf(id)?.temp?.moment === 'pet';
      worst = Math.max(worst, bodyInside(root, furnitureOf(R)));
      const overlap = bodyInside(root, meshes(petRoot), false);
      if (overlap > petInside) { petInside = overlap; worstActor = actorAt(R, id); worstFrame = f; }
      if (greeting) {
        samples++;
        lastGreeting = { x: root.position.x, z: root.position.z };
        if (R.walkOf(id).temp.anim === 'pet') stroke++;
        if (firstInside === null) firstInside = overlap;
      } else if (samples && R.walkOf(id)?.path.length) {
        resumed = true;
        resumedDistance = Math.max(resumedDistance, Math.hypot(root.position.x - lastGreeting.x, root.position.z - lastGreeting.z));
      }
    }
    results.push({ name: `moment:pet:${species}:${name}`, pass: samples >= 80 && stroke >= 80 && resumed && resumedDistance > 0.3 && worst < 0.01 && petInside < 0.01,
      yaw, samples, stroke, resumed, resumedDistance: +resumedDistance.toFixed(2), firstInsidePct: firstInside === null ? null : +(firstInside * 100).toFixed(2), petInsidePct: +(petInside * 100).toFixed(2), insidePct: +(worst * 100).toFixed(2), worstFrame, worstActor });
  });
  // A visit: the pet comes up to somebody and sits looking at them, clear of their body all the way.
  for (const species of ['dog', 'cat']) for (const how of ['seated', 'standing']) todo.push(() => {
    R.pets.reset(); R.setQuality('medium');
    const { id, at } = setupPetPasser(R, S, species);
    if (how === 'standing') { R.standAt(id, at.x, at.z); R.catchFor(id, { anim: 'idle', t: 60, moment: 'other' }); }
    else for (let f = 0; f < 900 && !(charOf(R.scene, id) && R.walkOf(id)?.goal?.seated && !R.walkOf(id).path.length && !R.walkOf(id).temp); f++) window.__advance(1);
    // The cat only goes to its owner; the dog picks somebody, so it is asked until it picks them.
    if (species === 'cat') S.pets = [{ ...S.pets[0], ownerId: id }];
    window.__advance(1);
    let sent = false;
    for (let i = 0; i < 300 && !sent; i++) sent = R.pets.force('check_pet', 'visit') && R.pets.peek('check_pet').target?.staffId === id;
    const root = charOf(R.scene, id);
    let petRoot = null; R.scene.traverse(o => { if (o.name === 'pet') petRoot = o; });
    let sat = 0, heart = 0, inside = 0, worstFrame = null, gap = null;
    for (let f = 0; f < 1200 && sent; f++) {
      window.__advance(1);
      const p = R.pets.peek('check_pet');
      if (p.plan !== 'visit') break;
      const far = Math.hypot(petRoot.position.x - root.position.x, petRoot.position.z - root.position.z);
      if (far > 1.6) continue;
      if (!p.path) { sat++; gap = far; if (petRoot.children.some((o) => o.isSprite && o.visible)) heart++; }
      const k = Math.max(bodyInside(petRoot, meshes(root)), bodyInside(root, meshes(petRoot)));
      if (k > inside) { inside = k; worstFrame = f; }
    }
    results.push({ name: `moment:pet:visit-${species}-${how}`, pass: sent && sat >= 60 && heart >= 20 && inside < 0.005, sent, sat, heart, gap: gap && +gap.toFixed(2), insidePct: +(inside * 100).toFixed(2), worstFrame });
  });
  // Somebody's walk leads over a pet that lies on open floor: across it, along it, or to the very spot it is on.
  // They go round it, or it gets up; either way they are soon where they were going.
  for (const species of ['dog', 'cat']) for (const how of ['across', 'along', 'ends-there']) todo.push(() => {
    R.pets.reset(); R.setQuality('medium');
    const { id } = setupPetPasser(R, S, species);
    const nav = R.office.nav(), L = R.office.current.L, spots = [];
    for (let z = 1.5 - L.D / 2; z < L.D / 2 - 1.5; z += 0.5) for (let x = 2.2 - L.W / 2; x < L.W / 2 - 2.2; x += 0.5) {
      if ([-1.8, -1.2, -0.6, 0, 0.6, 1.2, 1.8].every((dx) => [-1, -0.5, 0, 0.5, 1].every((dz) => !nav.isBlocked(x + dx, z + dz)))) spots.push({ x, z });
    }
    const near = (p) => Math.min(9, ...S.staff.filter((s) => s.id !== id).map((s) => R.walkOf(s.id)).filter((w) => w && !w.hidden).map((w) => Math.hypot(w.at.x - p.x, w.at.z - p.z)));
    const at = spots.sort((p, q) => near(q) - near(p))[0];
    if (!at) { results.push({ name: `moment:pet:round-${species}-${how}`, pass: false, why: 'no open floor' }); return; }
    R.pets.standAt('check_pet', at.x, at.z, { petYaw: how === 'along' ? Math.PI / 2 : 0, pose: 'lie' });
    R.standAt(id, at.x - 1.7, at.z + 0.1);
    window.__advance(1);
    const to = how === 'ends-there' ? { x: at.x, z: at.z + 0.2 } : { x: at.x + 1.7, z: at.z + 0.1 };
    R.walkTo(id, to.x, to.z);
    const end = nav.freePoint(to.x, to.z), root = charOf(R.scene, id);
    let petRoot = null; R.scene.traverse(o => { if (o.name === 'pet') petRoot = o; });
    let inside = 0, arrived = null, worstFrame = null, moved = 0;
    for (let f = 0; f < 120 && arrived === null; f++) {
      window.__advance(1);
      const k = Math.max(bodyInside(petRoot, meshes(root)), bodyInside(root, meshes(petRoot)));
      if (k > inside) { inside = k; worstFrame = f; }
      moved = Math.max(moved, Math.hypot(petRoot.position.x - at.x, petRoot.position.z - at.z));
      const w = R.walkOf(id).at;
      if (Math.hypot(w.x - end.x, w.z - end.z) < 0.3) arrived = f;
    }
    results.push({ name: `moment:pet:round-${species}-${how}`, pass: arrived !== null && inside < 0.005 && (how === 'ends-there' ? moved > 0.3 : moved < 0.3), arrived, moved: +moved.toFixed(2), insidePct: +(inside * 100).toFixed(2), worstFrame });
  });
  // A dog lies on a straight walk with a cat beside it, so the way round either leads over the other: one
  // short way round both, without turning back on it.
  todo.push(() => {
    const name = 'moment:pet:round-two';
    R.pets.reset(); R.setQuality('medium');
    const { id } = setupPetPasser(R, S, 'dog');
    S.pets = [...S.pets, { id: 'check_pet2', species: 'cat', name: 'Tab', ownerId: null }];
    R.sync(S);
    const nav = R.office.nav(), L = R.office.current.L, spots = [];
    for (let z = 1.5 - L.D / 2; z < L.D / 2 - 1.5; z += 0.5) for (let x = 2.2 - L.W / 2; x < L.W / 2 - 2.2; x += 0.5) {
      if ([-1.8, -1.2, -0.6, 0, 0.6, 1.2, 1.8].every((dx) => [-1, -0.5, 0, 0.5, 1].every((dz) => !nav.isBlocked(x + dx, z + dz)))) spots.push({ x, z });
    }
    const near = (p) => Math.min(9, ...S.staff.filter((s) => s.id !== id).map((s) => R.walkOf(s.id)).filter((w) => w && !w.hidden).map((w) => Math.hypot(w.at.x - p.x, w.at.z - p.z)));
    const at = spots.sort((p, q) => near(q) - near(p))[0];
    if (!at) { results.push({ name, pass: false, why: 'no open floor' }); return; }
    R.pets.standAt('check_pet', at.x, at.z + 0.35, { petYaw: 0, pose: 'lie' });
    R.pets.standAt('check_pet2', at.x + 0.1, at.z - 0.65, { petYaw: 0, pose: 'lie' });
    R.standAt(id, at.x - 1.7, at.z + 0.1);
    window.__advance(1);
    R.walkTo(id, at.x + 1.7, at.z + 0.1);
    const end = nav.freePoint(at.x + 1.7, at.z + 0.1), root = charOf(R.scene, id), roots = [];
    R.scene.traverse((o) => { if (o.name === 'pet') roots.push(o); });
    let last = R.walkOf(id).at, inside = 0, arrived = null, walked = 0, turns = 0;
    const straight = Math.hypot(end.x - last.x, end.z - last.z);
    last = { x: last.x, z: last.z };
    for (let f = 0; f < 150 && arrived === null; f++) {
      window.__advance(1);
      for (const pet of roots) inside = Math.max(inside, bodyInside(pet, meshes(root)), bodyInside(root, meshes(pet)));
      const w = R.walkOf(id);
      walked += Math.hypot(w.at.x - last.x, w.at.z - last.z);
      last = { x: w.at.x, z: w.at.z };
      turns = Math.max(turns, w.path.length);
      if (Math.hypot(w.at.x - end.x, w.at.z - end.z) < 0.3) arrived = f;
    }
    results.push({ name, pass: arrived !== null && inside < 0.005 && turns <= 12 && walked < 1.6 * straight, arrived, turns, walked: +walked.toFixed(2), straight: +straight.toFixed(2), insidePct: +(inside * 100).toFixed(2) });
  });
  for (const phase of ['turn', 'approach', 'stroke']) for (const interrupt of ['remove', 'staff-remove', 'away', 'priority', 'decision', 'low']) todo.push(() => {
    R.pets.reset(); R.setQuality('medium');
    const { id } = setupPetPasser(R, S, 'dog', 2.104, 1.0);
    for (let f = 0; f < 90; f++) {
      window.__advance(1);
      if (R.moments.staging(id)?.beat === phase) break;
    }
    const started = R.pets.peek('check_pet')?.petter === id && R.moments.staging(id)?.beat === phase;
    const staff = S.staff.find(s => s.id === id), mood = staff.mood, roster = S.staff;
    if (interrupt === 'staff-remove') S.staff = S.staff.filter(s => s.id !== id);
    if (interrupt === 'remove') S.pets = [];
    if (interrupt === 'away') staff.mood = 'away';
    if (interrupt === 'priority') R.catchFor(id, { anim: 'celebrate', t: 10, keepPos: true });
    if (interrupt === 'decision') S.pendingDecision = { eventId: 'pet_check', choices: [] };
    if (interrupt === 'low') R.setQuality('low');
    window.__advance(3);
    const ended = !R.pets.peek('check_pet')?.petter && R.walkOf(id)?.temp?.moment !== 'pet';
    const priority = interrupt !== 'priority' || R.walkOf(id)?.temp?.anim === 'celebrate';
    results.push({ name: `moment:pet:${phase}:${interrupt}`, pass: started && ended && priority, started, ended, priority });
    staff.mood = mood; S.staff = roster; S.pendingDecision = null;
  });
  for (const blocked of ['busy', 'stationary', 'distant']) todo.push(() => {
    R.pets.reset(); R.setQuality('medium');
    const { id, at } = setupPetPasser(R, S);
    if (blocked === 'busy') R.catchFor(id, { anim: 'idle', t: 5, moment: 'other' });
    if (blocked === 'stationary') { R.standAt(id, at.x, at.z); R.catchFor(id, null); }
    if (blocked === 'distant') R.pets.standAt('check_pet', at.x - 3, at.z + 2);
    window.__advance(1);
    results.push({ name: `moment:pet:skip-${blocked}`, pass: !R.pets.peek('check_pet')?.petter });
  });
  todo.push(() => {
    R.pets.reset(); R.setQuality('low');
    const { id } = setupPetPasser(R, S);
    window.__advance(20);
    const skipped = !R.pets.peek('check_pet')?.petter && R.walkOf(id)?.temp?.moment !== 'pet';
    results.push({ name: 'moment:pet:low-skip', pass: skipped });
  });
  todo.forEach((run, i) => { if (i % parts === part) run(); });
  S.pets = []; R.sync(S);
  return results;
}
