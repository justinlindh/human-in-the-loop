import * as THREE from 'three';
import { mergeStatic } from './prims.js';

// A bought desk puts itself together: its legs land, the drawers slide under, the top drops on, then
// the screen, the keys and the chair, each with a click. It is only a look: the real desk is in its
// place from the first frame, shrunk to nothing while a stand-in cut from the same model plays there,
// so nothing waits for it and the next piece can go down at once.

const TOP_Y = 0.5;               // metres: everything of a desk below this holds the top up
const LAND_S = 0.13;             // seconds a part gives as it lands
const HIDDEN = 0.001;            // the real desk's scale meanwhile
const MAX = 3;                  // stand-ins at once; a piece bought past that drops in whole

// Per part: when it sets off, how long it takes, where it comes from (metres, in the desk's frame) and
// how far it is turned on the way. `rolls`: along the floor, slowing down; `spreads`: out from its middle;
// the rest speed up and stop dead.
export const DESK_STEPS = {
  mat: { at: 0, s: 0.22, from: [0, 0, 0], spreads: true, rolls: true },
  divider: { at: 0, s: 0.24, from: [0, 0.5, 0] },
  legs: { at: 0, s: 0.24, from: [0, 0.55, 0] },
  drawers: { at: 0.16, s: 0.26, from: [0, 0, 0.6], rolls: true },
  top: { at: 0.34, s: 0.28, from: [0, 0.7, 0], tilt: 0.22 },
  screen: { at: 0.62, s: 0.24, from: [0, 0.55, 0] },
  keys: { at: 0.76, s: 0.2, from: [0, 0.4, 0.12] },
  chair: { at: 0.72, s: 0.48, from: [0, 0, 0.75], turn: 2.2, rolls: true },
};
export const DESK_S = 1.3;

// A mesh's connected shells, each a geometry of its own with its box. Cut once per geometry: models share theirs.
const cut = new WeakMap();
export const isCut = (geometry) => cut.has(geometry);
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

// model: an unmerged desk (office.js buildPlacedModel). Returns its parts by name, each a group with
// one mesh per material, in the desk's own frame, and the meshes whose material follows whoever sits
// there, as [mesh, its name in the desk's userData].
export function deskKit(model) {
  model.updateMatrixWorld(true);
  const parts = {}, follow = [], box = new THREE.Box3();
  model.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const own = ['screen', 'rug'].find((k) => o === model.userData[k]);
    for (const g of shells(o.geometry)) {
      const name = own === 'rug' ? 'mat' : deskPart(o, box.copy(g.boundingBox).applyMatrix4(o.matrixWorld));
      const m = new THREE.Mesh(g, o.material);
      m.applyMatrix4(o.matrixWorld);
      m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder;
      if (own) { m.userData.dynamic = true; m.userData.noAO = o.userData.noAO; follow.push([m, own]); }
      (parts[name] ??= new THREE.Group()).add(m);
    }
  });
  for (const name of Object.keys(parts)) {
    const part = parts[name] = mergeStatic(parts[name]);
    part.name = `kit_${name}`;
    box.setFromObject(part);
    part.userData.foot = new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
  }
  return { parts, follow };
}

// Where a part is `t` seconds in: null before it sets off, else how far along it is (1: in place) and
// how much it gives from landing.
export function stepAt(step, t) {
  const k = (t - step.at) / step.s;
  if (k <= 0) return null;
  if (k < 1) return { k: step.rolls ? 1 - (1 - k) ** 3 : k * k, give: 0 };
  const after = (t - step.at - step.s) / LAND_S;
  return { k: 1, give: after < 1 && !step.rolls ? Math.sin(after * Math.PI) * 0.07 : 0 };
}

// parent: what the furniture stands in. puff(x, z, size): dust on the floor.
export function createAssembly({ parent, puff }) {
  const live = [];
  let ahead = [];   // geometries still to cut before anyone buys a desk

  function pose(a) {
    for (const [name, part] of Object.entries(a.parts)) {
      const step = DESK_STEPS[name], at = stepAt(step, a.t);
      part.visible = !!at;
      if (!at) continue;
      const left = 1 - at.k, foot = part.userData.foot;
      part.rotation.set(0, (step.turn ?? 0) * left, (step.tilt ?? 0) * left);
      const wide = step.spreads ? at.k : 1 + at.give * 0.3;
      part.scale.set(wide, 1 - at.give, wide);
      // Turned and squashed about the middle of its own underside, not the desk's.
      part.position.copy(foot).multiply(part.scale).applyEuler(part.rotation).negate().add(foot);
      part.position.x += step.from[0] * left; part.position.y += step.from[1] * left; part.position.z += step.from[2] * left;
    }
    for (const [m, own] of a.follow) m.material = a.obj.userData[own].material;
  }

  function end(a, show) {
    a.group.removeFromParent();
    a.group.traverse((o) => { if (o.isMesh && o.geometry.userData.merged) o.geometry.dispose(); });
    if (show) a.obj.scale.setScalar(1);
    live.splice(live.indexOf(a), 1);
  }

  return {
    // models: desks as they would be bought now, unmerged. Their pieces are cut one a frame, so the
    // first desk bought doesn't stop for it.
    prepare(models) {
      const all = new Set();
      for (const m of models) m.traverse((o) => { if (o.isMesh && o.visible && !cut.has(o.geometry)) all.add(o.geometry); });
      ahead = [...all];
    },
    // obj: the placed desk, already standing; model: the same desk with its pieces apart. False when
    // too many are going up already.
    start(obj, model) {
      if (live.length >= MAX) return false;
      const { parts, follow } = deskKit(model), group = new THREE.Group();
      group.name = 'assembly';
      group.add(...Object.values(parts));
      group.position.copy(obj.position); group.quaternion.copy(obj.quaternion);
      parent().add(group);
      const a = { obj, group, parts, follow, t: 0 };
      obj.scale.setScalar(HIDDEN);
      live.push(a);
      pose(a);
      return true;
    },
    // dt: wall-clock seconds, so a desk bought while the game is paused still goes up.
    update(dt) {
      if (ahead.length) shells(ahead.pop());
      for (const a of [...live]) {
        const before = a.t;
        a.t += dt;
        // Being sold (its own shrinking has started), hidden for a move, or rebuilt with the office:
        // the stand-in has nothing to stand for.
        const sold = a.obj.scale.x !== HIDDEN;
        if (a.t >= DESK_S || sold || !a.obj.parent || !a.obj.visible) { end(a, !sold); continue; }
        a.group.position.copy(a.obj.position); a.group.quaternion.copy(a.obj.quaternion);
        const lands = DESK_STEPS.legs.at + DESK_STEPS.legs.s;
        if (before < lands && a.t >= lands) puff(a.obj.position.x, a.obj.position.z, 0.7);
        pose(a);
      }
    },
    get count() { return live.length; },
  };
}
