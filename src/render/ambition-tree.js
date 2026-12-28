// A place where people grow: the founder looks up at an empty window of the treehouse. Somebody who works here
// looks out, then one more, and then they come from everywhere, until the house sags under them. Nobody dares
// to move; and the founder comes up through the leaves on top of them all.
//
// createTreeScene({ parent, copy }) -> { id, places, beats, hits, start(run), step(run, dt), settle(run), end(run), dispose }
//   run      ambition-scene.js's, with extras: the people whose heads look out, up to HEADS; hide(r) takes
//            each away from their desk as their head comes out, and the founder once they are in the house
//   copy(r)  a character that looks like somebody in the office

import * as THREE from 'three';
import { TREE_BEATS as BEATS, TREE_POPS as POPS } from './ambition-beats.js';
import { mat } from './materials.js';
import { sidesOf } from './swoop.js';

const { sin, cos, min, max, PI, exp, abs } = Math;
export const HEADS = POPS.length;
const POP_S = 0.28, DUCK_S = 0.15;   // how long a head takes to come out, and to go in again
const REST_S = 0.12;                 // and how long it is gone before it turns up somewhere else
export const HEAD_W = 0.4, MOST = 0.85;   // metres across a head with its hair, and the most of its real size it may be
const HIDDEN = new Set(['legL', 'legR', 'torso', 'armL', 'armR']);
const wrap = (a) => Math.atan2(sin(a), cos(a));
const clamp = (x) => min(1, max(0, x));
const ease = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
const over = (k) => { const x = clamp(k) - 1; return 1 + 2.7 * x ** 3 + 1.7 * x * x; };   // past its place and back

// Where a head's middle ends up in the house's own space, y up from the floor: two lean out of each window,
// three come through the leaves on the roof, and two hang from under the deck. yaw: which way it faces;
// down: how far it is bent forward; roll: over to a side; from: where it comes from, in the same axes as out
// (away from the house), along (to the picture's right) and up.
const WINDOW = { out: 0.75, up: 1.64, apart: 0.21, down: 0.35 }, IN = { out: -0.45, up: -0.34 }, WALL = 0.53;   // WALL: how far out a head has to be all of it, with a little air
const ROOF = { up: 2.42, side: 0.53, deep: 0.36, front: 0.76, edge: 2.35 }, UNDER = { out: 0.5, up: 1.05 };
export function slotsOf({ a, b, view, right }) {
  const place = (angle, out, along, up) => [sin(angle) * out + cos(angle) * along, up, cos(angle) * out - sin(angle) * along];
  const window = (angle, along) => ({ kind: 'window', angle, at: place(angle, WINDOW.out, along * WINDOW.apart, WINDOW.up), yaw: angle + wrap(view - angle) * 0.45 + along * 0.16, down: WINDOW.down, roll: -along * 0.12, from: place(angle, IN.out, -along * 0.06, IN.up) });
  const roof = (side, deep, turn, up = ROOF.up) => ({ kind: 'roof', angle: view, at: place(view, deep, side, up), yaw: view + turn, down: 0.12, roll: -side * 0.2, from: place(view, -0.2, -side * 0.4, -0.42) });
  const under = (angle, along) => ({ kind: 'under', angle, at: place(angle, UNDER.out, along, UNDER.up), yaw: angle + wrap(view - angle) * 0.6, down: -0.1, roll: PI, from: place(angle, -0.32, -along * 0.5, 0.42) });
  // Alone in its window until the second one pushes it aside.
  const first = { ...window(a, 0), roll: 0 }, second = { ...window(b, 0), roll: 0 };
  return [
    first, second, window(a, -1), window(b, right), under(b, right * 0.02), roof(-ROOF.side, ROOF.deep, -0.25), under(a, -0.08), roof(ROOF.side, ROOF.deep, 0.25), roof(0, ROOF.front, 0, ROOF.edge),
  ].map((s, i) => ({ ...s, moved: i === 0 ? window(a, 1) : i === 1 ? window(b, -right) : null }));
}
const PUSHES = { 2: 0, 3: 1 };       // which one the later one of a window pushes aside
const TOP = { up: 3.1, down: 0.12, width: 0.5 };   // the founder: a little larger than the others

// Whose turn it is at each pop, for this many people: [{ who, slot, t, until }]. With fewer than there are
// pops, whoever is free again turns up somewhere else; a pop with nobody free is left out.
export function turnsFor(people) {
  const turns = [], free = Array.from({ length: people }, () => null);
  POPS.forEach((t, slot) => {
    const who = free.findIndex((turn) => !turn) >= 0 ? free.findIndex((turn) => !turn)
      : free.reduce((best, turn, i) => (turn.t < (free[best]?.t ?? Infinity) ? i : best), 0);
    if (!people || (free[who] && t - free[who].t < POP_S + DUCK_S + REST_S)) return;
    if (free[who]) free[who].until = t - DUCK_S - REST_S;
    turns.push(free[who] = { who, slot, t, until: Infinity });
  });
  return turns;
}

// The founder's jump into the house, `t` seconds in: { k, y, size }. k: how much of the way to the trunk is
// behind them; y: how high their feet are, over the heads on the roof and down through its leaves; size: a
// little smaller by then, as the heads in the house are.
const LEAP = { into: 1.5, arc: 2.05, size: 0.8 };
export function leapAt(t) {
  const k = clamp((t - BEATS.leap) / (BEATS.creak - BEATS.leap));
  return { k, y: LEAP.into * k + 4 * LEAP.arc * k * (1 - k), size: 1 - (1 - LEAP.size) * ease((k - 0.5) / 0.5) };
}

// How far the house is pressed down, `t` seconds in: a little with every head, then all at once at the creak.
export function sagAt(t, turns = []) {
  const bump = turns.reduce((n, { t: at }) => n + (t > at ? 0.012 * exp(-(t - at) * 8) * sin((t - at) * 26) : 0), 0);
  const k = t - BEATS.creak, down = k > 0 ? ease(k / 0.12) * (0.07 + 0.05 * exp(-k * 5) * cos(k * 26)) : 0;
  const up = t > BEATS.top ? 0.05 * exp(-(t - BEATS.top) * 6) * sin((t - BEATS.top) * 26) : 0;
  const hop = t > BEATS.cheer ? 0.025 * abs(sin((t - BEATS.cheer) * 8)) * exp(-(t - BEATS.cheer) * 0.25) : 0;
  return down + bump - up - hop;
}

// Folds the neck under a head up into its chin, which is then round and closed. geometry: a head's own, with the
// neck's joint at its origin; anything further out than the chin (hair, a beard, a scarf) stays.
const CHIN = { y: 0.045, r: 0.15, bulge: 0.022, foot: -0.03, neck: 0.078, widens: 0.85 };
export function foldNeck(geometry) {
  const { position: p, normal: n } = geometry.attributes;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
    if (y >= CHIN.y || r >= CHIN.r || r > CHIN.neck + CHIN.widens * (y - CHIN.foot)) continue;
    // The tube closes toward its foot.
    const k = clamp((y - CHIN.foot) / (CHIN.y - CHIN.foot)) ** 0.5, far = (r * k) / CHIN.r;
    p.setXYZ(i, x * k, CHIN.y - CHIN.bulge * (1 - far * far), z * k);
    if (n) { const s = 1 / Math.hypot(0.6 * far, 1); n.setXYZ(i, ((0.6 * x * k) / CHIN.r) * s, -s, ((0.6 * z * k) / CHIN.r) * s); }
  }
  p.needsUpdate = true;
  if (n) n.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

export function createTreeScene({ parent, copy }) {
  let house = null, heads = [], top = null, turns = [], slots = [], leaf = null, root = null, from = null;
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), box = new THREE.Box3(), size = new THREE.Vector3();

  // Somebody's head, for the house: { char, mid, high, scale }. mid: its middle from the character's own root;
  // high: from there up to the top of the hair.
  function headOf(r, width = HEAD_W) {
    const char = copy(r);
    char.setRingScale(0.0001);
    char.pickProxy.visible = false;
    char.setShadows?.(true);
    char.setMood('ok');
    char.setAnim('idle');
    char.update(0);
    let skull = null;
    char.root.traverse((o) => { if (HIDDEN.has(o.userData.part)) o.visible = false; if (o.userData.part === 'head') skull ??= o; });
    if (skull && !skull.geometry.userData.shared) foldNeck(skull.geometry);
    char.root.position.set(0, 0, 0);
    char.root.updateMatrixWorld(true);
    box.setFromObject(skull ?? char.root, true).getSize(size);
    const mid = box.getCenter(new THREE.Vector3()), scale = min(MOST, width / size.x);
    char.root.scale.setScalar(scale);
    char.root.visible = false;
    root.add(char.root);
    return { char, mid, high: size.y / 2, half: size.clone().multiplyScalar(scale / 2), scale };
  }

  function start(run) {
    const { stage3_treehouse: tree, stage3_lanterns: lanterns } = run.parts;
    house = [tree, lanterns].filter(Boolean);
    root ??= new THREE.Group();
    root.name = 'ambition_heads';
    root.position.set(run.at.x, 0, run.at.z);
    parent.add(root);
    slots = slotsOf(sidesOf(run.yaw, run.at.yaw ?? 0, run.flip));
    turns = turnsFor(min(HEADS, run.extras.length));
    heads = []; top = null;
    if (!leaf) { leaf = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8).scale(1, 0.16, 0.5), mat('leaf_light')); leaf.castShadow = true; }
    leaf.visible = false;
    root.add(leaf);
  }
  // One a frame: they are all there before the first of them looks out.
  function call(run, all = false) {
    do {
      if (heads.length < min(HEADS, run.extras.length)) heads.push(headOf(run.extras[heads.length]));
      else top ??= headOf(run.star, TOP.width);
    } while (all && !top);
  }

  // Puts a head at `at`, `k` of the way out from where it comes from.
  function put(head, slot, k, { shift = 0, turn = 0, sag = 0, other = null } = {}) {
    const { char, mid, scale, half } = head, to = other ?? slot;
    q.setFromEuler(e.set(slot.down + (to.down - slot.down) * shift, slot.yaw + wrap(to.yaw - slot.yaw) * shift + turn, slot.roll + (to.roll - slot.roll) * shift, 'YXZ'));
    char.root.quaternion.copy(q);
    // Out of a window it comes up first and out then, over the sill; and down through the floor the same way,
    // still behind the walls.
    const window = slot.kind === 'window', turns = window || slot.kind === 'under', out = turns ? over((k - (window ? 0.3 : 0.5)) / (window ? 0.7 : 0.5)) : over(k), up = turns ? over(k / (window ? 0.7 : 0.55)) : out;
    const at = (i, u) => slot.at[i] + (to.at[i] - slot.at[i]) * shift + slot.from[i] * (1 - u);
    v.copy(mid).multiplyScalar(scale).applyQuaternion(q);
    // A lot of hair would be in the wall, the way the head is turned: it leans out a little further.
    const aside = slot.yaw + wrap(to.yaw - slot.yaw) * shift - slot.angle, back = Math.hypot(half.x * sin(aside), half.z * cos(aside)) + half.y * sin(WINDOW.down);
    const more = window ? max(0, WALL + back - WINDOW.out) * clamp(out) : 0;
    char.root.position.set(at(0, out) + sin(slot.angle) * more, at(1, up) * (1 - sag), at(2, out) + cos(slot.angle) * more).sub(v);
  }

  function show(run) {
    const { t } = run, sag = sagAt(t, turns), wide = 1 + 0.6 * sag;
    for (const o of house) {
      o.scale.set(wide, 1 - sag, wide);
      o.rotation.z = turns.reduce((n, turn) => n + (t > turn.t ? 0.018 * (turn.slot % 2 ? 1 : -1) * exp(-(t - turn.t) * 7) * sin((t - turn.t) * 24) : 0), 0);
    }
    for (const { char } of heads) char.root.visible = false;
    for (const turn of turns) {
      const head = heads[turn.who];
      if (!head || t < turn.t || t > turn.until + DUCK_S) continue;
      const slot = slots[turn.slot], k = t < turn.until ? (t - turn.t) / POP_S : 1 - (t - turn.until) / DUCK_S;
      const pusher = slot.moved && turns.find((o) => PUSHES[o.slot] === turn.slot), shift = pusher ? over((t - pusher.t) / 0.25) * (t > pusher.t ? 1 : 0) : 0;
      // In the hush they look at each other.
      const hush = ease((t - BEATS.hush) / 0.2) * (1 - ease((t - BEATS.top) / 0.15)) * 0.45 * sin(turn.slot * 2.3 + 0.6);
      head.char.root.visible = true;
      put(head, slot, clamp(k), { shift, turn: hush, sag, other: slot.moved });
    }
    if (!top) return;
    const up = t >= BEATS.top, k = over((t - BEATS.top) / POP_S);
    top.char.root.visible = leaf.visible = up;
    if (!up) return;
    const { view } = sidesOf(run.yaw, run.at.yaw ?? 0, run.flip);
    put(top, { kind: 'top', angle: view, at: [0, TOP.up, 0], from: [0, -0.5, 0], yaw: view, down: TOP.down, roll: 0 }, (t - BEATS.top) / POP_S, { sag });
    const rock = exp(-(t - BEATS.top) * 3) * sin((t - BEATS.top) * 14);
    leaf.position.set(0, (TOP.up - 0.5 * (1 - k)) * (1 - sag) + top.high * top.scale + 0.005, 0);
    leaf.rotation.set(0.25, view, 0.15 + 0.4 * rock);
  }

  // Where the founder is on the way into the house, from where they stood.
  function leap(run) {
    const { star, at } = run, { k, y, size } = leapAt(run.t);
    star.pos.x = from.x + (at.x - from.x) * k; star.pos.z = from.z + (at.z - from.z) * k;
    star.temp.lift = y;
    star.char.root.position.set(star.pos.x, y, star.pos.z);
    star.char.root.scale.setScalar(from.scale * size);
    // The ring round their feet stays on no floor.
    star.char.setRingScale(0.0001);
  }
  // On the floor again, where they can walk from.
  function land() {
    if (!from) return;
    const { r } = from;
    r.pos.x = from.x; r.pos.z = from.z;
    if (r.temp) r.temp.lift = 0;
    r.char.root.position.set(from.x, 0, from.z);
    r.char.root.scale.setScalar(from.scale);
    from = null;
  }

  const FACES = ['beaming', 'delighted', 'beaming', 'delighted', 'beaming', 'delighted', 'awed', 'delighted', 'beaming'];
  const say = (head, face, hold) => head.char.express(face, { hold });
  function step(run, dt) {
    const { star, watchers } = run, foot = [star, ...watchers];
    call(run);
    const once = (key, fn, at = BEATS[key]) => { if (!run.done[key] && run.t >= at) { run.done[key] = true; fn(); } };
    once('look', () => { run.say(star, 'questioning', 1); for (const r of watchers) run.say(r, 'questioning', 1); });
    turns.forEach((turn, i) => once(`pop${i}`, () => { if (heads[turn.who]) say(heads[turn.who], FACES[turn.slot], 9); run.hide(run.extras[turn.who]); }, turn.t));
    once('first', () => { run.beat('heads'); for (const r of foot) run.say(r, 'delighted', 1.6); });
    once('many', () => { for (const r of foot) run.say(r, 'awed', 1.4); });
    // The close camera cuts to the house as they leave.
    if (!run.filmed) once('leap', () => { from = { r: star, x: star.pos.x, z: star.pos.z, scale: star.char.root.scale.x }; star.temp.anim = 'celebrate'; run.say(star, 'beaming', 1); });
    once('creak', () => {
      run.beat('creak');
      land();
      star.temp.anim = 'idle';
      for (const h of heads) say(h, 'shocked', 0.8);
      for (const r of foot) run.say(r, 'shocked', 0.8);
      for (const r of [star, ...run.extras]) run.hide(r);
    });
    if (from) leap(run);
    once('hush', () => { run.beat('hush'); for (const h of heads) say(h, 'flat', 1); for (const r of watchers) run.say(r, 'flat', 1); });
    once('top', () => { run.beat('top'); if (top) say(top, 'beaming', 60); for (const h of heads) say(h, 'shocked', 0.5); for (const r of watchers) run.say(r, 'shocked', 0.5); });
    once('cheer', () => {
      run.beat('cheer');
      for (const h of heads) say(h, 'beaming', 60);
      for (const r of watchers) { r.temp.anim = 'celebrate'; run.say(r, 'beaming', 60); run.openUp(r, 0.8); }
      run.cheer();
      for (const side of [-1.2, 1.2]) run.burst(run.point({ side, deep: 0 }));
    });
    show(run);
    for (const h of [...heads, ...(top ? [top] : [])]) h.char.update(dt);
  }
  // The last picture, which goes on for as long as the player looks at it.
  function settle(run) {
    call(run, true);
    for (const key of ['look', 'first', 'many', 'leap', 'hush']) run.done[key] = true;
    turns.forEach((_, i) => { run.done[`pop${i}`] = true; });
    if (run.t < BEATS.settled) { run.t = BEATS.settled; step(run, 0); }
  }
  function end() {
    land();
    for (const h of [...heads, ...(top ? [top] : [])]) { h.char.root.removeFromParent(); h.char.dispose?.(); }
    heads = []; top = null; house = null; turns = [];
    root?.removeFromParent();
  }
  function dispose() { end(); leaf?.geometry.dispose(); leaf = root = null; }
  return {
    id: 'people', beats: BEATS, start, step, posed(run) { if (from) leap(run); }, settle, end, dispose,
    // The founder stands to one side of the windows in the picture, and looks at the tree. high: up to the leaf on
    // their head at the end.
    places: { star: { side: 0.95, deep: 1.35 }, look: { side: -0.95, deep: -1.35 }, least: 0, most: 3, extras: HEADS, stay: true, high: 3.4 },
    hits: [[BEATS.creak, 1.2], [BEATS.top, 0.6]],
    // Checks: the heads as they are now, [{ who, slot, root, half }], the founder's last.
    get heads() { return [...heads.map((h, who) => ({ who, h })), ...(top ? [{ who: 'top', h: top }] : [])].filter(({ h }) => h.char.root.visible).map(({ who, h }) => ({ who, root: h.char.root, half: h.half })); },
  };
}
