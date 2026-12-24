import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE as P } from './palette.js';
import { roundedBox, roundedCylinder } from './prims.js';

// The agents a company runs, standing in its office. Each quarter of a function's automation dial is one
// agent. The first ones take desks nobody sits at (the screen works, the chair stays empty); the rest are
// small stations on free floor: a base on wheels, a shelf with a keyboard, two arms and a screen for a head.
// Draws only: nothing here is furniture, so the player builds as if the floor were free.

export const FNS = ['engineering', 'support', 'sales', 'marketing', 'qa', 'ops'];
const STEP = 0.25;
export const FN_COLOR = { engineering: P.role_engineer, support: P.role_support, sales: P.role_sales, marketing: P.role_marketer, qa: P.role_designer, ops: P.screen_cyan };

// One key per running agent: every function's first, then every function's second, so a small office that
// has room for only a few shows each function that runs.
export function agentKeys(automation) {
  const out = [];
  for (let k = 0; k < 1 / STEP; k++) for (const fn of FNS) if (Math.round((automation?.[fn]?.level ?? 0) / STEP) > k) out.push(`${fn}:${k}`);
  return out;
}

// Which place each agent has: whoever has one keeps it while it exists, the others take the first free ones
// in order. `places`: ids, best first. Agents without room are left out.
export function assignPlaces(keys, places, was = new Map()) {
  const open = new Set(places), out = new Map();
  for (const k of keys) { const p = was.get(k); if (open.delete(p)) out.set(k, p); }
  for (const k of keys) {
    if (out.has(k)) continue;
    const next = open.values().next();
    if (next.done) break;
    open.delete(next.value);
    out.set(k, next.value);
  }
  return out;
}

const W = 0.5, D = 0.46;                 // a station's floor size
const PITCH = 0.62;                      // from one to the next in a row
const ROW_MAX = 5;
const GRID = 0.25;
const MARGIN = 0.12;                     // how far walkers keep from it, as from furniture
const GAP = 0.1;                         // clear floor to the nearest furniture
const DOOR_M = 1.6, ZONE_M = 0.8;
const MOST = FNS.length / STEP;

const rectAt = (x, z, yaw) => {
  const side = Math.abs(Math.sin(yaw)) > 0.5, w = (side ? D : W) / 2, d = (side ? W : D) / 2;
  return { x0: x - w, x1: x + w, z0: z - d, z1: z + d };
};
// Whether a station at (x, z) hides somebody sitting at s from the default camera, which looks from +x +z:
// how far in front of them it may stand, by its height and the camera's pitch, and how far to the side.
const COVER_M = 1.4, COVER_SIDE_M = 0.6;
export function covers(x, z, s) {
  const front = (x - s.x + z - s.z) * Math.SQRT1_2, side = Math.abs(x - s.x - (z - s.z)) * Math.SQRT1_2;
  return front > 0 && front < COVER_M && side < COVER_SIDE_M;
}
const meets = (a, b, m) => a.x0 - m < b.x1 && a.x1 + m > b.x0 && a.z0 - m < b.z1 && a.z1 + m > b.z0;

// Places for stations, best first, as { id, x, z, yaw }: in rows, backs to a wall or to furniture, screens to
// the default camera. No place may cut any floor off from the door. L: the stage's layout; nav: its walk grid
// without stations; rects: what stands on the floor; door and keep: points that stay open; seats: where people
// sit, who stay in view.
export function planStations({ L, nav, rects, door, keep = [], seats = [], most = MOST }) {
  const { nx, nz, cell } = nav, taken = Uint8Array.from(nav.blocked), chosen = [];
  const center = (i, k) => ({ x: -L.W / 2 + (i + 0.5) * cell, z: -L.D / 2 + (k + 0.5) * cell });
  const cellsIn = (r) => {
    const out = [];
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const c = center(i, k);
      if (c.x > r.x0 - MARGIN && c.x < r.x1 + MARGIN && c.z > r.z0 - MARGIN && c.z < r.z1 + MARGIN) out.push(i + k * nx);
    }
    return out;
  };
  const start = (() => {
    let best = -1, bd = Infinity;
    for (let n = 0; n < taken.length; n++) {
      if (taken[n]) continue;
      const c = center(n % nx, Math.floor(n / nx)), d = Math.hypot(c.x - door.x, c.z - door.z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  })();
  const reach = (grid) => {
    const seen = new Uint8Array(grid.length), open = [start];
    let n = 0;
    if (start < 0 || grid[start]) return { seen, n };
    seen[start] = 1;
    while (open.length) {
      const c = open.pop(), i = c % nx, k = Math.floor(c / nx);
      n++;
      for (const [a, b] of [[i - 1, k], [i + 1, k], [i, k - 1], [i, k + 1]]) {
        const m = a + b * nx;
        if (a < 0 || b < 0 || a >= nx || b >= nz || seen[m] || grid[m]) continue;
        seen[m] = 1;
        open.push(m);
      }
    }
    return { seen, n };
  };
  let floor = reach(taken);
  const clear = (x, z, yaw) => {
    const r = rectAt(x, z, yaw);
    if (r.x0 < -L.W / 2 + 0.12 || r.z0 < -L.D / 2 + 0.12 || r.x1 > L.W / 2 - 0.3 || r.z1 > L.D / 2 - 0.3) return null;
    if (rects.some((o) => meets(r, o, GAP)) || chosen.some((c) => meets(r, c.rect, 0.04))) return null;
    if (Math.hypot(x - door.x, z - door.z) < DOOR_M || keep.some((q) => Math.hypot(x - q.x, z - q.z) < ZONE_M)) return null;
    if (seats.some((s) => covers(x, z, s))) return null;
    return r;
  };
  // Takes the place unless it cuts off floor people can reach now.
  const take = (x, z, yaw, row) => {
    const rect = clear(x, z, yaw);
    if (!rect) return false;
    const cells = cellsIn(rect).filter((c) => !taken[c]), lost = cells.filter((c) => floor.seen[c]).length;
    for (const c of cells) taken[c] = 1;
    const after = reach(taken);
    if (after.n < floor.n - lost) { for (const c of cells) taken[c] = 0; return false; }
    floor = after;
    chosen.push({ id: `at:${x.toFixed(2)},${z.toFixed(2)},${yaw ? 1 : 0}`, x, z, yaw, rect, row });
    return true;
  };
  // How far behind a station the nearest wall or furniture is.
  const behind = (x, z, yaw) => {
    const r = rectAt(x, z, yaw);
    let d = yaw ? r.x0 + L.W / 2 : r.z0 + L.D / 2;
    for (const o of rects) {
      if (yaw ? z > o.z0 && z < o.z1 && o.x1 <= r.x0 : x > o.x0 && x < o.x1 && o.z1 <= r.z0) d = Math.min(d, yaw ? r.x0 - o.x1 : r.z0 - o.z1);
    }
    return d;
  };
  const seeds = [];
  for (const yaw of [0, Math.PI / 2]) {
    for (let x = -L.W / 2 + 0.4; x < L.W / 2 - 0.4; x += GRID) for (let z = -L.D / 2 + 0.4; z < L.D / 2 - 0.4; z += GRID) {
      if (!clear(x, z, yaw)) continue;
      let run = 1;
      const along = (s) => (yaw ? clear(x, z + s, yaw) : clear(x + s, z, yaw));
      for (const dir of [-1, 1]) for (let n = 1; n < ROW_MAX && along(dir * n * PITCH); n++) run++;
      seeds.push({ x, z, yaw, score: Math.min(run, ROW_MAX) - 1.6 * Math.min(2, behind(x, z, yaw)) });
    }
  }
  seeds.sort((a, b) => b.score - a.score || a.z - b.z || a.x - b.x);
  let row = 0;
  for (const s of seeds) {
    if (chosen.length >= most) break;
    if (!take(s.x, s.z, s.yaw, row)) continue;
    let n = 1;
    for (const dir of [1, -1]) {
      for (let i = 1; n < ROW_MAX && chosen.length < most; i++, n++) {
        const o = dir * i * PITCH;
        if (!take(s.yaw ? s.x : s.x + o, s.yaw ? s.z + o : s.z, s.yaw, row)) break;
      }
    }
    row++;
  }
  return chosen.map(({ id, x, z, yaw, rect }) => ({ id, x, z, yaw, rect }));
}

const SHELF_Y = 0.5, HEAD_Y = 0.84, HEAD_Z = -0.03, TILT = -0.16;
const FACE = [0.45, 0.29];

function tinted(geo, hex, at = [0, 0, 0], rotX = 0) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  g.rotateX(rotX);
  g.translate(...at);
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function bodyGeometry() {
  const parts = [
    tinted(roundedBox(W - 0.05, 0.05, D - 0.05, 0.02, 1), P.plastic_charcoal, [0, 0.055, 0]),
    tinted(roundedBox(0.44, 0.035, 0.24, 0.015, 1), P.plastic_white, [0, SHELF_Y, 0.1]),
    tinted(roundedBox(0.32, 0.02, 0.1, 0.006, 1), P.plastic_charcoal, [0, SHELF_Y + 0.026, 0.13]),
    tinted(roundedCylinder(0.045, 0.06, 0.14, 0.01, 10), P.plastic_grey, [0, SHELF_Y, -0.05]),
    tinted(roundedBox(0.54, 0.39, 0.18, 0.07, 2), P.plastic_white, [0, HEAD_Y, HEAD_Z], TILT),
    tinted(roundedBox(0.47, 0.32, 0.02, 0.008, 1), P.screen_off, [0, HEAD_Y + 0.0135, HEAD_Z + 0.085], TILT),
    tinted(roundedCylinder(0.012, 0.014, 0.09, 0.003, 6), P.plastic_grey, [0, HEAD_Y + 0.185, HEAD_Z - 0.03]),
  ];
  for (const x of [-0.18, 0.18]) for (const z of [-0.15, 0.15]) parts.push(tinted(roundedCylinder(0.035, 0.035, 0.05, 0.01, 8), P.plastic_grey, [x, 0, z]));
  return mergeGeometries(parts, false);
}
// What wears the function's color: the base, its post and the ears.
function trimGeometry() {
  const parts = [
    tinted(roundedBox(W, 0.05, D, 0.024, 1), '#ffffff', [0, 0.1, 0]),
    tinted(roundedCylinder(0.08, 0.15, 0.39, 0.02, 12), '#ffffff', [0, 0.11, -0.05]),
  ];
  for (const s of [-1, 1]) parts.push(tinted(roundedBox(0.06, 0.16, 0.1, 0.025, 1), '#ffffff', [s * 0.28, HEAD_Y, HEAD_Z]));
  return mergeGeometries(parts, false);
}
function faceGeometry() {
  const g = new THREE.PlaneGeometry(...FACE);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));   // screen canvases run top-down
  return g.rotateX(TILT).translate(0, HEAD_Y + 0.0155, HEAD_Z + 0.0985);
}

const GAP_S = 0.16;          // from one agent switching on (or off) to the next
const POP_S = 0.45, WAKE_S = 0.35, SINK_S = 0.3;
const pop = (k) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;

// on: whether agents show at all. puff(x, z): a puff of dust on the floor.
export function createAgents({ office, parent, screens, low = () => false, on = true, puff = () => {} }) {
  const group = new THREE.Group();
  group.name = 'agents';
  parent.add(group);
  let parts = null, plan = [], planKey = '', first = true, clock = 0, count = 0, lastStage = null, board = null;
  let places = new Map(), sitters = new Set();
  const units = new Map();      // place id -> { place, fn, k (0..1 there), wake, wait, going }

  function build() {
    const inst = (geo, mat, n, cast) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = cast; m.receiveShadow = cast;
      m.userData.dynamic = true;
      group.add(m);
      return m;
    };
    const white = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    parts = {
      body: inst(bodyGeometry(), white, MOST, true),
      trim: inst(trimGeometry(), white, MOST, false),
      arm: inst(tinted(roundedBox(0.045, 0.045, 0.17, 0.02, 1), P.plastic_grey), white, MOST * 2, false),
      ball: inst(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshBasicMaterial(), MOST, false),
      faces: Object.fromEntries(FNS.map((fn) => [fn, inst(faceGeometry(), screens.agentMaterial(fn), 1 / STEP, false)])),
    };
    for (const m of [parts.ball, ...Object.values(parts.faces)]) m.userData.noAO = true;
  }

  function replan() {
    const cur = office.current, rects = office.obstacles().filter((o) => o.by !== 'agent' && o.by !== 'prop' && o.by !== 'floor');
    const key = `${cur.stage}|${rects.map((r) => [r.x0, r.x1, r.z0, r.z1].map((v) => v.toFixed(2)).join()).join('|')}`;
    if (key === planKey) return;
    planKey = key;
    const z = cur.zones;
    plan = planStations({ L: cur.L, nav: office.furnitureNav(), rects, door: z.door, keep: [z.coffee, z.whiteboard, ...(z.lounge ?? [])].filter(Boolean), seats: cur.desks.map((d) => d.seat), most: MOST + ROW_MAX });
  }

  function sync(state) {
    if (!on || !office.current) return;
    const stage = office.current;
    if (lastStage !== stage.stage) { units.clear(); places = new Map(); lastStage = stage.stage; first = true; }
    const keys = agentKeys(state.automation);
    count = keys.length;
    if (board !== keys.join()) { board = keys.join(); office.setAgentsOnline(FNS.map((fn) => [FN_COLOR[fn], keys.filter((k) => k.startsWith(fn)).length])); }
    if (!keys.length && !units.size) { first = false; return; }
    replan();
    sitters = new Set(state.staff.map((s) => s.deskId));
    const desks = stage.desks.filter((d) => !sitters.has(d.id));
    // Staged props (a printer, a stack of pizza) come and go: they only take the places they stand on.
    const props = office.obstacles().filter((o) => o.by === 'prop');
    const free = plan.filter((p) => !props.some((o) => meets(p.rect, o, 0.05)));
    places = assignPlaces(keys, [...desks.map((d) => `desk:${d.id}`), ...free.map((p) => p.id)], places);
    const spots = new Map(free.map((p) => [p.id, p])), want = new Map([...places].map(([k, id]) => [id, k.split(':')[0]]));
    let coming = 0, leaving = 0;
    const units0 = [...units].reverse();
    for (const [id, u] of units0) if (want.get(id) !== u.fn && !u.going) { u.going = true; u.wait = first ? 0 : leaving++ * GAP_S; }
    for (const [id, fn] of want) {
      const u = units.get(id);
      if (u?.fn === fn) { u.going = false; continue; }
      units.set(id, { place: spots.get(id) ?? null, desk: id.startsWith('desk:') ? id.slice(5) : null, fn, k: first ? 1 : 0, wake: first ? 1 : 0, wait: first ? 0 : coming++ * GAP_S, going: false });
    }
    if (first) for (const [id, u] of units) if (u.going) units.delete(id);
    first = false;
    block();
  }

  function block() {
    office.setAgentObstacles([...units.values()].filter((u) => u.place && !u.going).map((u) => u.place.rect));
  }

  const m = new THREE.Matrix4(), m2 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), at = new THREE.Vector3(), size = new THREE.Vector3(), c = new THREE.Color();
  // dt: real seconds, for coming and going; simDt: seconds the office lives through, for the work.
  function update(dt, simDt) {
    if (!on) return;
    if (!parts) { if (!units.size) return; build(); }
    clock += simDt;
    let n = 0, arms = 0, balls = 0;
    const seen = Object.fromEntries(FNS.map((fn) => [fn, 0]));
    for (const [id, u] of units) {
      if (u.wait > 0) u.wait -= dt;
      else if (u.going) {
        u.wake = Math.max(0, u.wake - dt / WAKE_S);
        if (!u.wake) u.k = u.place ? Math.max(0, u.k - dt / SINK_S) : 0;
        if (!u.k) { units.delete(id); if (u.desk) freed(u.desk); continue; }
      } else if (u.k < 1) {
        if (!u.k && u.place) puff(u.place.x, u.place.z);
        u.k = u.place ? Math.min(1, u.k + dt / POP_S) : 1;
        if (u.desk) office.setDeskScreen(u.desk, screens.agentMaterial(u.fn));
      } else if (u.wake < 1) u.wake = Math.min(1, u.wake + dt / WAKE_S);
      if (!u.place || !u.k) continue;
      const s = u.going ? u.k : pop(u.k), still = low(), beat = clock * 9 + n * 2.1;
      const nod = still ? 0 : Math.sin(clock * 1.3 + n) * 0.006;
      q.setFromEuler(e.set(0, u.place.yaw, 0));
      m.compose(at.set(u.place.x, nod * u.wake, u.place.z), q, size.set(s, s * (2 - s), s));
      parts.body.setMatrixAt(n, m);
      parts.trim.setMatrixAt(n, m);
      parts.trim.setColorAt(n, c.set(FN_COLOR[u.fn]));
      for (const side of [-1, 1]) {
        const press = still || !u.wake ? 0 : Math.max(0, Math.sin(beat + side * 1.4)) * 0.028;
        m2.compose(at.set(side * 0.1, SHELF_Y + 0.055 + press, 0.05), q.setFromEuler(e.set(0.12, side * -0.12, 0)), size.set(1, 1, 1));
        parts.arm.setMatrixAt(arms++, m2.premultiply(m));
      }
      m2.makeTranslation(0, HEAD_Y + 0.295, HEAD_Z - 0.03).premultiply(m);
      parts.ball.setMatrixAt(balls, m2);
      const glow = still ? 1 : 0.75 + 0.35 * Math.sin(clock * 2.6 + n * 0.9);
      parts.ball.setColorAt(balls++, c.set(FN_COLOR[u.fn]).multiplyScalar(0.25 + 1.3 * u.wake * glow));
      if (u.wake > 0) {
        // It switches on as an old tube does: a line that opens.
        m2.makeTranslation(0, HEAD_Y, 0).scale(size.set(1, u.wake, 1)).multiply(new THREE.Matrix4().makeTranslation(0, -HEAD_Y, 0)).premultiply(m);
        const f = parts.faces[u.fn];
        f.setMatrixAt(seen[u.fn]++, m2);
      }
      n++;
    }
    const show = (mesh, k) => { mesh.count = k; mesh.visible = k > 0; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; };
    show(parts.body, n); show(parts.trim, n); show(parts.arm, arms); show(parts.ball, balls);
    for (const fn of FNS) show(parts.faces[fn], seen[fn]);
  }

  // The screen of a desk an agent works at, or null.
  function deskScreen(id) {
    const u = units.get(`desk:${id}`);
    return u?.k ? screens.agentMaterial(u.fn) : null;
  }
  // An agent's desk goes dark when it leaves, unless somebody has sat down there meanwhile.
  function freed(id) {
    if (!sitters.has(id)) office.setDeskScreen(id, 'off');
  }

  return { sync, update, deskScreen, group, get count() { return count; }, get units() { return [...units].map(([id, u]) => ({ id, fn: u.fn, x: u.place?.x, z: u.place?.z, k: u.k, going: u.going })); } };
}
