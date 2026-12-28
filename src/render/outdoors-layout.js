import { Soup, Pools, KIND, seeded, mix, pane, hasPiece, pieceBox } from './outdoors-bake.js';

// The tools a stage's scenery is laid out with (outdoors-stages.js): kit pieces, trees, lawns, fences,
// roads and buildings, written into vertex soups.
//
// Every standing thing is tested against the four camera turns, and in a turn where it would cover the
// office it is left out. Things that are left out in the same turns share one soup, and so one draw.

export const ROAD = 0.1;           // how far a road lies below its pavement
export const OWN_TOP = 0.35;       // how far the roof under the Office Floor lies below where the ground is at the other offices
export const ALL_TURNS = 15;
// The ground direction toward the camera in each turn.
export const TURNS = [0, 1, 2, 3].map((k) => { const y = Math.PI / 4 + (k * Math.PI) / 2; return [Math.sin(y), Math.cos(y)]; });
const PITCH_RUN = Math.SQRT2;      // metres of ground a metre of height hides at the camera's pitch

export const LEAVES = ['out_leaf_a', 'out_leaf_b', 'out_leaf_c', 'out_leaf_d'];
export const CLOTH = ['out_red', 'fabric_teal', 'fabric_mustard', 'out_blue', 'fabric_sage'];
// The kit pieces that have a light version for Low.
const LIGHT = { car_hatch: 'car_lo', car_sedan: 'car_lo', car_van: 'van_lo', car_pickup: 'van_lo', lamp: 'lamp_lo', parasol: 'parasol_lo', bench: 'bench_lo', acbig: 'ac' };
export const PAINT = ['out_coral', 'out_blue', 'pot_cream', 'out_green', 'fabric_mustard', 'fabric_slate', 'out_blue_pale', 'out_brick_dark'];
// The rolled paint, or the next one along that no car in `taken` wears.
export function freshPaint(at, taken) {
  for (let k = 0; k < PAINT.length; k++) { const p = PAINT[(at + k) % PAINT.length]; if (!taken.includes(p)) return p; }
  return PAINT[at];
}
const CAR_NEAR = 6;                // metres within which two parked cars never share a paint
const WALLS = {
  brick: ['out_brick', 'out_brick_red', 'out_brick_tan', 'out_brick_dark'],
  stucco: ['wall_warm', 'wall_sage', 'out_stucco', 'out_wall_blue'],
  ribbon: ['floor_tile_alt', 'metal_soft', 'out_walk', 'out_wall_mint'],
  tower: ['floor_carpet_alt', 'floor_carpet', 'floor_concrete', 'out_window'],
};
// Wall, roof and door of each house look.
const HOUSES = [
  ['wall_cream', 'slab_edge', 'fabric_teal'], ['out_wall_mint', 'fabric_slate', 'out_red'], ['out_stucco', 'out_brick_dark', 'out_blue'],
  ['out_wall_blue', 'slab_edge', 'fabric_mustard'], ['wall_warm', 'out_grille', 'out_brick_dark'],
];

const quarter = (n) => (n * Math.PI) / 2;
export const footprint = (x, z, w, d) => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
const hits = (a, b, m = 0) => a.x0 < b.x1 + m && a.x1 > b.x0 - m && a.z0 < b.z1 + m && a.z1 > b.z0 - m;

// The turns in which a thing on floor rectangle f, reaching `top` metres above the office floor's
// level, leaves the office rectangle in clear view. Its shape is swept away from the camera by its
// height. On the camera's side it also keeps `clear` metres off, so the office is never boxed in.
export function turnsShowing(f, top, hw, hd, clear = 0) {
  const mx = (f.x0 + f.x1) / 2, mz = (f.z0 + f.z1) / 2;
  let mask = 0;
  TURNS.forEach(([dx, dz], k) => {
    const c = mx * dx + mz * dz > 0 ? clear : 0, office = { x0: -hw - c, x1: hw + c, z0: -hd - c, z1: hd + c };
    let covers = false;
    for (let i = 0; i <= 10 && !covers; i++) {
      const lift = Math.max(0, (top * i) / 10) * PITCH_RUN;
      covers = hits({ x0: f.x0 - dx * lift, x1: f.x1 - dx * lift, z0: f.z0 - dz * lift, z1: f.z1 - dz * lift }, office);
    }
    if (!covers) mask |= 1 << k;
  });
  return mask;
}

export function rounded(x0, x1, z0, z1, rad, n = 6) {
  const pts = [];
  [[x1 - rad, z1 - rad], [x0 + rad, z1 - rad], [x0 + rad, z0 + rad], [x1 - rad, z0 + rad]].forEach(([cx, cz], a) => {
    for (let i = 0; i <= n; i++) { const t = quarter(a + i / n); pts.push([cx + rad * Math.cos(t), cz + rad * Math.sin(t)]); }
  });
  return pts;
}
export function blobby(x, z, rx, rz, seed, n = 36) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2, k = 1 + 0.1 * Math.sin(t * 2 + seed) + 0.07 * Math.sin(t * 3 + seed * 2.3);
    return [x + rx * k * Math.cos(t), z + rz * k * Math.sin(t)];
  });
}

export function createLayout({ stage, L, hw, hd, up, gy, plot = null, life = null, lite = false }) {
  const roll = seeded(stage * 77 + 5), pick = (a) => a[Math.floor(roll() * a.length)];
  const EYES = 0.7;   // the first-person camera, sunk in a chair
  const FAR = up ? Infinity : 7;   // metres from the office past which a tree is drawn simply: the city's square is close to the view
  const ground = new Soup(16384), pools = new Pools(), groups = new Map();
  const feet = [], cars = [], walks = [], roads = [], keep = [];
  const soupFor = (mask) => { let s = groups.get(mask); if (!s) { s = new Soup(8192, EYES); groups.set(mask, s); } return s; };
  const free = (f) => !keep.some((k) => hits(f, k)) && !(plot && hits(f, plot, 0.15));
  const turnsOf = (f, h, y = 0, clear = h > 3.4 ? 3.2 : h > 1 ? 0.2 : 0) => turnsShowing(f, gy + y + h, hw, hd, clear);

  // ---- kit pieces

  function footOf(name, x, z, ry, s) {
    const b = pieceBox(name);
    let [x0, x1, z0, z1] = [b.x0, b.x1, b.z0, b.z1].map((v) => v * s);
    for (let i = (((Math.round(ry / quarter(1)) % 4) + 4) % 4); i > 0; i--) [x0, x1, z0, z1] = [z0, z1, -x1, -x0];
    return { x0: x + x0, x1: x + x1, z0: z + z0, z1: z + z1 };
  }

  // A kit piece on the ground, or `y` above it. Returns the turns it shows in, 0 when it does not
  // stand. `small` pieces are left out on Low, `over` skips the kept-clear areas, `only` limits the
  // turns, and an `id` lists its footprint for the checks.
  function put(name, x, z, { y = 0, ry = 0, s = 1, sy = s, small = false, mask, only = ALL_TURNS, id = null, over = false, ...look } = {}) {
    if (lite) name = LIGHT[name] ?? name;
    if ((small && lite) || !hasPiece(name)) return 0;
    const f = footOf(name, x, z, ry, s);
    if (!over && !free(f)) return 0;
    const m = (mask ?? turnsOf(f, pieceBox(name).y1 * sy, y)) & only;
    if (!m) return 0;
    soupFor(m).kit(name, x, gy + y, z, { ry, s, sy, seed: roll() * 100, ...look });
    if (id) feet.push({ id, ...f });
    return m;
  }

  function tree(x, z, h = 2.8, { y = 0, hue = null, far = false, only } = {}) {
    const a = roll(), leaf = hue ?? pick(LEAVES);
    const off = Math.max(Math.abs(x) - hw, Math.abs(z) - hd);
    const name = far || lite || off > FAR ? 'tree_lo' : ['tree_a', 'tree_b', 'tree_c'][Math.floor(a * 3)];
    put(name, x, z, { y, only, s: h * (0.92 + 0.16 * roll()), ry: a * 6.28, slots: { leaf, leaf2: mix(leaf, 'paper', 0.14) } });
  }
  const conifer = (x, z, h = 3) => put('conifer', x, z, { s: h * (0.85 + 0.3 * roll()), ry: roll() * 6, slots: { leaf: mix('out_green', 'out_leaf_d', roll()) } });
  const shrub = (x, z, s = 1) => put(roll() < 0.45 ? 'shrub_bloom' : 'shrub', x, z, { s: s * (0.8 + 0.4 * roll()), ry: roll() * 6, small: true, slots: { leaf: pick(LEAVES), flower: pick(['out_pink', 'flame_core', 'paper']) } });
  const flowers = (x, z, s = 1) => put('flowers', x, z, { s, ry: roll() * 6, small: true, slots: { leaf: 'out_leaf_a', flower: pick(['out_pink', 'out_yellow', 'out_blossom', 'paper']) } });
  const LAMPS = { lamp: [0.75, 3, 0.56], lamp_globe: [0, 3, 0.56], lamp_bollard: [0, 1.7, 0.45] };   // how far its light hangs out, and the pool's size and strength
  function lamp(x, z, ry = 0, name = 'lamp') {
    if (!put(name, x, z, { ry })) return;
    const [out, r, k] = LAMPS[name];
    pools.add(x + Math.sin(ry) * out, gy + 0.05, z + Math.cos(ry) * out, r, r, 'lamp_warm', k);
  }
  function parked(x, z, ry = 0, { name = pick(['car_hatch', 'car_sedan', 'car_van', 'car_pickup', 'car_hatch']), y = 0 } = {}) {
    const near = feet.filter((f) => f.paint && Math.hypot((f.x0 + f.x1) / 2 - x, (f.z0 + f.z1) / 2 - z) < CAR_NEAR);
    const paint = freshPaint(Math.floor(roll() * PAINT.length), near.map((f) => f.paint));
    if (put(name, x, z, { y, ry, id: 'parkedCar', slots: { paint, cloth: 'wall_warm' } })) feet[feet.length - 1].paint = paint;
  }

  // ---- flat things: each layer lies a hair above the last

  const patch = (x0, x1, z0, z1, color, kind = 0, layer = 1) => ground.rect(Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1), gy + 0.012 * layer, color, kind);

  // A raised bed: a kerbed edge round lawn, gravel or water.
  function bed(outline, color, kind, { rim = 0.14, h = 0.09, edge = 'floor_tile_alt', fill = h + 0.004 } = {}) {
    const cx = outline.reduce((a, p) => a + p[0], 0) / outline.length, cz = outline.reduce((a, p) => a + p[1], 0) / outline.length;
    const inner = outline.map(([x, z]) => { const l = Math.hypot(x - cx, z - cz) || 1; return [x - ((x - cx) / l) * rim, z - ((z - cz) / l) * rim]; });
    ground.skirt(outline, gy, gy + h, edge);
    ground.band(outline, inner, gy + h, mix(edge, 'paper', 0.12));
    ground.poly(inner, gy + fill, color, kind);
  }

  // A planted border: a strip of dark soil thick with flowers and low bushes.
  function border(x0, x1, z0, z1) {
    bed(rounded(x0, x1, z0, z1, 0.2, 4), lite ? 'out_leaf_a' : 'out_earth', KIND.gravel, { rim: 0.05, h: 0.05, edge: 'out_plaza_dark' });
    const wide = x1 - x0 > z1 - z0, n = Math.floor((wide ? x1 - x0 : z1 - z0) / 0.64);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = wide ? x0 + t * (x1 - x0) : (x0 + x1) / 2, z = wide ? (z0 + z1) / 2 : z0 + t * (z1 - z0);
      if (i % 2) shrub(x, z, 0.68); else flowers(x, z, 0.7);
    }
  }

  // An island of planting in a lawn: a kerbed bed with a tree and flowers round it.
  function island(x, z, r, h = 2.6, hue = null) {
    bed(blobby(x, z, r, r * 0.8, x, 20), 'out_lawn_dark', KIND.grass, { rim: 0.08, h: 0.07, edge: 'out_plaza_dark' });
    tree(x, z, h, { hue });
    for (let i = 0; i < 4; i++) { const t = i * 1.57 + 0.6, u = x + Math.cos(t) * r * 0.62, v = z + Math.sin(t) * r * 0.5; if (i % 2) shrub(u, v, 0.7); else flowers(u, v, 0.7); }
  }

  // A straight run of fence, hedge or low wall, split into short pieces so each is judged on its own.
  const RUN_HEIGHT = { picket: 0.72, boards: 1.15, hedge: 0.8, wall: 0.5 };
  function run(x0, z0, x1, z1, style = 'picket') {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 3)), l = len / n, ry = -Math.atan2(z1 - z0, x1 - x0), h = RUN_HEIGHT[style];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      const f = Math.abs(Math.cos(ry)) > 0.7 ? footprint(x, z, l, 0.3) : footprint(x, z, 0.3, l);
      const mask = free(f) ? turnsOf(f, h) : 0;
      if (mask) runPiece(soupFor(mask), style, x, z, l, h, ry);
    }
  }
  function runPiece(S, style, x, z, l, h, ry) {
    const box = (u, y, w, bh, d, color, o) => S.box(x + Math.cos(ry) * u, gy + y, z - Math.sin(ry) * u, w, bh, d, color, { ry, ...o });
    if (style === 'hedge') {
      for (let k = 0; k < 4; k++) box((k - 1.5) * (l / 4), 0, l / 4 + 0.02, h * (0.92 + 0.16 * roll()), 0.42 + 0.06 * roll(), 'out_leaf_b', { kind: KIND.leaf, top: 'out_leaf_a', topKind: KIND.leaf });
    } else if (style === 'wall') {
      box(0, 0, l, h, 0.18, 'out_brick', { kind: KIND.brick });
      box(0, h, l, 0.06, 0.26, 'floor_tile_alt');
    } else if (style === 'boards') {
      box(0, 0.05, l, h - 0.1, 0.05, 'out_deck', { kind: KIND.boards });
      box(0, h - 0.06, l, 0.06, 0.1, 'baseboard');
      for (const u of [-l / 2, 0]) box(u, 0, 0.1, h + 0.06, 0.1, 'out_clay');
    } else {
      const k = Math.floor(l / 0.27);
      for (let j = 0; j < k; j++) box(((j + 0.5) / k - 0.5) * l, 0, 0.12, h - (j % 2) * 0.05, 0.035, 'paper_sheet');
      for (const y of [0.2, 0.5]) box(0, y, l, 0.06, 0.05, 'pot_cream');
    }
  }

  // ---- buildings: walls in a style, a storey of shops, trimmed windows and something on the roof

  // Boxes, flat panels and window panes on one face of a building: q quarter turns from +z, W wide,
  // `off` out from the middle. u runs along the face, y up from the ground.
  function wallOf(S, x, z, q, W, off, hz) {
    const ry = quarter(q), c = Math.round(Math.cos(ry)), s = Math.round(Math.sin(ry));
    const at = (u, y, out) => [x + c * u + s * (off + out), gy + y, z - s * u + c * (off + out)];
    const panel = (u0, u1, y0, y1, out, color, kind, glow) => S.quad(at(u0, y0, out), at(u1, y0, out), at(u1, y1, out), at(u0, y1, out), [s, 0, c], hz(color), kind, glow);
    return {
      W, at, panel, s, c,
      box(u, y, out, w, h, d, color, o = {}) { const p = at(u, y, out + d / 2); S.box(p[0], p[1], p[2], w, h, d, hz(color), { ry, sides: 7, ...o }); },
      slope(a, b, y0, out0, y1, out1, color) { S.quad(at(a, y0, out0), at(b, y0, out0), at(b, y1, out1), at(a, y1, out1), [s * 0.5, 0.86, c * 0.5], hz(color)); },
      pool(u, out, along, k) { const p = at(u, 0.045, out); pools.add(p[0], p[1], p[2], q % 2 ? 1.3 : along, q % 2 ? along : 1.3, 'lamp_warm', k); },
    };
  }

  function building(x, z, w, d, { floors = 4, sh = 1.75, gh = 2.3, style = 'brick', wall = pick(WALLS[style]), shops = true, haze = 0, own = false, seed = roll() * 90, lit = 0.42, roof = null } = {}) {
    const H = own ? up - OWN_TOP : gh + floors * sh, f = footprint(x, z, w, d);
    if (own) floors = Math.round((H - gh) / sh);
    if (!own && plot && hits(f, plot, 0.2)) return null;
    const mask = own ? ALL_TURNS : turnsOf(f, H + 0.8, 0, up ? 2 : 9);
    if (!mask) return null;
    const S = own ? ground : soupFor(mask), near = !haze, full = near && !lite, hz = (c) => (haze ? mix(c, 'out_haze', haze) : c);
    const b = { x, z, w, d, H, floors, sh: (H - gh) / floors, gh, style, wall, shops, seed, lit, near, full, mask, hz, trimmed: style === 'brick' || style === 'stucco' };
    b.kind = { brick: KIND.brick, stucco: KIND.plain, ribbon: KIND.concrete, tower: KIND.concrete }[style];
    b.trim = b.trimmed ? 'pot_cream' : mix(wall, 'paper', 0.35);
    b.dark = mix(wall, 'plastic_charcoal', 0.55);
    S.box(x, gy, z, w, H, d, hz(wall), { kind: b.kind, top: hz('floor_concrete_dark'), topKind: KIND.gravel });
    if (shops) S.box(x, gy, z, w + 0.08, gh - 0.12, d + 0.08, hz(mix(wall, 'plastic_charcoal', 0.4)));
    for (let q = 0; q < 4; q++) {
      // A face nobody can see in any turn that shows the building stays plain.
      const nx = Math.round(Math.sin(quarter(q))), nz = Math.round(Math.cos(quarter(q)));
      if (!TURNS.some(([dx, dz], k) => mask & (1 << k) && dx * nx + dz * nz > 0)) continue;
      const F = wallOf(S, x, z, q, q % 2 ? d : w, (q % 2 ? w : d) / 2, hz);
      upperFloors(F, b, q);
      if (own) F.box(0, H - 0.2, 0, F.W + 0.1, 0.12, 0.08, b.trim);
      if (shops) shopFronts(F, b, q);
    }
    if (own) ownRoof(S, b);
    else roofOf(S, b, roof);
    if (near && !own) feet.push({ id: 'building', ...f });
    return b;
  }

  function upperFloors(F, b, q) {
    const { style, sh, gh, H, floors, near, full, trim, dark, seed } = b, { W } = F, from = b.shops ? 0 : -1;
    const step = style === 'tower' ? 0.95 : style === 'ribbon' ? 1.05 : 1.25, bays = Math.max(1, Math.floor((W - 0.5) / step)), bw = (W - 0.5) / bays;
    const glass = (u, y, gw, h, out, n) => {
      const p = pane(seed + q * 7.7, n, b.lit);
      F.panel(u - gw / 2, u + gw / 2, y, y + h, out, p.col, KIND.glass, p.glow);
      if (near) F.panel(u - gw / 2, u + gw / 2, y + h * 0.86, y + h, out + 0.004, mix(p.col, 'ink', 0.5));
    };
    // Bands and piers behind the glass of the plainer styles.
    if (style === 'ribbon') {
      for (let k = from; k < floors; k++) {
        const y0 = gh + k * sh + sh * 0.18;
        F.panel(-W / 2 + 0.22, W / 2 - 0.22, y0 - 0.05, y0 + sh * 0.56 + 0.05, 0.02, dark);
        if (near) F.box(0, y0 + sh * 0.56 + 0.04, 0, W + 0.06, 0.09, 0.14, trim);
      }
    } else if (style === 'tower') {
      F.panel(-W / 2 + 0.2, W / 2 - 0.2, gh, H - 0.2, 0.015, dark);
      if (near) for (let i = 0; i <= bays; i++) F.box((i - bays / 2) * bw, gh, 0, 0.13, H - gh, 0.12, b.wall);
    } else if (near) {
      const y0 = b.shops ? gh : 0;
      for (const e of [-1, 1]) F.box(e * (W / 2 - 0.13), y0, 0, 0.26, H - y0, 0.05, mix(b.wall, 'paper', 0.18), { kind: b.kind });
    }
    for (let i = 0; i < bays; i++) for (let k = from; k < floors; k++) {
      const u = (i + 0.5 - bays / 2) * bw, y = gh + k * sh, n = i + k * 31 + 40;
      if (!b.trimmed) { glass(u, y + sh * 0.18, bw - 0.09, sh * (style === 'tower' ? 0.72 : 0.56), 0.03, n); continue; }
      const gw = 0.62, h = sh * 0.58, y0 = y + sh * 0.24;
      if (full) F.box(u, y0 - 0.05, 0, gw + 0.14, h + 0.12, 0.035, trim);
      else F.panel(u - gw / 2 - 0.06, u + gw / 2 + 0.06, y0 - 0.06, y0 + h + 0.06, 0.02, trim);
      glass(u, y0, gw, h, 0.04, n);
      if (!full) continue;
      F.panel(u - 0.02, u + 0.02, y0, y0 + h, 0.05, trim);
      F.panel(u - gw / 2, u + gw / 2, y0 + h * 0.5 - 0.02, y0 + h * 0.5 + 0.02, 0.05, trim);
      F.box(u, y0 - 0.1, 0, gw + 0.24, 0.07, 0.13, trim);
      if (style === 'stucco' && (i * 3 + k) % 4 === 1) {
        // A balcony with a railing.
        F.box(u, y0 - 0.16, 0, bw * 0.92, 0.07, 0.42, trim);
        F.box(u, y0 + 0.2, 0.38, bw * 0.92, 0.05, 0.04, dark);
        for (let j = 0; j < 7; j++) F.box(u + (j / 6 - 0.5) * bw * 0.88, y0 - 0.1, 0.385, 0.03, 0.32, 0.03, dark, { sides: 4 });
      } else if ((i * 5 + k * 3 + Math.floor(seed)) % 11 === 0) F.box(u, y0, 0.04, 0.42, 0.26, 0.2, 'metal_soft');
    }
  }

  // The street floor: shop windows between piers, each with its own awning or sign, and a door.
  function shopFronts(F, b, q) {
    const { W } = F, { gh, near, full, seed } = b, units = Math.max(1, Math.round(W / 2.6)), uw = W / units, front = 0.045;
    F.box(0, gh - 0.16, 0.04, W + 0.12, 0.14, 0.1, b.trim);
    for (let i = 0; i < units; i++) {
      const u = (i + 0.5 - units / 2) * uw, cloth = CLOTH[Math.floor((seed * 3 + i * 7 + q * 3) % CLOTH.length)], p = pane(seed + i + q * 5, 3, 0.85);
      F.box(u, 0.05, front, uw - 0.34, 1.62, 0.04, 'metal_dark');
      const doorAt = (i + q) % 2 ? 0.28 : -0.28, gu = u - doorAt * uw * 0.55, gw = (uw - 0.5) * 0.62, du = u + doorAt * uw * 1.05;
      F.panel(gu - gw / 2, gu + gw / 2, 0.32, 1.52, front + 0.05, mix(p.col, 'wall_warm', 0.25), KIND.glass, p.glow);
      F.panel(du - 0.28, du + 0.28, 0.08, 1.52, front + 0.05, cloth);
      F.panel(du - 0.19, du + 0.19, 0.55, 1.42, front + 0.055, p.col, KIND.glass, p.glow);
      if (!near) continue;
      F.box(u, 1.72, front, uw - 0.3, 0.34, 0.08, cloth);
      // Sign lettering as plain blocks: it reads as a sign without naming anyone.
      if (full) for (let j = 0, su = -0.55; j < 6 && su < 0.55; j++) { const lw = 0.07 + 0.1 * roll(); F.panel(u + su, u + su + lw, 1.81, 1.97, front + 0.09, 'pot_cream', 0, SIGN_GLOW); su += lw + 0.06; }
      if ((i + q) % 3 !== 2) {
        const strips = lite ? 1 : 8, aw = uw - 0.3;
        for (let j = 0; j < strips; j++) {
          const a = u + (j / strips - 0.5) * aw, e = a + aw / strips, color = j % 2 ? 'pot_cream' : cloth;
          F.slope(a, e, 1.74, 0.13, 1.4, 0.72, color);
          F.panel(a, e, 1.28, 1.4, 0.72, color);
        }
      }
      F.pool(u, 0.9, uw * 0.6, 0.45);
    }
  }
  const SIGN_GLOW = [255, 224, 176, 50];

  // The roof: a parapet, a cornice, and a use. Big roofs seen from above are what a turned view shows
  // most of, so each gets a terrace, a garden or a run of plant instead of bare gravel.
  const ROOFS = {
    garden: { floor: ['out_lawn', KIND.mown], kit: ['pergola', 'greenhouse', 'roofgarden', 'vegbed', 'shrub_bloom', 'planter'] },
    terrace: { floor: ['floor_wood_dark', KIND.boards], kit: ['parasol', 'pergola', 'planter', 'parasol', 'roofgarden', 'bench'] },
    works: { floor: ['floor_concrete', KIND.concrete], kit: ['acbig', 'duct', 'solar', 'vent', 'ac', 'skylight', 'solar', 'dish'] },
  };
  const FAR_KIT = ['hut', 'acbig', 'ac'], ROOF_ON_LOW = ['hut', 'acbig', 'tank', 'solar', 'parasol', 'vegbed', 'bench'];
  function roofOf(S, b, use) {
    const { x, z, w, d, H, near, hz, kind, mask, floors, seed, wall } = b, p = 0.16, cap = mix(wall, 'paper', 0.18);
    for (const [bx, bz, bw, bd] of [[x, z + d / 2 - p / 2, w + 0.1, p], [x, z - d / 2 + p / 2, w + 0.1, p], [x + w / 2 - p / 2, z, p, d - 2 * p], [x - w / 2 + p / 2, z, p, d - 2 * p]]) {
      S.box(bx, gy + H, bz, bw, 0.34, bd, hz(wall), { kind, top: hz(cap) });
    }
    if (near && b.style !== 'tower') {
      S.box(x, gy + H - 0.28, z, w + 0.34, 0.14, d + 0.34, hz(b.trim));
      S.box(x, gy + H - 0.14, z, w + 0.2, 0.14, d + 0.2, hz(cap));
      S.rect(x - w / 2 + p, x + w / 2 - p, z - d / 2 + p, z + d / 2 - p, gy + H + 0.012, hz('floor_concrete_dark'), KIND.gravel);
    }
    const theme = near ? ROOFS[use ?? ['works', 'garden', 'terrace'][Math.floor(seed) % 3]] : null;
    const head = floors > 6 ? 'mast' : floors > 3 || theme !== ROOFS.works ? 'hut' : b.style === 'brick' ? 'tank' : 'acbig';
    // A paved or planted deck over most of the roof, leaving a gravel margin inside the parapet.
    if (theme) S.rect(x - w / 2 + 0.55, x + w / 2 - 0.55, z - d / 2 + 0.55, z + d / 2 - 0.55, gy + H + 0.024, theme.floor[0], theme.floor[1]);
    const nx = Math.max(1, Math.floor((w - 0.6) / 2.1)), nz = Math.max(1, Math.floor((d - 0.6) / 2.1)), kit = theme?.kit ?? FAR_KIT, first = Math.floor(seed) % kit.length;
    for (let i = 0; i < nx * nz; i++) {
      const name = i === 0 ? head : kit[(first + i) % kit.length];
      if (lite && !ROOF_ON_LOW.includes(name)) continue;
      put(name, x + ((i % nx) + 0.5 - nx / 2) * ((w - 0.7) / nx), z + (Math.floor(i / nx) + 0.5 - nz / 2) * ((d - 0.7) / nz), {
        y: H + 0.024, mask, over: true, ry: name === 'solar' ? 0 : quarter(Math.floor(roll() * 4)), haze: near ? null : ['out_haze', 0.35],
        slots: { wall: name === 'hut' ? mix(wall, 'floor_tile_alt', 0.5) : wall, trim: 'floor_concrete', door: 'fabric_teal', roof: 'slab_edge', cloth: pick(CLOTH), cloth2: 'pot_cream', leaf: pick(LEAVES), flower: 'out_pink' },
      });
    }
  }

  // The roof under the office shows only while a move is on: the old office stands on it until the new
  // one lands. A lawn with a paved edge, inside a parapet that reaches just up to the underside of the
  // office's floor slab, so from then on the slab rests on it and covers the rest.
  const OWN_RIM = { inset: 0.1, wide: 0.2, high: 0.3, paved: 0.95 };
  function ownRoof(S, { x, z, w, d, H, wall, trim, kind }) {
    const { inset, wide, high, paved } = OWN_RIM, y = gy + H, hw = w / 2 - inset, hd = d / 2 - inset;
    S.rect(x - hw, x + hw, z - hd, z + hd, y + 0.012, 'out_plaza', KIND.paving);
    S.rect(x - hw + paved, x + hw - paved, z - hd + paved, z + hd - paved, y + 0.024, 'out_lawn', KIND.mown);
    for (const e of [-1, 1]) {
      S.box(x, y, z + e * (hd - wide / 2), 2 * hw, high, wide, wall, { kind, top: trim });
      S.box(x + e * (hw - wide / 2), y, z, wide, high, 2 * (hd - wide), wall, { kind, top: trim });
    }
  }

  function house(name, x, z, ry, look) {
    const [wall, roof, doorColor] = HOUSES[look % HOUSES.length];
    put(name, x, z, { ry, id: 'house', lit: 0.65, slots: { wall, roof, door: doorColor, trim: 'plastic_white', leaf: 'out_leaf_b', flower: pick(['out_pink', 'out_yellow']) } });
    // Its porch light and front windows reach the grass.
    pools.add(x + Math.sin(ry) * 3, gy + 0.05, z + Math.cos(ry) * 3, 2.2, 1.6, 'lamp_warm', 0.42, ry);
  }

  // ---- the ground: roads cut into the base, kerbs along them, and the board's layered edge

  const STRATA = [[0.32, 'out_earth'], [0.5, 'out_clay'], [0.55, 'glass_frame']];
  // A road along `axis` whose near edge is at `a`. All of them are laid before the base.
  const road = (axis, a, width) => { roads.push({ axis, a, b: a + width }); };
  function baseGround(ext, color, kind) {
    const xs = [ext.x0, ext.x1], zs = [ext.z0, ext.z1];
    for (const q of roads) (q.axis === 'x' ? zs : xs).push(q.a, q.b);
    xs.sort((a, b) => a - b); zs.sort((a, b) => a - b);
    const isRoad = (x, z) => roads.some((q) => (q.axis === 'x' ? z > q.a && z < q.b : x > q.a && x < q.b));
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
      const [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[j], zs[j + 1]], on = isRoad((x0 + x1) / 2, (z0 + z1) / 2), y = on ? gy - ROAD : gy;
      ground.rect(x0, x1, z0, z1, y, on ? 'out_asphalt' : color, on ? KIND.asphalt : kind);
      const edges = [[i === 0, x0, z0, x0, z1, -1, 0], [i === xs.length - 2, x1, z0, x1, z1, 1, 0], [j === 0, x0, z0, x1, z0, 0, -1], [j === zs.length - 2, x0, z1, x1, z1, 0, 1]];
      for (const [rim, ax, az, bx, bz, nx, nz] of edges) {
        if (rim) {
          const face = (top, low, c, k) => ground.quad([ax, top, az], [bx, top, bz], [bx, low, bz], [ax, low, az], [nx, 0, nz], c, k);
          let low = gy - 0.18;
          face(y, low, on ? 'out_grille' : mix(color, 'out_earth', 0.25));
          for (const [h, c] of STRATA) { face(low, low - h, c, KIND.gravel); low -= h; }
        } else if (on && !isRoad((ax + bx) / 2 + nx * 0.01, (az + bz) / 2 + nz * 0.01)) {
          const w = Math.abs(bx - ax), d = Math.abs(bz - az);
          ground.box((ax + bx) / 2 + nx * 0.07, gy - ROAD, (az + bz) / 2 + nz * 0.07, w ? w + 0.28 : 0.14, ROAD + 0.025, d ? d + 0.28 : 0.14, 'floor_tile_alt');
        }
      }
    }
    for (const q of roads) roadMarks(q, ext);
    if (lite) return;
    for (let i = 0; i < 6; i++) {   // manhole covers
      const q = roads[i % roads.length], s = ext.x0 + 3 + roll() * (ext.x1 - ext.x0 - 6), t = (q.a + q.b) / 2 + (roll() < 0.5 ? -0.55 : 0.55);
      ground.disc(q.axis === 'x' ? s : t, q.axis === 'x' ? t : s, 0.26, gy - ROAD + 0.011, 'metal_dark', 0, 14);
    }
  }
  // Centre dashes that stop short of a junction, a crossing on each arm of one, and edge lines.
  function roadMarks(q, ext) {
    const mid = (q.a + q.b) / 2, [from, to] = q.axis === 'x' ? [ext.x0, ext.x1] : [ext.z0, ext.z1], cross = roads.filter((o) => o.axis !== q.axis), y = gy - ROAD + 0.012;
    const mark = (s0, s1, t0, t1) => (q.axis === 'x' ? ground.rect(s0, s1, t0, t1, y, 'pot_cream') : ground.rect(t0, t1, s0, s1, y, 'pot_cream'));
    for (let s = from + 0.6; s < to - 1.2; s += 2.1) if (!cross.some((o) => s + 1.05 > o.a - 2 && s < o.b + 2)) mark(s, s + 1.05, mid - 0.05, mid + 0.05);
    for (const o of cross) for (const at of [o.a - 1.15, o.b + 0.35]) for (let t = q.a + 0.22; t < q.b - 0.3; t += 0.5) mark(at, at + 0.8, t, t + 0.27);
    for (const t of [q.a + 0.1, q.b - 0.14]) for (let s = from; s < to - 1; s += 4) if (!cross.some((o) => s + 4 > o.a && s < o.b)) mark(s, s + 4, t, t + 0.035);
  }

  // Cars drive a line of the main road: dir 1 toward +x, `gap` seconds apart.
  const drive = (z, dir, speed, gap) => cars.push({ z, dir, speed, gap });
  // A way people stroll, end to end: [[x, z], ...].
  const walk = (pts, n = 1, dog = false) => { if (!lite && n) walks.push({ pts, n, dog }); };

  return {
    stage, L, hw, hd, up, gy, plot, life, lite, roll, pick, keep, ground, groups, pools, feet, cars, walks,
    put, tree, conifer, shrub, flowers, lamp, parked, patch, bed, border, island, run, building, house, road, baseGround, drive, walk,
  };
}
