import * as THREE from 'three';
import { mat } from './materials.js';
import { emoteMaterial } from './emotes.js';
import { footprint, placedTransform } from './layout.js';
import { kindOf, frontEdge } from './office.js';
import { sinkDepth, furnitureMeshes } from './contact.js';
import { between, draw } from './rand.js';
import { solidHits } from './solid-hits.js';
import { createFridges, fridgeSpot } from './fridge.js';

// Perk visits: people leave their desks to use what is placed in the office (coffee, nap pod,
// couch, arcade, shelves, plant wall, ping pong, foosball). One visit holds one slot on an item;
// tables need a pair. Visits are more likely for happy or lightly loaded people, rarer in a crunch;
// burned-out people only go somewhere to rest.

const rnd = (a, b) => between(a, b, 'perks');
const chance = () => draw('perks');

// Spots are in the item's local frame (origin at the footprint center, front toward +z).
// face: 'item' looks at the item, 'front' faces the way the item faces, 'axis' lies along it.
// stepIn: the spot is walked into, and out of, straight from this far in front of it.
const PERKS = {
  coffee: { cap: 2, anim: 'sip', dur: [5, 8], weight: 3, spots: (f) => [[-0.45, f.h / 2 + 0.5], [0.45, f.h / 2 + 0.5]], face: 'item', stepIn: 0.7 },
  nap_pod: { cap: 1, anim: 'lie', dur: [9, 15], weight: 1.4, rest: true, spots: () => [[0, 0]], face: 'axis', emote: 'zzz' },
  couch: { cap: 2, anim: 'sit', dur: [7, 12], weight: 1.4, rest: true, spots: () => [[-0.4, 0.05], [0.4, 0.05]], face: 'front' },
  arcade: { cap: 1, anim: 'play', dur: [7, 11], weight: 1.5, spots: (f) => [[0, f.h / 2 + 0.45]], face: 'item', bursts: true },
  library: { cap: 2, anim: 'browse', dur: [6, 10], weight: 1.2, spots: (f) => [[-0.45, f.h / 2 + 0.45], [0.45, f.h / 2 + 0.45]], face: 'item', emote: 'lightbulb' },
  bookshelf: { cap: 1, anim: 'browse', dur: [5, 9], weight: 1, spots: (f) => [[0, f.h / 2 + 0.45]], face: 'item', emote: 'lightbulb' },
  plant_wall: { cap: 1, anim: 'water', dur: [3.5, 5], weight: 0.6, spots: (f) => [[0, f.h / 2 + 0.45]], face: 'item' },
  pingpong: { pair: true, anim: 'paddle', dur: [8, 12], weight: 1.3, spots: (f) => [[-(f.w / 2 + 0.2), 0], [f.w / 2 + 0.2, 0]], face: 'item' },
  // sides: played only from its own spots, so a table with either side blocked gets no game.
  foosball: { pair: true, anim: 'play', dur: [7, 11], weight: 1.2, spots: (f) => [[0, -(f.h / 2 + 0.2)], [0, f.h / 2 + 0.2]], face: 'item', sides: true },
  // Two people in front of the water cooler, paper cups in hand, chatting.
  cooler: { pair: true, anim: 'cupsip', dur: [8, 12], weight: 2, spots: (f) => [[-0.35, f.h / 2 - 0.1], [0.35, f.h / 2 - 0.1]], face: 'partner', chat: true },
  // Its own scene from the door to the last sip (fridge.js), which says when it is over.
  fridge: { cap: 1, anim: 'idle', dur: [20, 20], weight: 1.6, spots: (f) => [[0, f.h / 2 + 0.5]], face: 'item', fridge: true },
};
const LUNCH_GONE = 0.15;         // the share of fridge visits that find their lunch gone

// Per-model spots, authored in the model's own frame (x right, z toward its front, meters as built
// in Blender). seat: the seat height to sit on; look: a model-space point to face; yaw: a fixed
// model-space facing. These override the generic footprint spots for that model.
const SEAT_HIP_Y = 0.47;
const GATHER_SLACK = 4;          // seconds a pair game waits past the longer walk before giving up
const CHAT_TURN_S = 2;           // seconds the second person at the cooler waits before their first sip
// How far a cooler chatter turns from their partner toward the room (0 to 1): the one whose partner
// lies away from the default camera turns further, so both faces read.
const CHAT_OUT = { near: 0.25, away: 0.7 };
const CAM_YAW = Math.PI / 4;     // the default camera's yaw (camera.js)
const STAND_M = 0.4;            // a person stands this far in front of the item they use
const COVER_M = 0.1;            // a point this near other furniture counts as inside it
const MARKER_M = 0.5;           // size of the "!" bubble over a table that gets no games
const MARKER_Y = 1.15;       // and its height above the floor
const STAND_R = 0.2;           // a standing person's footprint radius, as sync measures it
const MODEL_SPOTS = {
  arcade_l1: [{ x: 0, z: 0.62, anim: 'play', look: [0, -0.2] }],
  arcade_l2: [{ x: 0.55, z: 0.35, anim: 'playsit', seat: 0.5, look: [0, -0.2] }],
  arcade_l3: [{ x: 0, z: 0.45, anim: 'playsit', seat: 0.5, look: [0, -0.2] }],
  library_l1: [{ x: 0, z: 0.2, anim: 'browse', yaw: Math.PI }],
  library_l2: [{ x: -0.45, z: 0.2, anim: 'browse', yaw: Math.PI }, { x: 0.55, z: 0.1, anim: 'read', seat: 0.45, yaw: -0.44 }],
  library_l3: [{ x: -0.55, z: 0.2, anim: 'browse', yaw: Math.PI }, { x: 0.35, z: 0.45, anim: 'read', seat: 0.45, yaw: -0.35 }],
  // Beds: the middle of the sleeper, on the seat and clear of the backrest, head toward the pillow (+x).
  nap_pod_l2: [{ x: 0.03, z: 0.06, anim: 'nap', yaw: -Math.PI / 2 }],
  nap_pod_l3: [{ x: 0.16, z: -0.05, anim: 'nap', yaw: -Math.PI / 2 }],
};

function perkOf(e) {
  const k = kindOf(e.itemId);
  if (e.itemId === 'espresso') return 'coffee';
  if (PERKS[k]) return k;
  return PERKS[e.itemId] ? e.itemId : null;
}

const NEW_TOY_DELAY = 0.4;   // seconds after an item is placed before people come over to try it
const NEW_TOY_WAIT = 20;     // seconds a new toy keeps looking for takers (everyone may be busy)
const ASSIGN_W = { idle: 3, maintenance: 1, support: 1, sales: 1, marketing: 1, security: 1, project: 0.5, mentor: 0.5, oversight: 0.3, hardProblem: 0.3 };
const MOOD_W = { ok: 1, coasting: 1.6, burnout: 1.2 };

// shut: whether something going on round a place on the floor closes the items there to new visits.
// lamp: the light an open fridge borrows (fridge.js).
export function createPerks({ office, recs, walkTo, emote, parent, isBusy, shut = () => false, low = () => false, lamp, meeting = () => false }) {
  const slots = new Map();      // `${placedId}:${i}` -> rec
  const sessions = [];
  const fridges = createFridges({ office, lamp });
  let clock = rnd(2, 4);
  const ballGeo = new THREE.SphereGeometry(0.028, 10, 8);
  // A ping pong paddle in the fist: the grip in the hand, the blade beyond it, face forward.
  const bladeGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.012, 16).rotateX(Math.PI / 2).translate(0, -0.19, 0);
  const gripGeo = new THREE.BoxGeometry(0.028, 0.1, 0.02).translate(0, -0.07, 0);
  const PADDLE_COLS = ['fabric_terracotta', 'plastic_charcoal'];
  const PADDLE_TILT = [-1.0, 0, 0.3];
  function paddle(i) {
    const g = new THREE.Group();
    for (const m of [new THREE.Mesh(bladeGeo, mat(PADDLE_COLS[i])), new THREE.Mesh(gripGeo, mat('wood_honey'))]) { m.castShadow = !low(); g.add(m); }
    // Tipped forward and out from the arm, so the swing carries the blade clear of the body.
    g.rotation.set(...PADDLE_TILT);
    return g;
  }
  // The table's own paddles, shown when nobody holds them.
  function tablePaddles(obj, show) {
    for (let i = 0; i < 2; i++) { const pd = obj.getObjectByName(`ping_pong_paddle${i}`); if (pd) pd.visible = show; }
  }
  // Each player picks up the table paddle nearer them.
  function takePaddles(s) {
    tablePaddles(s.e.obj, false);
    const pads = [0, 1].map((i) => s.e.obj.getObjectByName(`ping_pong_paddle${i}`)?.getWorldPosition(new THREE.Vector3()));
    const d = (r, v) => (v ? Math.hypot(r.pos.x - v.x, r.pos.z - v.z) : 0);
    const aFirst = d(s.a, pads[0]) + d(s.b, pads[1]) <= d(s.a, pads[1]) + d(s.b, pads[0]);
    s.paddles = [s.a, s.b].map((r, k) => { const pd = paddle(aFirst ? k : 1 - k); r.char.setHeld(pd); return [r, pd]; });
  }
  function dropPaddles(s) {
    for (const [r, pd] of s.paddles ?? []) if (pd.parent) r.char.setHeld(null);
    s.paddles = null;
    tablePaddles(s.e.obj, true);
  }

  function toWorld(t, lx, lz) {
    return { x: t.x + Math.cos(t.rotY) * lx + Math.sin(t.rotY) * lz, z: t.z - Math.sin(t.rotY) * lx + Math.cos(t.rotY) * lz };
  }

  function toLocal(t, x, z) {
    const dx = x - t.x, dz = z - t.z;
    return { lx: Math.cos(t.rotY) * dx - Math.sin(t.rotY) * dz, lz: Math.sin(t.rotY) * dx + Math.cos(t.rotY) * dz };
  }

  // A spot on the furniture itself (a seat, a couch or pod to lie on) is reached from one of its
  // sides: the walk ends APPROACH_M past that edge, level with the spot, and sync slides the person
  // onto the spot from there. A side qualifies when its approach point is walkable and rays at
  // seated torso heights from there to the spot meet nothing of the item first (so never over a
  // backrest or an armrest). The front (+z, the way every model faces) wins when it qualifies,
  // otherwise the qualifying side nearest the walker. Spots off the item are walked to directly.
  const APPROACH_M = 0.35;
  const TORSO_YS = [0.5, 0.75];
  const side = new THREE.Raycaster();
  function approachFor(r, e, spot) {
    const f = footprint(e.itemId, 0);
    const { lx, lz } = toLocal(e.target, spot.x, spot.z);
    if (Math.abs(lx) >= f.w / 2 || Math.abs(lz) >= f.h / 2) return null;
    const nav = office.nav();
    const L = office.current.L;
    const walkable = (p) => {
      const i = Math.floor((p.x + L.W / 2) / nav.cell), k = Math.floor((p.z + L.D / 2) / nav.cell);
      return i >= 0 && k >= 0 && i < nav.nx && k < nav.nz && !nav.blocked[i + k * nav.nx];
    };
    e.obj.updateMatrixWorld(true);
    const clear = (p) => {
      const to = new THREE.Vector3(spot.x - p.x, 0, spot.z - p.z);
      const d = to.length();
      to.normalize();
      side.far = d;
      return TORSO_YS.every((y) => { side.set(new THREE.Vector3(p.x, y, p.z), to); return solidHits(side, e.obj).length === 0; });
    };
    const ok = (p) => walkable(p) && clear(p);
    const front = toWorld(e.target, lx, f.h / 2 + APPROACH_M);
    if (ok(front)) return front;
    const sides = [[lx, -f.h / 2 - APPROACH_M], [f.w / 2 + APPROACH_M, lz], [-f.w / 2 - APPROACH_M, lz]]
      .map(([x, z]) => toWorld(e.target, x, z))
      .filter(ok)
      .sort((a, b) => Math.hypot(a.x - r.pos.x, a.z - r.pos.z) - Math.hypot(b.x - r.pos.x, b.z - r.pos.z));
    return sides[0] ?? front;
  }
  function walkToSpot(r, e, spot) {
    const a = approachFor(r, e, spot);
    const q = r.temp.stepOut;
    const fromBeyond = (p) => q && Math.hypot(r.pos.x - p.x, r.pos.z - p.z) > Math.hypot(q.x - p.x, q.z - p.z);
    if (a) {
      r.temp.enter = { from: null, t: 0, side: { x: a.x, z: a.z }, item: e.id };
      // Through the step-in point when it lies beyond the approach, so the walk waits there for
      // anyone standing on it (sync's waitsToStepIn).
      if (fromBeyond(a)) {
        walkTo(r, { x: q.x, z: q.z, yaw: spot.yaw });
        r.path.push({ x: a.x, z: a.z });
      } else walkTo(r, { x: a.x, z: a.z, yaw: spot.yaw });
    } else if (r.temp.stepOut && Math.hypot(r.pos.x - spot.x, r.pos.z - spot.z) > Math.hypot(r.temp.stepOut.x - spot.x, r.temp.stepOut.z - spot.z)) {
      // From beyond the step-in point (anyone already nearer the spot walks straight to it).
      const q = r.temp.stepOut;
      walkTo(r, { x: q.x, z: q.z, yaw: spot.yaw });
      r.path.push({ x: spot.x, z: spot.z });
    } else {
      walkTo(r, spot);
    }
  }


  // Napping along a couch: centred on the seat depth, lying along its length with the head on the
  // throw pillow's end (-x in the couch's frame, see soft.couch). Works for any couch length and rotation.
  function couchNap(e) {
    const b = new THREE.Box3().setFromObject(e.obj);
    const len = e.target.rotY % Math.PI === 0 ? b.max.x - b.min.x : b.max.z - b.min.z;
    // The head (about 0.45 m across) stays inside the armrest and clear of the back cushion;
    // the figure's origin sits 0.34 m from the head centre along its length.
    const armIn = len / 2 - 0.18;
    const along = armIn - 0.24 - 0.34 + 0.05;
    const p = toWorld(e.target, -along, 0.16);
    return { x: p.x, z: p.z, yaw: e.target.rotY + Math.PI / 2, anim: 'idle', lift: 0.3 };
  }

  function modelSpots(e) {
    return MODEL_SPOTS[e.obj.userData.model] ?? null;
  }

  // Whether chat spot i's partner lies away from the default camera (from the spots as authored).
  function chatAway(e, def, f, i) {
    const s = def.spots(f), p = toWorld(e.target, ...s[i]), q = toWorld(e.target, ...s[1 - i]);
    return (q.x - p.x) * Math.sin(CAM_YAW) + (q.z - p.z) * Math.cos(CAM_YAW) < 0;
  }

  function spotFor(e, def, i, other) {
    if (def.fridge) return fridgeSpot(e);
    const ms = modelSpots(e)?.[i];
    if (ms) {
      const fit = e.obj.userData.fit;
      const v = new THREE.Vector3(ms.x, 0, ms.z).applyMatrix4(fit);
      const fitYaw = Math.atan2(fit.elements[8], fit.elements[10]);
      const scale = Math.hypot(fit.elements[0], fit.elements[1], fit.elements[2]);
      const p = toWorld(e.target, v.x, v.z);
      let yaw;
      if (ms.look) {
        const t = new THREE.Vector3(ms.look[0], 0, ms.look[1]).applyMatrix4(fit);
        const q = toWorld(e.target, t.x, t.z);
        yaw = Math.atan2(q.x - p.x, q.z - p.z);
      } else {
        yaw = e.target.rotY + fitYaw + (ms.yaw ?? 0);
      }
      const lift = ms.seat ? Math.max(-0.1, ms.seat * scale - SEAT_HIP_Y) : 0;
      return { x: p.x, z: p.z, yaw, anim: 'idle', perkAnim: ms.anim, lift };
    }
    const f = footprint(e.itemId, 0);
    let [lx, lz] = def.spots(f)[i];
    // A spot in front of the item is measured from where the model actually ends, not its footprint.
    if (!def.pair && lz > f.h / 2 - 0.01) lz = frontEdge(e) + STAND_M;
    const p = toWorld(e.target, lx, lz);
    let yaw;
    if (def.face === 'front') yaw = e.target.rotY;
    else if (def.face === 'axis') yaw = e.target.rotY + (f.w > f.h ? Math.PI / 2 : 0);
    else if (def.face === 'partner') {
      // Toward the other spot, turned out toward the room, the one facing away from the camera
      // further, so both faces stay in view.
      const [ox, oz] = def.spots(f)[1 - i];
      const q = toWorld(e.target, ox, oz), out = toWorld(e.target, lx, lz + 1);
      const a = Math.atan2(q.x - p.x, q.z - p.z), b = Math.atan2(out.x - p.x, out.z - p.z);
      const w = chatAway(e, def, f, i) ? CHAT_OUT.away : CHAT_OUT.near;
      yaw = Math.atan2(Math.sin(a) * (1 - w) + Math.sin(b) * w, Math.cos(a) * (1 - w) + Math.cos(b) * w);
    } else return { x: p.x, z: p.z, yaw: Math.atan2(e.target.x - p.x, e.target.z - p.z), anim: 'idle', item: e.id };
    void other;
    return { x: p.x, z: p.z, yaw, anim: 'idle' };
  }

  // Lift for lying on a nap pod (a beanbag, level 1, is sat in instead): the seat or mattress
  // under the sleeper, found by a ray down (hits above LIE_MAX_Y are a canopy, not the bed), less
  // LIE_BELOW so the start is a little low and settle() lifts them onto the surface.
  const LIE_MAX_Y = 0.9;
  const LIE_BELOW = 0.15;
  const down = new THREE.Raycaster();
  function lieHeight(e, spot) {
    if (e.lieY !== undefined) return e.lieY;
    // The beanbag is soft: start low and let the body sink in (settle keeps only the head clear).
    if (e.level <= 1) return (e.lieY = new THREE.Box3().setFromObject(e.obj).max.y * 0.3);
    e.obj.updateMatrixWorld(true);
    down.set(new THREE.Vector3(spot.x, 2, spot.z), new THREE.Vector3(0, -1, 0));
    const hit = solidHits(down, e.obj).find((h) => h.point.y < LIE_MAX_Y);
    const top = hit ? hit.point.y : new THREE.Box3().setFromObject(e.obj).max.y * 0.5;
    e.lieY = Math.max(0, top - LIE_BELOW);
    return e.lieY;
  }

  // Where a spot beside another at the item's front is walked into and out of from: straight in
  // front of it, nearer in when something beside the item stands at the full distance or comes
  // within STEP_ROOM_M of it (a walker turns there, head leaning ahead of the feet), or null.
  const STEP_ROOM_M = 0.35;
  function stepOutFor(e, def, i) {
    const spot = spotFor(e, def, i);
    for (const d of [def.stepIn, def.stepIn * 0.7, def.stepIn * 0.5]) {
      const q = { x: spot.x + Math.sin(e.target.rotY) * d, z: spot.z + Math.cos(e.target.rotY) * d };
      // The step itself runs straight, so nothing may stand between the point and the spot.
      const way = [0.25, 0.5, 0.75].map((t) => ({ x: spot.x + (q.x - spot.x) * t, z: spot.z + (q.z - spot.z) * t }));
      const nav = office.nav();
      if (!nav.isBlocked(q.x, q.z) && nav.room(q.x, q.z) >= STEP_ROOM_M && !way.some((p) => covered(e, p))) return q;
    }
    return null;
  }

  // Someone other than `except` standing on a chat spot or where it is walked into from: the chat
  // doesn't start, so nobody walks into them.
  const FRONT_CLEAR_M = 0.6;
  function chatFrontTaken(e, def, except = []) {
    const f = footprint(e.itemId, 0);
    const pts = [0, 1].flatMap((i) => {
      const s = spotFor(e, def, i);
      const { lx } = toLocal(e.target, s.x, s.z);
      return [s, toWorld(e.target, lx, f.h / 2 + APPROACH_M)];
    });
    return [...recs.values()].some((r) => !except.includes(r) && !r.hidden && r.char?.root.visible
      && pts.some((p) => Math.hypot(r.pos.x - p.x, r.pos.z - p.z) < FRONT_CLEAR_M));
  }

  let obsCache = null;
  function covered(e, spot) {
    if (obsCache?.v !== office.navVersion) obsCache = { v: office.navVersion, obs: office.obstacles() };
    const m = COVER_M;
    return obsCache.obs.some((o) => o.by !== e.id && spot.x > o.x0 - m && spot.x < o.x1 + m && spot.z > o.z0 - m && spot.z < o.z1 + m);
  }

  // Whether every spot of the item has a standing body's room clear of all furniture, its own included.
  function spotsOpen(e, def) {
    if (obsCache?.v !== office.navVersion) obsCache = { v: office.navVersion, obs: office.obstacles() };
    return sidesOpen(e.itemId, def, e.target, obsCache.obs);
  }

  // Whether every spot of an item at `target` has a standing body's room inside the walls and clear
  // of every rect in `obs` (the item's own included).
  function sidesOpen(itemId, def, target, obs) {
    const L = office.current?.L;
    if (!L) return true;
    const m = STAND_R;
    return def.spots(footprint(itemId, 0)).every(([lx, lz]) => {
      const s = toWorld(target, lx, lz);
      if (Math.abs(s.x) > L.W / 2 - m || Math.abs(s.z) > L.D / 2 - m) return false;
      return !obs.some((o) => s.x > o.x0 - m && s.x < o.x1 + m && s.z > o.z0 - m && s.z < o.z1 + m);
    });
  }

  // Why an item would get no games: for a placed one ({ placedId }), or for the build preview
  // ({ itemId, x, y, rot, level, moveId }), where it also names the placed tables it would block.
  // null, or { code: 'sides', self, ids }.
  function playHint(q) {
    if (q?.placedId) {
      const e = office.placed.get(q.placedId);
      const def = e && PERKS[perkOf(e)];
      return def?.sides && !spotsOpen(e, def) ? { code: 'sides', self: true, ids: [e.id] } : null;
    }
    if (!q?.itemId || !office.current) return null;
    const base = office.obstacles().filter((o) => o.by !== q.moveId);
    const mine = office.obstaclesAt(q);
    const obs = [...base, ...mine];
    const kind = PERKS[kindOf(q.itemId)] ? kindOf(q.itemId) : q.itemId;
    const def = PERKS[kind];
    const self = !!def?.sides && !sidesOpen(q.itemId, def, placedTransform(office.current.L, q), obs);
    const ids = [];
    for (const e of office.placed.values()) {
      const d = PERKS[perkOf(e)];
      if (!d?.sides || e.id === q.moveId) continue;
      if (sidesOpen(e.itemId, d, e.target, base) && !sidesOpen(e.itemId, d, e.target, obs)) ids.push(e.id);
    }
    return self || ids.length ? { code: 'sides', self, ids } : null;
  }

  function freeSlots() {
    const out = [];
    for (const e of office.placed.values()) {
      const kind = perkOf(e);
      if (!kind || shut(e.target)) continue;
      const def = PERKS[kind];
      if (def.pair) {
        if (!slots.has(`${e.id}:0`) && !slots.has(`${e.id}:1`) && !(def.chat && chatFrontTaken(e, def)) && !(def.sides && !spotsOpen(e, def))) out.push({ e, kind, def, i: 0 });
        continue;
      }
      const n = modelSpots(e)?.length ?? def.spots(footprint(e.itemId, 0)).length;
      let order = [...Array(Math.min(def.cap, n)).keys()];
      // A standing spot inside other furniture (a bookshelf put in front of the coffee) is never used.
      if (!def.rest) {
        order = order.filter((i) => !covered(e, spotFor(e, def, i)));
        if (!order.length) continue;
      }
      // A spot walked into from its front: where one has no clear front (something beside the item),
      // getting to or from it runs along the front past the other, so one person uses the item at a
      // time, at a spot with a clear front when there is one.
      if (def.stepIn) {
        const clear = order.filter((i) => stepOutFor(e, def, i));
        if (clear.length < order.length) {
          if (order.some((i) => slots.has(`${e.id}:${i}`))) continue;
          order = clear.length ? [clear[0]] : [0];
        }
      }
      for (const i of order) if (!slots.has(`${e.id}:${i}`)) { out.push({ e, kind, def, i }); break; }
    }
    return out;
  }

  function eligible(r) {
    return r.mode === 'placed' && !r.hidden && !r.temp && !r.path.length && r.staff.mood !== 'away' && !meeting(r);
  }

  function weightOf(r, crunch) {
    const a = ASSIGN_W[r.staff.assignment?.type ?? 'idle'] ?? 0.5;
    return a * (MOOD_W[r.staff.mood] ?? 1) * (crunch ? 0.3 : 1);
  }

  function pickWeighted(items, w) {
    const total = items.reduce((s, x) => s + w(x), 0);
    let k = chance() * total;
    for (const x of items) { k -= w(x); if (k <= 0) return x; }
    return items[items.length - 1];
  }

  function visit(r, slot) {
    const { e, def, i, kind } = slot;
    const key = `${e.id}:${i}`;
    const spot = spotFor(e, def, i);
    const lying = kind === 'nap_pod';
    const anim = spot.perkAnim ?? (lying ? (e.level <= 1 ? 'sprawl' : 'lie') : def.anim);
    slots.set(key, r);
    r.temp = {
      anim, t: rnd(...def.dur), goal: spot, back: true, wander: true, perkKey: key,
      lift: lying ? lieHeight(e, spot) : spot.lift ?? 0, tick: perkTick, def, burstT: rnd(2, 4), emoteT: rnd(1, 3),
    };
    if (def.fridge) r.temp.gone = chance() < LUNCH_GONE;
    const q = def.stepIn ? stepOutFor(e, def, i) : null;
    if (q) r.temp.stepOut = q;
    walkToSpot(r, e, spot);
  }

  // Runs every frame while someone is at their perk spot.
  // Resting poses settle onto the furniture: once the pose has formed, the person is lifted by how
  // far they sank into it (measured, so every item and level works the same way).
  const RESTING = new Set(['lie', 'nap', 'sprawl', 'sit', 'read', 'playsit']);
  const SLEEP_ANIMS = new Set(['lie', 'nap', 'desknap']);
  function settle(r, dt, tp) {
    if (!RESTING.has(tp.anim) || tp.settled >= 2) return;
    const e = office.placed.get(tp.perkKey?.split(':')[0]);
    if (!e) { tp.settled = 2; return; }
    // On the first frame at the spot the pose is formed at once and measured, so the lift is right
    // before the pose shows (no sinking in and popping up); a second pass re-measures it later.
    const first = tp.settled === undefined;
    if (first) {
      r.char.setAnim(tp.anim);
      r.char.update(1);
      r.char.root.position.y = tp.lift ?? 0;
    } else {
      tp.settleT = (tp.settleT ?? 0) + dt;
      if (tp.settleT < 0.9) return;
    }
    // A beanbag is soft: the body sinks into it and only the head has to stay clear of the bag.
    const soft = perkOf(e) === 'nap_pod' && e.level <= 1;
    const d = sinkDepth(r.char.root, furnitureMeshes(e.obj), soft ? { parts: ['head'] } : undefined);
    if (d > 0.002) tp.lift = (tp.lift ?? 0) + d + 0.004;
    tp.settled = (tp.settled ?? 0) + 1;
    if (first) r.char.root.position.y = tp.lift ?? 0;
  }

  function perkTick(r, dt, tp) {
    const def = tp.def;
    if (!tp.announced) { tp.announced = true; announceUse(office.placed.get(tp.perkKey?.split(':')[0]), [r.id]); }
    if (def.fridge) {
      const e = office.placed.get(tp.perkKey.split(':')[0]);
      return !!e && fridges.tick(r, dt, tp, e);
    }
    settle(r, dt, tp);
    tp.emoteT -= dt;
    if (def.emote && tp.emoteT <= 0) {
      tp.emoteT = rnd(3.5, 5);
      // Sleep emotes only over a sleeping pose; a beanbag lounger is awake and humming.
      const kind = def.emote === 'zzz' && !SLEEP_ANIMS.has(tp.anim) ? 'music' : def.emote;
      if (!r.char.emote) emote(r, kind, 2.2);
    }
    if (def.bursts) {
      tp.burstT -= dt;
      if (tp.burstT <= 0) { tp.burstT = rnd(3, 5); tp.burst = 1.0; if (chance() < 0.5) emote(r, 'sparkle', 1.2); }
      // Seated players cheer in their seat (a quick sparkle) rather than jumping off the stool.
      if (tp.burst > 0 && !tp.lift) { tp.burst -= dt; r.char.setAnim(tp.burst > 0 ? 'celebrate' : tp.anim); return true; }
      if (tp.burst > 0) tp.burst = 0;
    }
    return false;
  }

  // One window event as each use of a perk item begins, for sound (the audio engine listens).
  function announceUse(e, staffIds) {
    if (!e || typeof dispatchEvent !== 'function') return;
    dispatchEvent(new CustomEvent('hitl:propUse', { detail: { itemId: e.itemId, placedId: e.id, staffIds } }));
  }

  function startPair(slot, a, b) {
    const { e, def } = slot;
    const s = { e, def, a, b, phase: 'gather', t: 0, dur: rnd(...def.dur), ball: null, limit: 0 };
    [a, b].forEach((r, i) => {
      const key = `${e.id}:${i}`;
      slots.set(key, r);
      const spot = spotFor(e, def, i);
      r.temp = { anim: 'idle', t: Infinity, goal: spot, back: true, wander: true, perkKey: key, pair: s };
      // A chat spot sits inside the cooler's footprint, close to it: walked into from its front.
      if (def.chat) walkToSpot(r, e, spot);
      else walkTo(r, spot);
      // Long enough for the longer walk there, with room for a detour round someone in the way.
      let len = 0, at = r.pos;
      for (const q of r.path) { len += Math.hypot(q.x - at.x, q.z - at.z); at = q; }
      s.limit = Math.max(s.limit, len / Math.max(0.3, r.speed ?? 1) * 1.5 + GATHER_SLACK);
    });
    sessions.push(s);
  }

  // Foosball in the table's own model space (x along the table, z across, y up): the ball runs
  // between the rods, a man on the rod it reaches may kick it back (the rod spins), the rods slide to
  // follow it, and now and then it drops into a goal and comes back to the centre with a pop. On Low
  // the ball casts no shadow.
  const Q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
  // The ball is drawn larger than life and orange, so it reads at play zoom against the white heads.
  const FOOS = { rods: [-0.3, -0.1, 0.1, 0.3], top: 0.59, r: 0.03, halfL: 0.385, halfW: 0.205, mouth: 0.07, slide: 0.06 };
  function foosStart(s) {
    const rods = FOOS.rods.map((_, i) => s.e.obj.getObjectByName(`foosball_rod${i}`));
    if (rods.some((r) => !r)) return;
    // The static merge moved the rods into the item's space with the model's fit baked in: the
    // table's own space is rod 0's transform less its place in the model.
    rods[0].updateMatrix();
    const space = new THREE.Object3D();
    space.matrix.copy(rods[0].matrix).multiply(new THREE.Matrix4().makeTranslation(-FOOS.rods[0], -(FOOS.top + 0.05), 0));
    space.matrix.decompose(space.position, space.quaternion, space.scale);
    space.userData.dynamic = true;
    rods[0].parent.add(space);
    const ball = new THREE.Mesh(ballGeo, mat('marker_orange'));
    ball.scale.setScalar(FOOS.r / 0.028);
    ball.castShadow = !low();
    space.add(ball);
    const axis = (r) => new THREE.Vector3(0, 0, 1).applyQuaternion(r.quaternion).multiplyScalar(r.scale.z);
    s.foos = { ball, space, rods, pos: rods.map((r) => r.position.clone()), quat: rods.map((r) => r.quaternion.clone()), axis: rods.map(axis), turn: [0, 0, 0, 0], slide: [0, 0, 0, 0], spin: [0, 0, 0, 0], x: 0, z: 0, vx: 0, vz: 0, drop: 0, pop: 0, last: null };
    foosServe(s.foos);
  }
  function foosServe(f) {
    f.x = 0; f.z = rnd(-0.05, 0.05); f.vx = (chance() < 0.5 ? -1 : 1) * rnd(0.45, 0.7); f.vz = rnd(-0.25, 0.25); f.drop = 0; f.pop = 0.35; f.last = null;
  }
  function foosTick(f, dt) {
    if (f.drop > 0) {
      // In the goal: it sinks out of sight, then the next ball is served.
      f.drop -= dt;
      f.ball.position.y = FOOS.top + FOOS.r - (0.6 - Math.max(0, f.drop)) * 0.12;
      if (f.drop <= 0) foosServe(f);
    } else {
      const px = f.x;
      f.x += f.vx * dt; f.z += f.vz * dt;
      if (Math.abs(f.z) > FOOS.halfW) { f.z = Math.sign(f.z) * FOOS.halfW; f.vz = -f.vz; }
      // Crossing a rod: its man kicks it back most of the time, with a new angle.
      FOOS.rods.forEach((rx, i) => {
        if (f.last === i || (px - rx) * (f.x - rx) > 0) return;
        f.last = i;
        if (chance() < 0.55) {
          f.vx = -Math.sign(f.vx) * rnd(0.45, 0.85); f.vz = rnd(-0.45, 0.45);
          f.spin[i] = Math.sign(f.vx) * 14;
        }
      });
      if (Math.abs(f.x) > FOOS.halfL) {
        if (Math.abs(f.z) < FOOS.mouth) { f.drop = 0.6; f.x = Math.sign(f.x) * (FOOS.halfL + 0.01); f.vx = f.vz = 0; }
        else { f.x = Math.sign(f.x) * FOOS.halfL; f.vx = -f.vx; f.last = null; }
      }
      f.pop = Math.max(0, f.pop - dt);
      f.ball.position.y = FOOS.top + FOOS.r + Math.sin((f.pop / 0.35) * Math.PI) * 0.06;
    }
    f.ball.position.x = f.x; f.ball.position.z = -f.z;
    f.rods.forEach((rod, i) => {
      // A kick whips the rod round and it settles back upright; between kicks it slides after the ball.
      f.spin[i] *= Math.exp(-dt * 5);
      f.turn[i] = f.turn[i] * Math.exp(-dt * 6) + f.spin[i] * dt;
      const want = Math.max(-FOOS.slide, Math.min(FOOS.slide, -f.z));
      f.slide[i] += (want - f.slide[i]) * (1 - Math.exp(-dt * 8));
      rod.quaternion.copy(f.quat[i]).multiply(Q.setFromAxisAngle(Z, f.turn[i]));
      rod.position.copy(f.pos[i]).addScaledVector(f.axis[i], f.slide[i]);
    });
  }
  function foosEnd(f) {
    f.space.removeFromParent();
    f.rods.forEach((rod, i) => { rod.quaternion.copy(f.quat[i]); rod.position.copy(f.pos[i]); });
  }

  function endPair(s, played) {
    if (s.ball) { s.ball.removeFromParent(); s.ball = null; }
    if (s.paddles) dropPaddles(s);
    if (s.foos) { foosEnd(s.foos); s.foos = null; }
    const live = [s.a, s.b].filter((r) => r.temp?.pair === s);
    if (played && live.length === 2 && s.def.chat) {
      // A chat has no winner: both nod off back to their desks.
      for (const r of live) r.temp.t = 0.01;
    } else if (played && live.length === 2) {
      const win = chance() < 0.5 ? 0 : 1;
      live.forEach((r, i) => {
        r.temp.anim = i === win ? 'celebrate' : 'groan';
        r.temp.t = 1.8;
        emote(r, i === win ? 'sparkle' : 'sweat', 1.8);
      });
    } else {
      for (const r of live) r.temp.t = 0.01;
    }
    for (const r of live) r.temp.pair = null;
  }

  function updatePairs(dt) {
    for (let i = sessions.length - 1; i >= 0; i--) {
      const s = sessions[i];
      // A game whose side is built over mid-visit ends rather than move a player round the table.
      const ok = s.a.temp?.pair === s && s.b.temp?.pair === s && recs.has(s.a.id) && recs.has(s.b.id) && !(s.def.sides && !spotsOpen(s.e, s.def));
      if (!ok) { endPair(s, false); sessions.splice(i, 1); continue; }
      s.t += dt;
      if (s.phase === 'gather') {
        if (!s.a.path.length && !s.b.path.length) {
          s.phase = 'play'; s.t = 0; played++;
          announceUse(s.e, [s.a.id, s.b.id]);
          s.a.temp.anim = s.b.temp.anim = s.def.anim;
          // A chat: the second sips a beat after the first, so they take turns.
          if (s.def.chat) s.b.temp.anim = 'idle';
          if (s.def === PERKS.pingpong) { s.ball = new THREE.Mesh(ballGeo, mat('paper')); s.ball.castShadow = !low(); parent.add(s.ball); takePaddles(s); }
          if (s.def === PERKS.foosball) foosStart(s);
        } else if (s.t > s.limit) { endPair(s, false); sessions.splice(i, 1); }
        continue;
      }
      if (s.ball) {
        // A volley: the ball arcs from paddle to paddle and bounces once on each side.
        const u = (s.t * 0.9) % 2;
        const k = u < 1 ? u : 2 - u;
        const A = s.a.pos, B = s.b.pos;
        const x = A.x + (B.x - A.x) * (0.12 + k * 0.76), z = A.z + (B.z - A.z) * (0.12 + k * 0.76);
        const hop = Math.abs(Math.sin(k * Math.PI * 2));
        s.ball.position.set(x, 0.62 + hop * 0.22, z);
      }
      if (s.foos) foosTick(s.foos, dt);
      if (s.def.chat && s.t >= CHAT_TURN_S && s.b.temp.anim === 'idle') s.b.temp.anim = s.def.anim;
      if (s.t >= s.dur) { endPair(s, true); sessions.splice(i, 1); }
    }
  }

  function cleanSlots() {
    for (const [key, r] of slots) if (r.temp?.perkKey !== key || !recs.has(r.id)) slots.delete(key);
  }

  // Whether a pair game could start now, by the same rules maybeStart picks from: room under the
  // visit cap, a free pair table, someone free to start it and someone else free to join.
  function pairReady(state) {
    const people = [...recs.values()].filter((r) => r.mode === 'placed' && !r.hidden && r.staff.mood !== 'away');
    const max = Math.max(1, Math.round(people.length / 7));
    if (people.filter((r) => r.temp?.perkKey).length >= max || state?.lockdown) return false;
    if (!freeSlots().some((s) => s.def.pair)) return false;
    const starters = people.filter((r) => eligible(r) && r.staff.mood !== 'burnout');
    return starters.some((r) => people.some((x) => x !== r && x.mode === 'placed' && !x.temp && x.staff.mood !== 'burnout'));
  }

  function maybeStart(state) {
    const people = [...recs.values()].filter((r) => r.mode === 'placed' && !r.hidden && r.staff.mood !== 'away');
    // Alone in a lockdown office, the stayer wanders more and naps on the couch.
    const L = state?.lockdown;
    const stayer = L && (state.week ?? 0) < L.until && L.stayerId ? recs.get(L.stayerId) : null;
    if (stayer && eligible(stayer)) {
      const free = freeSlots();
      const couch = free.find((s) => s.kind === 'couch');
      const solo = free.filter((s) => !s.def.pair);
      const slot = couch && chance() < 0.5 ? couch : solo[Math.floor(chance() * solo.length)];
      if (slot) {
        visit(stayer, slot);
        if (slot === couch) {
          const n = couchNap(slot.e);
          stayer.temp.goal = n;
          stayer.temp.anim = 'nap';
          stayer.temp.lift = n.lift;
          walkToSpot(stayer, slot.e, n);
        }
      }
      return;
    }
    const max = Math.max(1, Math.round(people.length / 7));
    const visiting = people.filter((r) => r.temp?.perkKey).length;
    if (visiting >= max) return;
    // An outage is all hands on deck: perk visits all but stop.
    const crunch = !!state?.outage;
    const pool = people.filter(eligible);
    if (!pool.length) return;
    const r = pickWeighted(pool, (x) => weightOf(x, crunch));
    let free = freeSlots();
    if (r.staff.mood === 'burnout') free = free.filter((s) => s.def.rest);
    // A partner may be on their way back to their seat: the game redirects them to the table.
    const partners = people.filter((x) => x !== r && x.mode === 'placed' && !x.temp && !meeting(x) && x.staff.mood !== 'burnout' && x.staff.mood !== 'away');
    // A pair may take the office one over the cap, so a small team (two founders) still plays.
    if (!partners.length) free = free.filter((s) => !s.def.pair);
    if (!free.length) return;
    const slot = pickWeighted(free, (s) => s.def.weight);
    if (slot.def.pair) {
      // The partner nearest the table, so neither walk is a long one.
      const at = slot.e.obj.position;
      const b = partners.sort((p, q) => p.pos.distanceToSquared(at) - q.pos.distanceToSquared(at))[0];
      startPair(slot, r, b);
    } else {
      visit(r, slot);
    }
  }

  let played = 0;
  // Test hook: while held, nobody starts a new visit (visits sent with send() still run).
  let held = false;

  // A new toy: an item placed while the office is open draws the nearest free people straight away
  // (a pair table its first game, anything else its first visitor). Items already there when the
  // office is built or loaded don't count.
  let known = null;
  const newToys = [];
  function spotNewToys() {
    if (!known) { known = new Set(office.placed.keys()); return; }
    for (const e of office.placed.values()) {
      if (known.has(e.id)) continue;
      known.add(e.id);
      if (perkOf(e)) newToys.push({ id: e.id, t: NEW_TOY_DELAY, wait: NEW_TOY_WAIT });
    }
  }
  function tryNewToys(dt, state) {
    for (let i = newToys.length - 1; i >= 0; i--) {
      const n = newToys[i];
      n.t -= dt; n.wait -= dt;
      const e = office.placed.get(n.id);
      if (!e || n.wait <= 0 || state?.outage || (state?.lockdown && (state.week ?? 0) < state.lockdown.until)) { newToys.splice(i, 1); continue; }
      // A standup under way doesn't hold it up: whoever isn't in the standup can come over.
      if (n.t > 0 || held) continue;
      const slot = freeSlots().find((s) => s.e === e);
      if (!slot) { newToys.splice(i, 1); continue; }
      const at = e.obj.position;
      const near = [...recs.values()].filter((r) => eligible(r) && r.staff.mood !== 'burnout').sort((a, b) => a.pos.distanceToSquared(at) - b.pos.distanceToSquared(at));
      if (slot.def.pair ? near.length < 2 : !near.length) continue;
      if (slot.def.pair) startPair(slot, near[0], near[1]); else visit(near[0], slot);
      newToys.splice(i, 1);
    }
  }

  // A "!" bubble over each placed table that gets no games, refreshed when the furniture changes.
  const markers = new Map();
  let markedAt = -1;
  function updateMarkers() {
    if (markedAt === office.navVersion) return;
    markedAt = office.navVersion;
    const want = new Set();
    for (const e of office.placed.values()) {
      const def = PERKS[perkOf(e)];
      if (!def?.sides || spotsOpen(e, def)) continue;
      want.add(e.id);
      let m = markers.get(e.id);
      if (!m) { m = new THREE.Sprite(emoteMaterial('exclamation')); m.scale.setScalar(MARKER_M); m.renderOrder = 4; m.userData.placedId = e.id; parent.add(m); markers.set(e.id, m); }
      m.position.set(e.target.x, MARKER_Y, e.target.z);
    }
    for (const [id, m] of markers) if (!want.has(id)) { m.removeFromParent(); markers.delete(id); }
  }

  // Whoever is still on their way to an item that has shut goes back; whoever is there already stays.
  function turnBack() {
    for (const [key, r] of slots) {
      const e = office.placed.get(key.split(':')[0]);
      if (!r.path.length || !e || !shut(e.target)) continue;
      r.temp = null;
      r.path = [];
      if (r.goal) walkTo(r, r.goal);
    }
  }

  function update(dt, state) {
    cleanSlots();
    fridges.release((id) => !!recs.get(id)?.temp?.def?.fridge);
    fridges.update(dt, state);
    turnBack();
    updateMarkers();
    updatePairs(dt);
    spotNewToys();
    tryNewToys(dt, state);
    // A new toy waiting for takers keeps people free for it: no other visit starts meanwhile.
    if (isBusy() || held || newToys.length) return;
    clock -= dt;
    if (clock > 0) return;
    clock = state?.lockdown && (state.week ?? 0) < state.lockdown.until ? rnd(1, 2) : rnd(2.5, 5);
    maybeStart(state);
  }

  function reset() {
    for (const s of sessions) { if (s.ball) s.ball.removeFromParent(); if (s.foos) foosEnd(s.foos); }
    sessions.length = 0;
    slots.clear();
    known = null;
    newToys.length = 0;
  }

  return {
    update, reset,
    get visiting() { return [...recs.values()].filter((r) => r.temp?.perkKey).length; },
    get sessions() { return sessions.length; },
    // New toys still waiting for takers, and why (checks): [{ id, t, wait, busy, free }].
    get newToys() { return newToys.map((n) => ({ id: n.id, t: +n.t.toFixed(2), wait: +n.wait.toFixed(1), held, free: [...recs.values()].filter((r) => eligible(r) && r.staff.mood !== 'burnout').length })); },
    fridges,
    pairReady,
    playHint,
    // The "!" bubbles over placed tables that get no games, for picking.
    get markers() { return [...markers.values()]; },
    // Pair games that got as far as playing, since the renderer started (for checks).
    get played() { return played; },
    set hold(on) { held = !!on; },
    peek(id) { const r = recs.get(id); return r && { seat: r.seat, uses: r.goal?.uses && r.goal.seated && !r.path.length ? r.goal.uses : null, yaw: r.yaw, face: r.face ?? null, path: r.path.length, exitFrom: r.exitFrom ?? null, temp: r.temp && { anim: r.temp.anim, t: r.temp.t, goal: r.temp.goal, key: r.temp.perkKey } }; },
    get phases() { return sessions.map((x) => `${x.phase}:${x.t.toFixed(1)}/${x.dur.toFixed(1)}`); },
    // Test hook: send a person (or a pair) to a specific placed item now.
    // nap: true lies the person along a couch, as the lockdown stayer does.
    send(ids, placedId, { dur, slot = 0, nap = false, gone = false } = {}) {
      const e = office.placed.get(placedId);
      const kind = e && perkOf(e);
      if (!kind) return false;
      const def = PERKS[kind];
      const rs = ids.map((id) => recs.get(id)).filter(Boolean);
      for (const r of rs) { r.temp = null; r.path = []; }
      cleanSlots();
      if (def.pair) {
        if (rs.length < 2 || def.chat && chatFrontTaken(e, def, rs) || def.sides && !spotsOpen(e, def)) return false;
        startPair({ e, kind, def, i: 0 }, rs[0], rs[1]);
        if (dur) sessions[sessions.length - 1].dur = dur;
        return true;
      }
      visit(rs[0], { e, kind, def, i: slot });
      if (def.fridge) rs[0].temp.gone = gone;
      if (nap && kind === 'couch') {
        const n = couchNap(e);
        Object.assign(rs[0].temp, { goal: n, anim: 'nap', lift: n.lift });
        walkToSpot(rs[0], e, n);
      }
      if (dur) rs[0].temp.t = dur;
      return true;
    },
    // Test hook: the world point a placed item's spot is stepped into and out of from, or null
    // when the item has no step-in or nothing clear stands in front of that spot.
    stepOut(placedId, slot = 0) {
      const e = office.placed.get(placedId);
      const kind = e && perkOf(e);
      const def = kind && PERKS[kind];
      if (!def?.stepIn || !Number.isInteger(slot) || slot < 0 || slot >= def.cap) return null;
      const q = stepOutFor(e, def, slot);
      return q && { x: q.x, z: q.z };
    },
  };
}
