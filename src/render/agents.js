import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE as P } from './palette.js';
import { seatsOf } from './layout.js';
import { roundedBox, roundedCylinder } from './prims.js';

// The agents a company runs, standing in its office. Each quarter of a function's automation dial is one
// agent. The first ones take desks nobody sits at (the screen works, the chair stays empty); the rest are
// small stations on free floor: a base on wheels, a shelf with a keyboard, two arms and a screen for a head.
// Draws only: nothing here is furniture, so the player builds as if the floor were free, and staged scenes
// choose their floor as if no station were there. People go round stations where they can. A station ducks
// into the floor while somebody comes over its place, or while it would hide somebody in a staged scene.
//
// Tells the window (audio): `hitl:agents` { phase, fn, running }. phase: 'desk' an agent switches a free desk
// on, 'in' a station comes up, 'out' an agent goes (its screen closes first), 'here' the agents of an office
// that has just been opened, all at once. running: how many are at work with that, which go on typing.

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

const SIZE = [1, 1, 1.2];                // by office: HQ is seen from farther away
const W = 0.5;                           // a station's floor, square, as it turns on the spot
const PITCH = 0.62;                      // from one to the next in a row
const ROW_MAX = 5;
const GRID = 0.25;
const STEP_ROWS = 12;                    // how many rows of the grid one step of the search looks at
const MARGIN = 0.12;                     // how far walkers keep from it, as from furniture
const GAP = 0.1;                         // clear floor to the nearest furniture
const DOOR_M = 1.6, ZONE_M = 0.8;
const MOST = FNS.length / STEP;

const rectAt = (x, z, size) => { const h = W * size / 2; return { x0: x - h, x1: x + h, z0: z - h, z1: z + h }; };
// Whether a station at (x, z) hides something at s from the camera in one of its four views (0 is the
// default, from +x +z): how far in front of it that takes, by its height and the camera's pitch, and how far
// to the side. The defaults are for somebody sitting.
const COVER_M = 1.4, COVER_SIDE_M = 0.6;
const BOARD_M = 0.95, BOARD_SIDE_M = 0.4;   // for the written part of a whiteboard, which starts lower
export function covers(x, z, s, { view = 0, far = COVER_M, side = COVER_SIDE_M } = {}) {
  const a = Math.PI / 4 + view * Math.PI / 2, sx = Math.sin(a), cz = Math.cos(a), dx = x - s.x, dz = z - s.z;
  const front = dx * sx + dz * cz;
  return front > 0 && front < far && Math.abs(dx * cz - dz * sx) < side;
}
const meets = (a, b, m) => a.x0 - m < b.x1 && a.x1 + m > b.x0 && a.z0 - m < b.z1 && a.z1 + m > b.z0;

const BODY_M = 0.3;                      // room round a station for somebody's body
const AHEAD_M = 1.8;                     // how far along their way somebody makes stations duck
const STAGE_M = 2.4, STAGE_SIDE_M = 0.8; // in front of somebody in a staged scene, and to the side
const STAGE_NEAR_M = 0.9;                // round them
// Whether the station at `p` { x, z, rect } gives way to `who` { x, z, path, seated, staged }: they stand where
// it is, or are about to walk there, or it would be in the picture of a scene they are staged in.
export function givesWay(p, who, view = 0) {
  const on = (x, z) => x > p.rect.x0 - BODY_M && x < p.rect.x1 + BODY_M && z > p.rect.z0 - BODY_M && z < p.rect.z1 + BODY_M;
  const path = who.path ?? [], end = path.at(-1) ?? who;
  if (who.staged && [who, end].some((s) => Math.hypot(p.x - s.x, p.z - s.z) < STAGE_NEAR_M || covers(p.x, p.z, s, { view, far: STAGE_M, side: STAGE_SIDE_M }))) return true;
  if (!path.length) return !who.seated && on(who.x, who.z);
  let at = who, left = AHEAD_M;
  if (on(at.x, at.z)) return true;
  for (const q of path) {
    const d = Math.hypot(q.x - at.x, q.z - at.z), go = Math.min(d, left), n = Math.ceil(go / 0.15);
    for (let i = 1; i <= n; i++) if (on(at.x + (q.x - at.x) * go / d * i / n, at.z + (q.z - at.z) * go / d * i / n)) return true;
    if ((left -= d) <= 0) return false;
    at = q;
  }
  return false;
}

const BEHIND_COST = 1.6;                 // per metre of open floor behind a station, up to 2
const HIDDEN_COST = 0.8;                 // furniture right in front of it, as the default view sees it
const TURNED_COST = 0.3;                 // per seat it hides in one of the turned views, up to 3

// Places for stations, best first, as { id, x, z, yaw, rect }: in rows, backs to a wall or to furniture, screens
// to the default camera. No place may cut any floor off from the door. L: the stage's layout; nav: its walk grid
// without stations; rects: what stands on the floor; door and keep: points that stay open; seats: where people
// sit, who stay in view, as do boards (points along what is written on them); size: how big a station is.
export function planStations(floor) {
  const steps = planning(floor);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
// The same in short steps, since it is a long search: the generator returns the places.
function* planning({ L, nav, rects, door, keep = [], seats = [], boards = [], most = MOST, size = 1 }) {
  const { nx, nz, cell } = nav, taken = Uint8Array.from(nav.blocked), chosen = [], pitch = PITCH * size;
  const center = (i, k) => ({ x: -L.W / 2 + (i + 0.5) * cell, z: -L.D / 2 + (k + 0.5) * cell });
  const cellsIn = (r) => {
    const out = [];
    const from = (v, half) => Math.max(0, Math.floor((v - MARGIN + half) / cell) - 1), to = (v, half, n) => Math.min(n, Math.ceil((v + MARGIN + half) / cell) + 1);
    for (let i = from(r.x0, L.W / 2); i < to(r.x1, L.W / 2, nx); i++) for (let k = from(r.z0, L.D / 2); k < to(r.z1, L.D / 2, nz); k++) {
      const c = center(i, k);
      if (c.x > r.x0 - MARGIN && c.x < r.x1 + MARGIN && c.z > r.z0 - MARGIN && c.z < r.z1 + MARGIN) out.push(i + k * nx);
    }
    return out;
  };
  const start = (() => {
    let best = -1, bd = Infinity;
    for (let k = 0, n = 0; k < nz; k++) {
      const z = -L.D / 2 + (k + 0.5) * cell - door.z;
      for (let i = 0; i < nx; i++, n++) {
        const x = -L.W / 2 + (i + 0.5) * cell - door.x, d = x * x + z * z;
        if (d < bd && !taken[n]) { bd = d; best = n; }
      }
    }
    return best;
  })();
  const open = new Int32Array(nx * nz);
  const reach = (grid) => {
    const seen = new Uint8Array(grid.length);
    if (start < 0 || grid[start]) return { seen, n: 0 };
    let n = 0, top = 1;
    const visit = (m) => { if (!seen[m] && !grid[m]) { seen[m] = 1; open[top++] = m; } };
    open[0] = start;
    seen[start] = 1;
    while (top) {
      const c = open[--top], i = c % nx;
      n++;
      if (i > 0) visit(c - 1);
      if (i < nx - 1) visit(c + 1);
      if (c >= nx) visit(c - nx);
      if (c < (nz - 1) * nx) visit(c + nx);
    }
    return { seen, n };
  };
  let floor = reach(taken);
  const board = { far: BOARD_M * size, side: BOARD_SIDE_M * size }, seat = { far: COVER_M * size, side: COVER_SIDE_M };
  // What can matter to a place, by the square metre it is in: most of the office is too far away.
  const squares = new Map(), room = Math.max(W * size / 2 + GAP, 0.75) + 0.01;
  const near = (x, z) => {
    const i = Math.floor(x), k = Math.floor(z), key = i * 4096 + k;
    let at = squares.get(key);
    if (!at) {
      const square = { x0: i, x1: i + 1, z0: k, z1: k + 1 }, within = (q, m) => q.x > i - m && q.x < i + 1 + m && q.z > k - m && q.z < k + 1 + m;
      squares.set(key, at = {
        rects: rects.filter((o) => meets(square, o, room)),
        seats: seats.filter((s) => within(s, seat.far + seat.side)),
        boards: boards.filter((b) => within(b, board.far + board.side)),
      });
    }
    return at;
  };
  const clear = (x, z) => {
    const r = rectAt(x, z, size);
    if (r.x0 < -L.W / 2 + 0.12 || r.z0 < -L.D / 2 + 0.12 || r.x1 > L.W / 2 - 0.3 || r.z1 > L.D / 2 - 0.3) return null;
    const by = near(x, z);
    if (by.rects.some((o) => meets(r, o, GAP)) || chosen.some((c) => meets(r, c.rect, 0.04))) return null;
    if (Math.hypot(x - door.x, z - door.z) < DOOR_M || keep.some((q) => Math.hypot(x - q.x, z - q.z) < ZONE_M)) return null;
    if (by.seats.some((s) => covers(x, z, s, seat)) || by.boards.some((b) => covers(x, z, b, board))) return null;
    return r;
  };
  // Takes the place unless it cuts off floor people can reach now.
  const take = (x, z, yaw) => {
    const rect = clear(x, z);
    if (!rect) return false;
    const cells = cellsIn(rect).filter((c) => !taken[c]), lost = cells.filter((c) => floor.seen[c]).length;
    for (const c of cells) taken[c] = 1;
    const after = reach(taken);
    if (after.n < floor.n - lost) { for (const c of cells) taken[c] = 0; return false; }
    floor = after;
    chosen.push({ id: `at:${x.toFixed(2)},${z.toFixed(2)},${yaw ? 1 : 0}`, x, z, yaw, rect });
    return true;
  };
  // How far behind a station the nearest wall or furniture is.
  const behind = (x, z, yaw) => {
    const r = rectAt(x, z, size);
    let d = yaw ? r.x0 + L.W / 2 : r.z0 + L.D / 2;
    for (const o of rects) {
      if (yaw ? z > o.z0 && z < o.z1 && o.x1 <= r.x0 : x > o.x0 && x < o.x1 && o.z1 <= r.z0) d = Math.min(d, yaw ? r.x0 - o.x1 : r.z0 - o.z1);
    }
    return d;
  };
  const shut = (x, z) => near(x, z).rects.some((o) => [0.45, 0.75].some((m) => x + m > o.x0 && x + m < o.x1 && z + m > o.z0 && z + m < o.z1));
  const turned = (x, z) => {
    let n = 0;
    for (const s of near(x, z).seats) for (let view = 1; view < 4; view++) if (covers(x, z, s, { ...seat, view })) n++;
    return Math.min(3, n);
  };
  const seeds = [];
  let row = 0;
  for (let x = -L.W / 2 + 0.4; x < L.W / 2 - 0.4; x += GRID) {
    if (row++ % STEP_ROWS === 0) yield;
    for (let z = -L.D / 2 + 0.4; z < L.D / 2 - 0.4; z += GRID) {
      if (!clear(x, z)) continue;
      const base = (shut(x, z) ? HIDDEN_COST : 0) + TURNED_COST * turned(x, z);
      for (const yaw of [0, Math.PI / 2]) {
        let run = 1;
        const along = (s) => (yaw ? clear(x, z + s) : clear(x + s, z));
        for (const dir of [-1, 1]) for (let n = 1; n < ROW_MAX && along(dir * n * pitch); n++) run++;
        seeds.push({ x, z, yaw, score: Math.min(run, ROW_MAX) - BEHIND_COST * Math.min(2, behind(x, z, yaw)) - base });
      }
    }
  }
  yield;
  seeds.sort((a, b) => b.score - a.score || a.yaw - b.yaw || a.z - b.z || a.x - b.x);
  for (const s of seeds) {
    if (chosen.length >= most) break;
    if (!take(s.x, s.z, s.yaw)) continue;
    yield;
    let n = 1;
    for (const dir of [1, -1]) {
      for (let i = 1; n < ROW_MAX && chosen.length < most; i++, n++) {
        const o = dir * i * pitch;
        if (!take(s.yaw ? s.x : s.x + o, s.yaw ? s.z + o : s.z, s.yaw)) break;
      }
    }
  }
  return chosen;
}

const SHELF_Y = 0.5, HEAD_Y = 0.84, HEAD_Z = -0.03, TILT = -0.16;
const FACE = [0.45, 0.29];

function tinted(geo, hex, at = [0, 0, 0], rotX = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  g.rotateX(rotX);
  g.translate(...at);
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// `lo`: Low quality, where only what gives a station its outline keeps round edges.
const rod = (top, foot, h, sides) => new THREE.CylinderGeometry(top, foot, h, sides).translate(0, h / 2, 0);
const plate = (w, h, d, r, lo) => (lo ? new THREE.BoxGeometry(w, h, d) : roundedBox(w, h, d, r, 1));

export function bodyGeometry(lo) {
  const parts = [
    tinted(new THREE.BoxGeometry(W - 0.05, 0.05, W - 0.05), P.plastic_charcoal, [0, 0.055, 0]),
    tinted(plate(0.44, 0.035, 0.24, 0.015, lo), P.plastic_white, [0, SHELF_Y, 0.1]),
    tinted(new THREE.BoxGeometry(0.32, 0.02, 0.1), P.plastic_charcoal, [0, SHELF_Y + 0.026, 0.13]),
    tinted(rod(0.045, 0.06, 0.14, lo ? 6 : 10), P.plastic_grey, [0, SHELF_Y, -0.05]),
    tinted(roundedBox(0.54, 0.39, 0.18, 0.07, lo ? 1 : 2), P.plastic_white, [0, HEAD_Y, HEAD_Z], TILT),
    tinted(new THREE.BoxGeometry(0.47, 0.32, 0.02), P.screen_off, [0, HEAD_Y + 0.0135, HEAD_Z + 0.085], TILT),
    tinted(rod(0.012, 0.014, 0.09, lo ? 3 : 6), P.plastic_grey, [0, HEAD_Y + 0.185, HEAD_Z - 0.03]),
  ];
  for (const x of [-0.18, 0.18]) for (const z of [-0.17, 0.17]) parts.push(tinted(rod(0.035, 0.035, 0.05, lo ? 4 : 8), P.plastic_grey, [x, 0, z]));
  return mergeGeometries(parts, false);
}
// What wears the function's color: the base, its post and the ears.
export function trimGeometry(lo) {
  const parts = [
    tinted(plate(W, 0.05, W, 0.024, lo), '#ffffff', [0, 0.1, 0]),
    tinted(lo ? rod(0.08, 0.15, 0.39, 8) : roundedCylinder(0.08, 0.15, 0.39, 0.02, 12), '#ffffff', [0, 0.11, -0.05]),
  ];
  for (const s of [-1, 1]) parts.push(tinted(plate(0.06, 0.16, 0.1, 0.025, lo), '#ffffff', [s * 0.28, HEAD_Y, HEAD_Z]));
  return mergeGeometries(parts, false);
}
// The corners of a station's face, and where each of them is on its function's tile of the screen
// (screens.js: `tiles` across and down, whose canvas runs top-down).
const CORNERS = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => new THREE.Vector3(x * FACE[0] / 2, y * FACE[1] / 2, 0)
  .applyAxisAngle(new THREE.Vector3(1, 0, 0), TILT).add(new THREE.Vector3(0, HEAD_Y + 0.0155, HEAD_Z + 0.0985)));
function facesGeometry(most) {
  const g = new THREE.BufferGeometry(), index = [];
  for (let i = 0; i < most; i++) index.push(...[0, 3, 1, 3, 2, 1].map((k) => k + i * 4));
  g.setIndex(index);
  // The normals only make it take the same shader as the desks' screens.
  for (const [name, n] of [['position', 3], ['uv', 2], ['normal', 3]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(most * 4 * n), n).setUsage(THREE.DynamicDrawUsage));
  return g;
}

const GAP_S = 0.16;          // from one agent switching on (or off) to the next
const POP_S = 0.45, WAKE_S = 0.35, SINK_S = 0.3;
const TURN_RATE = 7;         // how fast they come round when the view turns
const GLANCE_S = 11;         // from one look over at a station to the next
const LOOK_S = 0.12;         // from one look at who is coming to the next
const LATER = 3;             // frames from new furniture to where the stations stand among it
const BACK_S = 0.8;          // how long its place stays clear before a station that ducked is back
const TOP_M = 1.2;           // metres: a station's height, with the ball over its screen
const pop = (k) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;
const HALF_TURN = Math.PI, QUARTER = Math.PI / 2;

// view(): which of its four views the camera shows (0 to 3). people(): everyone on the floor, as givesWay()
// takes them. puff(x, z): dust on the floor. glance(x, z): somebody near looks over. passing(x, z, h): over 0
// while a scene's camera is about to fly right by something h metres tall there (swoop.js): stations duck.
export function createAgents({ office, parent, screens, low = () => false, view = () => 0, people = () => [], puff = () => {}, glance = () => {}, passing = () => 0 }) {
  const group = new THREE.Group();
  group.name = 'agents';
  parent.add(group);
  const white = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  let parts = null, plan = [], planKey = '', first = true, clock = 0, count = 0, lastStage = null, board = null, size = 1, warming = false;
  let places = new Map(), sitters = new Set(), lookIn = GLANCE_S, looked = 0, wayIn = 0;
  // The furniture has changed: the state to go by and the frames until the search for new places starts, and that
  // search: { key (what it is for), floor (what planStations takes), steps }.
  let later = null, making = null;
  // place id -> { place, desk, fn, k (0..1 there), wake, wait, going, turn, clear (s its place stays clear), duck (0..1) }
  const units = new Map();

  const tell = (phase, fn) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hitl:agents', { detail: { phase, fn, running: [...units.values()].filter((u) => !u.going && (u.k || phase === 'here')).length } }));
  };

  function build(lo) {
    for (const m of group.children.slice()) { m.removeFromParent(); m.geometry.dispose(); m.dispose?.(); }
    const most = MOST * 2;      // those that go and those that come share the floor for a moment
    // Every part has a color per station, even one that stays white: they share one shader then.
    const inst = (geo, n, shadow = false) => {
      const m = new THREE.InstancedMesh(geo, white, n);
      for (let i = 0; i < n; i++) m.setColorAt(i, c.set('#ffffff'));
      m.count = 0;
      m.castShadow = m.receiveShadow = shadow;
      group.add(m);
      return m;
    };
    parts = {
      lo, most,
      // On Low they cast no shadow: in some offices nothing else instanced does, so it takes shaders of its own.
      body: inst(bodyGeometry(lo), most, !lo),
      trim: inst(trimGeometry(lo), most),
      arm: inst(tinted(new THREE.BoxGeometry(0.045, 0.045, 0.17), P.plastic_grey), most * 2),
      ball: inst(tinted(new THREE.SphereGeometry(0.04, lo ? 6 : 10, lo ? 4 : 6), '#ffffff'), most),
      faces: new THREE.Mesh(facesGeometry(most), screens.agentsMaterial()),
    };
    parts.faces.name = 'faces';
    parts.faces.visible = false;
    group.add(parts.faces);
    for (const m of group.children) { m.frustumCulled = false; m.userData.dynamic = true; }
    for (const m of [parts.ball, parts.faces]) m.userData.noAO = true;
    // Drawn once at no size while the office loads, so the first station to come up compiles no shader.
    const { body } = parts, left = new Set(body.castShadow ? ['view', 'shadow'] : ['view']);
    const drew = (pass) => () => { left.delete(pass); if (!left.size) warming = false; };
    warming = true;
    body.setMatrixAt(0, m2.makeScale(0, 0, 0));
    body.count = 1;
    body.onAfterRender = drew('view');
    body.onAfterShadow = drew('shadow');
  }

  // Points along what is written on each whiteboard.
  const boards = () => [...office.placed.values()].filter((e) => e.itemId.startsWith('whiteboard')).flatMap((e) => {
    const t = e.target, along = [Math.cos(t.rotY), -Math.sin(t.rotY)];
    return [-0.5, 0, 0.5].map((m) => ({ x: t.x + along[0] * m, z: t.z + along[1] * m }));
  });

  // Works out the stations again where the furniture has changed. now: at once; else false until `making` is done.
  function replan(now) {
    const cur = office.current, rects = office.obstacles().filter((o) => o.by !== 'prop' && o.by !== 'floor');
    const key = `${cur.stage}|${rects.map((r) => [r.x0, r.x1, r.z0, r.z1].map((v) => v.toFixed(2)).join()).join('|')}`;
    if (key === planKey) return true;
    const z = cur.zones, floor = () => ({
      L: cur.L, nav: office.furnitureNav(), rects, door: z.door, keep: [z.coffee, z.whiteboard, ...(z.lounge ?? [])].filter(Boolean),
      seats: cur.desks.map((d) => d.seat), boards: boards(), most: MOST + ROW_MAX, size,
    });
    if (now) { plan = planStations(floor()); planKey = key; return true; }
    if (making?.key !== key) making = { key, floor, steps: null };
    return false;
  }
  // One step of it a frame, and not in the frames in which the furniture itself is built.
  function makePlan() {
    if (--later.frames > 0) return;
    making.steps ??= planning(making.floor());
    const { done, value } = making.steps.next();
    if (!done) return;
    const { state } = later;
    plan = value; planKey = making.key;
    later = making = null;
    sync(state);
  }

  // afresh: another company than last time, whose agents are there from the start.
  function sync(state, afresh = false) {
    if (!office.current) return;
    const stage = office.current, had = units.size;
    if (afresh || lastStage !== stage.stage) { units.clear(); places = new Map(); lastStage = stage.stage; first = true; size = SIZE[stage.stage] ?? 1; }
    const keys = agentKeys(state.automation);
    count = keys.length;
    if (board !== keys.join()) { board = keys.join(); office.setAgentsOnline(FNS.map((fn) => [FN_COLOR[fn], keys.filter((k) => k.startsWith(fn)).length])); }
    if (!keys.length && !units.size) {
      if (had) { tell('here', null); block(); }
      first = false;
      return;
    }
    if (!replan(first)) { later = { state, frames: later?.frames ?? LATER }; return; }
    later = making = null;
    screens.setAgentsRed(!!state.outage);
    sitters = new Set(seatsOf(state, office.deskById).values());
    const desks = stage.desks.filter((d) => !sitters.has(d.id));
    // Staged props (a printer, a stack of pizza) come and go: they only take the places they stand on. Nor does a
    // station come up where somebody is.
    const here = first ? [] : people(), inWay = (p) => !units.has(p.id) && here.some((q) => givesWay(p, q, view()));
    const free = plan.filter((p) => !office.propFloor.some((o) => meets(p.rect, o, 0.05)) && !inWay(p));
    places = assignPlaces(keys, [...desks.map((d) => `desk:${d.id}`), ...free.map((p) => p.id)], places);
    const spots = new Map(free.map((p) => [p.id, p])), want = new Map([...places].map(([k, id]) => [id, k.split(':')[0]]));
    let coming = 0, leaving = 0;
    for (const [id, u] of [...units].reverse()) if (want.get(id) !== u.fn && !u.going) { u.going = true; u.wait = first ? 0 : leaving++ * GAP_S; }
    for (const [id, fn] of want) {
      const u = units.get(id);
      if (u?.fn === fn) { u.going = false; continue; }
      units.set(id, { place: spots.get(id) ?? null, desk: id.startsWith('desk:') ? id.slice(5) : null, fn, k: first ? 1 : 0, wake: first ? 1 : 0, wait: first ? 0 : coming++ * GAP_S, going: false, turn: view() * QUARTER, clear: BACK_S, duck: 0 });
    }
    if (first) {
      for (const [id, u] of units) if (u.going) units.delete(id);
      makeWay(0);
      for (const u of units.values()) if (u.clear < BACK_S) u.duck = 1;
      tell('here', null);
    }
    first = false;
    block();
  }

  function block() {
    office.setAgentFloor([...units.values()].filter((u) => u.place && !u.going).map((u) => u.place.rect));
  }
  // Which stations somebody, or a staged prop, needs out of the way now.
  function makeWay(dt) {
    const who = people();
    for (const u of units.values()) {
      if (!u.place) continue;
      const busy = office.propFloor.some((o) => meets(u.place.rect, o, 0.05)) || who.some((q) => givesWay(u.place, q, view()));
      u.clear = busy ? 0 : Math.min(BACK_S, u.clear + dt);
    }
  }

  const m = new THREE.Matrix4(), m2 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), at = new THREE.Vector3(), scale = new THREE.Vector3(), c = new THREE.Color();
  // dt: real seconds, for coming and going; simDt: seconds the office lives through, for the work.
  function update(dt, simDt) {
    if (parts?.lo !== low()) build(low());
    if (later) makePlan();
    if (!units.size && (warming || !parts.body.count)) return;
    clock += simDt;
    look(simDt);
    if ((wayIn += dt) >= LOOK_S) { makeWay(wayIn); wayIn = 0; }
    let n = 0, arms = 0;
    const toward = view() * QUARTER, still = parts.lo, tiles = screens.agentTiles, faces = parts.faces.geometry.attributes;
    let lit = 0;
    for (const [id, u] of units) {
      if (u.wait > 0) u.wait -= dt;
      else if (u.going) {
        if (!u.told) { u.told = true; if (u.k) tell('out', u.fn); }
        u.wake = Math.max(0, u.wake - dt / WAKE_S);
        if (!u.wake) u.k = u.place ? Math.max(0, u.k - dt / SINK_S) : 0;
        if (!u.k) { units.delete(id); if (u.desk) freed(u.desk); continue; }
      } else if (!u.k && u.clear < BACK_S) {
        // Its place is taken for the moment: it comes when they have gone.
      } else if (u.k < 1) {
        const came = !u.k;
        u.k = u.place ? Math.min(1, u.k + dt / POP_S) : 1;
        if (u.desk) office.setDeskScreen(u.desk, screens.agentMaterial(u.fn));
        if (came) { tell(u.desk ? 'desk' : 'in', u.fn); if (u.place) { puff(u.place.x, u.place.z); glance(u.place.x, u.place.z); } }
      } else if (u.wake < 1) u.wake = Math.min(1, u.wake + dt / WAKE_S);
      if (!u.going) u.told = false;
      // Every screen faces the camera, whichever way the view is turned.
      const left = ((toward - u.turn + HALF_TURN) % (2 * HALF_TURN) + 2 * HALF_TURN) % (2 * HALF_TURN) - HALF_TURN;
      u.turn += left * (1 - Math.exp(-dt * TURN_RATE));
      if (u.place && passing(u.place.x, u.place.z, TOP_M) > 0.02) u.clear = 0;
      const down = u.clear < BACK_S;
      u.duck = down ? Math.min(1, u.duck + dt / SINK_S) : Math.max(0, u.duck - dt / POP_S);
      if (!u.place || !u.k || u.duck === 1 || n >= parts.most) continue;
      const s = (u.going ? u.k : pop(u.k)) * (down ? 1 - u.duck : pop(1 - u.duck)) * size, beat = clock * 9 + n * 2.1;
      const nod = still ? 0 : Math.sin(clock * 1.3 + n) * 0.006;
      m.compose(at.set(u.place.x, nod * u.wake, u.place.z), q.setFromEuler(e.set(0, u.place.yaw + u.turn, 0)), scale.set(s, s * (2 - s / size), s));
      parts.body.setMatrixAt(n, m);
      parts.trim.setMatrixAt(n, m);
      parts.trim.setColorAt(n, c.set(FN_COLOR[u.fn]));
      for (const side of [-1, 1]) {
        const press = still || !u.wake ? 0 : Math.max(0, Math.sin(beat + side * 1.4)) * 0.028;
        m2.compose(at.set(side * 0.1, SHELF_Y + 0.055 + press, 0.05), q.setFromEuler(e.set(0.12, side * -0.12, 0)), scale.set(1, 1, 1));
        parts.arm.setMatrixAt(arms++, m2.premultiply(m));
      }
      m2.makeTranslation(0, HEAD_Y + 0.295, HEAD_Z - 0.03).premultiply(m);
      parts.ball.setMatrixAt(n, m2);
      const glow = still ? 1 : 0.75 + 0.35 * Math.sin(clock * 2.6 + n * 0.9);
      parts.ball.setColorAt(n, c.set(FN_COLOR[u.fn]).multiplyScalar(0.25 + 1.3 * u.wake * glow));
      if (u.wake > 0) {
        const tile = FNS.indexOf(u.fn), tx = tile % tiles[0], ty = Math.floor(tile / tiles[0]);
        CORNERS.forEach((p, i) => {
          // It switches on as an old tube does: a line that opens.
          at.set(p.x, HEAD_Y + (p.y - HEAD_Y) * u.wake, p.z).applyMatrix4(m);
          faces.position.setXYZ(lit * 4 + i, at.x, at.y, at.z);
          faces.uv.setXY(lit * 4 + i, (tx + (p.x > 0 ? 1 : 0)) / tiles[0], (ty + (i < 2 ? 0 : 1)) / tiles[1]);
        });
        lit++;
      }
      n++;
    }
    const show = (mesh, k) => { mesh.count = k; mesh.visible = k > 0; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; };
    show(parts.body, n); show(parts.trim, n); show(parts.arm, arms); show(parts.ball, n);
    parts.body.boundingSphere = null;      // for raycasts: worked out again from where they are now
    parts.faces.visible = lit > 0;
    parts.faces.geometry.setDrawRange(0, lit * 6);
    faces.position.needsUpdate = faces.uv.needsUpdate = true;
  }

  // Now and then somebody looks over at the next one.
  function look(dt) {
    lookIn -= dt;
    if (lookIn > 0) return;
    lookIn = GLANCE_S;
    const up = [...units.values()].filter((u) => u.place && !u.going && u.k === 1 && !u.duck);
    if (up.length) { const p = up[(looked += 7) % up.length].place; glance(p.x, p.z); }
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

  return {
    sync, update, deskScreen, group, people,
    get count() { return count; },
    // What draws the stations, or null when none is up (for checks on what hides somebody).
    get bodies() { return units.size && parts?.body.count ? parts.body : null; },
    get size() { return size; },
    // The floor of every station that is up: one that has ducked is no wall.
    get standing() { return [...units.values()].filter((u) => u.place && !u.going && u.k > 0.5 && u.duck < 0.5).map((u) => u.place.rect); },
    get units() { return [...units].map(([id, u]) => ({ id, fn: u.fn, x: u.place?.x, z: u.place?.z, k: u.k, duck: u.duck, going: u.going })); },
  };
}
