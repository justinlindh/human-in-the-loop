import * as THREE from 'three';
import { mergeStatic } from './prims.js';
import { LEVELS, LOUNGE } from './assemble-levels.js';
import { PLANT_KIT, PLANT_WALLS } from './assemble-plants.js';
import { GOODS } from './assemble-goods.js';
import { STATIONS } from './assemble-stations.js';
import { FRIDGE_KIT } from './fridge.js';

// Bought furniture puts itself together. A desk's legs land, the drawers slide under, the top drops on,
// then the screen, the keys and the chair; a bookshelf fills up shelf by shelf; a whiteboard is hung on
// its legs and written on; a foosball table gets its rods. Pieces that come in levels do it again at each
// upgrade (assemble-levels.js). It is only a look: the real piece is in its place from the first frame,
// shrunk to nothing while a stand-in cut from the same model plays there, so nothing waits for it and the
// next piece can go down at once.

const TOP_Y = 0.5;               // metres: everything of a desk below this holds the top up
const LAND_S = 0.13;             // seconds a part gives as it lands
const GROW_PAST = 1.7;           // how far a growing part goes past its size: about a tenth
const HIDDEN = 0.001;            // the real piece's scale meanwhile
const MAX = 3;                  // stand-ins at once; a piece bought past that drops in whole
const LOT = 2000;                // vertices cut in one frame while getting ready, or one geometry if it has more
export const BUILD_S = 1.3;      // seconds from the first part to the real piece taking over

// Per part: when it sets off, how long it takes, where it comes from (metres, in the piece's frame, its
// front toward +z) and how far it is turned on the way. `rolls`: along the floor or a shelf, slowing down;
// `spreads`: out from its middle; `grows`: up and out from its foot, a little past its size and back; the
// rest speed up and stop dead. `lift` { at, s, by }: put on that many metres low, and carried up later.
const DESK_STEPS = {
  mat: { at: 0, s: 0.22, from: [0, 0, 0], spreads: true, rolls: true },
  divider: { at: 0, s: 0.24, from: [0, 0.5, 0] },
  legs: { at: 0, s: 0.24, from: [0, 0.55, 0] },
  drawers: { at: 0.16, s: 0.26, from: [0, 0, 0.6], rolls: true },
  top: { at: 0.34, s: 0.28, from: [0, 0.7, 0], tilt: 0.22 },
  screen: { at: 0.62, s: 0.24, from: [0, 0.55, 0] },
  keys: { at: 0.76, s: 0.2, from: [0, 0.4, 0.12] },
  chair: { at: 0.72, s: 0.48, from: [0, 0, 0.75], turn: 2.2, rolls: true },
};
const BOOKSHELF_STEPS = {
  frame: { at: 0, s: 0.26, from: [0, 0.6, 0] },
  shelves: { at: 0.24, s: 0.24, from: [0, 0, 0.45], rolls: true },
  row0: { at: 0.42, s: 0.24, from: [0, 0.05, 0.5], rolls: true },
  row1: { at: 0.56, s: 0.24, from: [0, 0.05, 0.5], rolls: true },
  row2: { at: 0.7, s: 0.24, from: [0, 0.05, 0.5], rolls: true },
  row3: { at: 0.84, s: 0.24, from: [0, 0.05, 0.5], rolls: true },
};
const WHITEBOARD_STEPS = {
  legs: { at: 0, s: 0.24, from: [0, 0.55, 0] },
  board: { at: 0.24, s: 0.28, from: [0, 0.7, 0], tilt: 0.18 },
  pens: { at: 0.54, s: 0.2, from: [0, 0.4, 0.1] },
  sketch: { at: 0.66, s: 0.3, from: [0, 0, 0], spreads: true, rolls: true },
  notes: { at: 0.92, s: 0.2, from: [0.1, 0.12, 0.45], tilt: 0.3 },
};
const ROD = 0.55;                // metres a foosball rod starts out from its place, on its handle's side
const FOOSBALL_STEPS = {
  legs: { at: 0, s: 0.24, from: [0, 0.55, 0] },
  table: { at: 0.24, s: 0.28, from: [0, 0.7, 0], tilt: 0.18 },
  rod0: { at: 0.54, s: 0.26, from: [0, 0, ROD], rolls: true },
  rod1: { at: 0.65, s: 0.26, from: [0, 0, -ROD], rolls: true },
  rod2: { at: 0.76, s: 0.26, from: [0, 0, ROD], rolls: true },
  rod3: { at: 0.87, s: 0.26, from: [0, 0, -ROD], rolls: true },
};

// A mesh's connected shells, each a geometry of its own with its box. Cut once per geometry: models share theirs.
const cut = new WeakMap();
export function shells(geometry) {
  if (cut.has(geometry)) return cut.get(geometry);
  const flat = geometry.index ? geometry.toNonIndexed() : geometry, pos = flat.attributes.position, n = pos.count;
  const ids = new Map(), up = [], at = new Int32Array(n);
  const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    let id = ids.get(key);
    if (id === undefined) { ids.set(key, (id = up.length)); up.push(id); }
    at[i] = id;
  }
  for (let i = 0; i < n; i += 3) { up[root(at[i])] = root(at[i + 1]); up[root(at[i + 1])] = root(at[i + 2]); }
  const lists = new Map();
  for (let i = 0; i < n; i++) { const r = root(at[i]); if (!lists.has(r)) lists.set(r, []); lists.get(r).push(i); }
  const out = [...lists.values()].map((list) => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(flat.attributes)) {
      const v = new Float32Array(list.length * a.itemSize);
      list.forEach((i, k) => { for (let c = 0; c < a.itemSize; c++) v[k * a.itemSize + c] = a.getComponent(i, c); });
      g.setAttribute(name, new THREE.BufferAttribute(v, a.itemSize));
    }
    g.computeBoundingBox();
    return g;
  });
  cut.set(geometry, out);
  return out;
}

const inside = (o, names) => { for (let p = o; p; p = p.parent) if (names.includes(p.name)) return true; return false; };

// Which part of a desk a shell belongs to. box: in the desk's frame, its front toward +z.
function deskPart(o, box) {
  if (inside(o, ['chair'])) return 'chair';
  if (inside(o, ['era_cubicle'])) return 'divider';
  if (inside(o, ['monitor', 'laptop'])) return 'screen';
  const x = (box.min.x + box.max.x) / 2, z = (box.min.z + box.max.z) / 2;
  if (box.max.x - box.min.x > 0.6 && box.min.y > TOP_Y) return 'top';
  if (box.min.y < TOP_Y) return x > 0.15 && x < 0.39 ? 'drawers' : 'legs';
  return inside(o, ['era_crt_desk']) && z < 0.02 ? 'screen' : 'keys';
}

const SHELF_TOPS = [0.47, 0.83, 1.2];   // metres: the undersides of the bookshelf's loose shelves
function bookshelfPart(o, box) {
  const wide = box.max.x - box.min.x > 0.8, y = (box.min.y + box.max.y) / 2;
  if (box.min.y < 0.12 || box.min.y > 1.5) return 'frame';
  if (wide) return 'shelves';
  return `row${SHELF_TOPS.filter((top) => y > top).length}`;
}

function whiteboardPart(o, box) {
  const x = (box.min.x + box.max.x) / 2, w = box.max.x - box.min.x, flat = box.max.z - box.min.z < 0.01;
  if (box.min.y < 0.53) return 'legs';
  if (w > 0.6) return 'board';
  if (!flat) return 'pens';
  return x > 0.3 && w < 0.15 && box.max.y < 1.1 ? 'notes' : 'sketch';
}

function foosballPart(o, box) {
  for (let i = 0; i < 4; i++) if (inside(o, [`foosball_rod${i}`])) return `rod${i}`;
  return box.min.y < 0.1 ? 'legs' : 'table';
}

// By kind of furniture (office.js kindOf), or by model for what comes in levels: its steps, which part a
// loose shell belongs to (box: in the piece's frame), the part whose landing raises dust, and how much of it.
// They are made ready in this order once an office is up.
export const KITS = {
  desk: { steps: DESK_STEPS, part: deskPart, lands: 'legs', dust: 0.7 },
  bookshelf: { steps: BOOKSHELF_STEPS, part: bookshelfPart, lands: 'frame', dust: 0.6 },
  whiteboard: { steps: WHITEBOARD_STEPS, part: whiteboardPart, lands: 'legs', dust: 0.6 },
  foosball: { steps: FOOSBALL_STEPS, part: foosballPart, lands: 'legs', dust: 0.6 },
  fridge: FRIDGE_KIT,
  ...LEVELS,
  plant: PLANT_KIT,
  ...PLANT_WALLS,
  ...LOUNGE,
  ...STATIONS,
  ...GOODS,
};
// The cooler has a model for each stretch of the timeline and one kit for them all.
const kitFor = (kind, model) => (kind === 'cooler' ? KITS.water_cooler : KITS[kind] ?? KITS[model]);
// What a piece lights up with that changes while it goes up, as the real one has it.
export const LIVE = { screen: (u) => u.screen, rug: (u) => u.rug, glow: (u) => u.noc?.glow, alarm: (u) => u.alarm };

const ownName = (o, model) => Object.keys(LIVE).find((k) => o === LIVE[k](model.userData));
// Each mesh a piece shows. The operations center's alarm light is left out: the real one shows it only
// while something is wrong.
const eachShown = (model, use) => { for (const part of model.children) part.traverseVisible((o) => { if (o.isMesh && o !== model.userData.noc?.beacon) use(o); }); };

// Kits by the shape of the piece they were made from: { key, of, held, parts: { name: { foot, meshes } } }. Two
// pieces share one when they have the same meshes in the same places, and the same ones share a material;
// which materials those are is up to each piece. of: its entry in KITS. held: how many stand-ins are drawn from it.
const made = new Map();
// How many were made only as they were needed, all in one go.
let late = 0;
export const madeLate = () => late;
// The merged geometries of all kits, by what each is made of: key -> { geometry, users }. Desks that differ
// only in what lies on them have the same legs, so those are one geometry, which can be drawn for all at once.
const merged = new Map();
function forget(kit) {
  for (const { meshes } of Object.values(kit.parts)) for (const { shared } of meshes) {
    const m = merged.get(shared);
    if (!m || --m.users) continue;
    m.geometry.dispose();
    merged.delete(shared);
  }
}
export function hold(kit) { kit.held++; }
export function letGo(kit) { if (!--kit.held && made.get(kit.key) !== kit) forget(kit); }

const rounded = (matrix) => matrix.elements.map((v) => Math.round(v * 1e4)).join();
// One mesh of loose shells that share a material, in the piece's frame, from what is there already if it is.
function mergeOnce(list) {
  const shared = list.map((m) => `${m.geometry.uuid}:${rounded(m.matrix)}`).join('|');
  let m = merged.get(shared);
  if (!m) {
    const loose = new THREE.Group();
    loose.add(...list);
    merged.set(shared, (m = { geometry: mergeStatic(loose).children[0].geometry, users: 0 }));
  }
  m.users++;
  return { shared, geometry: m.geometry };
}

// A screen shows one of a few pictures (screen_game:2), which doesn't make its piece another shape.
const madeOf = (material) => material.name.replace(/:\d+$/, '');
function shapeOf(model) {
  model.updateMatrixWorld(true);
  const materials = [], rows = [model.userData.kind, model.userData.model];
  eachShown(model, (o) => {
    if (!materials.includes(o.material)) materials.push(o.material);
    rows.push([o.geometry.uuid, materials.indexOf(o.material), madeOf(o.material), ownName(o, model), o.castShadow, o.receiveShadow, o.renderOrder,
      rounded(o.matrixWorld)].join());
  });
  return { key: rows.join('|'), materials };
}

// Sorts a piece's shells into parts, then merges one part between each stop.
function* make(model, { key, materials }) {
  const of = kitFor(model.userData.kind, model.userData.model), partOf = of.part;
  const parts = {}, box = new THREE.Box3(), all = new THREE.Box3();
  eachShown(model, (o) => {
    const own = ownName(o, model);
    for (const g of shells(o.geometry)) {
      box.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
      const name = own === 'rug' ? 'mat' : partOf(o, box);
      const m = new THREE.Mesh(g, o.material);
      m.applyMatrix4(o.matrixWorld);
      const looks = { castShadow: o.castShadow, receiveShadow: o.receiveShadow, renderOrder: o.renderOrder };
      const part = (parts[name] ??= { box: new THREE.Box3(), groups: new Map() });
      part.box.union(box);
      // What follows whoever sits there is a mesh of its own; the rest goes by material.
      const key = own ? m.uuid : `${o.material.uuid}|${Object.values(looks)}`;
      if (!part.groups.has(key)) part.groups.set(key, { own, looks, material: materials.indexOf(o.material), noAO: o.userData.noAO, list: [] });
      part.groups.get(key).list.push(m);
    }
  });
  for (const name of Object.keys(parts)) {
    yield;
    all.copy(parts[name].box);
    parts[name] = {
      foot: new THREE.Vector3((all.min.x + all.max.x) / 2, all.min.y, (all.min.z + all.max.z) / 2),
      meshes: [...parts[name].groups.values()].map(({ own, looks, material, noAO, list }) => ({
        own, material, ...looks, userData: own ? { dynamic: true, noAO } : {},
        matrix: own ? list[0].matrix : new THREE.Matrix4(),
        ...(own ? { geometry: list[0].geometry } : mergeOnce(list)),
      })),
    };
  }
  const kit = { key, of, parts, held: 0 };
  if (made.has(key)) forget(kit); else made.set(key, kit);
}

// model: an unmerged piece (office.js buildPlacedModel). Returns its parts by name, each a group with
// one mesh per material, in the piece's own frame, the meshes whose material follows whoever sits
// there, as [mesh, its name in the piece's userData], and the kit whose geometry they share.
export function kitOf(model) {
  const shape = shapeOf(model);
  if (!made.has(shape.key)) { [...make(model, shape)]; late++; }
  const kit = made.get(shape.key), parts = {}, follow = [];
  for (const [name, { foot, meshes }] of Object.entries(kit.parts)) {
    const part = parts[name] = new THREE.Group();
    part.name = `kit_${name}`;
    part.userData.foot = foot;
    for (const from of meshes) {
      const m = dress(new THREE.Mesh(from.geometry, shape.materials[from.material]), from);
      m.applyMatrix4(from.matrix);
      if (from.own) follow.push([m, from.own]);
      part.add(m);
    }
  }
  return { parts, follow, kit };
}

// Shadows, order and flags of one of a kit's meshes, on the mesh that draws it.
export function dress(mesh, { castShadow, receiveShadow, renderOrder, userData }) {
  Object.assign(mesh.userData, userData);
  return Object.assign(mesh, { castShadow, receiveShadow, renderOrder });
}

// One piece made ready a little at a time: a function that does the next bit and returns what is left, as
// more of the same. It is built, then its geometries are cut a few at a time, then its kit is made part by
// part. done(kit, materials): with it finished, the materials being the ones its meshes count from.
export const ready = (sample, done = () => {}) => () => {
  const model = sample();
  if (!kitFor(model.userData.kind, model.userData.model)) return [];   // its model hasn't loaded, or it looks otherwise in this era
  const shape = shapeOf(model), uncut = new Set(), finish = () => { done(made.get(shape.key), shape.materials); return []; };
  if (made.has(shape.key)) return finish();
  eachShown(model, (o) => { if (!cut.has(o.geometry)) uncut.add(o.geometry); });
  const lots = [];
  let room = 0;
  for (const g of uncut) {
    const n = (g.index ?? g.attributes.position).count;
    if (n > room) { lots.push([]); room = LOT; }
    lots.at(-1).push(g);
    room -= n;
  }
  const making = make(model, shape), step = () => (making.next().done ? finish() : [step]);
  return [...lots.map((lot) => () => { for (const g of lot) shells(g); return []; }), step];
};

// Where a part is `t` seconds in: null before it sets off, else how far along it is (1: in place), how
// much it gives from landing, and how many metres its lift still has to go.
export function stepAt(step, t) {
  const k = (t - step.at) / step.s;
  if (k <= 0) return null;
  const low = step.lift ? step.lift.by * (1 - THREE.MathUtils.smoothstep(t, step.lift.at, step.lift.at + step.lift.s)) : 0;
  if (k < 1) return { k: step.grows ? 1 + (k - 1) ** 2 * ((GROW_PAST + 1) * (k - 1) + GROW_PAST) : step.rolls ? 1 - (1 - k) ** 3 : k * k, give: 0, low };
  const after = (t - step.at - step.s) / LAND_S;
  return { k: 1, give: after < 1 && !step.rolls && !step.grows ? Math.sin(after * Math.PI) * 0.07 : 0, low };
}

// Puts a part (anything with a position, rotation and scale) where stepAt says it is.
export function putPart(part, step, at, foot) {
  const left = 1 - at.k;
  part.rotation.set(0, (step.turn ?? 0) * left, (step.tilt ?? 0) * left);
  const wide = step.spreads || step.grows ? at.k : 1 + at.give * 0.3;
  part.scale.set(wide, step.grows ? at.k : 1 - at.give, wide);
  // Turned and squashed about the middle of its own underside, not the whole piece's.
  part.position.copy(foot).multiply(part.scale).applyEuler(part.rotation).negate().add(foot);
  part.position.x += step.from[0] * left; part.position.y += step.from[1] * left - at.low; part.position.z += step.from[2] * left;
}

// parent: what the furniture stands in. puff(x, z, size): dust on the floor.
export function createAssembly({ parent, puff }) {
  const live = [];
  let ahead = [];   // what is left to do before anyone buys the furniture
  const able = new Set();   // the entries of KITS that are ready
  const readied = (model) => ready(model, (kit) => able.add(kit.of));

  // What the real piece doesn't show where it is: a part that goes down with its wall, or the stand of a
  // board that hangs on one.
  const without = (a, step) => (step.wall && a.obj.userData.wallDown) || (step.stands && a.obj.userData.offLegs);
  function pose(a) {
    for (const [name, part] of Object.entries(a.parts)) {
      const step = a.kit.steps[name], at = stepAt(step, a.t);
      part.visible = !!at && !without(a, step);
      if (part.visible) putPart(part, step, at, part.userData.foot);
    }
    for (const [m, own] of a.follow) m.material = LIVE[own](a.obj.userData).material;
  }

  function end(a, show) {
    if (show) a.obj.scale.setScalar(1);
    live.splice(live.indexOf(a), 1);
    if (!a.group) return;
    a.group.removeFromParent();
    letGo(a.from);
  }

  function build(a) {
    const { parts, follow, kit: from } = kitOf(a.model()), group = new THREE.Group();
    group.name = 'assembly';
    group.add(...Object.values(parts));
    group.position.copy(a.obj.position); group.quaternion.copy(a.obj.quaternion);
    parent().add(group);
    Object.assign(a, { group, parts, follow, from });
    hold(from);
    pose(a);
  }

  return {
    // models: functions that build the furniture as it would be bought now, unmerged. A little is done each
    // frame, so buying one only has to put its parts in the office. The kits made for another office go.
    prepare(models) {
      for (const kit of made.values()) if (!kit.held) forget(kit);
      made.clear();
      able.clear();
      ahead = models.map(readied);
    },
    // More of them, to be made ready after the rest, or before it if they may be bought next.
    add(models, next = false) { ahead[next ? 'unshift' : 'push'](...models.map(readied)); },
    // obj: the placed piece, already standing; kind: what it is (office.js kindOf); model(): the same one
    // with its pieces apart. False when there are no steps for it, when it isn't ready yet, since cutting it
    // now would hold up the frame it is bought in, or when too many are going up already. The frame it is
    // bought in has the whole piece to put in the office, so its parts come with the next one.
    start(obj, kind, model) {
      const kit = kitFor(kind, obj.userData.model);
      if (!kit || !able.has(kit) || live.length >= MAX) return false;
      obj.scale.setScalar(HIDDEN);
      live.push({ obj, kit, model, group: null, bought: true, t: 0 });
      return true;
    },
    // dt: wall-clock seconds, so a piece bought while the game is paused still goes up.
    update(dt) {
      if (ahead.length) ahead.unshift(...ahead.shift()());
      for (const a of [...live]) {
        const before = a.t;
        if (a.group) a.t += dt;
        // Being sold (its own shrinking has started), hidden for a move, or rebuilt with the office:
        // the stand-in has nothing to stand for.
        const sold = a.obj.scale.x !== HIDDEN;
        if (a.t >= BUILD_S || sold || !a.obj.parent || !a.obj.visible) { end(a, !sold); continue; }
        if (a.bought) { a.bought = false; continue; }
        if (!a.group) {
          if (able.has(a.kit)) build(a); else end(a, true);   // the office's parts are being made anew
          continue;
        }
        a.group.position.copy(a.obj.position); a.group.quaternion.copy(a.obj.quaternion);
        const first = a.kit.steps[a.kit.lands], lands = first.at + first.s;
        if (before < lands && a.t >= lands && !without(a, first)) puff(a.obj.position.x, a.obj.position.z, a.kit.dust);
        pose(a);
      }
    },
    get count() { return live.length; },
  };
}
