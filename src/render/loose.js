import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createPhysics } from './physics.js';
import { createParts, LENS_CLEAR } from './parts.js';
import { mat } from './materials.js';
import { roundedBox } from './prims.js';
import { draw, shuffled } from './rand.js';

// Loose things in the office: bits flying off a smashed printer, a mug knocked off a desk, paper
// thrown up by a landing. They fall, scatter, settle on whatever is under them and lie there a while.
// Only looks depend on them, and Low has none.
//
// Collision shapes are read off the furniture's own triangles, so any item works without authoring:
// each item becomes a grid of column heights, merged into a few boxes. Each model is measured once.

const CELL = 0.06;               // metres a column
const TOP = 2.2;                 // nothing above this is collided with
const LIE_S = 30, FADE_S = 0.8;  // how long a piece lies about, and its shrink at the end
const MAP_CELL = 0.1;
const WALL_H = 3, WALL_T = 0.4;
const UNDER_LIT = 3;             // how much brighter than its top the underside of a sheet is painted
const LIP = 0.35;              // how far the floor slab goes on past the room (office.js)
// What jumps when a new office lands: from how many desks, how many sheets each, and how fast (m/s).
const THUMP = { desks: 12, sheets: 5, paper: 13, folder: 7.5, heavy: 4.6, out: 1.6, paperOut: 9 };
const DESK_Y = [0.4, 0.95], DESK_M2 = 0.15;   // the heights a desktop can be, and its least area

const rnd = () => draw('loose');
const spread = (k) => (rnd() - 0.5) * k;

const mugShape = () => mergeGeometries([
  new THREE.CylinderGeometry(0.055, 0.047, 0.13, 14, 1, true), new THREE.CylinderGeometry(0.047, 0.047, 0.012, 14).translate(0, -0.059, 0),
  new THREE.CylinderGeometry(0.049, 0.049, 0.004, 14).translate(0, 0.03, 0), new THREE.TorusGeometry(0.034, 0.01, 6, 10).translate(0.066, 0, 0),
]);
// A splinter of glass: a flat triangle with a little thickness.
function glassShard() {
  const s = new THREE.Shape([[-0.08, -0.055], [0.08, -0.03], [0.01, 0.055]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: false }).translate(0, 0, -0.008).rotateX(-Math.PI / 2);
}

// A sheet of paper. Light comes through it, so its underside is never dark: that face has a brighter
// material of its own (`under`), and a `thin` piece is drawn the way up that keeps this face lowest.
function paperSheet() {
  const g = new THREE.BoxGeometry(0.24, 0.004, 0.34), ix = [...g.index.array], down = ix.splice(18, 6);
  g.setIndex([...ix, ...down]);
  g.clearGroups();
  g.addGroup(0, 30, 0); g.addGroup(30, 6, 1);
  return g;
}
let paperUnder = null;
function paperMaterials() {
  if (!paperUnder) { paperUnder = mat('paper_loose').clone(); paperUnder.color.multiplyScalar(UNDER_LIT); }
  return [mat('paper_loose'), paperUnder];
}

// Pieces are drawn larger than life, so they read from the usual height of the camera.
// Each kind is one instanced draw. max: how many lie about at once, the oldest going first.
const KINDS = {
  mug: { max: 16, half: [0.055, 0.065, 0.055], mass: 0.35, bounce: 0.35, make: mugShape, mat: 'marker_blue' },
  pen: { max: 24, half: [0.014, 0.014, 0.11], mass: 0.05, bounce: 0.45, friction: 0.35, make: () => new THREE.CylinderGeometry(0.014, 0.014, 0.22, 6).rotateX(Math.PI / 2), mat: 'marker_orange' },
  folder: { max: 24, half: [0.14, 0.008, 0.19], mass: 0.1, bounce: 0.1, friction: 0.6, drag: 1.4, make: () => roundedBox(0.28, 0.016, 0.38, 0.006), mat: 'fabric_mustard' },
  binder: { max: 24, half: [0.14, 0.02, 0.18], mass: 0.3, bounce: 0.15, friction: 0.6, drag: 0.4, make: () => roundedBox(0.28, 0.04, 0.36, 0.012), mat: 'fabric_teal' },
  sheet: { max: 64, half: [0.12, 0.002, 0.17], mass: 0.02, bounce: 0.05, friction: 0.6, drag: 4.5, make: paperSheet, thin: true, materials: paperMaterials },
  shard: { max: 32, half: [0.1, 0.014, 0.07], mass: 0.12, bounce: 0.35, make: () => roundedBox(0.2, 0.028, 0.14, 0.01), mat: 'plastic_charcoal' },
  casing: { max: 24, half: [0.09, 0.016, 0.06], mass: 0.12, bounce: 0.35, make: () => roundedBox(0.18, 0.032, 0.12, 0.01), mat: 'pot_cream' },
  trim: { max: 24, half: [0.075, 0.018, 0.045], mass: 0.12, bounce: 0.35, make: () => roundedBox(0.15, 0.036, 0.09, 0.012), mat: 'metal_soft' },
  chunk: { max: 24, half: [0.095, 0.055, 0.075], mass: 0.3, bounce: 0.25, make: () => roundedBox(0.19, 0.11, 0.15, 0.018), mat: 'glass_frame' },
  glint: { max: 24, half: [0.08, 0.008, 0.055], mass: 0.05, bounce: 0.3, make: glassShard, mat: '#c4ecff' },
  key: { max: 32, half: [0.03, 0.02, 0.03], mass: 0.03, bounce: 0.5, make: () => roundedBox(0.06, 0.04, 0.06, 0.01), mat: 'marker_orange' },
};

// The boxes that stand for one object, in its own place: columns as tall as its top surface there,
// merged where they are level.
export function columnBoxes(obj, { cell = CELL, top = TOP } = {}) {
  obj.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return [];
  const nx = Math.max(1, Math.ceil((box.max.x - box.min.x) / cell)), nz = Math.max(1, Math.ceil((box.max.z - box.min.z) / cell));
  const H = new Float32Array(nx * nz), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const col = (v, from, n) => Math.min(n - 1, Math.max(0, Math.floor((v - from) / cell)));
  // Hidden meshes count: the office draws furniture in batches and hides the originals.
  obj.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position || o.isSkinnedMesh) return;
    const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count;
    for (let t = 0; t + 2 < n; t += 3) {
      [a, b, c].forEach((v, i) => v.fromBufferAttribute(p, ix ? ix.getX(t + i) : t + i).applyMatrix4(o.matrixWorld));
      const x0 = col(Math.min(a.x, b.x, c.x), box.min.x, nx), x1 = col(Math.max(a.x, b.x, c.x), box.min.x, nx);
      const z0 = col(Math.min(a.z, b.z, c.z), box.min.z, nz), z1 = col(Math.max(a.z, b.z, c.z), box.min.z, nz);
      const high = Math.min(top, Math.max(a.y, b.y, c.y));
      // An upright face, or one inside a single column, stands for its highest corner; a wide one is
      // read at the middle of each column it covers.
      const den = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z), whole = Math.abs(den) < 1e-9 || (x0 === x1 && z0 === z1);
      if (whole && x1 > x0 && z1 > z0) continue;
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        let y = high;
        if (!whole) {
          const px = box.min.x + (x + 0.5) * cell - c.x, pz = box.min.z + (z + 0.5) * cell - c.z;
          const u = ((b.z - c.z) * px + (c.x - b.x) * pz) / den, v = ((c.z - a.z) * px + (a.x - c.x) * pz) / den;
          if (u < -0.001 || v < -0.001 || u + v > 1.001) continue;
          y = Math.min(top, u * a.y + v * b.y + (1 - u - v) * c.y);
        }
        H[x + z * nx] = Math.max(H[x + z * nx], y);
      }
    }
  });
  // Grow each unused column along x, then z, while the heights agree.
  const used = new Uint8Array(nx * nz), out = [];
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const h = H[x + z * nx];
    if (used[x + z * nx] || h < 0.03) continue;
    const same = (i) => !used[i] && Math.abs(H[i] - h) < 0.025;
    let w = 1, d = 1;
    while (x + w < nx && same(x + w + z * nx)) w++;
    grow: while (z + d < nz) { for (let i = 0; i < w; i++) if (!same(x + i + (z + d) * nx)) break grow; d++; }
    for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) used[x + i + (z + j) * nx] = 1;
    out.push({ min: new THREE.Vector3(box.min.x + x * cell, 0, box.min.z + z * cell), max: new THREE.Vector3(Math.min(box.max.x, box.min.x + (x + w) * cell), h, Math.min(box.max.z, box.min.z + (z + d) * cell)) });
  }
  return out;
}

// ground: the height of the ground outside an office stage. bare: whether a landing office's desks are not up yet.
export function createLoose({ parent, getOffice, ground = () => -0.3, low = () => false, bare = () => false }) {
  const group = new THREE.Group();
  group.name = 'loose';
  parent.add(group);
  const world = createPhysics(), live = [], wholes = [], meshes = new Map(), m4 = new THREE.Matrix4(), size = new THREE.Vector3();
  const shapes = new Map();        // item, level and turn -> its boxes about its own origin
  let map = null, solid = [], seen = null, rev = -1, moved = false, hit = null;

  const keyOf = (e) => `${e.itemId}|${e.level}|${e.rot}`, warmed = { cur: null, rev: -1 };
  function boxesOf(e) {
    const key = keyOf(e), at = e.obj.position;
    let s = shapes.get(key);
    if (!s) shapes.set(key, s = columnBoxes(e.obj).map(({ min, max }) => ({ min: min.sub(at), max: max.sub(at) })));
    return s.map(({ min, max }) => ({ min: min.clone().add(at), max: max.clone().add(at) }));
  }

  // Runs f with the office standing at rest: one on its way down is in the air, then squashed a little.
  function atRest({ root }, f) {
    if (!root) return f();
    const squash = root.scale.clone(), y = root.position.y;
    root.scale.setScalar(1); root.position.y = 0;
    const got = f();
    root.scale.copy(squash); root.position.y = y;
    return got;
  }
  // Measures one new kind of item a frame, so the first thing to fall finds the whole office measured.
  function warm(office) {
    if (office.current === warmed.cur && office.navVersion === warmed.rev) return;
    const e = [...office.placed.values()].find((p) => !shapes.has(keyOf(p)));
    if (e) atRest(office.current, () => boxesOf(e));
    else Object.assign(warmed, { cur: office.current, rev: office.navVersion });
  }
  // Draws one piece too small to see for a frame once the office is measured, so the shaders they all
  // share are compiled before anything is thrown. The next update puts it away.
  let primed = false;
  function prime() {
    if (primed || warmed.cur !== getOffice().current) return;
    const m = meshOf('mug');
    m.setMatrixAt(0, m4.makeScale(0, 0, 0));
    m.instanceMatrix.needsUpdate = true;
    m.count = 1; m.visible = true;
    primed = moved = true;
  }

  // Measures the office as it stands, if it has changed since the last time.
  function ready() {
    const office = getOffice(), cur = office?.current;
    // An office still on its way down has nothing to land on yet.
    if (!cur || low() || (cur.dropFrom && !cur.landed)) return false;
    if (cur === seen && office.navVersion === rev) return true;
    seen = cur; rev = office.navVersion;
    const W = cur.L.W / 2, D = cur.L.D / 2, nx = Math.ceil(cur.L.W / MAP_CELL), nz = Math.ceil(cur.L.D / MAP_CELL), H = new Float32Array(nx * nz);
    solid = atRest(cur, () => [...office.placed.values()].flatMap(boxesOf));
    const cell = (v, n) => Math.min(n - 1, Math.max(0, Math.floor(v / MAP_CELL)));
    for (const b of solid) {
      const x1 = cell(b.max.x + W, nx), z1 = cell(b.max.z + D, nz);
      for (let z = cell(b.min.z + D, nz); z <= z1; z++) for (let x = cell(b.min.x + W, nx); x <= x1; x++) H[x + z * nx] = Math.max(H[x + z * nx], b.max.y);
    }
    map = { H, nx, nz, W, D };
    const wall = (x0, z0, x1, z1) => ({ min: new THREE.Vector3(x0, 0, z0), max: new THREE.Vector3(x1, WALL_H, z1) });
    world.setFloor({ x: W + LIP, z: D + LIP, ground: ground(cur.stage) });
    world.setFixed([...solid, wall(-W - WALL_T, -D - WALL_T, W + WALL_T, -D), wall(-W - WALL_T, -D, -W, D + WALL_T)]);
    return true;
  }

  // The top of whatever stands at a point, 0 on open floor, or null when nothing can land there.
  function heightAt(x, z) {
    const i = Math.floor((x + map.W) / MAP_CELL), k = Math.floor((z + map.D) / MAP_CELL);
    return i < 0 || k < 0 || i >= map.nx || k >= map.nz ? null : map.H[i + k * map.nx];
  }

  function meshOf(kind) {
    let m = meshes.get(kind);
    if (!m) {
      m = new THREE.InstancedMesh(KINDS[kind].make(), KINDS[kind].materials?.() ?? mat(KINDS[kind].mat), KINDS[kind].max);
      m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.count = 0;
      group.add(m);
      meshes.set(kind, m);
    }
    return m;
  }
  function drop(p) { world.remove(p.body); live.splice(live.indexOf(p), 1); moved = true; }

  // Throws one thing from `at` and returns it: null on Low, or with no office to land in.
  function toss(kind, at, { vel = [0, 0, 0], spin = [spread(14), spread(14), spread(14)], turn = [rnd() * 6, rnd() * 6, rnd() * 6] } = {}) {
    if (!ready()) return null;
    meshOf(kind);
    const same = live.filter((p) => p.kind === kind);
    if (same.length >= KINDS[kind].max) drop(same[0]);
    const object = { position: new THREE.Vector3(...at), quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)) };
    const piece = { kind, object, body: world.add(object, { ...KINDS[kind], vel, spin }) };
    live.push(piece);
    return piece;
  }
  // Knocks something that is lying about. Returns whether it was still there.
  function shove(piece, vel, spin) {
    if (!live.includes(piece)) return false;
    world.wake(piece.body);
    piece.body.v.set(...vel);
    piece.body.w.set(...spin);
    return true;
  }

  // Takes a standing model apart (parts.js): meshes and boxes by part name, the meshes right under root.
  // Parts that end up where near(x, z) is false go the way of any other piece after a while, though not
  // while busy(). Then rested(places) hears where the others lie, and nothing is moved any more. A switch
  // to Low can bring that on at any time: places is null when it catches parts still moving. Null where
  // things are not thrown about.
  function takeApart({ root, spec, boxes, meshes: shown, near = () => true, busy = () => false, rested = null }) {
    if (!ready()) return null;
    const parts = createParts({ root, spec, boxes, world, rnd });
    wholes.push({ parts, root, shown, near, busy, rested, age: 0 });
    return parts;
  }
  const _c = new THREE.Vector3();
  const topOf = (o) => { while (o.parent) o = o.parent; return o; };
  const stays = (w, p) => { w.parts.where(p, _c); return p.state === 'on' || w.near(_c.x, _c.z); };
  function finish(w) {
    const places = w.parts.update() ? null : {};
    if (places) for (const p of w.parts.parts.values()) if (stays(w, p)) places[p.name] = p.matrix.clone();
    w.parts.dispose();
    wholes.splice(wholes.indexOf(w), 1);
    // The model, or what it became part of, may have gone from the office meanwhile.
    if (topOf(w.root) === topOf(parent)) w.rested?.(places);
  }
  function movePieces(w, dt) {
    if (topOf(w.root) !== topOf(parent)) { finish(w); return; }
    w.age = w.busy() ? Math.min(w.age + dt, LIE_S) : w.age + dt;
    const size = Math.min(1, Math.max(0.001, 1 - (w.age - LIE_S) / FADE_S)), moving = w.parts.update(dt);
    if (!moving && w.still && size === 1) return;
    w.still = !moving;
    for (const p of w.parts.parts.values()) {
      const m = w.shown[p.name];
      p.matrix.decompose(m.position, m.quaternion, m.scale);
      // A far one shrinks where it lies.
      if (size < 1 && !stays(w, p)) {
        m.scale.multiplyScalar(size);
        m.position.add(p.box.getCenter(_c).multiplyScalar(1 - size).applyQuaternion(m.quaternion));
      }
    }
    if (w.age > LIE_S + FADE_S && !moving) finish(w);
  }

  // Bits thrown out of a point in every direction, and along `dir` as well. lens: where a camera close
  // by stands, [x, y, z]; none is thrown its way.
  function burst(at, { kinds = ['shard'], n = 6, dir = [0, 0, 0], power = 1.6, up = 1.8, lens = null } = {}) {
    const to = lens ? Math.atan2(lens[2] - at[2], lens[0] - at[0]) : 0, off = lens ? LENS_CLEAR : 0;
    for (let i = 0; i < n; i++) {
      const a = to + off + rnd() * (Math.PI - off) * 2, s = power * (0.4 + rnd() * 0.8);
      toss(kinds[i % kinds.length], [at[0] + Math.cos(a) * 0.1, at[1] + rnd() * 0.1, at[2] + Math.sin(a) * 0.1], { vel: [dir[0] + Math.cos(a) * s, up * (0.6 + rnd() * 0.7), dir[2] + Math.sin(a) * s] });
    }
  }

  // A new office hits the ground: whatever lies on its desks jumps.
  function thump() {
    if (!ready()) return;
    const area = (b) => (b.max.x - b.min.x) * (b.max.z - b.min.z);
    const tops = [...getOffice().placed.values()].map((e) => boxesOf(e).filter((b) => b.max.y > DESK_Y[0] && b.max.y < DESK_Y[1]).sort((a, b) => area(b) - area(a))[0]).filter((b) => b && area(b) > DESK_M2);
    shuffled(tops, 'loose').slice(0, THUMP.desks).forEach((b, i) => {
      const jump = (kind, up, out) => toss(kind, [b.min.x + (0.15 + rnd() * 0.7) * (b.max.x - b.min.x), b.max.y + 0.08, b.min.z + (0.15 + rnd() * 0.7) * (b.max.z - b.min.z)], { vel: [spread(out), up * (0.75 + rnd() * 0.5), spread(out)], turn: [spread(0.6), rnd() * 6, spread(0.6)], spin: [spread(9), spread(5), spread(9)] });
      for (let n = 0; n < THUMP.sheets; n++) jump('sheet', THUMP.paper, THUMP.paperOut);
      jump(i % 2 ? 'folder' : 'binder', i % 2 ? THUMP.folder : THUMP.heavy, THUMP.out * 2);
      jump(i % 2 ? 'mug' : 'pen', THUMP.heavy, THUMP.out);
    });
  }

  const turned = new THREE.Quaternion(), HALF_TURN = new THREE.Quaternion(1, 0, 0, 0);
  function paint() {
    const n = new Map();
    for (const p of live) {
      const m = meshOf(p.kind), i = n.get(p.kind) ?? 0, k = Math.min(1, Math.max(0.001, 1 - (p.body.age - LIE_S) / FADE_S));
      const q = p.object.quaternion, over = KINDS[p.kind].thin && q.x * q.x + q.z * q.z > 0.5;
      m.setMatrixAt(i, m4.compose(p.object.position, over ? turned.copy(q).multiply(HALF_TURN) : q, size.setScalar(k)));
      n.set(p.kind, i + 1);
    }
    for (const [kind, m] of meshes) { m.count = n.get(kind) ?? 0; m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; }
  }

  function update(dt) {
    const cur = getOffice()?.current;
    if (cur && !low()) warm(getOffice());
    if (cur?.dropFrom && cur.landed && cur !== hit) { hit = cur; if (!bare()) thump(); }
    if (!live.length && !wholes.length && !moved) { if (cur && !low()) prime(); return; }
    // Another office, or a switch to Low: nothing that was lying about comes along.
    if (!cur || low() || cur !== seen) clear();
    else if ((live.length || wholes.length) && dt > 0) {
      ready();
      world.update(dt);
      for (const w of [...wholes]) movePieces(w, dt);
      for (const p of [...live]) if (p.body.age > LIE_S + FADE_S) drop(p);
      moved ||= world.stats.awake > 0 || live.some((p) => p.body.age > LIE_S);
    }
    if (moved) paint();
    moved = false;
  }

  // Sweeps up everything lying about.
  function clear() {
    while (live.length) drop(live[0]);
    while (wholes.length) finish(wholes[0]);
  }

  return {
    ready, toss, shove, burst, takeApart, update, clear, heightAt, world, live, group,
    get solid() { return solid; },
    get rev() { return rev; },       // goes up when the furniture that was measured changes
    // The office things can lie in now: it changes with a move, and there is none on Low.
    get room() { return low() ? null : getOffice()?.current ?? null; },
  };
}
