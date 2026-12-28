// Stage shells (floor, walls, windows, door) in meters, origin at the floor center. The two back
// walls are at x = -W/2 and z = -D/2; the camera looks at them from +x, +z. Everything inside the
// room comes from office.placed on a 1 m tile grid: tile (0, 0) is the back corner, tile x runs
// along world +x and tile y along world +z.

import { ITEMS } from '../data/items.js';
import { OFFICE_STAGES, officeShape } from '../data/office.js';

const PI = Math.PI;

function stage0() {
  const W = 9, D = 7;
  return {
    name: 'Garage', W, D, wallH: 2.5,
    floor: 'concrete', wall: 'block',
    openings: [
      { wall: 'x', at: -1.0, width: 2.6, bottom: 0, top: 2.1, kind: 'garage' },
      { wall: 'z', at: 1.5, width: 1.6, bottom: 1.05, top: 2.35, kind: 'window' },
      { wall: 'px', at: 0.5, width: 1.6, bottom: 1.05, top: 2.35, kind: 'window' },
    ],
    door: { x: 4, y: 6 },
    blocked: [[8, 0]],
    lights: [{ x: -1.5, z: 0.5 }, { x: 2.0, z: -1.5 }, { x: 1.5, z: 2.0 }],
  };
}

function stage1() {
  const W = 15, D = 12;
  return {
    name: 'Office Floor', W, D, wallH: 2.6,
    floor: 'carpet', wall: 'cream',
    openings: [
      { wall: 'z', at: -5.0, width: 1.6, bottom: 1.0, top: 2.3, kind: 'window' },
      { wall: 'z', at: 0.0, width: 1.6, bottom: 1.25, top: 2.45, kind: 'window' },
      { wall: 'z', at: 4.5, width: 1.6, bottom: 1.25, top: 2.45, kind: 'window' },
      { wall: 'x', at: -2.5, width: 1.6, bottom: 1.0, top: 2.3, kind: 'window' },
      { wall: 'x', at: 2.5, width: 1.6, bottom: 1.0, top: 2.3, kind: 'window' },
      { wall: 'px', at: -2.5, width: 1.6, bottom: 1.0, top: 2.3, kind: 'window' },
      { wall: 'px', at: 2.5, width: 1.6, bottom: 1.0, top: 2.3, kind: 'window' },
      { wall: 'pz', at: -3.5, width: 1.6, bottom: 1.0, top: 2.3, kind: 'window' },
      { wall: 'pz', at: 3.5, width: 1.6, bottom: 1.0, top: 2.3, kind: 'window' },
    ],
    door: { x: 7, y: 11 },
    blocked: [[5, 4], [9, 4], [5, 8], [9, 8]],
    lights: [{ x: -4.5, z: -3.0 }, { x: 0, z: -3.0 }, { x: 4.5, z: -3.0 }, { x: -4.5, z: 2.5 }, { x: 0, z: 2.5 }, { x: 4.5, z: 2.5 }],
  };
}

function stage2() {
  const W = 21, D = 16;
  return {
    name: 'HQ Building', W, D, wallH: 2.8,
    floor: 'twotone', wall: 'sage', split: -4.5,
    openings: [
      { wall: 'z', at: -7.5, width: 2.4, bottom: 1.0, top: 2.5, kind: 'window', wide: true },
      { wall: 'z', at: -1.5, width: 2.4, bottom: 1.3, top: 2.6, kind: 'window', wide: true },
      { wall: 'z', at: 4.5, width: 2.4, bottom: 1.3, top: 2.6, kind: 'window', wide: true },
      { wall: 'x', at: -4.0, width: 2.4, bottom: 1.0, top: 2.5, kind: 'window', wide: true },
      { wall: 'x', at: 1.5, width: 2.4, bottom: 1.0, top: 2.5, kind: 'window', wide: true },
      { wall: 'px', at: -4, width: 2.4, bottom: 1.0, top: 2.5, kind: 'window', wide: true },
      { wall: 'px', at: 3, width: 2.4, bottom: 1.0, top: 2.5, kind: 'window', wide: true },
      { wall: 'x', at: 5.5, width: 2.4, bottom: 1.0, top: 2.5, kind: 'window', wide: true },
      { wall: 'pz', at: -5, width: 2.4, bottom: 1.0, top: 2.5, kind: 'window', wide: true },
      { wall: 'pz', at: 5, width: 2.4, bottom: 1.0, top: 2.5, kind: 'window', wide: true },
    ],
    door: { x: 10, y: 15 },
    blocked: [[6, 5], [14, 5], [6, 10], [14, 10]],
    lights: [{ x: -6, z: -4 }, { x: 0, z: -4 }, { x: 6, z: -4 }, { x: -6, z: 3 }, { x: 0, z: 3 }, { x: 6, z: 3 }],
  };
}

export const STAGES = [stage0(), stage1(), stage2()];

export function stageLayout(stage, expansion = 0) {
  if (stage === 2 && expansion > 0 && OFFICE_STAGES[2]?.expansions?.[expansion - 1]) return hqExpanded(expansion);
  const L = STAGES[Math.max(0, Math.min(STAGES.length - 1, stage | 0))];
  const data = OFFICE_STAGES[stage]?.grid;
  const grid = { w: data?.w ?? L.W, h: data?.h ?? L.D };
  const door = OFFICE_STAGES[stage]?.door ?? L.door;
  return {
    ...L, grid, door, doorWorld: tileCenter(L, door.x, door.y), openings: withDoor(L, grid, door),
    blocked: OFFICE_STAGES[stage]?.blocked ?? L.blocked ?? [],
    extras: {},
  };
}

// The HQ after expansion steps. Everything is placed by tile, so the original part of the floor keeps
// its windows, floor split and pillars. extras describes what the shell adds for each step:
//   seams:   floor threshold strips where an old wall stood ({ axis: 'x'|'z', at, from, to }, world m)
//   columns: pilasters left at the ends of a removed wall
//   decks:   decking areas (the roof terrace) with a glass rail on their outer edges
//   annex:   the new wing's floor rectangle
function hqExpanded(expansion) {
  const base = STAGES[2];
  const shape = officeShape(2, expansion);
  const W = shape.grid.w, D = shape.grid.h;
  const X = (tx) => -W / 2 + tx;           // world x of a tile edge
  const Z = (ty) => -D / 2 + ty;
  const zones = shape.zones ?? [];
  const terrace = zones.find((z) => z.id === 'terrace');
  const annex = zones.find((z) => z.id === 'annex');
  const win = (wall, at) => ({ wall, at, width: 2.4, bottom: wall === 'z' ? 1.3 : 1.0, top: wall === 'z' ? 2.6 : 2.5, kind: 'window', wide: true });
  const openings = [];
  // Back wall along x: a window every 6 tiles across the indoor part; the terrace span is open rail.
  const indoorW = terrace ? terrace.x0 : W;
  for (let t = 3; t + 1.2 <= indoorW - 0.6; t += 6) openings.push(win('z', X(t)));
  if (terrace) openings.push({ wall: 'z', at: X((terrace.x0 + terrace.x1 + 1) / 2), width: terrace.x1 + 1 - terrace.x0, bottom: 0, top: base.wallH, kind: 'rail' });
  // Left wall along z: the original windows, then one more per annex bay.
  for (const t of [4, 9.5, 13.5]) openings.push(win('x', Z(t)));
  if (annex) for (let t = annex.y0 + 3; t < D - 1; t += 5) openings.push(win('x', Z(t)));
  // Right wall: rail beside the terrace, wall with windows elsewhere.
  if (terrace) {
    openings.push({ wall: 'px', at: Z((terrace.y0 + terrace.y1 + 1) / 2), width: terrace.y1 + 1 - terrace.y0, bottom: 0, top: base.wallH, kind: 'rail' });
    if (annex) openings.push(win('px', Z((annex.y0 + D) / 2)));
  } else {
    for (const t of [4, 11]) openings.push(win('px', Z(t)));
  }
  // Front wall: windows spread between the corners, clear of the door.
  for (let t = 5.5; t < W - 2; t += 10) openings.push(win('pz', X(t)));
  const grid = { w: W, h: D };
  const door = shape.door;
  const L0 = { ...base, W, D, split: X(6), openings };
  // Interior lights: the renderer has six, spread evenly over the indoor floor.
  const lights = [];
  const rows = 2, cols = 3;
  for (let i = 0; i < cols; i++) for (let k = 0; k < rows; k++) lights.push({ x: X(indoorW * (i + 0.5) / cols), z: Z(D * (k + 0.5) / rows) });
  const extras = { seams: [], columns: [], decks: [], annex: null };
  // Knock-through: the old right wall line at tile 21, now open floor.
  extras.seams.push({ axis: 'x', at: X(21), from: Z(0), to: Z(16) });
  extras.columns.push({ x: X(21), z: Z(0) + 0.12 }, { x: X(21), z: Z(16) - 0.12 });
  if (terrace) {
    extras.decks.push({ x0: X(terrace.x0), x1: X(terrace.x1 + 1), z0: Z(terrace.y0), z1: Z(terrace.y1 + 1) });
    extras.seams.push({ axis: 'x', at: X(terrace.x0), from: Z(terrace.y0), to: Z(terrace.y1 + 1) });
  }
  if (annex) {
    extras.annex = { x0: X(annex.x0), x1: X(annex.x1 + 1), z0: Z(annex.y0), z1: Z(annex.y1 + 1) };
    extras.seams.push({ axis: 'z', at: Z(16), from: X(0), to: X(W) });
    extras.columns.push({ x: X(0) + 0.12, z: Z(16) }, { x: X(W) - 0.12, z: Z(16) });
  }
  return {
    ...L0, name: base.name, grid, door, doorWorld: tileCenter(L0, door.x, door.y), openings: withDoor(L0, grid, door),
    blocked: shape.blocked, lights, extras, expansion,
  };
}

// The door opening goes in whichever wall the door tile touches; windows it would overlap are dropped.
function withDoor(L, grid, door) {
  const c = tileCenter(L, door.x, door.y);
  const wall = door.y >= grid.h - 1 ? 'pz' : door.y <= 0 ? 'z' : door.x <= 0 ? 'x' : 'px';
  const at = wall === 'pz' || wall === 'z' ? c.x : c.z;
  const d = { wall, at, width: 1.2, bottom: 0, top: 2.1, kind: 'door' };
  const keep = L.openings.filter((o) => o.wall !== wall || Math.abs(o.at - at) > (o.width + d.width) / 2 + 0.1);
  return [...keep, d];
}

// Whether two stretches of back wall ({ wall, a, b }) overlap.
export const spansMeet = (p, q) => p.wall === q.wall && p.a < q.b && q.a < p.b;

// Footprints the renderer falls back on when ITEMS has none.
const FOOTPRINTS = {
  desk: { w: 1, h: 2 }, meeting_table: { w: 3, h: 2 }, whiteboard: { w: 2, h: 1 }, water_cooler: { w: 2, h: 1 },
  plant: { w: 1, h: 1 }, bookshelf: { w: 2, h: 1 },
  espresso: { w: 2, h: 1 }, plant_wall: { w: 2, h: 1 }, nap_pod: { w: 1, h: 2 }, arcade: { w: 1, h: 1 },
  standing_desk: { w: 2, h: 1 }, trophy_case: { w: 2, h: 1 }, server_rack: { w: 2, h: 1 }, library: { w: 2, h: 2 },
  monitoring_wall: { w: 3, h: 1 }, whiteboard_wall: { w: 3, h: 1 },
  couch: { w: 2, h: 1 }, ping_pong_table: { w: 2, h: 1 }, ping_pong: { w: 2, h: 1 }, foosball: { w: 1, h: 1 },
  ambition_piece: { w: 2, h: 2 },
};

export function footprint(itemId, rot = 0) {
  const f = ITEMS[itemId]?.footprint ?? FOOTPRINTS[itemId] ?? { w: 1, h: 1 };
  return rot % 2 ? { w: f.h, h: f.w } : { w: f.w, h: f.h };
}

export function tileCenter(L, tx, ty) {
  return { x: -L.W / 2 + tx + 0.5, z: -L.D / 2 + ty + 0.5 };
}

export function worldToTile(L, x, z) {
  return { x: Math.floor(x + L.W / 2), y: Math.floor(z + L.D / 2) };
}

// World transform of a placed item: its footprint center, and a yaw that turns the model's +Z
// front toward +y at rot 0, -x at rot 1, -y at rot 2, +x at rot 3 (the sim's rotation: local
// cell (lx, ly) goes to (h-1-ly, lx) at rot 1).
export function placedTransform(L, p) {
  const f = footprint(p.itemId, p.rot ?? 0);
  return { x: -L.W / 2 + p.x + f.w / 2, z: -L.D / 2 + p.y + f.h / 2, rotY: -(p.rot ?? 0) * PI / 2, w: f.w, h: f.h };
}

// Nav grid over the floor. Obstacles are axis-aligned rects { x0, z0, x1, z1 } in meters, with an
// optional margin: a cell is blocked when its centre is within that of one (NAV_MARGIN by default).
const NEAR_COST = 3;   // extra cost of a cell inside a soft clearance (one cell's move costs 1)
// A free cell in a gap narrower than a body (furniture on both sides, across x or across z) costs
// a walker this much more again, so a route squeezes through one only when going round is long.
const PINCH_W = 0.45;
const PINCH_COST = 8;
// In a second search for a walk that squeezes past furniture, the extra cost of a cell nearer than
// HEAD_ROOM to it, and how much longer than the first way the way round may be.
const TIGHT_COST = 3, ROUND_MAX = 1.5;
const NAV_MARGIN = 0.12;
const SHUN_COST = 6;   // extra cost of a cell on floor that people had rather go round
// A window sill's reach into the room past the wall's inner face (office.js SILL_Z and its depth), and
// the height under which a walking head reaches it.
const SILL_IN = 0.15, HEAD_TOP = 1.2;
// Room a walking head needs from furniture: its radius and a little more.
const HEAD_ROOM = 0.24;
// Each low window's sill as a rect along its wall, with the sill's overhang past the opening.
function sillRects(L) {
  const w = L.W / 2, d = L.D / 2;
  return (L.openings ?? []).filter((o) => o.kind === 'window' && o.bottom < HEAD_TOP).map((o) => {
    const a = o.at - o.width / 2 - 0.07, b = o.at + o.width / 2 + 0.07;
    if (o.wall === 'x') return { x0: -w, x1: -w + SILL_IN, z0: a, z1: b };
    if (o.wall === 'px') return { x0: w - SILL_IN, x1: w, z0: a, z1: b };
    if (o.wall === 'z') return { x0: a, x1: b, z0: -d, z1: -d + SILL_IN };
    return { x0: a, x1: b, z0: d - SILL_IN, z1: d };
  });
}
// Who sits where: staff id -> desk id, or null. Seats follow the sim's staff.deskId; without the field, staff[i]
// takes the i-th desk in office.placed. isDesk(id): whether that desk stands in the office.
export function seatsOf(state, isDesk) {
  const desks = (state.office?.placed ?? []).filter((p) => isDesk(p.id)).map((p) => p.id);
  let k = 0;
  return new Map((state.staff ?? []).map((s) => [s.id, 'deskId' in s ? (s.deskId && isDesk(s.deskId) ? s.deskId : null) : desks[k++] ?? null]));
}
// How far it is from a point along a walk path, in metres.
export function pathLength(from, path) {
  let n = 0, at = from;
  for (const q of path ?? []) { n += Math.hypot(q.x - at.x, q.z - at.z); at = q; }
  return n;
}
// shun: rects of free floor that a way only crosses when going round is long.
export function createNav(L, obstacles, cell = 0.35, { shun = [] } = {}) {
  const nx = Math.ceil(L.W / cell), nz = Math.ceil(L.D / cell);
  const blocked = new Uint8Array(nx * nz), shunned = shun.length ? new Uint8Array(nx * nz) : null;
  const inRect = (x, z) => (r) => { const m = r.margin ?? NAV_MARGIN; return x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m; };
  const ix = (x) => Math.floor((x + L.W / 2) / cell);
  const iz = (z) => Math.floor((z + L.D / 2) / cell);
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const x = -L.W / 2 + (i + 0.5) * cell, z = -L.D / 2 + (k + 0.5) * cell;
      const edge = x < -L.W / 2 + 0.35 || z < -L.D / 2 + 0.35 || x > L.W / 2 - 0.2 || z > L.D / 2 - 0.2;
      if (edge || obstacles.some(inRect(x, z))) blocked[i + k * nx] = 1;
      else if (shunned && shun.some(inRect(x, z))) shunned[i + k * nx] = 1;
    }
  }
  const N0 = nx * nz, grid0 = blocked;
  const center = (i, k) => ({ x: -L.W / 2 + (i + 0.5) * cell, z: -L.D / 2 + (k + 0.5) * cell });

  // Free cells in a gap narrower than PINCH_W: the clear span through the cell's centre, across x
  // between the nearest furniture (or wall) on each side, or across z, is below it.
  let pinch = null;
  function pinched() {
    if (pinch) return pinch;
    pinch = new Uint8Array(nx * nz);
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      if (grid0[i + k * nx]) continue;
      const { x, z } = center(i, k);
      let l = x + L.W / 2, r = L.W / 2 - x, u = z + L.D / 2, d = L.D / 2 - z;
      for (const o of obstacles) {
        if (z > o.z0 && z < o.z1) { if (o.x1 <= x) l = Math.min(l, x - o.x1); else if (o.x0 >= x) r = Math.min(r, o.x0 - x); }
        if (x > o.x0 && x < o.x1) { if (o.z1 <= z) u = Math.min(u, z - o.z1); else if (o.z0 >= z) d = Math.min(d, o.z0 - z); }
      }
      if (l + r < PINCH_W || u + d < PINCH_W) pinch[i + k * nx] = 1;
    }
    return pinch;
  }

  // The grid with every blocked cell grown by `clear` metres, for something wider than one person.
  const grown = new Map();
  function gridFor(clear) {
    const d = Math.round(clear / cell);
    if (d <= 0) return blocked;
    if (grown.has(d)) return grown.get(d);
    const out = new Uint8Array(N0);
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      if (!blocked[i + k * nx]) continue;
      for (let a = Math.max(0, i - d); a <= Math.min(nx - 1, i + d); a++) for (let b = Math.max(0, k - d); b <= Math.min(nz - 1, k + d); b++) out[a + b * nx] = 1;
    }
    grown.set(d, out);
    return out;
  }

  // With a point `p`, the free cell whose center is nearest p, from the first ring round (i, k) that
  // has one and the ring after (a corner of one ring can lie further off than a side of the next);
  // without, the first free cell found. A cell must be free in `also` too, when given.
  function nearestFree(i, k, blocked = grid0, p = null, also = null) {
    let best = null, bestD = Infinity, stop = Infinity;
    for (let r = 0; r < Math.max(nx, nz) && r <= stop; r++) {
      for (let di = -r; di <= r; di++) {
        for (let dk = -r; dk <= r; dk++) {
          if (Math.max(Math.abs(di), Math.abs(dk)) !== r) continue;
          const a = i + di, b = k + dk;
          if (a < 0 || b < 0 || a >= nx || b >= nz || blocked[a + b * nx] || also?.[a + b * nx]) continue;
          if (!p) return [a, b];
          const c = center(a, b), d = Math.hypot(c.x - p.x, c.z - p.z);
          if (d < bestD) { best = [a, b]; bestD = d; }
          stop = Math.min(stop, r + 1);
        }
      }
    }
    return best ?? [i, k];
  }

  // A* on the grid with 8-way moves between two cells. Returns the cell each was reached from
  // (came) and whether the goal was reached; a failed search leaves `closed` holding every cell the
  // start can reach.
  function search(si, sk, gi, gk, blocked, near, tightCells = null) {
    const N = nx * nz;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const start = si + sk * nx, goal = gi + gk * nx;
    const open = [start];
    const inOpen = new Uint8Array(N);
    const closed = new Uint8Array(N);
    // Each open cell's straight distance to the goal, and its cost so far plus that distance.
    const h = new Float64Array(N), f = new Float64Array(N);
    const reach = (n) => { h[n] = Math.hypot((n % nx) - gi, Math.floor(n / nx) - gk); };
    g[start] = 0;
    reach(start);
    f[start] = h[start];
    inOpen[start] = 1;
    while (open.length) {
      let bi = 0, least = f[open[0]];
      for (let j = 1; j < open.length; j++) { const fj = f[open[j]]; if (fj < least) { least = fj; bi = j; } }
      const cur = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      inOpen[cur] = 0;
      if (cur === goal) break;
      closed[cur] = 1;
      const ci = cur % nx, ck = Math.floor(cur / nx);
      for (let di = -1; di <= 1; di++) {
        for (let dk = -1; dk <= 1; dk++) {
          if (!di && !dk) continue;
          const a = ci + di, b = ck + dk;
          if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
          const n = a + b * nx;
          if (blocked[n] || closed[n]) continue;
          if (di && dk && (blocked[ci + di + ck * nx] || blocked[ci + (ck + dk) * nx])) continue;
          const cost = g[cur] + (di && dk ? Math.SQRT2 : 1) + (near?.[n] ? NEAR_COST + (pinched()[n] ? PINCH_COST : 0) : 0) + (tightCells?.[n] ? TIGHT_COST : 0) + (shunned?.[n] ? SHUN_COST : 0);
          if (cost < g[n]) {
            g[n] = cost;
            came[n] = cur;
            if (!inOpen[n]) { open.push(n); inOpen[n] = 1; reach(n); }
            f[n] = g[n] + h[n];
          }
        }
      }
    }
    return { came, closed, found: start === goal || came[goal] !== -1 };
  }

  // The cell of `region` (a mask) nearest to a world point, or -1 when the region is empty.
  function nearestIn(region, x, z) {
    let best = -1, bd = Infinity;
    for (let n = 0; n < region.length; n++) {
      if (!region[n]) continue;
      const c = center(n % nx, Math.floor(n / nx)), d = (c.x - x) ** 2 + (c.z - z) ** 2;
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  // A* on the grid with 8-way moves; returns world points from start to goal (inclusive). clear > 0
  // keeps the way that many metres from anything blocked; with no such way, the result is null.
  // soft: instead, cells nearer than that cost extra, so the way keeps its distance where it can.
  // When the start and goal cells don't connect (a sitter whose nearest free cell is a pocket
  // between desks), the smaller side is swapped for its nearest cell in the larger one, so nobody
  // walks a straight line through the furniture.
  // avoid: circles ({ x, z, r }) the way must also keep out of; with no such way, the result is null.
  function path(from, to, clear = 0, { soft = false, avoid = null } = {}) {
    const near = soft && clear > 0 ? gridFor(clear) : null;
    let blocked = near ? grid0 : gridFor(clear);
    if (avoid?.length) {
      blocked = Uint8Array.from(blocked);
      for (const c of avoid) {
        for (let i = Math.max(0, ix(c.x - c.r)); i <= Math.min(nx - 1, ix(c.x + c.r)); i++) for (let k = Math.max(0, iz(c.z - c.r)); k <= Math.min(nz - 1, iz(c.z + c.r)); k++) {
          const p = center(i, k);
          if (Math.hypot(p.x - c.x, p.z - c.z) < c.r) blocked[i + k * nx] = 1;
        }
      }
    }
    let [si, sk] = nearestFree(Math.max(0, Math.min(nx - 1, ix(from.x))), Math.max(0, Math.min(nz - 1, iz(from.z))), blocked);
    const ti = Math.max(0, Math.min(nx - 1, ix(to.x))), tk = Math.max(0, Math.min(nz - 1, iz(to.z)));
    let [gi, gk] = nearestFree(ti, tk, blocked, to);
    // A soft walk to a goal in furniture ends on a cell with the full clearance when one is about as
    // near, rather than on one tucked under a desk beside it.
    if (near && near[gi + gk * nx]) {
      const [ri, rk] = nearestFree(ti, tk, near, to, blocked);
      const d = (i, k) => { const c = center(i, k); return Math.hypot(c.x - to.x, c.z - to.z); };
      if (!near[ri + rk * nx] && !blocked[ri + rk * nx] && d(ri, rk) <= d(gi, gk) + cell) [gi, gk] = [ri, rk];
    }
    let res = search(si, sk, gi, gk, blocked, near);
    let end = to;
    if (!res.found && avoid?.length) return null;
    if (!res.found) {
      if (clear > 0 && !near) return null;
      const fromStart = res.closed;
      const fromGoal = search(gi, gk, si, sk, blocked, near).closed;
      const size = (m) => m.reduce((a, v) => a + v, 0);
      if (size(fromGoal) >= size(fromStart)) {
        const n = nearestIn(fromGoal, from.x, from.z);
        if (n >= 0) { si = n % nx; sk = Math.floor(n / nx); }
      } else {
        const n = nearestIn(fromStart, to.x, to.z);
        if (n >= 0) { gi = n % nx; gk = Math.floor(n / nx); end = center(gi, gk); }
      }
      res = search(si, sk, gi, gk, blocked, near);
      if (!res.found) return [{ x: from.x, z: from.z }, { x: from.x, z: from.z }];
    }
    const cellsOf = (r) => {
      const out = [];
      for (let n = gi + gk * nx; n !== -1; n = r.came[n]) out.push(n);
      return out.reverse();
    };
    const cells = cellsOf(res);
    const pts = wayAlong(cells, from, end);
    const plain = pts.slice();
    roomier(pts);
    if (cells.length && leastRoom(pts) < HEAD_ROOM) {
      const better = viaEndCells(plain, cells[0], cells.at(-1), pts);
      if (better) pts.splice(0, pts.length, ...better);
    }
    // A walk that still passes furniture nearer than a head's room is searched again with cells that
    // near costing more. The way round is kept when it has more room all along and isn't much longer.
    if (cells.length && leastRoom(pts) < HEAD_ROOM) {
      const again = search(si, sk, gi, gk, blocked, near, tight());
      if (again.found) {
        const w = wayAlong(cellsOf(again), from, end);
        roomier(w);
        if (leastRoom(w) > leastRoom(pts) + 0.01 && leastRoom(w, false) >= leastRoom(pts, false) - 0.001 && walkLength(w) <= walkLength(pts) * ROUND_MAX) pts.splice(0, pts.length, ...w);
      }
    }
    return pts;
  }

  // The walk's points along a run of cells: its start, the turning points, and its end.
  function wayAlong(cells, from, end) {
    const pts = [{ x: from.x, z: from.z }];
    // A start moved to another region begins at its cell, not across whatever lies between.
    if (cells.length && (cells[0] % nx !== Math.max(0, Math.min(nx - 1, ix(from.x))) || Math.floor(cells[0] / nx) !== Math.max(0, Math.min(nz - 1, iz(from.z))))) pts.push(center(cells[0] % nx, Math.floor(cells[0] / nx)));
    // Keep only turning points so walkers move in long straight runs.
    for (let j = 1; j < cells.length - 1; j++) {
      const a = cells[j - 1], b = cells[j], c = cells[j + 1];
      if (b - a !== c - b) pts.push(center(b % nx, Math.floor(b / nx)));
    }
    // A goal inside furniture (a seat's approach, a spot on an item) is reached from its cell, not
    // straight from the last turn across whatever lies between.
    const gc = cells.at(-1);
    const last = pts.at(-1), gcx = center(gc % nx, Math.floor(gc / nx));
    if (cells.length > 1 && (gc % nx !== Math.max(0, Math.min(nx - 1, ix(end.x))) || Math.floor(gc / nx) !== Math.max(0, Math.min(nz - 1, iz(end.z)))) && (last.x !== gcx.x || last.z !== gcx.z)) pts.push(gcx);
    pts.push({ x: end.x, z: end.z });
    startCentred(pts, cells[0]);
    return pts;
  }
  const walkLength = (pts) => pts.reduce((s, p, j) => (j ? s + Math.hypot(p.x - pts[j - 1].x, p.z - pts[j - 1].z) : 0), 0);
  // Free cells whose centre lies nearer than HEAD_ROOM to furniture, a wall or a sill.
  let tightGrid = null;
  function tight() {
    if (tightGrid) return tightGrid;
    tightGrid = new Uint8Array(nx * nz);
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const c = center(i, k);
      if (!grid0[i + k * nx] && room(c.x, c.z) < HEAD_ROOM) tightGrid[i + k * nx] = 1;
    }
    return tightGrid;
  }

  // Distance from a point to the nearest furniture rect, wall or window sill at head height (office.js
  // builds the sill out into the room; it doesn't block the grid, but a head passing it needs room).
  // Only room up to ROOMY matters, so each cell keeps the obstacles that come within ROOMY of it, as
  // x0, x1, z0, z1 in one flat array.
  let nearby = null;
  function nearbyRects() {
    const lists = Array.from({ length: nx * nz }, () => []);
    for (const r of [...obstacles, ...sillRects(L)]) {
      for (let i = Math.max(0, ix(r.x0 - ROOMY)); i <= Math.min(nx - 1, ix(r.x1 + ROOMY)); i++) for (let k = Math.max(0, iz(r.z0 - ROOMY)); k <= Math.min(nz - 1, iz(r.z1 + ROOMY)); k++) lists[i + k * nx].push(r.x0, r.x1, r.z0, r.z1);
    }
    return lists.map((l) => Float64Array.from(l));
  }
  function room(x, z) {
    nearby ??= nearbyRects();
    const wall = Math.min(ROOMY, x + L.W / 2, L.W / 2 - x, z + L.D / 2, L.D / 2 - z);
    if (wall <= 0) return wall;
    const rects = nearby[Math.max(0, Math.min(nx - 1, ix(x))) + Math.max(0, Math.min(nz - 1, iz(z))) * nx];
    let least = wall * wall, mx = wall, mz = 0;
    for (let j = 0; j < rects.length; j += 4) {
      const dx = x < rects[j] ? rects[j] - x : x > rects[j + 1] ? x - rects[j + 1] : 0;
      const dz = z < rects[j + 2] ? rects[j + 2] - z : z > rects[j + 3] ? z - rects[j + 3] : 0;
      const sq = dx * dx + dz * dz;
      if (sq < least) { least = sq; mx = dx; mz = dz; }
    }
    return Math.min(wall, Math.hypot(mx, mz));
  }
  // The least room along a straight walk from a to b, leaving out the first `skipA` and last
  // `skipB` metres. Room below `enough` ends the measuring there: the answer is then only known to be
  // less than that.
  function roomAlong(a, b, skipA = 0, skipB = 0, enough = -Infinity) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / 0.1));
    let d = Infinity;
    for (let s = 0; s <= n; s++) {
      const t = s / n;
      if (t * len < skipA || (1 - t) * len < skipB) continue;
      d = Math.min(d, room(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t));
      if (d < enough) return d;
    }
    return d;
  }
  // Turning points moved within their cells toward more room, so a corridor that isn't centred on
  // the grid is walked down its middle rather than against the furniture on one side. Each leg
  // between two turns shifts as a whole (both ends by the same offset), then each turn on its own.
  // A shift is kept when no leg it touches loses room and their room (up to ROOMY each) grows most.
  // The stretch next to the walk's own start and end (a chair being left, a seat's approach)
  // doesn't count toward the gain, but no point along it may lose room either.
  const ROOMY = 0.45, NUDGE = [0, 0.06, -0.06, 0.12, -0.12], STEP_OFF = 0.35;
  // How far from a walk's own start or end the room beside it is measured, over the first STEP_OFF metres.
  const NEAR_AT = [];
  for (let s = 0.05; s <= STEP_OFF + 1e-9; s += 0.05) NEAR_AT.push(s);
  // A walk that starts off its first cell's centre (a repath mid-walk) and whose straight first leg
  // squeezes past furniture goes by that centre first, so roomier can move the leg after it to the
  // middle of the gap; the first point is where they stand and never moves.
  function startCentred(pts, first) {
    if (first == null || pts.length < 3) return;
    const c = center(first % nx, Math.floor(first / nx)), [a, b] = pts;
    if (Math.hypot(a.x - c.x, a.z - c.z) < 0.02 || (b.x === c.x && b.z === c.z)) return;
    if (roomAlong(a, b, STEP_OFF) >= ROOMY || roomAlong(c, b, STEP_OFF) <= roomAlong(a, b, STEP_OFF)) return;
    pts.splice(1, 0, c);
  }
  function roomier(pts) {
    const base = pts.slice(), last = pts.length - 1;
    // The room of every leg the turns a to b touch, added up: one measure for each leg, and one at each of
    // NEAR_AT from the walk's own start and end. The i-th must reach least(i, the sum before it), or the
    // measuring ends there with null. `out` collects them.
    const measure = (a, b, least, out = null) => {
      let i = 0, sum = 0;
      const add = (d) => { if (d < least(i, sum)) return false; out?.push(d); i++; sum += d; return true; };
      const beside = (p, q) => {
        const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        return NEAR_AT.every((s) => { const t = Math.min(1, s / len); return add(room(p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t)); });
      };
      for (let j = a - 1; j <= b; j++) {
        const starts = j === 0, ends = j === last - 1;
        if (!add(Math.min(ROOMY, roomAlong(pts[j], pts[j + 1], starts ? STEP_OFF : 0, ends ? STEP_OFF : 0, least(i, sum))))) return null;
        if (starts && !beside(pts[0], pts[1])) return null;
        if (ends && !beside(pts[last], pts[last - 1])) return null;
      }
      return sum;
    };
    const shift = (a, b) => {
      const keep = pts.slice(a, b + 1), was = [];
      let bd = measure(a, b, () => -Infinity, was), best = null;
      if (was.every((d) => d >= ROOMY)) return;
      // A measure fails when it loses room, or when the ones after it can't make up the gain with ROOMY each.
      const least = (i, sum) => Math.max(was[i] - 0.001, bd + 0.01 - sum - (was.length - 1 - i) * ROOMY - 1e-9);
      for (const dx of NUDGE) for (const dz of NUDGE) {
        for (let j = a; j <= b; j++) pts[j] = { x: base[j].x + dx, z: base[j].z + dz };
        const sum = measure(a, b, least);
        if (sum !== null && sum > bd + 0.01) { bd = sum; best = pts.slice(a, b + 1); }
      }
      const out = best ?? keep;
      for (let j = a; j <= b; j++) pts[j] = out[j - a];
    };
    for (let j = 1; j < last - 1; j++) shift(j, j + 1);
    for (let j = 1; j < last; j++) shift(j, j);
  }

  // The least room along a walk, leaving out the stretch next to its own start and end (`ends`
  // false measures those too).
  const leastRoom = (pts, ends = true) => {
    const skip = ends ? STEP_OFF : 0;
    let d = Infinity;
    for (let j = 1; j < pts.length; j++) d = Math.min(d, roomAlong(pts[j - 1], pts[j], j === 1 ? skip : 0, j === pts.length - 1 ? skip : 0));
    return d;
  };
  // Whether a walk turns back on itself at its second point or its second to last.
  const turnsBack = (w) => {
    const back = (a, b, c) => (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z) < -1e-4;
    return w.length > 2 && (back(w[0], w[1], w[2]) || back(w.at(-3), w.at(-2), w.at(-1)));
  };
  // A walk that starts or ends off its cell's centre runs its first or last leg at a slant, toward
  // whatever is beside it, and a walk whose cells lie in one line is that one leg alone, with no turn
  // for roomier to move. Going by the first cell's centre, the last's, or both puts the stretch
  // between on the cell centres, where roomier can move it. Each added point is the start's or end's
  // own spot along that stretch. The way with the most room is kept when it has more than `was` (the
  // plain way after roomier), never turns back at either end, and leaves no less room than `was`
  // next to the start and end, which the measure of room leaves out.
  function viaEndCells(plain, first, lastCell, was) {
    const c0 = center(first % nx, Math.floor(first / nx)), cN = center(lastCell % nx, Math.floor(lastCell / nx));
    const has = (c) => plain.some((p) => Math.abs(p.x - c.x) < 0.02 && Math.abs(p.z - c.z) < 0.02);
    // p moved onto the line through c and toward, no further than half a cell from c.
    const onLine = (p, c, toward) => {
      const dx = toward.x - c.x, dz = toward.z - c.z, len = Math.hypot(dx, dz);
      if (len < 1e-6) return c;
      const t = Math.max(-cell / 2, Math.min(cell / 2, ((p.x - c.x) * dx + (p.z - c.z) * dz) / len));
      return { x: c.x + (dx / len) * t, z: c.z + (dz / len) * t };
    };
    const head = has(c0) ? null : [onLine(plain[0], c0, plain.length > 2 ? plain[1] : cN)];
    const tail = has(cN) || first === lastCell ? null : [onLine(plain.at(-1), cN, plain.length > 2 ? plain.at(-2) : c0)];
    const ways = [];
    if (head) ways.push([plain[0], ...head, ...plain.slice(1)]);
    if (tail) ways.push([...plain.slice(0, -1), ...tail, plain.at(-1)]);
    if (head && tail) ways.push([plain[0], ...head, ...plain.slice(1, -1), ...tail, plain.at(-1)]);
    let best = null, bd = leastRoom(was) + 0.01;
    const whole = leastRoom(was, false) - 0.001;
    for (const w of ways) {
      roomier(w);
      const d = leastRoom(w);
      if (d > bd && !turnsBack(w) && leastRoom(w, false) >= whole) { best = w; bd = d; }
    }
    return best;
  }

  // The point itself when it is walkable, else the center of the nearest walkable cell.
  function freePoint(x, z) {
    const i = Math.max(0, Math.min(nx - 1, ix(x))), k = Math.max(0, Math.min(nz - 1, iz(z)));
    if (!blocked[i + k * nx]) return { x, z };
    const [a, b] = nearestFree(i, k);
    return center(a, b);
  }
  // r > 0 tests a body's footprint (its center and four points r out), not just the center.
  const isBlocked = (x, z, r = 0) => {
    const one = (px, pz) => { const i = ix(px), k = iz(pz); return i < 0 || k < 0 || i >= nx || k >= nz || !!blocked[i + k * nx]; };
    return one(x, z) || (r > 0 && (one(x + r, z) || one(x - r, z) || one(x, z + r) || one(x, z - r)));
  };

  return { path, blocked, nx, nz, cell, freePoint, isBlocked, room, roomAlong };
}
