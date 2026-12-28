import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { mat, color, glow, glass, paletteMaterial, setGlowBase } from './materials.js';
import { dressNoc, nocObstacles } from './noc.js';
import { dressFridge, fridgeModel } from './fridge.js';
import { ROLE_COLORS } from './palette.js';
import { roundedBox, roundedCylinder, mesh, mergeStatic, batchMeshes, spreadMerge } from './prims.js';
import { getModel, hasModel, itemModelName } from './models.js';
import { stageLayout, createNav, placedTransform, footprint, tileCenter, spansMeet } from './layout.js';
import { surfaceMaterial, surfaceTexture, carpetColor, metreUV, matSheet } from './surfaces.js';
import { eraArtActive, eraArtCrt, throwbackCrt } from './era-art.js';
import { createLedBatch } from './led-batch.js';
import { crateFloor } from './crate-floor.js';
import { PIECE, pieceOf, lookKey, buildPiece, openPiece, movePiece, piecePanel, hidesFace, setSign, trophyPieces } from './ambition.js';
import { solidTester } from './solid-hits.js';
import { SEEN_THROUGH, seeThrough, ownBox, boardPanel, screenPanel, hidesSomeone, stepPanel, createBoardSheets } from './see-through.js';

const T = 0.2;            // wall thickness
const SILL_Z = 0.18;       // a window sill's centre, out from the wall's centre line (0.15 m into the room)
const SLAB = 0.35;        // floor slab thickness
const LIP_ORDER = 0.5;    // the slab's lip: after the office (0), before the outdoors (1 and up)
const WALL_KEYS = ['x', 'z', 'px', 'pz'];
const OUTWARD = { x: [-1, 0], z: [0, -1], px: [1, 0], pz: [0, 1] };

// Painted block in the garage, brick in the second office, plaster in HQ and on every column.
const WALLS = { block: ['block', P.wall_cream], cream: ['brick', P.wall_cream], sage: ['plaster', P.wall_sage] };
const wallMatFor = (L) => surfaceMaterial(...WALLS[L.wall]);
const plasterFor = (L) => surfaceMaterial('plaster', WALLS[L.wall][1]);
// Every carpet in the office shares one material, which tintFloors gives the era's colour.
const carpetMat = () => surfaceMaterial('carpet', P.carpet_classic);

// A plane lying on the floor with world-scaled UVs so tiles stay square.
function floorPlane(w, d, material, y = 0.001) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const rep = material.map?.userData.repeat ?? 1;
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / rep, uv.getY(i) * d / rep);
  const m = new THREE.Mesh(g, material);
  m.position.y = y;
  m.receiveShadow = true;
  return m;
}

function place(obj, x, y, z, rotY = 0) {
  obj.position.set(x, y, z);
  obj.rotation.y = rotY;
  return obj;
}

// Wall `key` built as solid segments around its openings. Returns a group in world space.
function buildWall(L, key, wallMat) {
  const g = new THREE.Group();
  g.name = `wall_${key}`;
  const alongX = key === 'z' || key === 'pz';
  const len = alongX ? L.W : L.D + 2 * T;
  const H = L.wallH;
  const openings = L.openings.filter((o) => o.wall === key).sort((a, b) => a.at - b.at);
  const cap = mat('slab_edge');
  const base = mat('baseboard');
  const seg = (a, b, y0, y1) => {
    if (b - a < 0.01 || y1 - y0 < 0.01) return;
    const c = (a + b) / 2, l = b - a, h = y1 - y0;
    const off = alongX ? [c, 0] : [0, c];
    const m = new THREE.Mesh(metreUV(roundedBox(alongX ? l : T, h, alongX ? T : l, 0.01, 1), wallMat.userData.surface, off[0], y0 + h / 2, off[1]), wallMat);
    m.position.set(off[0], y0 + h / 2, off[1]);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  };
  let cur = -len / 2;
  for (const o of openings) {
    const a = o.at - o.width / 2, b = o.at + o.width / 2;
    seg(cur, a, 0, H);
    seg(a, b, 0, o.bottom);
    seg(a, b, o.top, H);
    cur = b;
  }
  seg(cur, len / 2, 0, H);
  // Dark cap on the cut top edge and a baseboard on the inner face.
  const capM = new THREE.Mesh(roundedBox(alongX ? len : T + 0.02, 0.04, alongX ? T + 0.02 : len, 0.01, 1), cap);
  capM.position.y = H + 0.02;
  g.add(capM);
  let bcur = -len / 2;
  const doors = openings.filter((o) => o.bottom === 0);
  const inward = -OUTWARD[key][alongX ? 1 : 0] * (T / 2 + 0.012);
  const addBase = (a, b) => {
    if (b - a < 0.05) return;
    const bm = new THREE.Mesh(roundedBox(alongX ? b - a : 0.025, 0.1, alongX ? 0.025 : b - a, 0.008, 1), base);
    bm.position.set(alongX ? (a + b) / 2 : inward, 0.05, alongX ? inward : (a + b) / 2);
    g.add(bm);
  };
  for (const o of doors) { addBase(bcur, o.at - o.width / 2); bcur = o.at + o.width / 2; }
  addBase(bcur, len / 2);
  if (key === 'x') g.position.x = -L.W / 2 - T / 2;
  if (key === 'px') g.position.x = L.W / 2 + T / 2;
  if (key === 'z') g.position.z = -L.D / 2 - T / 2;
  if (key === 'pz') g.position.z = L.D / 2 + T / 2;
  return g;
}

// Rotation that turns a model's +Z front toward the room for a given wall.
const WALL_ROT = { x: Math.PI / 2, z: 0, px: -Math.PI / 2, pz: Math.PI };

// Window panes in first person: clear glass with a light tint, so the real street outside shows.
// Barely reflective, so a dark night pane shows the lit city rather than streaks of the room.
// Overhead keeps the painted pane, which reads better from above.
const WINDOW_GLASS = { opacity: 0.16, roughness: 0.3, metalness: 0, envMapIntensity: 0.15 };
let windowGlassMat = null;
function windowGlass() {
  return (windowGlassMat ??= new THREE.MeshStandardMaterial({ color: color('glass'), transparent: true, depthWrite: false, ...WINDOW_GLASS }));
}

// At night the glass takes on the night window's blue and holds more of it, so a pane reads as a
// dark window onto the lit city rather than a grey wall next door.
const NIGHT_GLASS_OPACITY = 0.5;
const glassDay = new THREE.Color(), glassNight = new THREE.Color();
function nightGlass(n) {
  const m = windowGlass();
  glassDay.set(color('glass'));
  glassNight.set(color('window_night'));
  m.color.copy(glassDay).lerp(glassNight, n);
  m.opacity = THREE.MathUtils.lerp(WINDOW_GLASS.opacity, NIGHT_GLASS_OPACITY, n);
}

function setPanes(panes, clear) {
  for (const c of panes) { c.material = clear ? windowGlass() : c.userData.painted; c.userData.noAO = clear; }
}

function openingModel(L, o, screens) {
  const wx = o.wall === 'x' ? -L.W / 2 - T / 2 : o.wall === 'px' ? L.W / 2 + T / 2 : o.at;
  const wz = o.wall === 'z' ? -L.D / 2 - T / 2 : o.wall === 'pz' ? L.D / 2 + T / 2 : o.at;
  const rot = WALL_ROT[o.wall];
  if (o.kind === 'window') {
    const g = new THREE.Group();
    const m = getModel('window_frame');
    m.scale.set(o.width / 1.6, (o.top - o.bottom) / 1.3, 1);
    m.traverse((c) => {
      if (!c.isMesh) return;
      if (c.name.startsWith('window_glass')) { c.material = screens.windowMaterial(); c.castShadow = false; }
      // The handles, too small to shade: flagged as the wall's cap is (buildWall), they draw with it.
      if (c.material === mat('slab_edge')) c.castShadow = c.receiveShadow = false;
    });
    g.add(m);
    // The sill stands out into the room, so it is its own mesh (kept out of the wall's merge) that
    // hides when tall furniture stands against the wall below it (see sillBlockers).
    const sill = mesh(roundedBox(o.width + 0.14, 0.05, 0.14, 0.018), mat('plastic_white'), 0, 0, SILL_Z);
    sill.userData.dynamic = true;
    sill.userData.sill = { wall: o.wall, a: o.at - o.width / 2 - 0.07, b: o.at + o.width / 2 + 0.07 };
    g.add(sill);
    return place(g, wx, o.bottom, wz, rot);
  }
  if (o.kind === 'rail') {
    // Glass balustrade: posts every ~1.5 m, a handrail on top, a glass panel between.
    const g = new THREE.Group();
    const w = o.width, H = 1.05;
    const n = Math.max(2, Math.round(w / 1.5) + 1);
    for (let i = 0; i < n; i++) g.add(mesh(roundedBox(0.06, H, 0.06, 0.015), mat('metal_dark'), -w / 2 + (w * i) / (n - 1), H / 2, 0));
    g.add(mesh(roundedBox(w, 0.05, 0.09, 0.02), mat('metal_dark'), 0, H, 0));
    g.add(mesh(roundedBox(w, 0.04, 0.12, 0.015), mat('metal_dark'), 0, 0.02, 0, { cast: false }));
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.1, H - 0.2), glass());
    pane.position.set(0, H / 2, 0);
    pane.userData.noAO = true;
    g.add(pane);
    return place(g, wx, 0, wz, rot);
  }
  if (o.kind === 'garage') {
    const m = getModel('garage_door');
    m.scale.set(o.width / 2.64, (o.top) / 2.09, 1);
    return place(m, wx, 0, wz, rot);
  }
  // Plain door: frame, leaf, knob.
  const g = new THREE.Group();
  const h = o.top, w = o.width;
  const frame = mat('wood_light');
  g.add(mesh(roundedBox(0.08, h, T + 0.06, 0.015), frame, -w / 2 + 0.04, h / 2, 0));
  g.add(mesh(roundedBox(0.08, h, T + 0.06, 0.015), frame, w / 2 - 0.04, h / 2, 0));
  g.add(mesh(roundedBox(w, 0.08, T + 0.06, 0.015), frame, 0, h - 0.04, 0));
  g.add(mesh(roundedBox(w - 0.16, h - 0.1, 0.05, 0.02), mat('wood_honey'), 0, (h - 0.1) / 2, -0.02));
  g.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), mat('metal_soft'), w / 2 - 0.22, 1.0, 0.03));
  g.add(mesh(roundedBox(1.0, 0.02, 0.6, 0.01), mat('rug_teal'), 0, 0.01, 0.45, { cast: false }));
  return place(g, wx, 0, wz, rot);
}

// Kinds whose widest part is at head height (leaves, a board), and the walk grid's margin round
// them (see createNav).
const HEAD_HIGH = new Set(['plant', 'whiteboard']);
const HEAD_MARGIN = 0.24;

// Furniture ids the sim may use for the same thing, mapped to how the renderer builds it.
const KIND = {
  desk: 'desk', desk_set: 'desk', meeting_table: 'meeting', meeting: 'meeting', whiteboard: 'whiteboard',
  plant: 'plant', plants: 'plant', plant_tall: 'plant',
  bookshelf: 'bookshelf', couch: 'couch', sofa: 'couch', rack: 'rack', water_cooler: 'cooler',
  ping_pong_table: 'pingpong', ping_pong: 'pingpong', foosball: 'foosball',
};
export const kindOf = (itemId) => KIND[itemId] ?? itemId;
const SHADOWLESS = new Set(['disk_duplicator', 'retail_shelf', 'dotcom_banner']);
const FREE_STANDING = new Set(['desk', 'meeting', 'plant', 'couch', 'pingpong', 'foosball']);
// Models with a piece meant to stand on the tile in front of their footprint.
const FRONT_ZONE = new Set(['espresso_l3', 'standing_desk_l2', 'standing_desk_l3', 'server_rack_l3', 'noc_l2', 'noc_l3']);
const FRONT_ZONE_M = 0.21;
// Of those, the ones whose front piece stands at body height (the bar's stools), so walkers keep off
// it; a mat or a floor grate stays walkable.
const FRONT_BLOCKS = new Set(['espresso_l3']);
// Boards that hang on the wall behind them rather than stand on the floor.
const WALL_HUNG = new Set(['whiteboard_wall_l2', 'whiteboard_wall_l3']);
const LOUNGE = new Set(['couch', 'nap_pod', 'arcade', 'library', 'plant_wall', 'bookshelf']);

// Desk sets face -Z at rot 0: desk in the back tile row, chair and sitter in the front row.
const DESK_Z = -0.35;
const KEYS_Z = -0.09;            // keyboard centre, just behind the desk's front edge
const SEAT_Z = 0.18;
// Desk sets are a little lower than the desk model so seated chibi hands reach the keys.
const TOP = 0.57;
const DY = TOP - 0.62;           // everything modelled on a 0.62 m top moves down by this

const STICKY = ['fabric_mustard', 'marker_orange', 'fabric_teal'];

// Era dressing on a desk: a boxier monitor before AI, prompt sticky notes in the ChatGBT era,
// a status light in the Agents era, and compliance binders once the lawyers arrive.
const STATUS_LED = new THREE.SphereGeometry(0.022, 10, 8);
function deskEra(g, i, era, laptop) {
  if (era === 'chatgbt' && i % 2 === 0) {
    for (let k = 0; k < 2 + (i % 3 ? 0 : 1); k++) {
      const n = mesh(roundedBox(0.07, 0.07, 0.006, 0.002, 1), mat(STICKY[(i + k) % 3]), (k - 1) * 0.1, laptop ? 0.64 : 0.795 + (k % 2) * 0.008, DESK_Z - 0.115, { cast: false });
      n.rotation.z = (k - 1) * 0.12;
      if (laptop) { n.rotation.x = -Math.PI / 2; n.position.z = DESK_Z + 0.05 + k * 0.02; n.position.x = 0.36 + k * 0.035; }
      g.add(n);
    }
  }
  if (era === 'agents') {
    const led = mesh(STATUS_LED, glow('led_green', 3), 0.38, 0.645, DESK_Z - 0.22, { cast: false });
    led.name = 'desk_status';
    led.userData.noAO = true;
    g.add(led);
    g.add(mesh(roundedCylinder(0.035, 0.04, 0.02, 0.005, 12), mat('plastic_charcoal'), 0.38, 0.62, DESK_Z - 0.22));
  }
  if (era === 'plateau') {
    // Analog notebooks and handmade things: people, taste, and craft are the edge now.
    const side = i % 2 ? -1 : 1;
    const cover = ['fabric_terracotta', 'fabric_teal', 'fabric_mustard', 'fabric_sage'][i % 4];
    const nb = mesh(roundedBox(0.15, 0.022, 0.21, 0.008), mat(cover), side * 0.37, 0.632, DESK_Z + 0.12);
    nb.rotation.y = side * 0.25;
    g.add(nb);
    const pg = mesh(roundedBox(0.135, 0.008, 0.195, 0.003, 1), mat('paper'), side * 0.37, 0.646, DESK_Z + 0.12, { cast: false });
    pg.rotation.y = side * 0.25;
    g.add(pg);
    const pen = mesh(roundedCylinder(0.007, 0.007, 0.15, 0.002, 6), mat('wood_honey'), side * 0.42, 0.66, DESK_Z + 0.1);
    pen.rotation.z = Math.PI / 2;
    pen.rotation.y = 0.5;
    g.add(pen);
    if (i % 3 === 1) {
      // A lumpy hand-thrown cup.
      g.add(mesh(roundedCylinder(0.042, 0.036, 0.085, 0.015, 9), mat('pot_cream'), -side * 0.38, 0.62, DESK_Z + 0.16));
      g.add(mesh(roundedCylinder(0.043, 0.043, 0.02, 0.006, 9), mat('pot_terracotta'), -side * 0.38, 0.69, DESK_Z + 0.16));
    }
  }
  if (era === 'consolidation' && i % 3 === 0) {
    const b = mesh(roundedBox(0.07, 0.28, 0.22, 0.012), mat('fabric_slate'), -0.36, 0.76, DESK_Z - 0.14);
    g.add(b);
    g.add(mesh(roundedBox(0.072, 0.1, 0.12, 0.004, 1), mat('paper_sheet'), -0.36, 0.8, DESK_Z - 0.14));
  }
}

function oldMonitor(g) {
  // A deeper, smaller pre-AI screen: the same panel on a chunky warm-white housing.
  g.scale.set(0.82, 0.9, 1);
  g.add(mesh(roundedBox(0.4, 0.3, 0.2, 0.04), mat('plastic_white'), 0, 0.3, -0.13));
}

// freeChair: the chair stays its own object (not merged), so it can roll (office.freeChair).
function deskSet(i, stageIdx, screens, era, freeChair = false, artEra = era) {
  const g = new THREE.Group();
  const crt = eraArtCrt(artEra) || throwbackCrt(i, artEra);
  // Desk sets are one tile wide, so neighbours butt together into a bench.
  const desk = getModel(crt ? 'era_crt_desk' : 'desk');
  if (crt) {
    g.add(desk);
    // The low divider sits behind the desk, which already shades the floor there: no shadow pass.
    const cubicle = place(getModel('era_cubicle'), 0, 0, -0.575);
    cubicle.traverse((c) => { if (c.isMesh) c.castShadow = false; });
    g.add(cubicle);
    // Period gear in the desktop's free corners: the back right takes a phone, a dot-matrix or a fax
    // in turn, and every third desk keeps a Rolodex left of the monitor. Shadows this small barely
    // show, so the gear stays out of the shadow pass.
    const gear = [place(getModel(['era_desk_phone', 'era_dot_matrix', 'era_fax'][i % 3]), 0.29, TOP, -0.33)];
    if (i % 3 === 0) gear.push(place(getModel('era_rolodex'), -0.41, TOP, -0.3, 0.25));
    for (const o of gear) { o.traverse((c) => { if (c.isMesh) c.castShadow = false; }); g.add(o); }
  } else {
    desk.scale.set(0.96 / 1.3, TOP / 0.62, 1);
    g.add(place(desk, 0, 0, DESK_Z));
  }
  const onTop = new THREE.Group();
  onTop.position.y = DY;
  g.add(onTop);
  const chair = place(getModel('chair'), 0, 0, SEAT_Z + 0.05, Math.PI);
  chair.name = 'chair';
  chair.userData.dynamic = freeChair;
  g.add(chair);
  const laptop = stageIdx === 0;
  // The keys sit about 0.3 m in front of the sitter, where chibi arms reach: a laptop is pulled
  // to the front of the desk; a monitor stays at the back with a keyboard and mouse in front.
  const mon = crt ? desk : place(getModel(laptop ? 'laptop' : 'monitor'), 0, 0.62, laptop ? KEYS_Z + 0.02 : DESK_Z - 0.14);
  if (!crt && !laptop) {
    onTop.add(mesh(roundedBox(0.36, 0.018, 0.13, 0.006), mat('plastic_charcoal'), 0, 0.629, KEYS_Z));
    onTop.add(mesh(roundedBox(0.33, 0.006, 0.1, 0.002, 1), mat('metal_soft'), 0, 0.64, KEYS_Z, { cast: false }));
    onTop.add(mesh(roundedBox(0.055, 0.02, 0.085, 0.02), mat('plastic_charcoal'), 0.27, 0.63, KEYS_Z + 0.01));
    g.userData.mouse = new THREE.Vector3(0.27, 0.64 + DY, KEYS_Z + 0.01);
  }
  if (!crt) {
    if (era === 'classic' && !laptop) oldMonitor(mon);
    onTop.add(mon);
    deskEra(onTop, i, era, laptop);
  }
  // Team mat under the whole set, tinted by whoever sits here (hidden until someone does).
  const rug = mesh(matSheet(0.92, 1.9), surfaceMaterial('mat', P.laminate), 0, 0.014, 0, { cast: false });
  rug.userData.dynamic = true;
  rug.userData.batch = true;
  rug.userData.noAO = true;
  g.add(rug);
  g.userData.rug = rug;
  let screen = null;
  mon.traverse((c) => {
    if (c.isMesh && c.name.endsWith('_screen')) {
      if (screens) c.material = screens.deskMaterial(i);
      c.userData.dynamic = true;
      c.userData.batch = true;
      screen = c;
    }
  });
  const side = i % 2 ? 1 : -1;
  if (!eraArtActive() && i % 3 === 0) onTop.add(mesh(roundedCylinder(0.04, 0.035, 0.09, 0.008, 12), mat('mug'), side * 0.36, 0.62, DESK_Z + 0.12));
  if (!eraArtActive() && i % 4 === 1 && era !== 'plateau') {
    const p = mesh(roundedBox(0.16, 0.02, 0.22, 0.006), mat('paper_sheet'), -side * 0.38, 0.63, DESK_Z + 0.08);
    p.rotation.y = 0.2;
    onTop.add(p);
  }
  if (!eraArtActive() && i % 5 === 2) {
    const pl = getModel('plant_small');
    pl.scale.setScalar(0.45);
    onTop.add(place(pl, side * 0.36, 0.62, DESK_Z - 0.16));
  }
  g.userData.screen = screen;
  return g;
}

function meetingTable(w, h, era) {
  const g = new THREE.Group();
  const L = Math.max(1.2, w - 1.1), D = Math.max(0.8, Math.min(1.0, h - 1.1));
  // Consolidation-era boardrooms go lawyer grey.
  g.add(mesh(roundedBox(L, 0.06, D, 0.025), mat(era === 'consolidation' ? 'metal_soft' : 'wood_light'), 0, 0.66, 0));
  if (era === 'consolidation') g.add(mesh(roundedBox(0.07, 0.28, 0.22, 0.012), mat('fabric_slate'), L / 2 - 0.3, 0.83, 0.1));
  for (const sx of [-1, 1]) g.add(mesh(roundedCylinder(0.06, 0.1, 0.63, 0.01), mat('metal_dark'), sx * (L / 2 - 0.35), 0, 0));
  g.add(mesh(roundedBox(0.3, 0.02, 0.22, 0.008), mat('paper_sheet'), -0.3, 0.7, 0.1));
  g.add(mesh(roundedBox(0.34, 0.02, 0.24, 0.008), mat('metal_soft'), 0.35, 0.7, -0.1));
  // Chairs stay separate so a standup can tuck them under the table.
  const chairs = [];
  const per = Math.max(1, Math.floor(L / 0.85));
  for (const sz of [-1, 1]) {
    for (let k = 0; k < per; k++) {
      const x = (k - (per - 1) / 2) * (L / per);
      const z = sz * (D / 2 + 0.24);
      const ch = place(getModel('chair'), x, 0, z, sz < 0 ? 0 : Math.PI);
      ch.userData.dynamic = true;
      ch.userData.home = new THREE.Vector3(x, 0, z);
      ch.userData.tucked = new THREE.Vector3(x, 0, sz * (D / 2 - 0.05));
      g.add(ch);
      chairs.push(ch);
    }
  }
  g.userData.chairs = chairs;
  g.userData.table = { L, D };
  return g;
}

// Before AI there is no agent wall: a status TV on a cart stands in for it.
function statusTv(screens) {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.7, 0.05, 0.45, 0.015), mat('metal_dark'), 0, 0.72, 0));
  g.add(mesh(roundedBox(0.7, 0.04, 0.45, 0.015), mat('metal_dark'), 0, 0.12, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(mesh(roundedCylinder(0.015, 0.015, 0.7, 0.004, 8), mat('metal_soft'), sx * 0.32, 0.05, sz * 0.2));
  g.add(mesh(roundedBox(0.62, 0.46, 0.4, 0.05), mat('plastic_charcoal'), 0, 1.0, -0.02));
  // Screen canvases follow glTF's top-down V, so this plane's UVs are flipped to match.
  const tvGeo = new THREE.PlaneGeometry(0.5, 0.36);
  const tvUv = tvGeo.attributes.uv;
  for (let i = 0; i < tvUv.count; i++) tvUv.setY(i, 1 - tvUv.getY(i));
  const scr = mesh(tvGeo, screens ? screens.material('chart', 2) : mat('screen_bg'), 0, 1.0, 0.185, { cast: false });
  scr.name = 'tv_screen';
  scr.userData.dynamic = true;
  g.add(scr);
  return g;
}

// A plain crate in the footprint so an item the renderer has no model for still shows up.
function crate(w, h) {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(w - 0.3, 0.6, h - 0.3, 0.05), mat('cardboard'), 0, 0.3, 0));
  return g;
}

function screensFor(obj, screens, seed) {
  if (!screens) return;
  obj.traverse((c) => {
    if (!c.isMesh || !c.name.endsWith('_screen')) return;
    c.userData.dynamic = true;
    if (c.name.startsWith('wall_screen')) c.material = screens.wallMaterial();
    else if (c.name.startsWith('noc_')) c.material = screens.nocMaterial(c.name);
    else if (c.name.startsWith('arcade')) c.material = screens.material('game', seed);
    else c.material = screens.material('code', seed + 1);
  });
}

// The water cooler for an era: a glass jug before the web, the blue bottle through the dot-com years
// and Classic, a filtered tap and kombucha keg in Web 2.0, and a hydration station from the agents on.
const COOLER_ERA = { preinternet: 'water_cooler_jug', web2: 'water_cooler_web2', agents: 'water_cooler_agents', consolidation: 'water_cooler_agents', plateau: 'water_cooler_agents' };
const coolerModel = (era) => COOLER_ERA[era] ?? 'water_cooler';

// Turns a model's long side along the footprint's long side and shrinks it to fit. Wall pieces
// then sit against the back edge; the rest are centered. A model fits within its footprint both ways,
// since the sim gives the room past it to a neighbour; frontZone models (stools, a mat or a grate in
// front) may reach FRONT_ZONE_M past the front, onto the tile in front of them.
function fitFootprint(inner, f, againstBack, frontZone = false) {
  let b = new THREE.Box3().setFromObject(inner);
  let sx = b.max.x - b.min.x, sz = b.max.z - b.min.z;
  if (f.h > f.w && sx > sz * 1.2) {
    inner.rotation.y = Math.PI / 2;
    b = new THREE.Box3().setFromObject(inner);
    sx = b.max.x - b.min.x; sz = b.max.z - b.min.z;
  }
  const k = Math.min(1, (f.w - 0.06) / sx, (f.h - 0.06 + (frontZone ? FRONT_ZONE_M : 0)) / sz);
  inner.scale.multiplyScalar(k);
  b = new THREE.Box3().setFromObject(inner);
  inner.position.x -= (b.min.x + b.max.x) / 2;
  inner.position.z -= againstBack ? b.min.z + f.h / 2 - 0.06 : (b.min.z + b.max.z) / 2;
}

// How the ambition's piece looks in the game that is running (ambition.js pieceOf), unless `p.look` says otherwise.
let pieceLook = null;
// The model for a placed item in its local frame: origin at the footprint center, front toward +Z.
export function buildPlacedModel(p, stageIdx, screens = null, seed = 0, era = 'classic', artEra = era) {
  const kind = kindOf(p.itemId);
  const f = footprint(p.itemId, 0);
  let inner;
  if (kind === 'desk') inner = deskSet(seed, stageIdx, screens, era, !!p.freeChair, artEra);
  else if (kind === 'meeting') inner = meetingTable(f.w, f.h, era);
  else if (kind === PIECE) inner = buildPiece(p.look ?? pieceLook);
  else if (p.itemId === 'monitoring_wall' && era === 'classic') inner = statusTv(screens);
  else if (kind === 'whiteboard') inner = getModel('whiteboard');
  else if (kind === 'cooler') inner = getModel(coolerModel(eraArtActive() ? artEra : era));
  else if (kind === 'plant') inner = getModel('plant_tall');
  else if (kind === 'bookshelf') inner = getModel('bookshelf');
  else if (kind === 'couch') inner = getModel('couch');
  else if (kind === 'rack') inner = getModel('server_rack');
  else if (kind === 'pingpong') inner = getModel('ping_pong_table');
  else if (kind === 'foosball') inner = getModel('foosball');
  else if (kind === 'fridge') inner = getModel(fridgeModel(eraArtActive() ? artEra : era));
  else if (p.itemId === 'boombox' && hasModel(itemModelName('boombox', stageIdx + 1))) inner = getModel(itemModelName('boombox', stageIdx + 1));
  else if (hasModel(itemModelName(p.itemId, p.level))) inner = getModel(itemModelName(p.itemId, p.level));
  else inner = crate(f.w, f.h);
  // Era shop items stay off the shadow pass, which the early-era offices have no draw calls to spare for.
  if (SHADOWLESS.has(p.itemId)) inner.traverse((c) => { if (c.isMesh) c.castShadow = false; });
  if (kind !== 'desk' && kind !== PIECE) screensFor(inner, screens, seed);
  // LEDs blink per mesh and foosball rods turn, so they stay out of the static merge.
  inner.traverse((c) => { if (c.isMesh && /_led/.test(c.name)) { c.userData.dynamic = true; c.userData.noAO = true; } });
  // The HQ record console's record turns while the radio plays.
  if (p.itemId === 'boombox') { const rec = inner.getObjectByName('boombox_record'); if (rec) rec.userData.dynamic = true; }
  if (kind === 'foosball') for (let i = 0; i < 4; i++) { const r = inner.getObjectByName(`foosball_rod${i}`); if (r) r.userData.dynamic = true; }
  // Ping pong paddles hide while players hold them.
  if (kind === 'pingpong') for (let i = 0; i < 2; i++) { const pd = inner.getObjectByName(`ping_pong_paddle${i}`); if (pd) pd.userData.dynamic = true; }
  if (kind !== 'desk' && kind !== 'meeting' && kind !== PIECE) fitFootprint(inner, f, !FREE_STANDING.has(kind), FRONT_ZONE.has(itemModelName(p.itemId, p.level)));
  const g = new THREE.Group();
  g.add(inner);
  inner.updateMatrix();
  // Model space to item space (the footprint fit), so interaction spots can be authored per model.
  g.userData.fit = inner.matrix.clone();
  g.userData.model = inner.name;
  g.userData.kind = kind;
  g.userData.chairs = inner.userData.chairs ?? [];
  g.userData.table = inner.userData.table ?? null;
  g.userData.screen = inner.userData.screen ?? null;
  g.userData.mouse = inner.userData.mouse ?? null;
  g.userData.rug = inner.userData.rug ?? null;
  if (p.itemId === 'noc') dressNoc(g, inner, f);
  g.userData.alarm = inner.getObjectByName('wall_beacon_led') ?? null;
  if (kind === 'fridge') dressFridge(g);
  // The office robot's charging pad, in item space (the robot parks on it).
  if (p.itemId === 'office_robot') g.userData.dock = new THREE.Vector3(0, 0, 0.1).applyMatrix4(g.userData.fit);
  return g;
}

// Each era's ceiling for first-person views (never drawn overhead), at the wall tops and open over a
// roof terrace. Casts and takes no shadows, so the room is lit as it is overhead.
//   surface: the ceiling plane's colour; grid: a drop ceiling's 0.5 m grid bars in that colour.
//   panels: [lamp colour, every n tiles, w, d] flat light panels in a frame (troffers when d > w).
//   cans: [lamp colour, every n tiles] round recessed downlights, on a checker.
//   ribs: colour of a metal deck's ribs along z, every RIB_STEP.
//   ducts: [colour, every n rows] round spiral-seamed ducts hung along x.
//   strips: [lamp colour, every n rows, drop] linear lights in a dark housing, hung along x.
//   slats: colour of timber baffles along z, four to a tile.
//   beams: [colour, every n rows] timber beams along x.
//   pendants: [shade colour, lamp colour, every n tiles, drop]; off: every other pendant is dark.
// The garage has its own (GARAGE_CEILING): plywood on exposed rafters, its lamps where its room lights
// are, and the door opener's rails. Runs stop short of columns and of furniture tall enough to reach
// them; a pendant over tall furniture hangs shorter, or not at all when it can't clear it.
// Low keeps the surface, the lights with their cords, and the garage rafters, and leaves out the rest.
const CEILINGS = {
  preinternet: { surface: 'ceiling_tile_aged', grid: 'ceiling_grid_aged', panels: ['lamp_cool', 2, 0.5, 1.0] },
  dotcom: { surface: 'ceiling_deck', ribs: 'ceiling_deck_rib', ducts: ['metal_soft', 4], pendants: ['ceiling_shade_pop', 'lamp_warm', 3, 0.45] },
  'dotcom-bust': { surface: 'ceiling_deck', ribs: 'ceiling_deck_rib', ducts: ['metal_soft', 4], pendants: ['ceiling_shade_pop', 'lamp_warm', 3, 0.45], off: true },
  web2: { surface: 'ceiling_plaster', cans: ['lamp_warm', 2] },
  classic: { surface: 'ceiling_tile', grid: 'ceiling_grid', panels: ['lamp_warm', 3, 0.62, 0.62] },
  chatgbt: { surface: 'ceiling_deck_black', ribs: 'ceiling_deck', ducts: ['metal_soft', 4], strips: ['lamp_cool', 2, 0.25] },
  agents: { surface: 'ceiling_deck', slats: 'wood_light', strips: ['screen_cyan', 3, 0.2] },
  consolidation: { surface: 'ceiling_tile_grey', grid: 'ceiling_grid_grey', panels: ['lamp_cool', 4, 0.62, 0.62] },
  plateau: { surface: 'ceiling_plaster_warm', beams: ['wood_honey', 2], pendants: ['pot_terracotta', 'lamp_warm', 3, 0.4] },
};
// The garage: rafters every RAFTER_STEP along z; bare bulbs before the 2000s, a hung shop light after.
const GARAGE_CEILING = { surface: 'ceiling_plywood', rafters: 'ceiling_joist' };
const GARAGE_BULB_ERAS = new Set(['preinternet', 'dotcom', 'dotcom-bust']);
const RAFTER_STEP = 0.6;
const RIB_STEP = 0.3;
const CEILING_CLEAR = 0.1;       // gap kept between a hung fixture and the furniture under it
const STRIP_MIN = 0.5;           // a strip light cut shorter than this by a column or furniture is left out
const COLUMN_HALF = 0.19;        // a column's half width at its cap
const CEILING_GLOW = 0.55;       // the ceiling's own light, standing in for light bounced up off the room
const CEILING_LAMP = 1.8;        // the lights' glow
const CEILING_STRIP = 0.6;       // of that, for strip lights, which bloom along their whole length
// A strip light's lens: [height, depth, how far it hangs below the housing]. Low draws first person at
// a reduced scale, where a lens tucked under the housing thins below a pixel on a far row, so its lens
// is as deep as the housing and hangs further below it.
const STRIP_LENS = [0.012, 0.06, 0.006];
const STRIP_LENS_LOW = [0.025, 0.09, 0.025];
const ceilingMats = new Map();
function ceilingMat(name) {
  let m = ceilingMats.get(name);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: color(name), emissive: color(name), emissiveIntensity: CEILING_GLOW, roughness: 0.95 }); ceilingMats.set(name, m); }
  return m;
}
const ceilingGeo = new Map();
function cgeo(key, make) {
  let g = ceilingGeo.get(key);
  if (!g) ceilingGeo.set(key, (g = make()));
  return g;
}
// L: the stage layout; garage: draw the garage's own ceiling; columns: [{ x, z }] structural columns;
// furniture: [{ x0, x1, z0, z1, top }] world boxes of placed items.
export function buildCeiling(L, low, eraId = 'classic', { garage = false, columns = [], furniture = [] } = {}) {
  const spec = garage ? GARAGE_CEILING : CEILINGS[eraId] ?? CEILINGS.classic;
  const g = new THREE.Group();
  g.name = 'ceiling';
  const y = L.wallH, W2 = L.W / 2, D2 = L.D / 2;
  const decks = L.extras?.decks ?? [];
  const open = (x, z) => decks.some((d) => x > d.x0 && x < d.x1 && z > d.z0 && z < d.z1);
  // Everything a fixture must not pass through: columns and open decks reach the ceiling.
  const blocks = [
    ...columns.map((c) => ({ x0: c.x - COLUMN_HALF, x1: c.x + COLUMN_HALF, z0: c.z - COLUMN_HALF, z1: c.z + COLUMN_HALF, top: Infinity })),
    ...decks.map((d) => ({ ...d, top: Infinity })),
    ...furniture,
  ];
  // The top of whatever stands under a footprint (-Infinity for nothing).
  const under = (x0, x1, z0, z1) => blocks.reduce((t, b) => (b.x1 > x0 && b.x0 < x1 && b.z1 > z0 && b.z0 < z1 ? Math.max(t, b.top) : t), -Infinity);
  // The pieces of a run from a0 to a1 along `axis` ('x' or 'z'), c0..c1 across it, whose underside is at
  // `bottom`, left once everything reaching within `clear` of that underside is cut out, 5 cm wide.
  const runs = (axis, a0, a1, c0, c1, bottom, clear = CEILING_CLEAR) => {
    let out = [[a0, a1]];
    for (const b of blocks) {
      if (b.top <= bottom - clear) continue;
      const [s0, s1, d0, d1] = axis === 'x' ? [b.x0, b.x1, b.z0, b.z1] : [b.z0, b.z1, b.x0, b.x1];
      if (d1 <= c0 || d0 >= c1) continue;
      out = out.flatMap(([s, e]) => (s1 + 0.05 <= s || s0 - 0.05 >= e ? [[s, e]] : [[s, Math.min(e, s0 - 0.05)], [Math.max(s, s1 + 0.05), e]]));
      out = out.filter(([s, e]) => e - s > 0.06);
    }
    return out;
  };
  const flat = { cast: false, receive: false };
  const add = (geo, m, x, yy, z) => g.add(mesh(geo, m, x, yy, z, flat));
  // A unit-length piece stretched from s to e along `axis`, centred on `c` across it.
  const span = (geo, m, axis, s, e, yy, c) => {
    const o = mesh(geo, m, axis === 'x' ? (s + e) / 2 : c, yy, axis === 'x' ? c : (s + e) / 2, flat);
    o.scale[axis] = e - s;
    g.add(o);
  };
  const tile = cgeo('tile', () => new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2));
  const barX = cgeo('barX', () => new THREE.BoxGeometry(1, 0.01, 0.024)), barZ = cgeo('barZ', () => new THREE.BoxGeometry(0.024, 0.01, 1));
  const lit = (name, k = 1) => glow(name, CEILING_LAMP * k);
  const cord = cgeo('cord', () => new THREE.CylinderGeometry(0.007, 0.007, 1, 4));
  const hang = (x, z, top, bottom) => { const o = mesh(cord, ceilingMat('metal_dark'), x, (top + bottom) / 2, z, flat); o.scale.y = top - bottom; g.add(o); };
  for (let i = 0; i < L.grid.w; i++) {
    for (let k = 0; k < L.grid.h; k++) {
      const x = -W2 + i + 0.5, z = -D2 + k + 0.5;
      if (open(x, z)) continue;
      add(tile, ceilingMat(spec.surface), x, y, z);
      const column = under(x - 0.05, x + 0.05, z - 0.05, z + 0.05) === Infinity;
      let lamp = false;
      if (spec.panels && !column) {
        const [c, n, w, d] = spec.panels;
        if (i % n === 1 && k % n === 1) {
          lamp = true;
          add(cgeo(`frame${w},${d}`, () => new THREE.BoxGeometry(w + 0.08, 0.012, d + 0.08)), ceilingMat(spec.grid ?? spec.surface), x, y - 0.006, z);
          add(cgeo(`panel${w},${d}`, () => new THREE.BoxGeometry(w, 0.02, d)), lit(c), x, y - 0.012, z);
        }
      }
      if (spec.cans && !column && i % spec.cans[1] === k % 2) {
        add(cgeo('can', () => new THREE.CylinderGeometry(0.09, 0.09, 0.012, 16)), lit(spec.cans[0]), x, y - 0.006, z);
      }
      if (spec.pendants && i % spec.pendants[2] === 1 && k % spec.pendants[2] === 1) {
        // Hung shorter over tall furniture, and left out where even a short drop wouldn't clear it.
        const [shade, c, , want] = spec.pendants;
        const n = spec.pendants[2];
        const drop = Math.min(want, y - under(x - 0.17, x + 0.17, z - 0.17, z + 0.17) - CEILING_CLEAR - 0.08);
        if (drop >= 0.12) {
          const dark = spec.off && (Math.floor(i / n) + Math.floor(k / n)) % 2 === 1;
          add(cgeo('shade', () => new THREE.CylinderGeometry(0.07, 0.17, 0.14, 16, 1, true)), ceilingMat(shade), x, y - drop, z);
          add(cgeo('bulb', () => new THREE.CylinderGeometry(0.11, 0.11, 0.01, 16)), dark ? ceilingMat('screen_off') : lit(c), x, y - drop - 0.05, z);
          hang(x, z, y, y - drop + 0.07);
        }
      }
      if (low) continue;
      if (spec.grid) {
        // Tiles of 0.5 m: bars on this tile's edges, and through its middle unless a lamp sits there.
        for (const d of lamp ? [-0.5] : [-0.5, 0]) {
          for (const [s, e] of runs('x', x - 0.5, x + 0.5, z + d - 0.012, z + d + 0.012, y - 0.01, 0)) span(barX, ceilingMat(spec.grid), 'x', s, e, y - 0.005, z + d);
          for (const [s, e] of runs('z', z - 0.5, z + 0.5, x + d - 0.012, x + d + 0.012, y - 0.01, 0)) span(barZ, ceilingMat(spec.grid), 'z', s, e, y - 0.005, x + d);
        }
      }
    }
  }
  // Runs the length or width of the room, laid out by row (along x) or by line (along z).
  if (spec.strips) {
    const [c, n, drop] = spec.strips;
    const [lh, ld, below] = low ? STRIP_LENS_LOW : STRIP_LENS;
    const body = cgeo('stripBody', () => new THREE.BoxGeometry(1, 0.04, 0.09)), lens = cgeo(`stripLens${lh},${ld}`, () => new THREE.BoxGeometry(1, lh, ld));
    for (let k = 1; k < L.grid.h; k += n) {
      const z = -D2 + k + 0.5, b = y - drop - 0.02 - below;
      for (const [s, e] of runs('x', -W2 + 0.15, W2 - 0.15, z - 0.05, z + 0.05, b)) {
        if (e - s < STRIP_MIN) continue;
        span(body, ceilingMat('metal_dark'), 'x', s, e, y - drop, z);
        span(lens, lit(c, CEILING_STRIP), 'x', s + 0.02, e - 0.02, b + lh / 2, z);
        const hangers = Math.max(2, Math.round((e - s) / 2) + 1);
        for (let h = 0; h < hangers; h++) hang(s + 0.15 + (e - s - 0.3) * h / (hangers - 1), z, y, y - drop + 0.02);
      }
    }
  }
  if (spec.rafters) {
    for (let x = -W2 + RAFTER_STEP / 2; x < W2; x += RAFTER_STEP) {
      for (const [s, e] of runs('z', -D2, D2, x - 0.03, x + 0.03, y - 0.16, 0)) span(cgeo('rafter', () => new THREE.BoxGeometry(0.05, 0.16, 1)), ceilingMat(spec.rafters), 'z', s, e, y - 0.08, x);
    }
  }
  if (garage) garageFixtures(g, L, low, eraId, { under, hang, lit, add, span, runs });
  if (low) return finishCeiling(g, low, eraId);
  if (spec.ribs) {
    for (let x = -W2 + RIB_STEP / 2; x < W2; x += RIB_STEP) {
      for (const [s, e] of runs('z', -D2, D2, x - 0.04, x + 0.04, y - 0.04, 0)) span(cgeo('rib', () => new THREE.BoxGeometry(0.08, 0.04, 1)), ceilingMat(spec.ribs), 'z', s, e, y - 0.02, x);
    }
  }
  if (spec.ducts) {
    const [c, n] = spec.ducts;
    const duct = cgeo('duct', () => new THREE.CylinderGeometry(0.15, 0.15, 1, 14, 1, true).rotateZ(Math.PI / 2));
    const seam = cgeo('ductSeam', () => new THREE.CylinderGeometry(0.157, 0.157, 0.03, 14).rotateZ(Math.PI / 2));
    for (let k = 2; k < L.grid.h; k += n) {
      const z = -D2 + k, cy = y - 0.26;
      for (const [s, e] of runs('x', -W2, W2, z - 0.16, z + 0.16, cy - 0.16)) {
        span(duct, ceilingMat(c), 'x', s, e, cy, z);
        for (let sx = s + 0.02; sx < e; sx += 0.75) add(seam, ceilingMat(c), sx, cy, z);
        add(seam, ceilingMat(c), e - 0.02, cy, z);
        for (let hx = s + 0.4; hx < e - 0.2; hx += 1.5) hang(hx, z, y, cy + 0.15);
      }
    }
  }
  if (spec.slats) {
    for (let x = -W2 + 0.125; x < W2; x += 0.25) {
      for (const [s, e] of runs('z', -D2, D2, x - 0.03, x + 0.03, y - 0.16)) span(cgeo('slat', () => new THREE.BoxGeometry(0.06, 0.16, 1)), ceilingMat(spec.slats), 'z', s, e, y - 0.08, x);
    }
  }
  if (spec.beams) {
    const [c, n] = spec.beams;
    for (let k = 0; k < L.grid.h; k += n) {
      const z = -D2 + k;
      for (const [s, e] of runs('x', -W2, W2, z - 0.07, z + 0.07, y - 0.18)) span(cgeo('beam', () => new THREE.BoxGeometry(1, 0.18, 0.14)), ceilingMat(c), 'x', s, e, y - 0.09, z);
    }
  }
  return finishCeiling(g, low, eraId);
}

function finishCeiling(g, low, eraId) {
  const merged = mergeStatic(g);
  merged.name = 'ceiling';
  merged.userData.low = low;
  merged.userData.era = eraId;
  return merged;
}

// The garage's lamps, one at each of its room lights, and (not on Low) the rails a garage door opener
// runs on, from the door into the room.
function garageFixtures(g, L, low, eraId, { under, hang, lit, add, span, runs }) {
  const y = L.wallH;
  const bulbs = GARAGE_BULB_ERAS.has(eraId);
  for (const l of L.lights ?? []) {
    if (bulbs) {
      // A bare bulb in a porcelain holder, with a short pull chain off the holder's rim ending in a bead.
      if (under(l.x - 0.08, l.x + 0.08, l.z - 0.08, l.z + 0.08) > y - 0.21 - CEILING_CLEAR) continue;
      add(cgeo('bulbBase', () => new THREE.CylinderGeometry(0.05, 0.065, 0.06, 12)), ceilingMat('plastic_white'), l.x, y - 0.03, l.z);
      add(cgeo('bulbGlass', () => new THREE.SphereGeometry(0.055, 12, 10)), lit('lamp_warm'), l.x, y - 0.11, l.z);
      add(cgeo('pullChain', () => new THREE.CylinderGeometry(0.003, 0.003, 0.13, 4)), ceilingMat('metal_soft'), l.x + 0.06, y - 0.125, l.z);
      add(cgeo('pullBead', () => new THREE.SphereGeometry(0.01, 6, 4)), ceilingMat('metal_soft'), l.x + 0.06, y - 0.195, l.z);
    } else {
      // A twin-tube shop light hung on two chains, its housing across x.
      const top = under(l.x - 0.62, l.x + 0.62, l.z - 0.1, l.z + 0.1);
      const drop = Math.min(0.28, y - top - CEILING_CLEAR - 0.05);
      if (drop < 0.08) continue;
      add(cgeo('shopBody', () => new THREE.BoxGeometry(1.2, 0.04, 0.18)), ceilingMat('plastic_white'), l.x, y - drop, l.z);
      for (const dz of [-0.045, 0.045]) add(cgeo('shopTube', () => new THREE.CylinderGeometry(0.016, 0.016, 1.12, 8).rotateZ(Math.PI / 2)), lit('lamp_cool', 0.8), l.x, y - drop - 0.03, l.z + dz);
      for (const dx of [-0.45, 0.45]) hang(l.x + dx, l.z, y, y - drop + 0.02);
    }
  }
  if (low) return;
  const door = L.openings.find((o) => o.kind === 'garage');
  if (!door || (door.wall !== 'x' && door.wall !== 'px')) return;
  // Along x from the door's wall; `at` is the door's centre along that wall.
  const inward = door.wall === 'x' ? 1 : -1, x0 = -inward * L.W / 2;
  const rail = cgeo('doorRail', () => new THREE.BoxGeometry(1, 0.06, 0.04));
  const rx = (d) => x0 + inward * d;
  const along = (d0, d1) => [Math.min(rx(d0), rx(d1)), Math.max(rx(d0), rx(d1))];
  for (const side of [-1, 1]) {
    const z = door.at + side * (door.width / 2 + 0.03), yr = door.top + 0.12;
    for (const [s, e] of runs('x', ...along(0.05, 2.3), z - 0.02, z + 0.02, yr - 0.03)) {
      span(rail, ceilingMat('metal_soft'), 'x', s, e, yr, z);
      hang(inward > 0 ? e - 0.1 : s + 0.1, z, y, yr + 0.03);
    }
  }
  // The opener is left out whole when anything tall stands under its rail or motor.
  const yo = y - 0.22;
  const clear = runs('x', ...along(0.1, 2.92), door.at - 0.15, door.at + 0.15, yo - 0.11);
  if (clear.length !== 1 || clear[0][1] - clear[0][0] < 2.81) return;
  span(cgeo('openerRail', () => new THREE.BoxGeometry(1, 0.035, 0.05)), ceilingMat('metal_soft'), 'x', ...along(0.1, 2.6), yo, door.at);
  add(cgeo('opener', () => new THREE.BoxGeometry(0.34, 0.16, 0.3)), ceilingMat('plastic_white'), rx(2.75), yo - 0.02, door.at);
  add(cgeo('openerLens', () => new THREE.BoxGeometry(0.2, 0.012, 0.16)), lit('lamp_warm', 0.5), rx(2.75), yo - 0.105, door.at);
  for (const d of [0.3, 2.75]) hang(rx(d), door.at, y, yo + (d > 1 ? 0.06 : 0.02));
}

// HQ expansion dressing (layout.js extras): the annex's carpet, the terrace deck with string lights,
// metal thresholds where old walls stood, and pilasters left at their ends.
function addExpansion(L, statics) {
  const ex = L.extras ?? {};
  if (ex.annex) {
    const a = ex.annex;
    statics.add(floorPlane(a.x1 - a.x0, a.z1 - a.z0, carpetMat(), 0.003).translateX((a.x0 + a.x1) / 2).translateZ((a.z0 + a.z1) / 2));
  }
  for (const d of ex.decks ?? []) {
    statics.add(floorPlane(d.x1 - d.x0, d.z1 - d.z0, surfaceMaterial('deck'), 0.004).translateX((d.x0 + d.x1) / 2).translateZ((d.z0 + d.z1) / 2));
    // String lights: poles at the deck's inner corners and midpoints, bulbs sagging between them.
    const poles = [[d.x0 + 0.2, d.z0 + 0.2], [d.x0 + 0.2, (d.z0 + d.z1) / 2], [d.x0 + 0.2, d.z1 - 0.2], [d.x1 - 0.2, d.z1 - 0.2], [d.x1 - 0.2, (d.z0 + d.z1) / 2], [d.x1 - 0.2, d.z0 + 0.2]];
    for (const [x, z] of poles) {
      statics.add(mesh(roundedCylinder(0.03, 0.03, 2.4, 0.01, 8), mat('metal_dark'), x, 0, z));
      statics.add(mesh(roundedCylinder(0.12, 0.14, 0.06, 0.02, 12), mat('metal_dark'), x, 0, z));
    }
    const bulb = new THREE.SphereGeometry(0.045, 8, 6);
    const lit = glow('lamp_warm', 1.6, 'terrace');
    const strings = [[0, 5], [1, 4], [2, 3], [0, 1], [1, 2], [5, 4], [4, 3]];
    for (const [a, b] of strings) {
      const [x0, z0] = poles[a], [x1, z1] = poles[b];
      const n = Math.max(4, Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.5));
      for (let i = 1; i < n; i++) {
        const u = i / n;
        statics.add(mesh(bulb, lit, x0 + (x1 - x0) * u, 2.3 - Math.sin(Math.PI * u) * 0.35, z0 + (z1 - z0) * u, { cast: false }));
      }
    }
  }
  for (const sm of ex.seams ?? []) {
    const len = sm.to - sm.from, mid = (sm.from + sm.to) / 2;
    const w = sm.axis === 'x' ? 0.08 : len, d = sm.axis === 'x' ? len : 0.08;
    statics.add(mesh(roundedBox(w, 0.014, d, 0.005, 1), mat('metal_soft'), sm.axis === 'x' ? sm.at : mid, 0.006, sm.axis === 'x' ? mid : sm.at, { cast: false }));
  }
  for (const c of ex.columns ?? []) {
    const H = 1.15;
    statics.add(mesh(metreUV(roundedBox(0.4, H, 0.4, 0.04), 'plaster'), plasterFor(L), c.x, H / 2, c.z));
    statics.add(mesh(roundedBox(0.44, 0.1, 0.44, 0.02), mat('baseboard'), c.x, 0.05, c.z));
    statics.add(mesh(roundedBox(0.42, 0.04, 0.42, 0.01), mat('slab_edge'), c.x, H + 0.02, c.z));
  }
}

// A stage's columns. A solid one is a shaft and a cap drawn as the walls are, with their materials and
// so their shaders, and casts a shadow. Those fading in or out are an instanced see-through pair with
// a per-instance opacity, always in the scene, empty or not: its shaders are built with the office
// rather than when the first column fades.
export function makeColumns(L, columns) {
  const H = L.wallH, n = columns.length;
  // roundedBox geometry is shared by everything of that size: move copies, never the shared one.
  const shaft = metreUV(roundedBox(0.34, H, 0.34, 0.03), 'plaster').translate(0, H / 2, 0);
  const capGeo = roundedBox(0.38, 0.04, 0.38, 0.01).clone().translate(0, H + 0.02, 0);
  const wall = plasterFor(L), cap = mat('slab_edge');
  const fadeWall = seeThrough(wall), fadeCap = seeThrough(cap);
  const make = (geo, material) => {
    const m = new THREE.InstancedMesh(geo, material, n);
    m.receiveShadow = true; m.count = 0; m.frustumCulled = false;
    return m;
  };
  const solid = columns.map((c) => [mesh(shaft, wall, c.x, 0, c.z), mesh(capGeo, cap, c.x, 0, c.z)]);
  const see = [make(shaft.clone(), fadeWall), make(capGeo.clone(), fadeCap)];
  const opacity = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1);
  opacity.setUsage(THREE.DynamicDrawUsage);
  for (const m of see) m.geometry.setAttribute('aOpacity', opacity);
  const group = new THREE.Group();
  group.name = 'columns';
  group.add(...solid.flat(), ...see);
  const mtx = new THREE.Matrix4();
  let key = '';
  function refresh() {
    const k = columns.map((c) => (c.fade > 0.99 ? 's' : 'f')).join('');
    let fi = 0;
    columns.forEach((c, i) => {
      const whole = c.fade > 0.99;
      if (k !== key) for (const m of solid[i]) m.visible = whole;
      if (whole) return;
      if (k !== key) for (const m of see) m.setMatrixAt(fi, mtx.makeTranslation(c.x, 0, c.z));
      opacity.setX(fi++, c.fade);
    });
    if (k !== key) {
      // Three.js measures the bounds once, and a ray misses whatever has moved into the set since.
      for (const m of see) { m.count = fi; m.instanceMatrix.needsUpdate = true; m.boundingBox = m.boundingSphere = null; }
      key = k;
    }
    if (fi) opacity.needsUpdate = true;
  }
  refresh();
  return {
    group, refresh,
    dispose() { for (const g of [shaft, capGeo, ...see.map((m) => m.geometry)]) g.dispose(); fadeWall.dispose(); fadeCap.dispose(); },
  };
}
const ENTER_S = 0.9;           // moving office: the new one comes down onto the old one's spot
const DROP_OVER = 3.0;         // metres above the old office's walls the new one starts
const DROP_FILMED = 26;        // and with a camera down on the street, so that it falls into the picture from above,
const FALLING = 0.43;          // already this far through its fall
const LAND_AT = 0.8;           // share of ENTER_S spent falling; the rest is the landing squash

function buildStage(stageIdx, screens, expansion = 0) {
  const L = stageLayout(stageIdx, expansion);
  const columns = [];
  const root = new THREE.Group();
  root.name = `stage_${stageIdx}`;
  const statics = new THREE.Group();

  statics.add(mesh(roundedBox(L.W + 2 * T + 0.3, SLAB, L.D + 2 * T + 0.3, 0.08, 3), mat('slab_side'), 0, -SLAB / 2, 0));
  // The lip at the foot of the slab lies under the whole office and only its rim shows. It draws after
  // the rest of the office, so the floor hides it; first, it would be shaded behind every pixel.
  const lip = mesh(roundedBox(L.W + 2 * T + 0.34, 0.06, L.D + 2 * T + 0.34, 0.03, 2), mat('slab_edge'), 0, -SLAB + 0.03, 0);
  lip.renderOrder = LIP_ORDER;
  statics.add(lip);
  if (L.floor === 'twotone') {
    const split = L.split;
    statics.add(floorPlane(split + L.W / 2, L.D, surfaceMaterial('wood')).translateX((split - L.W / 2) / 2));
    statics.add(floorPlane(L.W / 2 - split, L.D, surfaceMaterial('tile')).translateX((split + L.W / 2) / 2));
    statics.add(mesh(roundedBox(0.06, 0.012, L.D, 0.004, 1), mat('metal_soft'), split, 0.004, 0, { cast: false }));
  } else {
    statics.add(floorPlane(L.W, L.D, L.floor === 'carpet' ? carpetMat() : surfaceMaterial(L.floor)));
  }

  const wallMat = wallMatFor(L);
  const walls = {}, panes = [];
  for (const key of WALL_KEYS) {
    const wg = buildWall(L, key, wallMat);
    for (const o of L.openings.filter((op) => op.wall === key)) {
      const m = openingModel(L, o, screens);
      m.position.sub(wg.position);
      wg.add(m);
    }
    walls[key] = wg;
  }

  // Blocked tiles: a water heater in the garage, structural pillars elsewhere.
  for (const [bx, by] of L.blocked) {
    const c = tileCenter(L, bx, by);
    if (stageIdx === 0) {
      statics.add(mesh(roundedCylinder(0.3, 0.3, 1.45, 0.05, 20), mat('plastic_white'), c.x, 0, c.z));
      statics.add(mesh(roundedCylinder(0.22, 0.3, 0.12, 0.03, 20), mat('metal_soft'), c.x, 1.45, c.z));
      statics.add(mesh(roundedCylinder(0.04, 0.04, 0.9, 0.01, 8), mat('metal_dark'), c.x + 0.18, 1.5, c.z + 0.1));
      statics.add(mesh(roundedBox(0.16, 0.1, 0.06, 0.02), mat('pot_terracotta'), c.x, 0.3, c.z + 0.3));
    } else {
      // Structural columns run to the wall tops and are cut there with the same dark cap as the
      // walls, so they read as holding up the floor above. Slim, so people behind stay visible.
      columns.push({ x: c.x, z: c.z, h: L.wallH, fade: 1 });
      statics.add(mesh(roundedBox(0.4, 0.1, 0.4, 0.02), mat('baseboard'), c.x, 0.05, c.z));
    }
  }
  addExpansion(L, statics);
  const dm = tileCenter(L, L.door.x, L.door.y);
  statics.add(mesh(matSheet(0.9, 0.6), surfaceMaterial('mat', P.rug_teal), dm.x, 0.012, dm.z + 0.1, { cast: false }));

  root.add(mergeStatic(statics));
  const columnSet = columns.length ? makeColumns(L, columns) : null;
  if (columnSet) root.add(columnSet.group);
  for (const key of WALL_KEYS) {
    const merged = mergeStatic(walls[key]);
    merged.position.copy(walls[key].position);
    merged.name = `wall_${key}`;
    walls[key] = merged;
    root.add(merged);
    // The merge draws all of a wall's panes as one mesh with the painted window material.
    merged.traverse((c) => { if (c.isMesh && c.material === screens.windowMaterial()) { c.userData.painted = c.material; panes.push(c); } });
  }
  const furniture = new THREE.Group();
  furniture.name = 'placed';
  root.add(furniture);
  const sheets = createBoardSheets();
  root.add(sheets.mesh);

  return {
    stage: stageIdx, expansion, key: `${stageIdx}:${expansion}`, L, root, walls, panes, clearPanes: false, furniture, columns, columnSet, sheets,
    desks: [], zones: { door: inward(L) }, dyn: { screens: [], racks: [], wallScreens: [], meetingChairs: [], noc: null },
    bounds: new THREE.Box3(new THREE.Vector3(-L.W / 2 - T, 0, -L.D / 2 - T), new THREE.Vector3(L.W / 2 + T, L.wallH, L.D / 2 + T)),
    nav: null,
  };
}

// The door tile's center, nudged toward the middle of the room.
function inward(L) {
  const d = L.doorWorld;
  const len = Math.hypot(d.x, d.z) || 1;
  return { x: d.x - (d.x / len) * 0.3, z: d.z - (d.z / len) * 0.3 };
}

// A point in front of a placed item, `dist` meters past its front edge.
// How far an item's model reaches toward its front (+z in its own frame) from its footprint center.
// Models often stop short of their footprint (an espresso machine against the wall), and a use spot
// measured from the footprint would leave people standing a tile away. Measured once per entry.
export function frontEdge(e) {
  return localBox(e).max.z;
}

// The model's bounds in its own frame (x across, z toward its front), at full size. Measured once.
export function localBox(e) {
  if (e.box) return e.box;
  const o = e.obj;
  // Measured at full size: a newly placed item may still be popping in.
  const saved = { x: o.position.x, z: o.position.z, r: o.rotation.y, s: o.scale.clone() };
  o.position.set(0, o.position.y, 0); o.rotation.y = 0; o.scale.set(1, 1, 1);
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o);
  o.position.set(saved.x, o.position.y, saved.z); o.rotation.y = saved.r; o.scale.copy(saved.s);
  o.updateMatrixWorld(true);
  if (b.isEmpty()) {
    const f = footprint(e.itemId, 0);
    b.set(new THREE.Vector3(-f.w / 2, 0, -f.h / 2), new THREE.Vector3(f.w / 2, 1, f.h / 2));
  }
  e.box = b;
  return b;
}

// A NOC's bounds without the floor glow and chairs the renderer adds round its model. Its wall of
// screens is drawn apart from the rest (`hung`) and counts whether it is whole or see-through.
function nocBox(e) {
  if (e.nocBox) return e.nocBox;
  const inner = e.obj.children[0];
  const saved = { x: e.obj.position.x, z: e.obj.position.z, r: e.obj.rotation.y, s: e.obj.scale.clone() };
  e.obj.position.set(0, e.obj.position.y, 0); e.obj.rotation.y = 0; e.obj.scale.set(1, 1, 1);
  e.obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(inner);
  for (const m of e.hung ?? []) b.expandByObject(m);
  e.obj.position.set(saved.x, e.obj.position.y, saved.z); e.obj.rotation.y = saved.r; e.obj.scale.copy(saved.s);
  e.obj.updateMatrixWorld(true);
  e.nocBox = b;
  return b;
}

function frontOf(e, dist = 0.45) {
  const r = e.target.rotY;
  const k = frontEdge(e) + dist;
  return { x: e.target.x + Math.sin(r) * k, z: e.target.z + Math.cos(r) * k, yaw: r + Math.PI };
}

// Where a group gathers at a whiteboard: 0.9 m out from its front, or from its back when the front
// faces a wall (a free-standing board reads from either side). The side kept is the one farther
// inside the room.
function boardSide(e, L = e.L) {
  const f = frontOf(e, 0.9);
  const r = e.target.rotY;
  const k = -localBox(e).min.z + 0.9;
  const b = { x: e.target.x - Math.sin(r) * k, z: e.target.z - Math.cos(r) * k, yaw: r };
  const room = (p) => Math.min(L.W / 2 - Math.abs(p.x), L.D / 2 - Math.abs(p.z));
  return e.itemId === 'whiteboard_wall' || room(f) >= room(b) ? f : b;
}

// The office: current stage shell, placed furniture, cutaway, night lamps, and stage transitions.
// onLanded(): the new office has come down onto the old one's spot, on an office move.
export function createOffice({ parent, screens, lighting, low = () => false, onLanded = () => {} }) {
  const holder = new THREE.Group();
  holder.name = 'officeHolder';
  parent.add(holder);
  let cur = null;
  let leaving = null;
  const placed = new Map();      // placed id -> { id, itemId, level, x, y, rot, obj, target, desk }
  const dying = [];
  let dust = null;
  let deskSeed = 0;
  let furnitureRev = 0;          // bumped whenever placed furniture changes shape or position
  let era = 'classic';
  let artEra = era;
  const lampMat = paletteMaterial('pal_lamp');
  const growMat = paletteMaterial('pal_grow');

  let navVersion = 0;
  const probes = new Map();   // obstaclesAt's unplaced models, one per item, level and stage
  function nav() {
    if (!cur.nav) {
      const rects = [];
      for (const e of placed.values()) rects.push(...obstaclesOf(e));
      rects.push(...(cur.propRects ?? []), ...(cur.floorRects ?? []));
      for (const [bx, by] of cur.L.blocked) rects.push({ x0: bx - cur.L.W / 2, x1: bx + 1 - cur.L.W / 2, z0: by - cur.L.D / 2, z1: by + 1 - cur.L.D / 2 });
      cur.nav = createNav(cur.L, rects, undefined, { shun: cur.agentRects });
      cur.zones.wander = wanderSpots(cur.nav, cur.L);
    }
    return cur.nav;
  }

  // Floor rectangles a placed item blocks. Desk chairs stay walkable so people can reach the seat.
  function obstaclesOf(e) {
    const t = e.target;
    const kind = kindOf(e.itemId);
    const rot = (x, z) => ({ x: t.x + Math.cos(t.rotY) * x + Math.sin(t.rotY) * z, z: t.z - Math.sin(t.rotY) * x + Math.cos(t.rotY) * z });
    const rect = (x0, z0, x1, z1) => {
      const a = rot(x0, z0), b = rot(x1, z1);
      return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
    };
    const f = footprint(e.itemId, 0);
    // A desk blocks its top and its chair: only the sitter goes in, from behind the chair.
    if (kind === 'desk') return [rect(-0.75, DESK_Z - 0.35, 0.75, DESK_Z + 0.35), rect(-0.3, SEAT_Z - 0.15, 0.3, SEAT_Z + 0.42)];
    if (kind === 'meeting') {
      const tb = e.obj.userData.table;
      return [rect(-tb.L / 2, -tb.D / 2, tb.L / 2, tb.D / 2)];
    }
    // Blocked where the model actually stands (a little past its footprint at most), so people walk
    // round what they can see and a use spot just in front stays walkable.
    const b = localBox(e);
    const cl = (v, lim) => Math.max(-lim, Math.min(lim, v));
    // The NOC's desk and the espresso bar's stools reach onto the front zone (the NOC's chairs
    // further); those block too.
    const front = (e.itemId === 'noc' ? e.obj.userData.noc?.level >= 2 : FRONT_BLOCKS.has(itemModelName(e.itemId, e.level))) ? FRONT_ZONE_M : 0;
    const box = e.itemId === 'noc' ? nocBox(e) : b.clone();
    if (e.legs && !wallAt(e)) box.max.z = Math.max(box.max.z, e.legsFront);
    // Leaves and a board stand at head height, where a chibi is widest: walkers keep further off.
    const margin = HEAD_HIGH.has(kind) ? HEAD_MARGIN : undefined;
    return [{ ...rect(cl(box.min.x, f.w / 2 + 0.1), cl(box.min.z, f.h / 2), cl(box.max.x, f.w / 2 + 0.1), cl(box.max.z, f.h / 2 + front)), margin },
      ...(e.itemId === 'noc' ? nocObstacles(e.obj).map(([x0, z0, x1, z1]) => rect(x0, z0, x1, z1)) : [])];
  }

  // A few free spots spread over the room for idle wandering.
  function wanderSpots(n, L) {
    const out = [];
    for (const [fx, fz] of [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7], [0.5, 0.5]]) {
      const x = -L.W / 2 + fx * L.W, z = -L.D / 2 + fz * L.D;
      const i = Math.floor((x + L.W / 2) / n.cell), k = Math.floor((z + L.D / 2) / n.cell);
      if (!n.blocked[i + k * n.nx] && !(cur.agentRects ?? []).some((r) => x > r.x0 - 0.3 && x < r.x1 + 0.3 && z > r.z0 - 0.3 && z < r.z1 + 0.3)) out.push({ x, z });
    }
    if (!out.length) out.push(inward(L));
    return out;
  }

  function setStage(stage, { animate = false, expansion = 0, wait = 0, back = false } = {}) {
    const ex = stage === 2 ? expansion : 0;
    if (cur && cur.key === `${stage}:${ex}`) return false;
    const next = buildStage(stage, screens, ex);
    // An expansion keeps the building: the shell swaps in place (a dust puff instead of the drop).
    const grow = !!cur && cur.stage === stage;
    if (grow) animate = false;
    if (cur && animate) {
      if (leaving) disposeStage(leaving.s);
      leaving = { s: cur };
      // Under the new floor the old office would sit in solid shadow; it is only there to be squashed.
      cur.root.traverse((o) => { o.receiveShadow = false; });
    } else if (cur) {
      disposeStage(cur);
    }
    cur = next;
    unseen = true;
    placed.clear();
    eraQueue = [];
    batch = coming = null;
    ledCache = null;
    holder.add(cur.root);
    updatePoster();
    lighting?.fitShadow(cur.bounds);
    lighting?.setInteriorLights(cur.L.lights.map((l) => ({ ...l, y: cur.L.wallH - 0.3 })));
    if (animate) {
      // The new office comes down onto the old one's spot from just above its roof, pressing it
      // flat; dust on landing.
      cur.dropFrom = leaving.s.L.wallH + (wait ? DROP_FILMED : DROP_OVER);
      cur.root.position.y = cur.dropFrom;
      // wait: seconds before it starts to come down (a camera on its way); it stays out of sight.
      cur.enterT = -wait;
      cur.root.visible = !wait;
      // The camera sees it from below, from the far side when back.
      if (wait) {
        cur.crate = crateFloor({ w: cur.L.W + 2 * T + 0.3, d: cur.L.D + 2 * T + 0.3, y: -SLAB - 0.01, back });
        cur.root.add(cur.crate.mesh);
      }
    } else if (grow) {
      spawnDust(cur.L);
    }
    return true;
  }
  // The camera it waited for isn't coming (or has gone): it comes down now.
  function dropNow() {
    if (!(cur?.enterT < 0)) return;
    cur.enterT = 0;
    cur.dropFrom += DROP_OVER - DROP_FILMED;
    uncrate(cur);
  }
  function uncrate(s) { s.crate?.dispose(); delete s.crate; }

  function disposeStage(s) {
    uncrate(s);
    holder.remove(s.root);
    s.columnSet?.dispose();
    s.sheets.dispose();
    s.root.traverse((o) => { if (o.isMesh && o.geometry.userData.merged) o.geometry.dispose(); });
  }

  function spawnDust(L) {
    if (dust) holder.remove(dust.group);
    const tex = dustTexture();
    const g = new THREE.Group();
    const parts = [];
    for (let i = 0; i < 36; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: color('wall_warm'), transparent: true, depthWrite: false, opacity: 0 }));
      const side = i % 4, u = (i / 36) * 4 % 1 - 0.5;
      const x = side < 2 ? u * L.W : (side === 2 ? -1 : 1) * L.W / 2;
      const z = side >= 2 ? u * L.D : (side === 0 ? -1 : 1) * L.D / 2;
      s.position.set(x, 0.2, z);
      s.userData.v = new THREE.Vector3(x, 0, z).normalize().multiplyScalar(1.5 + (i % 5) * 0.3);
      parts.push(s);
      g.add(s);
    }
    holder.add(g);
    dust = { group: g, parts, t: 0 };
  }

  function makeEntry(p, fixedSeed) {
    const seed = fixedSeed ?? (kindOf(p.itemId) === 'desk' ? deskSeed++ : placed.size);
    const model = buildPlacedModel(p, cur.stage, screens, seed, era, artEra);
    // The part of a floor item that hangs on the wall behind it (the coffee bar's shelf of cups) merges on
    // its own, so it can go down with the wall. So does one that stands as tall as a wall at its back (the
    // NOC's screens), so it can turn see-through.
    const tall = model.getObjectByName(`${model.userData.model}_tall`);
    const onWall = tall ?? model.getObjectByName(`${model.userData.model}_hung`);
    const apart = new THREE.Group(), under = new THREE.Group();
    if (onWall) apart.attach(onWall);
    // What a wall board stands on where there is no wall behind it.
    const stand = model.getObjectByName(`${model.userData.model}_legs`);
    if (stand) under.attach(stand);
    const obj = mergeStatic(model);
    obj.userData = { ...model.userData, kind: 'placed', placedId: p.id, itemId: p.itemId };
    const hung = onWall ? mergeStatic(apart).children.slice() : null;
    if (hung) obj.add(...hung);
    const target = placedTransform(cur.L, p);
    place(obj, target.x, 0, target.z, target.rotY);
    cur.furniture.add(obj);
    const e = { id: p.id, itemId: p.itemId, level: p.level, x: p.x, y: p.y, rot: p.rot, obj, target, seed, hung, tall: !!tall, panel: p.itemId === PIECE ? piecePanel(obj, hung ?? []) : tall ? screenPanel(hung) : boardPanel(obj, p.itemId, kindOf(p.itemId), !!stand) };
    if (p.itemId === PIECE) e.look = lookKey(pieceLook);
    if (stand) {
      localBox(e);    // the board's own box, without its legs: it is the same one hung or standing
      e.legs = mergeStatic(under).children.slice();
      e.legsFront = new THREE.Box3().setFromObject(stand).max.z;
      obj.add(...e.legs);
    }
    return e;
  }

  // Takes a piece of furniture out for good. Its merged geometry and its desk sign are its own; what else
  // it draws is shared with the models.
  function discardFurniture(obj) {
    obj.removeFromParent();
    obj.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData.sign) { o.geometry.dispose(); o.material.dispose(); } else if (o.geometry.userData.merged) o.geometry.dispose();
    });
  }

  // Ends an office move that is still running, for a company whose office stands there from the start.
  function endDrop() {
    if (leaving) { disposeStage(leaving.s); leaving = null; }
    if (cur?.enterT === undefined) return;
    uncrate(cur);
    delete cur.enterT;
    delete cur.dropFrom;  // it never lands: no dust, no thump
    cur.root.visible = true;
    cur.root.position.y = 0;
    cur.root.scale.setScalar(1);
    cur.root.updateMatrixWorld(true);   // the furniture is merged by these before the next frame is drawn
  }

  // Takes out all the furniture at once, ahead of a setPlaced for another company: its items reuse the
  // same ids, and would otherwise slide over from where the last company had them.
  let cleared = false;
  function clearPlaced() {
    endDrop();
    dropBatch();
    waits.clear();
    unshown.clear();
    for (const { obj } of [...placed.values(), ...dying]) discardFurniture(obj);
    placed.clear();
    dying.length = 0;
    eraQueue = [];
    deskSeed = 0;   // each desk's clutter, as a fresh page would lay it out
    cleared = true;
    unseen = true;
  }

  // Mirrors office.placed. New items pop in, moved items slide, removed items shrink away.
  function setPlaced(list = []) {
    if (!cur) return [];
    const seen = new Set();
    const changed = [];
    let dirty = cleared;
    let onlyAdds = !cleared;   // nothing that was there has gone, moved or changed
    cleared = false;
    for (const p of list) {
      if (!p) continue;
      seen.add(p.id);
      const prev = placed.get(p.id);
      if (prev && prev.itemId === p.itemId && prev.level === p.level && (p.itemId !== PIECE || prev.look === lookKey(pieceLook))) {
        if (prev.x !== p.x || prev.y !== p.y || prev.rot !== p.rot) {
          Object.assign(prev, { x: p.x, y: p.y, rot: p.rot, target: placedTransform(cur.L, p), sliding: true });
          dirty = true;
          onlyAdds = false;
        }
        continue;
      }
      if (prev) { discardFurniture(prev.obj); onlyAdds = false; }
      const e = makeEntry(p);
      placed.set(p.id, e);
      changed.push({ id: p.id, obj: e.obj, isNew: !prev });
      dirty = true;
    }
    for (const [id, e] of placed) {
      if (seen.has(id)) continue;
      placed.delete(id);
      dying.push({ obj: e.obj, t: 0 });
      dirty = true;
      onlyAdds = false;
    }
    if (dirty) {
      furnitureRev++;
      // Furniture only added leaves the merged batch drawing: the new piece draws on its own until the
      // next merge takes it in. Anything else gives the originals back at once.
      if (onlyAdds && batch) { dropComing(); batch.stale = true; idleT = 0; } else dropBatch();
      refresh();
      const key = blockKey;
      wallBlockers();
      updateSills();
      if (blockKey !== key) updatePoster();
    }
    return changed;
  }

  // What the company is for, from state: call before setPlaced. The piece is an item like any other, drawn as the
  // ambition and its stage say; the trophies hang with the era's wall pieces.
  let trophies = [];
  function setAmbition(state) {
    pieceLook = pieceOf(state);
    setSign(state);
    const won = (state.ambition?.finished ?? []).map((f) => f.id);
    if (won.join() === trophies.join()) return;
    trophies = won;
    if (cur) updatePoster();
  }
  const pieceEntry = () => [...placed.values()].find((q) => q.itemId === PIECE);
  // For a scene about the piece that starts in a moment, so that stagePiece has nothing left to merge or to send to
  // the graphics card: the furniture is merged again without the piece, while what is drawn stays, and the piece
  // with its parts apart is already in its place, too small to see. Returns those parts, or null when none stands
  // there. stagePiece(false) takes it back.
  function readyPiece() {
    const e = pieceEntry();
    if (!e || !cur.ambition) return null;
    if (e.open || e.next) return (e.open ?? e.next).parts;
    e.next = openPiece(pieceLook);
    e.next.group.scale.setScalar(0.001);
    e.obj.add(e.next.group);
    e.apart = true;
    if (batch) startBatch();
    return e.next.parts;
  }
  // For a scene about the piece: it stands there whole with its parts apart, whoever is behind it, and moves only
  // as the scene moves it. Returns office.current.ambition, whose `parts` are then every part of the model by name
  // (those of other stages hidden), or null when none stands there. false puts it back.
  function stagePiece(on = true) {
    const e = pieceEntry();
    if (!e || !cur.ambition) return null;
    if (!on && e.next) { e.next.group.removeFromParent(); e.next = null; }
    if (on !== !!e.open) {
      if (on) {
        // Merged without it by now, or in one go; the separate pieces only when that was never begun.
        if (e.apart && coming && !coming.waiting) finishBatch();
        e.apart = true;
        if (batch?.owners.includes(e.obj)) dropBatch();
        if (e.panel) {
          for (const m of e.panel.meshes) m.visible = true;
          e.panel.skin(1);
          Object.assign(e.panel, { fade: 1, goal: 1, t: 0, whole: true });
        }
        e.closed = e.obj.children.filter((m) => m.visible && m !== e.next?.group);
        for (const m of e.closed) m.visible = false;
        e.open = e.next ?? openPiece(pieceLook);
        e.next = null;
        const heart = e.obj.getObjectByName('piece_heart');
        if (heart) e.open.parts.heart.rotation.copy(heart.rotation);
        e.open.group.scale.setScalar(1);
        e.obj.add(e.open.group);
      } else {
        e.open.group.removeFromParent();
        for (const m of e.closed) m.visible = true;
        e.open = e.closed = null;
      }
      ledCache = null;
      cur.ambition.parts = e.open?.parts ?? null;
    }
    if (!on && e.apart) {
      // Back in with the rest at the next merge; until then it draws by itself.
      e.apart = false;
      dropComing();
      if (batch) batch.stale = true;
      idleT = 0;
    }
    return cur.ambition;
  }

  // Rebuilds everything derived from placed furniture: desks, racks, zones, nav.
  function refresh() {
    const desks = [];
    const Z = { door: inward(cur.L), coffee: null, whiteboard: null, lounge: [], meeting: null };
    cur.dyn.racks = [];
    cur.dyn.meetingChairs = [];
    cur.dyn.screens = [];
    cur.dyn.noc = null;
    cur.ambition = null;
    for (const e of placed.values()) {
      const kind = kindOf(e.itemId);
      const t = e.target;
      if (kind === 'desk') {
        const sx = t.x + Math.sin(t.rotY) * SEAT_Z, sz = t.z + Math.cos(t.rotY) * SEAT_Z;
        const d = e.desk ?? { id: e.id, screen: e.obj.userData.screen, obj: e.obj, seed: e.seed };
        d.index = desks.length;
        d.face = t.rotY + Math.PI;
        d.seat = { x: sx, z: sz, rotY: t.rotY + Math.PI };
        e.desk = d;
        desks.push(d);
        cur.dyn.screens.push(d.screen);
      } else if (kind === 'meeting') {
        if (!Z.meeting) {
          // Each chair's seat, 5 cm in from the chair toward the table (as at a desk), facing the table.
          const c = Math.cos(t.rotY), sn = Math.sin(t.rotY);
          const seats = e.obj.userData.chairs.map((ch) => {
            const h = ch.userData.home;
            const lz = h.z - Math.sign(h.z) * 0.05;
            return { x: t.x + c * h.x + sn * lz, z: t.z - sn * h.x + c * lz, yaw: t.rotY + (h.z < 0 ? 0 : Math.PI), chair: ch };
          });
          Z.meeting = { x: t.x, z: t.z, rotY: t.rotY, ...e.obj.userData.table, id: e.id, seats };
        }
        cur.dyn.meetingChairs.push(...e.obj.userData.chairs);
      } else if (e.itemId === 'noc' && e.obj.userData.noc) {
        const n = e.obj.userData.noc;
        const c = Math.cos(t.rotY), sn = Math.sin(t.rotY);
        const w = (q) => ({ x: t.x + c * q.x + sn * q.z, z: t.z - sn * q.x + c * q.z, yaw: q.yaw + t.rotY });
        cur.dyn.noc = { id: e.id, level: n.level, look: n, seats: n.seats.map((q) => ({ ...w(q), nap: q.nap })),stands: n.stands.map(w) };
      } else if (kind === PIECE) {
        if (pieceLook) cur.ambition = { ...pieceLook, group: e.obj, parts: e.open?.parts ?? null };
      } else if (kind === 'rack' || e.itemId === 'server_rack') {
        cur.dyn.racks.push(e.obj);
      } else if (e.itemId === 'espresso') {
        Z.coffee ??= frontOf(e, 0.5);
      } else if (kind === 'whiteboard' || e.itemId === 'whiteboard_wall') {
        Z.whiteboard ??= boardSide(e, cur.L);
      }
      if (LOUNGE.has(kind)) Z.lounge.push(frontOf(e, 0.45));
    }
    cur.desks = desks;
    cur.zones = { ...cur.zones, ...Z };
    cur.nav = null;
    navVersion++;
    ledCache = null;
    nav();
  }

  function deskById(id) {
    return placed.get(id)?.desk ?? null;
  }
  // The top of a desk's mouse in world space, or null for a desk without one (a laptop, a CRT).
  function deskMouse(id) {
    const o = deskById(id)?.obj, p = o?.userData.mouse;
    if (!p) return null;
    o.updateWorldMatrix(true, false);
    return p.clone().applyMatrix4(o.userData.fit).applyMatrix4(o.matrixWorld);
  }

  // kind: 'work' (the desk's own variant) | 'gray' | 'red' | 'off', or a scene's own material. Swaps only on change.
  function setDeskScreen(id, kind) {
    const d = deskById(id);
    if (!d?.screen || d.screenKind === kind) return;
    d.screenKind = kind;
    d.screen.material = kind.isMaterial ? kind : kind === 'work' ? screens.deskMaterial(d.seed) : screens.material(kind, d.seed ?? 0);
    rebatchSwaps();
  }

  // Opens a game session on the factory screen that desk `id` shows while someone plays at it.
  function startDeskGame(id, opts) {
    const d = deskById(id);
    if (d?.screen && screens) screens.startFactory(d.seed ?? 0, opts);
  }

  // LED meshes on racks and wall screens, rebuilt when furniture changes.
  let ledCache = null;
  function leds() {
    if (!ledCache) {
      ledCache = [];
      for (const e of placed.values()) {
        if (!['server_rack', 'rack', 'monitoring_wall', 'desk', PIECE].includes(e.itemId)) continue;
        e.obj.traverse((c) => { if (c.isMesh && /_led/.test(c.name)) ledCache.push({ mesh: c, phase: ledCache.length * 1.7 }); });
      }
    }
    return ledCache;
  }
  const ledBatch = createLedBatch(parent);
  function drawLeds() { ledBatch.sync(leds().map((l) => l.mesh)); }

  // "On sabbatical" sign on a desk, created on first use; it rides along with the desk.
  const signTex = sabbaticalTexture();
  function setDeskSign(id, on) {
    const d = deskById(id);
    if (!d) return;
    if (on && !d.sign) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.2), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.8, side: THREE.DoubleSide }));
      m.position.set(0, 0.74 + DY, DESK_Z + 0.2);
      m.rotation.x = -0.25;
      m.castShadow = true;
      m.userData.dynamic = true;
      m.userData.sign = true;
      d.obj.add(m);
      d.sign = m;
    }
    if (d.sign) d.sign.visible = on;
  }

  let tuck = false;
  let keepOut = new Set();
  // During a standup the empty meeting chairs tuck under the table; `occupied` chairs stay out.
  function tuckMeetingChairs(on, occupied = []) { tuck = on; keepOut = new Set(on ? occupied : []); }

  // Era dressing: rebuild placed models in place (no pop) and swap the wall dressing.
  function setEra(id, preview = id) {
    if (!id || (id === era && preview === artEra)) return false;
    era = id;
    artEra = preview;
    if (!cur) return true;
    // Only era-dressed pieces change; they are rebuilt a few per frame so a big office never hitches.
    eraQueue = [...placed.keys()].filter((pid) => ERA_DRESSED.has(kindOf(placed.get(pid).itemId)) || placed.get(pid).itemId === 'monitoring_wall');
    updatePoster();
    return true;
  }

  // The Throwback pack switching (a new company): desks rebuild in place, as for an era change.
  let throwbackSeen = false;
  function setThrowback(on) {
    if (on === throwbackSeen) return;
    throwbackSeen = on;
    if (cur) eraQueue = [...placed.keys()].filter((pid) => kindOf(placed.get(pid).itemId) === 'desk');
  }

  const ERA_DRESSED = new Set(['desk', 'meeting', 'cooler', 'fridge']);
  const ERA_PER_FRAME = 4;
  let eraQueue = [];
  // A desk's chair as its own object, to roll it (someone getting up), or merged back in. Returns the
  // chair (its local z is SEAT_Z + CHAIR_Z at rest) or null. Rebuilds just that desk.
  function freeChair(deskId, on = true) {
    const old = placed.get(deskId);
    if (!old?.desk) return null;
    if (!!old.freeChair === on) return on ? old.chair : null;
    discardFurniture(old.obj);
    const e = makeEntry({ ...old, freeChair: on }, old.seed);
    e.desk = { ...old.desk, screen: e.obj.userData.screen, obj: e.obj, sign: null, screenKind: null, role: undefined };
    e.freeChair = on;
    e.chair = on ? e.obj.getObjectByName('chair') : null;
    placed.set(old.id, e);
    dropBatch();
    refresh();
    return e.chair;
  }

  function rebuildForEra() {
    let n = 0;
    while (eraQueue.length && n < ERA_PER_FRAME) {
      const old = placed.get(eraQueue.shift());
      if (!old) continue;
      n++;
      discardFurniture(old.obj);
      const e = makeEntry(old, old.seed);
      if (old.desk) e.desk = { ...old.desk, screen: e.obj.userData.screen, obj: e.obj, sign: null, screenKind: null, role: undefined };
      placed.set(old.id, e);
    }
    if (n) { furnitureRev++; dropBatch(); refresh(); }
  }

  // World boxes of the placed furniture at rest, for the ceiling to hang its fixtures clear of.
  function furnitureBoxes() {
    const out = [];
    for (const e of placed.values()) {
      const b = localBox(e), t = e.target;
      const [x0, x1, z0, z1] = [
        [b.min.x, b.max.x, b.min.z, b.max.z], [b.min.z, b.max.z, -b.max.x, -b.min.x],
        [-b.max.x, -b.min.x, -b.max.z, -b.min.z], [-b.max.z, -b.min.z, b.min.x, b.max.x],
      ][Math.round(t.rotY / (Math.PI / 2)) & 3];
      out.push({ x0: t.x + x0, x1: t.x + x1, z0: t.z + z0, z1: t.z + z1, top: b.max.y });
    }
    return out;
  }

  function updatePoster() {
    dropBatch();
    if (dressing) { dressing.removeFromParent(); disposeDressing(dressing); dressing = null; }
    if (!cur) return;
    const hung = hungSpans(), signs = signSpans();
    dressing = eraDressing(cur.L, era, wallBlockers().concat(hung), artEra, trophies, signs);
    dressing.userData.around = hung.concat(signs);
    cur.root.add(dressing);
    setQuality();
  }
  // What stories and rewards have hung on the back walls ({ wall, a, b }), which the era's pieces keep
  // clear of. The rival's board and the company's sign aren't in it: they find themselves a new place
  // (rival.js, company-sign.js).
  const hungSpans = () => (cur?.root.children ?? []).filter((o) => o.userData.span && !o.userData.movesOver).map((o) => o.userData.span);
  const signSpans = () => (cur?.root.children ?? []).filter((o) => o.userData.sign).map((o) => o.userData.span);
  // Call after hanging something on a wall or taking it down: the era's pieces move over when it covers
  // one, and spread out again once it has gone.
  function settleWalls() {
    if (!dressing) return;
    const now = hungSpans().concat(signSpans());
    const covered = now.some((s) => dressing.userData.spans.some((d) => spansMeet(s, d)));
    if (covered || dressing.userData.around.some((s) => !now.includes(s))) updatePoster();
  }
  function setQuality() { tintFloors(era); }
  let dressing = null;
  let blockKey = '';
  // Stretches of the back walls hidden behind tall furniture, so wall pieces hang where they show.
  function wallBlockers() {
    const out = tallAgainst().filter((o) => o.wall === 'x' || o.wall === 'z');
    blockKey = out.map((o) => `${o.wall}${o.a.toFixed(1)},${o.b.toFixed(1)}`).sort().join('|');
    return out;
  }
  // The same of all four walls.
  function tallAgainst() {
    const out = [];
    for (const e of placed.values()) {
      const b = localBox(e);
      if (b.max.y < 1.25) continue;
      const t = e.target, c = Math.cos(t.rotY), sn = Math.sin(t.rotY);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [lx, lz] of [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.min.x, b.max.z], [b.max.x, b.max.z]]) {
        const x = t.x + c * lx + sn * lz, z = t.z - sn * lx + c * lz;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      if (x0 < -cur.L.W / 2 + 0.8) out.push({ wall: 'x', a: z0 - 0.1, b: z1 + 0.1 });
      if (z0 < -cur.L.D / 2 + 0.8) out.push({ wall: 'z', a: x0 - 0.1, b: x1 + 0.1 });
      if (x1 > cur.L.W / 2 - 0.8) out.push({ wall: 'px', a: z0 - 0.1, b: z1 + 0.1 });
      if (z1 > cur.L.D / 2 - 0.8) out.push({ wall: 'pz', a: x0 - 0.1, b: x1 + 0.1 });
    }
    return out;
  }

  // Window sills stand 0.15 m into the room: one with furniture taller than it standing against the
  // wall below it is hidden, since the furniture would stand in it. Any wall, front walls included.
  function updateSills() {
    if (!cur) return;
    if (!cur.sills) { cur.sills = []; cur.root.traverse((o) => { if (o.userData.sill) cur.sills.push(o); }); }
    if (!cur.sills.length) return;
    const L = cur.L, near = [];
    for (const e of placed.values()) {
      const b = localBox(e);
      if (b.max.y < 0.9) continue;
      const t = e.target, c = Math.cos(t.rotY), sn = Math.sin(t.rotY);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [lx, lz] of [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.min.x, b.max.z], [b.max.x, b.max.z]]) {
        const x = t.x + c * lx + sn * lz, z = t.z - sn * lx + c * lz;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      if (x0 < -L.W / 2 + 0.3) near.push({ wall: 'x', a: z0, b: z1 });
      if (x1 > L.W / 2 - 0.3) near.push({ wall: 'px', a: z0, b: z1 });
      if (z0 < -L.D / 2 + 0.3) near.push({ wall: 'z', a: x0, b: x1 });
      if (z1 > L.D / 2 - 0.3) near.push({ wall: 'pz', a: x0, b: x1 });
    }
    for (const m of cur.sills) {
      const w = m.userData.sill;
      m.visible = !near.some((n) => n.wall === w.wall && n.a < w.b && n.b > w.a);
    }
  }

  // Team mat under a desk set, tinted by the sitter's role; an empty desk gets a neutral mat.
  // Every mat is muted so the person on it stays the brighter; pink and purple need it most.
  const LOUD_MATS = new Set(['designer', 'sales']);
  const rugMats = new Map();
  function setDeskRole(id, role) {
    const d = deskById(id);
    const rug = d?.obj.userData.rug;
    if (!rug || d.role === role) return;
    d.role = role;
    const key = role ?? 'none';
    let m = rugMats.get(key);
    if (!m) {
      const base = color('stone_alt');
      const c = role ? new THREE.Color(ROLE_COLORS[role] ?? P.laminate).lerp(base, 0.55) : color('wall_trim').clone().lerp(base, 0.5);
      if (role) { const { h, s, l } = c.getHSL({}); c.setHSL(h, s * (LOUD_MATS.has(role) ? 0.7 : 0.85), l); }
      m = new THREE.MeshStandardMaterial({ color: c, map: surfaceTexture('mat'), roughness: 0.95 });
      rugMats.set(key, m);
    }
    rug.material = m;
    rebatchSwaps();
  }

  // Idle furniture is drawn as one merged batch per material. A change (a sale or a move, an era, an item
  // hidden for a move) drops the batch and shows the originals until things settle; a piece only added
  // leaves it drawing, stale, until a new merge is whole. Parts that swap
  // material while idle (desk screens, team mats) sit in a small batch of their own, which a swap
  // rebuilds on the spot without touching the rest.
  let batch = null;
  let coming = null; // the batch being merged, a bit each frame; whatever is drawn now stays until it is whole
  let idleT = 0;
  const BATCH_AFTER = 0.5;
  const POINTS = 20000;   // merged in one frame
  // Furniture none of which has been drawn (a new shell, another company) is merged before its first
  // frame rather than after BATCH_AFTER: a piece drawn on its own stays on the graphics card.
  let unseen = true;
  // After a change the separate pieces are drawn, and so uploaded, until they are merged again. Their
  // buffers are freed once the batch has stood this long, so placing several things in a row does not
  // upload them again each time.
  const FREE_AFTER = 3;
  let standingT = 0;
  let piecesFreed = false;
  function freePieces() {
    for (const m of [...batch.members, ...batch.swaps]) if (m.geometry.userData.merged) m.geometry.dispose();
    piecesFreed = true;
  }
  function disposeGroup(g) {
    g.removeFromParent();
    g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  }
  function dropBatch() {
    idleT = 0;
    dropComing();
    if (!batch) return;
    for (const m of batch.members) { m.visible = true; m.userData.drawnByBatch = false; }
    for (const m of batch.swaps) { m.visible = true; m.userData.drawnByBatch = false; }
    disposeGroup(batch.group);
    if (batch.swapGroup) disposeGroup(batch.swapGroup);
    batch = null;
  }
  function dropComing() {
    if (coming) disposeGroup(coming.merge.group);
    coming = null;
  }
  // Pieces that stand-ins go up for as a company moves in (move-wave.js), by id: out of sight, and whoever
  // sits at one, and what lies on it, waits until its stand-in is up. An empty list shows them all again.
  // mergeWaiting() starts merging them with the rest meanwhile, so that they can be shown merged at once.
  const waits = new Set(), unshown = new Set();
  function setWaiting(ids) {
    for (const obj of unshown) obj.visible = true;
    unshown.clear();
    waits.clear();
    if (!ids.length && coming?.waiting && !stirred(coming)) { finishBatch(); return; }
    for (const id of ids) {
      const { obj } = placed.get(id);
      obj.visible = false;
      unshown.add(obj);
      waits.add(id);
    }
    dropBatch();
    unseen = true;   // merged before they are drawn
  }
  function buildSwaps() {
    if (!batch.swaps.length) return;
    batch.swapGroup = batchMeshes(batch.swaps, cur.furniture);
    // Hidden meshes the batch draws in their place; drawnByBatch tells the probe they still show.
    for (const m of batch.swaps) { m.visible = false; m.userData.drawnByBatch = true; }
    cur.furniture.add(batch.swapGroup);
  }
  function rebatchSwaps() {
    if (!batch) return;
    if (batch.swapGroup) disposeGroup(batch.swapGroup);
    batch.swapGroup = null;
    buildSwaps();
  }
  // Starts merging everything that stands still. waiting: with the pieces that are out of sight for now.
  function startBatch({ waiting = false } = {}) {
    dropComing();
    const members = [];
    const swaps = [];
    const owners = [];
    // What the batch being replaced draws is hidden, and still part of the office.
    const shows = (m) => m.visible || m.userData.drawnByBatch;
    for (const e of placed.values()) {
      // apart: about to be a scene's (readyPiece), or in one.
      if (!(e.obj.visible || (waiting && unshown.has(e.obj))) || e.sliding || e.apart) continue;
      owners.push(e.obj);
      for (const m of e.obj.children) {
        if (!m.isMesh || !shows(m) || (e.panel?.loose && e.panel.meshes.includes(m))) continue;
        if (!m.userData.dynamic) members.push(m);
        else if (m.userData.batch) swaps.push(m);
      }
    }
    // The wall dressing shares most of its palette materials with the furniture, so its merged
    // meshes join the batch and those materials draw once.
    if (dressing?.parent) {
      for (const g of [dressing, ...dressing.userData.pieces]) {
        if (!g.visible) continue;
        owners.push(g);
        for (const m of g.children) {
          if (m.isMesh && shows(m) && !m.userData.dynamic && !Array.isArray(m.material) && !m.material.map) members.push(m);
        }
      }
    }
    if (members.length + swaps.length < 2) return;
    coming = { merge: spreadMerge(members, cur.furniture), members, swaps, owners, waiting };
    cur.furniture.add(coming.merge.group);
  }
  // Puts it, whole, in place of what is drawn.
  function swapBatch() {
    const { merge, members, swaps, owners } = coming;
    coming = null;
    dropBatch();
    merge.show();
    for (const m of members) { m.visible = false; m.userData.drawnByBatch = true; }
    batch = { group: merge.group, members, swaps, swapGroup: null, owners };
    standingT = 0;
    piecesFreed = false;
    buildSwaps();
  }
  function finishBatch() {
    if (!coming) return;
    coming.merge.step(Infinity);
    swapBatch();
  }
  function buildBatch() { startBatch(); finishBatch(); }
  // Something hid or moved an item (build mode moving it, a pop).
  const stirred = ({ owners }) => owners.some((o) => !(o.visible || unshown.has(o)) || o.scale.x !== 1 || !o.parent);
  function updateBatch(dt) {
    if ((batch && stirred(batch)) || (coming && stirred(coming))) { dropBatch(); return; }   // back to the originals
    if (coming) {
      // It goes in the frame after the last bit, which uploads it, or once its waiting pieces may show.
      if (!coming.whole) coming.whole = coming.merge.step(POINTS); else if (!coming.waiting) swapBatch();
      return;
    }
    if (batch && !batch.stale) {
      if (!piecesFreed && (standingT += dt) >= FREE_AFTER) freePieces();
      return;
    }
    const busy = eraQueue.length || dying.length || [...placed.values()].some((e) => e.sliding || e.obj.scale.x !== 1);
    idleT = busy ? 0 : idleT + dt;
    if (idleT >= BATCH_AFTER && placed.size) startBatch();
  }

  // The wall a placed item's back is turned to, however far off it is.
  function wallFacing(e) {
    const bx = -Math.sin(e.target.rotY), bz = -Math.cos(e.target.rotY);
    return WALL_KEYS.find((key) => bx * OUTWARD[key][0] + bz * OUTWARD[key][1] > 0.5);
  }
  // The same wall when the item stands right at it, or null.
  function wallAt(e) {
    const t = e.target, key = wallFacing(e), [ox, oz] = OUTWARD[key];
    return (cur.L[ox ? 'W' : 'D'] / 2) - (t.x * ox + t.z * oz) - (ox ? t.w : t.h) / 2 < 0.35 ? key : null;
  }

  // Whatever hangs on a wall goes and comes back with it: the era's pieces, anything added to the
  // office's root that names its wall (userData.span.wall or userData.hangs), and boards from the
  // shop. A board stays up while the player is building, so it can be found and moved; one without a wall
  // at its back stands on its legs instead, and stays. A floor item's hung part shows only with a wall
  // behind it, so out in the room it is left off. A tall part stands on its own and always stays
  // (fadeBoards).
  function hangWithWalls(building) {
    const up = (key) => cur.walls[key].visible;
    let changed = false;
    for (const o of dressing?.userData.pieces ?? []) if (o.visible !== up(o.userData.hangs)) { o.visible = !o.visible; changed = true; }
    for (const o of cur.root.children) { const key = o.userData.span?.wall ?? o.userData.hangs; if (key) o.visible = up(key); }
    for (const e of placed.values()) {
      if (e.tall || (!e.hung && !WALL_HUNG.has(e.obj.userData.model))) continue;
      const key = wallAt(e);
      if (e.legs && !key !== (e.legsUp ?? true)) {
        e.legsUp = !key;
        e.obj.userData.offLegs = !!key;
        dropBatch();
        for (const m of e.legs) m.visible = e.legsUp;
      }
      if (e.hung) {
        const show = !!key && up(key);
        if (show === (e.hungUp ?? true)) continue;
        e.hungUp = show;
        e.obj.userData.wallDown = !show;
        dropBatch();          // first: it shows every mesh it had been drawing
        for (const m of e.hung) m.visible = show;
        continue;
      }
      const hide = !!key && !building && !up(key);
      if (hide === !!e.wallDown) continue;
      e.wallDown = hide;
      e.obj.visible = !hide;
      changed = true;
    }
    if (!changed) return;
    dropBatch();
    // Everything is merged again from here: a board that is whole now goes back in with the rest.
    for (const e of placed.values()) if (e.panel?.whole) e.panel.loose = false;
  }
  let buildMode = false;

  const camDir = new THREE.Vector2();
  // inside: a first-person view, which sees every wall (no cutaway). facing: a wall the close camera
  // looks at, which shows as well. building: build mode is on. playDt: seconds the office lives through, 0 while
  // it is paused, for what turns by itself.
  function update(dt, { yaw = Math.PI / 4, env, inside = false, facing = null, building = false, playDt = dt } = {}) {
    if (!cur) return;
    buildMode = building;
    if (eraQueue.length) rebuildForEra();
    updateBatch(dt);
    camDir.set(Math.sin(yaw), Math.cos(yaw));
    for (const key of WALL_KEYS) {
      const [ox, oz] = OUTWARD[key];
      cur.walls[key].visible = inside || key === facing || ox * camDir.x + oz * camDir.y < 0.2;
    }
    hangWithWalls(building);
    if (unseen) { unseen = false; if (!batch && placed.size) buildBatch(); }
    // The era's ceiling exists once someone first looks from inside, and is rebuilt when the era, the
    // quality setting or the furniture under it changes while it shows (once an era's refit is done).
    const roofEra = eraArtActive() && CEILINGS[artEra] ? artEra : era;
    const c = cur.ceiling?.userData;
    if (inside && (!c || c.low !== low() || c.era !== roofEra || (c.rev !== furnitureRev && !eraQueue.length))) {
      if (cur.ceiling) { cur.ceiling.removeFromParent(); cur.ceiling.traverse((o) => { if (o.isMesh && o.geometry.userData.merged) o.geometry.dispose(); }); }
      cur.ceiling = buildCeiling(cur.L, low(), roofEra, { garage: cur.stage === 0, columns: cur.columns, furniture: furnitureBoxes() });
      cur.ceiling.userData.rev = furnitureRev;
      cur.root.add(cur.ceiling);
    }
    if (cur.ceiling) cur.ceiling.visible = inside;
    if (cur.clearPanes !== inside) setPanes(cur.panes, (cur.clearPanes = inside));
    if (env) {
      const n = THREE.MathUtils.smoothstep(env.night, 0.2, 0.9);
      if (lampMat) setGlowBase(lampMat, THREE.MathUtils.lerp(0.9, 3.2, n));
      if (growMat) setGlowBase(growMat, THREE.MathUtils.lerp(1.4, 2.8, n));
      if (cur.clearPanes) nightGlass(n);
    }
    const k = 1 - Math.exp(-dt * 10);
    for (const e of placed.values()) {
      if (e.itemId === PIECE && !e.open) movePiece(e.obj, playDt, inside ? null : yaw);
      if (!e.sliding) continue;
      const o = e.obj;
      o.position.x += (e.target.x - o.position.x) * k;
      o.position.z += (e.target.z - o.position.z) * k;
      let dr = ((e.target.rotY - o.rotation.y + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (dr < -Math.PI) dr += Math.PI * 2;
      o.rotation.y += dr * k;
      if (Math.hypot(e.target.x - o.position.x, e.target.z - o.position.z) < 0.005 && Math.abs(dr) < 0.005) {
        place(o, e.target.x, 0, e.target.z, e.target.rotY);
        e.sliding = false;
      }
    }
    for (let i = dying.length - 1; i >= 0; i--) {
      const d = dying[i];
      d.t += dt;
      const s = Math.max(0.001, 1 - d.t / 0.18);
      d.obj.scale.setScalar(s);
      if (d.t >= 0.18) { discardFurniture(d.obj); dying.splice(i, 1); }
    }
    for (const ch of cur.dyn.meetingChairs) {
      ch.position.lerp(tuck && !keepOut.has(ch) ? ch.userData.tucked : ch.userData.home, 1 - Math.exp(-dt * 6));
    }
    // Moving office, one swap in place: the new office comes down (ENTER_S) onto the old one's spot,
    // and once its floor reaches the old walls it presses the old office flat into the ground
    // as it lands, then squashes a little and dust puffs out.
    if (cur.enterT !== undefined) {
      cur.enterT += dt;
      if (cur.enterT >= 0) cur.root.visible = true;
      const q = Math.min(1, Math.max(0, cur.enterT) / ENTER_S);
      // Falls for the first LAND_AT of the time, speeding up, then squashes on the landing.
      const f = Math.min(1, q / LAND_AT), fallen = cur.crate ? FALLING + (1 - FALLING) * f : f;
      cur.root.position.y = cur.dropFrom * (1 - fallen * fallen);
      if (leaving) {
        const top = leaving.s.L.wallH + 0.1;
        const sy = Math.max(0.001, Math.min(1, cur.root.position.y / top));
        const spread = 1 + (1 - sy) * 0.06;
        leaving.s.root.scale.set(spread, sy, spread);
        if (f >= 1) { disposeStage(leaving.s); leaving = null; }
      }
      const land = f >= 1 ? Math.sin(((q - LAND_AT) / (1 - LAND_AT)) * Math.PI) * 0.05 : 0;
      cur.root.scale.set(1 + land * 0.5, 1 - land, 1 + land * 0.5);
      if (f >= 1 && !cur.landed) { cur.landed = true; uncrate(cur); spawnDust(cur.L); onLanded(); }
      if (q >= 1) { cur.root.position.y = 0; cur.root.scale.setScalar(1); delete cur.enterT; }
    }
    if (dust) {
      dust.t += dt;
      const q = dust.t / 1.4;
      for (const s of dust.parts) {
        s.position.addScaledVector(s.userData.v, dt * (1 - q));
        s.position.y += dt * 0.4;
        const sc = 0.6 + q * 1.6;
        s.scale.set(sc, sc, 1);
        s.material.opacity = Math.max(0, Math.min(1, dust.t / 0.35 - 0.3) * (1 - q)) * 0.7;
      }
      if (q >= 1) { holder.remove(dust.group); for (const s of dust.parts) s.material.dispose(); dust = null; }
    }
  }

  // What a line of sight can be blocked by, for staging raycasts: each placed item's own meshes
  // (tested per mesh, so their bounds cull a ray early; the merged idle batch would put every
  // triangle in one mesh), and with shell the walls, floor and columns too. A mesh blocks when it
  // is drawn, or when the batch draws it for it, or when it is a board that has turned see-through
  // (it is whole again as soon as a shot begins). The raycaster ignores visibility, so the caller asks.
  // pillars: false leaves the columns out. plates: the signs on people's desks (nameplates.js) as well.
  let deskPlates = null;
  function sightBlockers({ shell = false, pillars = true, plates = false } = {}) {
    const hidden = new Set(batch ? [...batch.members, ...batch.swaps] : []);
    for (const e of placed.values()) if (e.panel && !e.panel.whole) for (const m of e.panel.meshes) hidden.add(m);
    const targets = [...placed.values()].filter((e) => e.obj.visible).map((e) => e.obj);
    if (shell && cur) for (const c of cur.root.children) if (c !== cur.furniture && (pillars || c !== cur.columnSet?.group)) targets.push(c);
    if (plates && deskPlates) targets.push(deskPlates);
    const drawn = (m) => { if (hidden.has(m)) return true; for (let o = m; o; o = o.parent) if (!o.visible) return false; return true; };
    return { targets, drawn };
  }

  return {
    sightBlockers,
    // All those signs as one mesh, or null for none.
    setPlates(mesh) { deskPlates = mesh; },
    hungSpans, settleWalls, setStage, dropNow, setAmbition, readyPiece, stagePiece, setPlaced, clearPlaced, freeChair, setDeskScreen, startDeskGame, setDeskSign, setDeskRole, setEra, setThrowback, setQuality, leds, drawLeds, update, nav, tuckMeetingChairs, deskById, deskMouse,
    get era() { return era; },
    get current() { return cur; },
    // A new office is on its way down.
    get dropping() { return cur?.enterT !== undefined; },
    get placed() { return placed; },
    setWaiting,
    mergeWaiting() { startBatch({ waiting: true }); },
    stand: (id) => waits.delete(id),
    // Not there to be seen, so nothing may stand on it: still being put up, or given way to a picture (clearFor).
    waiting: (id) => waits.has(id) || !!placed.get(id)?.yields,
    // Whether somebody at p, on the floor, is at something that has given way: in its chair, on it or right by it.
    gaveWay(p, by = 0.5) {
      for (const { yields, target: t } of placed.values()) if (yields && Math.abs(p.x - t.x) < t.w / 2 + by && Math.abs(p.z - t.z) < t.h / 2 + by) return true;
      return false;
    },
    // A placed item's model again, before its meshes are merged.
    unmerged(id) { const e = placed.get(id); return e ? buildPlacedModel(e, cur.stage, screens, e.seed, era, artEra) : null; },
    // Builders for these items (an item id, or a model name with its level) as they would look bought now,
    // unmerged. No two desks in a row are the same, so of those it gives the next three.
    samples: (ids) => ids.flatMap((id) => {
      const [, itemId, level] = /^(.+)_l([123])$/.exec(id) ?? [null, id, 1];
      return (itemId === 'desk' ? [0, 1, 2].map((i) => deskSeed + i) : [0]).map((seed) => () => buildPlacedModel({ itemId, level: +level }, cur.stage, screens, seed, era, artEra));
    }),
    // What the furniture stands in.
    get floorGroup() { return cur?.furniture; },
    get bounds() { return cur?.bounds; },
    // The wall an item placed at `target` (from placedTransform) has right behind it, or null.
    wallBehind: (target) => wallAt({ target }),
    // Stretches of the back walls already taken, as { wall, a, b } along the wall: windows, doors,
    // the era's wall pieces (decor: true), and tall furniture. Staged wall props hang clear of them.
    get wallBusy() {
      if (!cur) return [];
      const ops = cur.L.openings.filter((o) => o.wall === 'x' || o.wall === 'z').map((o) => ({ wall: o.wall, a: o.at - o.width / 2, b: o.at + o.width / 2 }));
      return ops.concat((dressing?.userData.spans ?? []).concat(signSpans()).map((b) => ({ ...b, decor: true })), wallBlockers());
    },
    // The same of all four walls, with what the building itself has standing at them. Of the era's pieces
    // only the countdown clock is in it: the others make room for what is hung.
    wallsTaken() {
      if (!cur) return [];
      const { W, D, openings, blocked } = cur.L, own = [];
      for (const [x, y] of blocked) {
        const a = { x: x - W / 2 - 0.1, z: y - D / 2 - 0.1 }, b = { x: a.x + 1.2, z: a.z + 1.2 };
        for (const wall of [...(x === 0 ? ['x'] : []), ...(x === W - 1 ? ['px'] : [])]) own.push({ wall, a: a.z, b: b.z });
        for (const wall of [...(y === 0 ? ['z'] : []), ...(y === D - 1 ? ['pz'] : [])]) own.push({ wall, a: a.x, b: b.x });
      }
      if (dressing?.userData.clock) own.push(dressing.userData.clock);
      return own.concat(openings.map((o) => ({ wall: o.wall, a: o.at - o.width / 2, b: o.at + o.width / 2 })), tallAgainst());
    },
    // The countdown clock on the wall, { wall, x, y, z, rotY, up }, or null. up: its wall is showing.
    get clock() {
      const c = dressing?.userData.clock;
      return c ? { ...c, up: cur.walls[c.wall].visible } : null;
    },
    // Bumps whenever the walkable grid is rebuilt (furniture placed, moved or removed).
    get navVersion() { return navVersion; },
    // For checks and the scene dump: the rectangles the walkable grid is built from, and whose each is
    // (a placed item's id, 'prop', or 'pillar'). The grid blocks a cell whose centre is within the
    // grid's clearance of one.
    obstacles() {
      if (!cur) return [];
      const out = [];
      for (const e of placed.values()) for (const r of obstaclesOf(e)) out.push({ by: e.id, itemId: e.itemId, ...r });
      for (const r of cur.propRects ?? []) out.push({ by: 'prop', ...r });
      for (const r of cur.floorRects ?? []) out.push({ by: 'floor', ...r });
      for (const [bx, by] of cur.L.blocked) out.push({ by: 'pillar', x0: bx - cur.L.W / 2, x1: bx + 1 - cur.L.W / 2, z0: by - cur.L.D / 2, z1: by + 1 - cur.L.D / 2 });
      return out;
    },
    // The obstacle rects an item would have at { itemId, level, x, y, rot } if placed there (the build
    // preview's what-if), measured from its model as obstacles() measures a placed one.
    obstaclesAt(p) {
      if (!cur) return [];
      const key = `${p.itemId}|${p.level ?? 1}|${cur.stage}`;
      let probe = probes.get(key);
      if (!probe) { probe = { itemId: p.itemId, obj: buildPlacedModel({ itemId: p.itemId, level: p.level ?? 1, rot: 0 }, cur.stage) }; probes.set(key, probe); }
      probe.target = placedTransform(cur.L, p);
      let rects;
      // An item dressed only once placed (the NOC) is measured by its footprint.
      try { rects = obstaclesOf(probe); } catch { const t = probe.target; rects = [{ x0: t.x - t.w / 2, x1: t.x + t.w / 2, z0: t.z - t.h / 2, z1: t.z + t.h / 2 }]; }
      return rects.map((r) => ({ by: 'probe', itemId: p.itemId, ...r }));
    },
    // Floor rectangles of staged props standing in the office ({ x0, x1, z0, z1 }). A change
    // rebuilds the walking grid, which re-routes walkers and steps aside anyone standing inside.
    setPropObstacles(rects) {
      if (!cur) return;
      const key = rects.map((r) => [r.x0, r.x1, r.z0, r.z1].map((v) => v.toFixed(2)).join(',')).join('|');
      if (key === (cur.propKey ?? '')) return;
      cur.propKey = key;
      cur.propRects = rects;
      cur.nav = null;
      navVersion++;
    },
    // Floor rectangles people hold for a staged moment (dancers on their spots), kept apart from
    // the props' own so each side replaces only its own. The same rebuild follows a change.
    setFloorObstacles(rects) {
      if (!cur) return;
      const key = rects.map((r) => [r.x0, r.x1, r.z0, r.z1].map((v) => v.toFixed(2)).join(',')).join('|');
      if (key === (cur.floorKey ?? '')) return;
      cur.floorKey = key;
      cur.floorRects = rects;
      cur.nav = null;
      navVersion++;
    },
    // Floor rectangles of the agents' stations (agents.js). They are not in obstacles(), as a station gives way
    // to whoever needs its floor: people only go round them where they can. Nobody on their way is sent anew.
    setAgentFloor(rects) {
      if (!cur) return;
      const key = rects.map((r) => [r.x0, r.x1, r.z0, r.z1].map((v) => v.toFixed(2)).join(',')).join('|');
      if (key === (cur.agentKey ?? '')) return;
      cur.agentKey = key;
      cur.agentRects = rects;
      cur.nav = null;
    },
    get agentFloor() { return cur?.agentRects ?? []; },
    get propFloor() { return cur?.propRects ?? []; },
    // A walk grid of the furniture alone: no staged props, dancers or stations.
    furnitureNav() { return createNav(cur.L, this.obstacles().filter((o) => !['prop', 'floor'].includes(o.by))); },
    setAgentsOnline,
    // Boards with somebody standing behind them give way to a see-through sheet, and so do big screens in
    // front of anybody, seated or standing. `standing`, `still`: floor positions of whoever is on their feet
    // and of everybody, without those on their way somewhere, so nobody just walking past makes one come
    // and go.
    fadeBoards(camera, { standing, still }, dt) {
      if (!cur) return;
      const thin = [];
      for (const e of placed.values()) {
        const p = e.panel;
        if (!p) continue;
        const settled = e.obj.visible && !e.open && !e.sliding && e.obj.scale.x === 1 && !buildMode;
        // `leaf`: a door that stands open (fridge.js), where it is now.
        const people = e.tall ? still : standing;
        const covers = () => p.boxes ? hidesFace(p.boxes, e.obj, camera, people) : hidesSomeone(p.box, e.obj, camera, people, p.reach) || (!!p.leaf && hidesSomeone(p.leaf.box, p.leaf, camera, people));
        const hides = settled && thin.length < cur.sheets.most && (!!e.yields || (!p.only && covers()));
        if (!settled) Object.assign(p, { fade: 1, goal: 1, t: 0 });
        const less = settled && stepPanel(p, hides, dt);
        if (p.skin) p.skin(less ? p.fade : 1); else if (less) thin.push(e);
        if (p.whole !== less) continue;
        p.whole = !less;
        // Out of the merged furniture from the first time it gives way, so that it can come and go
        // without everything being merged again.
        if (less && !p.loose) { p.loose = true; dropBatch(); }
        for (const m of p.meshes) m.visible = p.whole;
        if (e.obj.userData.noc) e.obj.userData.noc.lampOff = !p.whole;
        if (p.only && p.whole && !e.yields) e.panel = null;
      }
      cur.sheets.show(thin);
    },
    // Whatever stands between any of the `lenses` and any of the `points` ([x, y, z] each) gives way like a
    // board, all of it, until the next call: for a picture that has to show them. but: the item it is of.
    clearFor(lenses = [], points = [], but = null) {
      const drawn = lenses.length && sightBlockers().drawn, ray = new THREE.Raycaster(), from = new THREE.Vector3(), way = new THREE.Vector3();
      for (const e of placed.values()) {
        e.yields = false;
        if (!drawn || e.obj === but || !e.obj.visible) continue;
        const meets = solidTester(e.obj, drawn);
        e.yields = lenses.some((l) => points.some((p) => {
          way.set(...p).sub(from.set(...l));
          ray.far = way.length();
          ray.set(from, way.normalize());
          return meets(ray);
        }));
        if (!e.yields || e.panel) continue;
        const meshes = [];
        e.obj.traverse((m) => { if (m.isMesh && drawn(m)) meshes.push(m); });
        const sized = (m) => { m.geometry.computeBoundingBox(); const s = m.geometry.boundingBox.getSize(way); return s.x * s.y * s.z; };
        const main = meshes.reduce((a, b) => (sized(b) > sized(a) ? b : a));
        // only: it has no other reason to give way.
        e.panel = { meshes, box: ownBox(e.obj), color: main.material.color ?? color('wood_honey'), fade: 1, t: 0, whole: true, loose: false, only: true };
      }
    },
    // Columns standing in front of anyone (on screen, nearer the camera) fade to SEEN_THROUGH. `passing`:
    // (x, z, height) -> how much the camera is flying right by one there, 0 to 1; at 1 it clears away altogether.
    fadeColumns(camera, people, dt, passing = null) {
      if (!cur?.columns?.length) return;
      const k = 1 - Math.exp(-dt * 10);
      const a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
      const cp = new THREE.Vector3();
      for (const col of cur.columns) {
        a.set(col.x, 0, col.z).project(camera);
        b.set(col.x, col.h, col.z).project(camera);
        const half = 0.3 * Math.abs(b.y - a.y) / col.h + 0.02;
        const camD = camera.position.distanceTo(cp.set(col.x, 0, col.z));
        let hide = false;
        for (const pos of people) {
          p.set(pos.x, 0.5, pos.z).project(camera);
          if (Math.abs(p.x - a.x) > half + 0.03 || p.y < a.y - 0.02 || p.y > b.y + 0.02) continue;
          q.set(pos.x, 0.5, pos.z);
          if (camera.position.distanceTo(q) > camD) { hide = true; break; }
        }
        // A settled column snaps to fully solid; only a solid one casts a shadow (a dark streak
        // under something barely visible reads as dirt).
        col.fade += ((hide ? SEEN_THROUGH : 1) - col.fade) * k;
        if (!hide && col.fade > 0.99) col.fade = 1;
        if (passing) col.fade = Math.min(col.fade, 1 - passing(col.x, col.z, col.h));
      }
      cur.columnSet?.refresh();
    },
    // Height of the office shell while it moves in (0 when settled), so people move with it.
    get shellY() { return cur?.root.visible === false ? null : cur?.root.position.y ?? 0; },
  };
}

// The widest stretch of a back wall between openings, as [from, to] along the wall.
export function wallGap(L, wall) {
  const len = wall === 'x' ? L.D : L.W;
  const ops = L.openings.filter((o) => o.wall === wall).map((o) => [o.at - o.width / 2, o.at + o.width / 2]).sort((a, b) => a[0] - b[0]);
  let best = null, cursor = -len / 2 + 0.4;
  for (const [a, b] of [...ops, [len / 2 - 0.4, len / 2]]) {
    if (a - cursor > (best ? best[1] - best[0] : 0)) best = [cursor, a];
    cursor = Math.max(cursor, b);
  }
  return best;
}

function pinboardTexture() {
  const c = document.createElement('canvas');
  c.width = 384; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c99a63'; ctx.fillRect(0, 0, 384, 256);
  let k = 7;
  const rnd = () => ((k = (k * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) { ctx.fillStyle = rnd() < 0.5 ? '#b8874f' : '#d9ad75'; ctx.fillRect(rnd() * 384, rnd() * 256, 2, 2); }
  // Sketches, index cards, and a photo, joined by yarn.
  const cards = [[30, 30, 90, 70, P.paper], [150, 22, 80, 100, P.paper_sheet], [260, 40, 95, 70, P.fabric_mustard], [60, 140, 100, 80, P.paper_sheet], [200, 150, 70, 70, P.pot_cream], [290, 140, 70, 90, P.paper]];
  const pins = [];
  for (const [x, y, w, h, col] of cards) {
    ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate((rnd() - 0.5) * 0.18);
    ctx.fillStyle = col; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = P.ink; ctx.globalAlpha = 0.55; ctx.lineWidth = 2;
    for (let l = 0; l < 3; l++) { ctx.beginPath(); ctx.moveTo(-w / 2 + 8, -h / 2 + 16 + l * 14); ctx.lineTo(w / 2 - 10 - rnd() * 20, -h / 2 + 16 + l * 14); ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.restore();
    pins.push([x + w / 2, y + 6]);
  }
  ctx.strokeStyle = P.fabric_terracotta; ctx.lineWidth = 2.5;
  ctx.beginPath(); pins.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
  for (const [x, y] of pins) { ctx.fillStyle = P.fabric_teal; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Plateau: a shelf of handmade pottery (with the pinboard and the touch-grass poster).
function plantShelf(L, sl) {
  const g = new THREE.Group();
  const onX = sl.wall === 'x';
  // Built along +x against wall z, then turned onto wall x when needed.
  for (const y of [1.25, 1.75]) {
    g.add(mesh(roundedBox(1.1, 0.04, 0.24, 0.012), mat('wood_honey'), 0, y, 0.13));
    for (const sx of [-0.45, 0.45]) g.add(mesh(roundedBox(0.03, 0.12, 0.2, 0.008), mat('metal_dark'), sx, y - 0.07, 0.11));
  }
  const pots = [[-0.35, 1.27, 0.07, 0.16, 'pot_terracotta'], [-0.08, 1.27, 0.05, 0.1, 'pot_cream'], [0.2, 1.27, 0.08, 0.13, 'fabric_teal'], [0.4, 1.27, 0.04, 0.18, 'pot_cream'],
    [-0.3, 1.77, 0.06, 0.12, 'pot_cream'], [0.05, 1.77, 0.07, 0.09, 'fabric_mustard'], [0.33, 1.77, 0.05, 0.14, 'pot_terracotta']];
  for (const [dx, y, r, h, m] of pots) g.add(mesh(roundedCylinder(r * 0.8, r, h, Math.min(0.02, r * 0.3), 10), mat(m), dx, y + 0.02, 0.13));
  const pl = getModel('plant_small');
  pl.scale.setScalar(0.5);
  pl.userData.shared = true;
  g.add(place(pl, -0.1, 1.79, 0.13));
  if (onX) { g.rotation.y = Math.PI / 2; g.position.set(-L.W / 2, 0, sl.at); } else g.position.set(sl.at, 0, -L.D / 2);
  return g;
}

// Era identity at a glance: a wainscot band in the era's colour along both back walls (broken at
// doors and rails) with a rail on top, the era's signature wall pieces (ERA_PIECES), and its emblem.
const ERA_ACCENT = {
  classic: ['wood_light', 0.15], chatgbt: ['screen_cyan', 0.45], agents: ['role_sales', 0.5],
  consolidation: ['fabric_slate', 0.35], plateau: ['pot_terracotta', 0.2],
};
const eraMats = new Map();
function eraAccent(era) {
  let m = eraMats.get(era);
  if (!m) {
    const [key, soften] = ERA_ACCENT[era] ?? ERA_ACCENT.classic;
    m = new THREE.MeshStandardMaterial({ color: color(key).clone().lerp(color('wall_cream'), soften), map: surfaceTexture('panel'), roughness: 0.8 });
    m.userData.shared = true;
    eraMats.set(era, m);
  }
  return m;
}
const BAND_H = 0.95;
function bandRuns(L, wall) {
  const len = wall === 'x' ? L.D : L.W;
  const cuts = L.openings.filter((o) => o.wall === wall && o.bottom < BAND_H).map((o) => [o.at - o.width / 2, o.at + o.width / 2]).sort((a, b) => a[0] - b[0]);
  const runs = [];
  let cur = -len / 2;
  for (const [a, b] of cuts) { if (a - cur > 0.05) runs.push([cur, a]); cur = Math.max(cur, b); }
  if (len / 2 - cur > 0.05) runs.push([cur, len / 2]);
  return runs;
}
// Emblems are the interface's era pictures (blender/icons/topics.py), drawn onto framed paper. They all
// start loading with this module so they are ready long before the office is first dressed.
// The disc behind each one keeps the white and beige objects from fading into the paper.
const ERA_DISC = {
  classic: '#9a6a44', chatgbt: '#2f5fd0', agents: '#0f7f79', consolidation: '#5b5361', plateau: '#c0652b',
  preinternet: '#8a8672', dotcom: '#2f6fb0', web2: '#e8833a',
};
const emblemTex = new Map();
for (const [era, disc] of typeof Image === 'undefined' || typeof document === 'undefined' ? [] : Object.entries(ERA_DISC)) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const ctx = c.getContext('2d');
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, 256, 256);
  ctx.globalAlpha = 0.5; ctx.fillStyle = disc;
  ctx.beginPath(); ctx.arc(128, 128, 112, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  const img = new Image();
  img.onload = () => { ctx.drawImage(img, 36, 36, 184, 184); t.needsUpdate = true; };
  img.src = `${import.meta.env?.BASE_URL ?? '/'}icons/topics/era.${era}.webp`;
  emblemTex.set(era, t);
}
const emblemTexture = (era) => emblemTex.get(era) ?? emblemTex.get('classic') ?? null;
// Each piece into the wall stretch with the most room left, then spaced out evenly within their stretch:
// [{ pc, wall, a, b }].
function spread(L, pieces, blockers) {
  const slots = wallSlots(L, blockers).map((sl) => ({ ...sl, left: sl.len - 0.3, got: [] }));
  for (const pc of pieces) {
    const sl = slots.reduce((a, b) => (b.left > a.left ? b : a), slots[0]);
    if (!sl || sl.left < pc.w) continue;
    sl.got.push(pc);
    sl.left -= pc.w + 0.4;
  }
  return slots.flatMap((sl) => {
    const gap = (sl.len - sl.got.reduce((n, pc) => n + pc.w, 0)) / (sl.got.length + 1);
    let at = sl.at - sl.len / 2 + gap;
    return sl.got.map((pc) => { const a = at; at += pc.w + gap; return { pc, wall: sl.wall, a, b: a + pc.w }; });
  });
}
function eraDressing(L, era, blockers = [], artEra = era, trophies = [], signs = []) {
  const g = new THREE.Group();
  g.name = 'era';
  g.userData.spans = [];
  const accent = eraAccent(era);
  const rail = mat('wood_dark');
  for (const wall of ['z', 'x']) {
    for (const [a, b] of bandRuns(L, wall)) {
      const len = b - a, mid = (a + b) / 2;
      const along = wall === 'z';
      const x = along ? mid : -L.W / 2 + 0.012, z = along ? -L.D / 2 + 0.012 : mid;
      g.add(mesh(metreUV(roundedBox(along ? len : 0.02, BAND_H, along ? 0.02 : len, 0.006, 1), 'panel', x, 0, z), accent, x, BAND_H / 2, z, { cast: false }));
      g.add(mesh(roundedBox(along ? len : 0.05, 0.05, along ? 0.05 : len, 0.012, 1), rail, x, BAND_H, z, { cast: false }));
    }
  }
  // The era's signature wall pieces and its emblem.
  const reviewPieces = eraArtActive() ? eraArtPieces(artEra) : [];
  const pieces = [...trophyPieces(trophies), ...reviewPieces, ...(ERA_PIECES[era] ?? []), ...(emblemTexture(era) ? [piece(0.8, 0.8, 1.85, () => emblemTexture(era))] : [])];
  // The countdown clock hangs as if there were no company sign: the team lines up in front of it, and the
  // sign goes round it.
  const clock = pieces.some((pc) => pc.clock) ? spread(L, pieces, blockers).find((p) => p.pc.clock) : null;
  const laid = clock ? [clock, ...spread(L, pieces.filter((pc) => pc !== clock.pc), blockers.concat(signs, { wall: clock.wall, a: clock.a - 0.2, b: clock.b + 0.2 }))] : spread(L, pieces, blockers.concat(signs));
  const hung = { z: new THREE.Group(), x: new THREE.Group() };
  for (const { pc, wall, a, b } of laid) {
    const made = pc.make(L, { wall, at: a + pc.w / 2 });
    hung[wall].add(made);
    if (pc.clock) g.userData.clock = { wall, a, b, x: made.position.x, y: made.position.y, z: made.position.z, rotY: made.rotation.y };
    g.userData.spans.push({ wall, a, b });
  }
  // Nothing on the wall moves, so the bands and rails draw as one mesh per material, and so do each
  // wall's pieces. Those are apart because they go with their wall when it is cut away; the bands stay,
  // as the low wall that is left.
  const merged = mergeStatic(g);
  merged.name = 'era';
  merged.userData.spans = g.userData.spans;
  merged.userData.clock = g.userData.clock ?? null;
  merged.userData.pieces = Object.entries(hung).filter(([, h]) => h.children.length).map(([wall, h]) => {
    const m = mergeStatic(h);
    m.userData.hangs = wall;
    merged.add(m);
    return m;
  });
  return merged;
}

function eraArtPieces(era) {
  const model = (name, w, y, decorate) => ({ w, make(L, sl) {
    const o = new THREE.Group();
    o.name = name + '_display';
    o.add(getModel(name));
    decorate?.(o);
    // Flat against the wall, their shadows barely show and would cost a shadow pass per material.
    o.traverse((c) => { if (c.isMesh) c.castShadow = false; });
    o.userData.shared = true;
    if (sl.wall === 'z') o.position.set(sl.at, y, -L.D / 2 + 0.11);
    else { o.position.set(-L.W / 2 + 0.11, y, sl.at); o.rotation.y = Math.PI / 2; }
    return o;
  } });
  const shelf = model('era_retail_boxes', 1.28, 1.40, (o) => {
    o.children[0].position.set(-0.34, 0, 0.12);
    o.children[0].scale.setScalar(1.25);
    o.add(place(getModel('era_floppy_stack'), 0.04, 0, 0.14));
    o.add(place(getModel('era_cd_spindle'), 0.39, 0, 0.14));
    o.add(mesh(roundedBox(1.25, 0.055, 0.38, 0.018), mat('wood_honey'), 0, -0.0275, 0.12));
  });
  const cork = model('era_corkboard', 1.0, 1.2);
  if (era === 'dotcom' || era === 'dotcom-bust') return [model('era_dotcom_board', 1.24, 1.40), shelf,
    { ...model('era_y2k_clock', 0.78, 1.55, (o) => o.add(place(getModel('era_y2k_sticker'), 0, 0.40, -0.103))), clock: true }, cork];
  if (era === 'web2') return [model('era_web2_badge', 1.25, 1.50), shelf];
  if (era === 'preinternet') return [shelf, cork];
  return [];
}
// Frees the dressing's merged geometry and textured materials; palette materials are shared.
function disposeDressing(o) {
  if (o.userData.shared) return;
  if (o.isMesh) { if (o.geometry?.userData.merged) o.geometry.dispose(); if (o.material?.map && !o.material.userData.shared) o.material.dispose(); }
  for (const c of o.children) disposeDressing(c);
}
// The carpet takes the era's own colour; the hard floors take a faint wash of the era's accent.
const WASH = 0.06;
function tintFloors(era) {
  carpetMat().color.set(carpetColor(era));
  const accent = era === 'classic' ? null : ERA_ACCENT[era];
  for (const k of ['wood', 'tile', 'concrete', 'deck']) {
    const c = surfaceMaterial(k).color.setScalar(1);
    if (accent) c.lerp(color(accent[0]), WASH);
  }
}

// Free stretches of both back walls between windows, doors and blockers ({ wall, a, b }), widest
// first: { wall, at, len }.
function wallSlots(L, blockers = []) {
  const out = [];
  for (const wall of ['x', 'z']) {
    const len = wall === 'x' ? L.D : L.W;
    const ops = L.openings.filter((o) => o.wall === wall).map((o) => [o.at - o.width / 2, o.at + o.width / 2])
      .concat(blockers.filter((o) => o.wall === wall).map((o) => [o.a, o.b])).sort((a, b) => a[0] - b[0]);
    let cursor = -len / 2 + 0.4;
    for (const [a, b] of [...ops, [len / 2 - 0.4, len / 2]]) {
      if (a - cursor > 0.6) out.push({ wall, at: (a + cursor) / 2, len: a - cursor });
      cursor = Math.max(cursor, b);
    }
  }
  return out.sort((p, q) => q.len - p.len);
}
// The material of a printed face, one per texture and kept for good. The wall pieces are rebuilt when
// the office or the era changes, or when what covers the back walls does (tall furniture standing at
// them, something hung there), and disposing the last material of a shader program makes the next frame
// link it again, which stalls that frame.
const printed = [new WeakMap(), new WeakMap()];
function printedMat(tex, roughness, lit = false) {
  let m = printed[+lit].get(tex);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ map: tex, roughness });
    if (lit) { m.emissive = new THREE.Color(0xffffff); m.emissiveMap = tex; m.emissiveIntensity = 0.9; }
    m.userData.shared = true;
    printed[+lit].set(tex, m);
  }
  return m;
}
// A flat piece (a poster, a sign) on a wall slot: a wooden frame and a face, or with glow a lit
// panel whose face shines.
function framed(L, sl, tex, w, h, y, { glow: lit = false, frameMat = 'wood_dark' } = {}) {
  const g = new THREE.Group();
  const onX = sl.wall === 'x';
  const wx = onX ? -L.W / 2 : sl.at, wz = onX ? sl.at : -L.D / 2;
  g.add(mesh(roundedBox(onX ? 0.04 : w + 0.08, h + 0.08, onX ? w + 0.08 : 0.04, 0.012), mat(frameMat), wx + (onX ? 0.02 : 0), y, wz + (onX ? 0 : 0.02)));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), printedMat(tex, 0.85, lit));
  face.position.set(wx + (onX ? 0.045 : 0), y, wz + (onX ? 0 : 0.045));
  if (onX) face.rotation.y = Math.PI / 2;
  face.userData.noAO = true;
  g.add(face);
  return g;
}
function canvasPiece(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const texOnce = new Map();
const once = (k, f) => { if (!texOnce.has(k)) texOnce.set(k, f()); return texOnce.get(k); };
const FONT = (wt, px) => `${wt} ${px}px Fredoka, sans-serif`;
function textC(ctx, t, x, y, px, col, wt = 700) { ctx.fillStyle = col; ctx.font = FONT(wt, px); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, x, y); }

// Classic: the motivational cat, and an employee-of-the-month board.
const catPoster = () => once('cat', () => canvasPiece(256, 340, (ctx) => {
  ctx.fillStyle = P.sky_day_top ?? '#bcd7e6'; ctx.fillRect(0, 0, 256, 340);
  ctx.strokeStyle = P.wood_dark; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(0, 70); ctx.lineTo(256, 58); ctx.stroke();
  ctx.fillStyle = P.fabric_mustard;
  ctx.beginPath(); ctx.ellipse(128, 170, 44, 60, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(128, 120, 34, 0, Math.PI * 2); ctx.fill();
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(128 + sx * 30, 104); ctx.lineTo(128 + sx * 22, 80); ctx.lineTo(128 + sx * 10, 96); ctx.fill(); }
  ctx.lineWidth = 12; ctx.strokeStyle = P.fabric_mustard; ctx.lineCap = 'round';
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(128 + sx * 28, 150); ctx.lineTo(128 + sx * 40, 70); ctx.stroke(); }
  ctx.fillStyle = P.ink; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(128 + sx * 12, 118, 4, 0, Math.PI * 2); ctx.fill(); }
  textC(ctx, 'HANG IN', 128, 272, 38, P.paper); textC(ctx, 'THERE', 128, 312, 38, P.paper);
}));
const monthBoard = () => once('month', () => canvasPiece(384, 256, (ctx) => {
  ctx.fillStyle = P.wood_light; ctx.fillRect(0, 0, 384, 256);
  textC(ctx, 'EMPLOYEE OF THE MONTH', 192, 30, 24, P.ink);
  [P.role_engineer, P.role_designer, P.role_marketer].forEach((c, i) => {
    const x = 70 + i * 122;
    ctx.fillStyle = P.paper; ctx.fillRect(x - 46, 62, 92, 120);
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, 110, 28, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(x - 34, 142, 68, 34);
  });
  textC(ctx, 'still you, Dave', 192, 222, 22, P.ink, 600);
}));
// ChatGBT: the try-AI poster, and a glowing now-with-AI sign.
const aiSign = () => once('aisign', () => canvasPiece(512, 200, (ctx) => {
  ctx.fillStyle = P.screen_bg ?? '#1e2333'; ctx.fillRect(0, 0, 512, 200);
  ctx.strokeStyle = P.screen_cyan; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.roundRect(30, 26, 452, 120, 50); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(110, 146); ctx.lineTo(96, 184); ctx.lineTo(150, 146); ctx.stroke();
  textC(ctx, 'now with AI!', 256, 88, 62, P.screen_cyan);
}));
// Agents: a lit status board of running agents, and a let-them-cook poster.
const agentBoard = () => once('agents', () => canvasPiece(512, 300, () => {}));
// Fills the board in: `levels` is how many run (0 to 4) in each [color, count] column, one light per agent.
function setAgentsOnline(levels) {
  const tex = agentBoard(), ctx = tex.image.getContext('2d');
  ctx.fillStyle = P.screen_bg; ctx.fillRect(0, 0, 512, 300);
  textC(ctx, 'AGENTS ONLINE: ' + levels.reduce((n, [, k]) => n + k, 0), 256, 38, 40, P.screen_cyan);
  levels.forEach(([col, on], c) => {
    for (let r = 0; r < 4; r++) {
      ctx.fillStyle = r < on ? col : '#2e3552';
      ctx.beginPath(); ctx.roundRect(28 + c * 78, 240 - r * 54, 64, 42, 10); ctx.fill();
    }
  });
  tex.needsUpdate = true;
}
const cookPoster = () => once('cook', () => canvasPiece(256, 340, (ctx) => {
  ctx.fillStyle = P.role_sales; ctx.fillRect(0, 0, 256, 340);
  ctx.fillStyle = P.metal_soft; ctx.beginPath(); ctx.roundRect(78, 110, 100, 84, 18); ctx.fill();
  ctx.fillStyle = P.paper; ctx.beginPath(); ctx.roundRect(88, 62, 80, 50, 20); ctx.fill();
  ctx.fillRect(98, 96, 60, 20);
  ctx.fillStyle = P.screen_cyan; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(128 + sx * 20, 146, 8, 0, Math.PI * 2); ctx.fill(); }
  textC(ctx, 'LET THE', 128, 250, 38, P.paper); textC(ctx, 'AGENTS COOK', 128, 292, 34, P.paper);
}));
// Consolidation: the merger banner, and a compliance notice.
const mergerBanner = () => once('merger', () => canvasPiece(640, 150, (ctx) => {
  ctx.fillStyle = P.fabric_slate; ctx.fillRect(0, 0, 640, 150);
  ctx.fillStyle = P.role_engineer; ctx.beginPath(); ctx.arc(80, 75, 42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = P.fabric_mustard; ctx.beginPath(); ctx.arc(128, 75, 42, 0, Math.PI * 2); ctx.fill();
  textC(ctx, 'TWO COMPANIES. ONE SYNERGY.', 390, 58, 32, P.paper);
  textC(ctx, 'please stop asking about layoffs', 390, 100, 22, P.paper, 500);
}));
const compliance = () => once('comply', () => canvasPiece(256, 340, (ctx) => {
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, 256, 340);
  ctx.fillStyle = P.fabric_slate; ctx.fillRect(0, 0, 256, 70);
  textC(ctx, 'NOTICE', 128, 36, 40, P.paper);
  textC(ctx, 'All ideas now', 128, 110, 26, P.ink, 600); textC(ctx, 'require legal', 128, 142, 26, P.ink, 600); textC(ctx, 'review.', 128, 174, 26, P.ink, 600);
  ctx.fillStyle = P.metal_soft; for (let i = 0; i < 5; i++) ctx.fillRect(40, 214 + i * 22, 176 - (i % 2) * 40, 8);
}));

// Classic's wall clock.
function wallClock(L, sl) {
  const g = new THREE.Group();
  g.add(mesh(roundedCylinder(0.22, 0.22, 0.06, 0.02, 20), mat('wood_dark'), 0, 0, 0.03));
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.18, 24), printedMat(clockTexture(), 0.7));
  face.position.z = 0.062;
  g.add(face);
  g.children[0].rotation.x = Math.PI / 2;
  if (sl.wall === 'x') { g.rotation.y = Math.PI / 2; g.position.set(-L.W / 2, 2.0, sl.at); } else g.position.set(sl.at, 2.0, -L.D / 2);
  return g;
}
const clockTexture = () => once('clock', () => canvasPiece(128, 128, (ctx) => {
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = P.ink;
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ctx.beginPath(); ctx.arc(64 + Math.sin(a) * 52, 64 - Math.cos(a) * 52, i % 3 ? 3 : 5, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = P.ink; ctx.lineCap = 'round';
  ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64 + 26, 64 - 16); ctx.stroke();
  ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64 - 6, 64 - 42); ctx.stroke();
}));
const promptPoster = () => once('prompt', () => canvasPiece(256, 340, (ctx) => {
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, 256, 340);
  textC(ctx, 'PROMPT OF', 128, 36, 30, P.ink); textC(ctx, 'THE DAY', 128, 70, 30, P.ink);
  ctx.fillStyle = P.screen_cyan; ctx.beginPath(); ctx.roundRect(22, 100, 212, 150, 22); ctx.fill();
  textC(ctx, '"you are an', 128, 140, 26, P.ink, 600); textC(ctx, 'expert. think', 128, 172, 26, P.ink, 600); textC(ctx, 'step by step."', 128, 204, 26, P.ink, 600);
  textC(ctx, 'tip jar for tokens', 128, 296, 20, P.ink, 500);
}));
const loopPoster = () => once('loop', () => canvasPiece(256, 340, (ctx) => {
  ctx.fillStyle = P.screen_bg ?? '#1e2333'; ctx.fillRect(0, 0, 256, 340);
  ctx.strokeStyle = P.screen_cyan; ctx.lineWidth = 12;
  ctx.beginPath(); ctx.arc(128, 128, 70, 0.6, Math.PI * 2 - 0.2); ctx.stroke();
  ctx.fillStyle = P.fabric_mustard; ctx.beginPath(); ctx.arc(128 + Math.cos(0.3) * 70, 128 + Math.sin(0.3) * 70, 18, 0, Math.PI * 2); ctx.fill();
  textC(ctx, 'IS A HUMAN', 128, 250, 30, P.paper); textC(ctx, 'STILL IN', 128, 284, 30, P.paper); textC(ctx, 'THE LOOP?', 128, 318, 30, P.screen_cyan);
}));
const orgChart = () => once('org', () => canvasPiece(384, 288, (ctx) => {
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, 384, 288);
  textC(ctx, 'NEW ORG CHART', 192, 28, 26, P.ink);
  ctx.strokeStyle = P.ink; ctx.lineWidth = 3;
  const box = (x, y, c) => { ctx.fillStyle = c; ctx.fillRect(x - 22, y - 14, 44, 28); ctx.strokeRect(x - 22, y - 14, 44, 28); };
  ctx.beginPath(); ctx.moveTo(192, 76); ctx.lineTo(192, 110); ctx.moveTo(72, 110); ctx.lineTo(312, 110);
  for (const x of [72, 152, 232, 312]) { ctx.moveTo(x, 110); ctx.lineTo(x, 140); }
  for (const x of [72, 152, 232, 312]) { ctx.moveTo(x, 154); ctx.lineTo(x, 190); } ctx.stroke();
  box(192, 64, P.fabric_slate);
  for (const x of [72, 152, 232, 312]) { box(x, 154, P.fabric_mustard); box(x, 204, P.metal_soft); }
  textC(ctx, 'you are here, probably', 192, 262, 20, P.ink, 500);
}));
const grassPoster = () => once('grass', () => canvasPiece(256, 340, (ctx) => {
  ctx.fillStyle = P.paper_sheet ?? P.paper; ctx.fillRect(0, 0, 256, 340);
  ctx.fillStyle = P.marker_green;
  for (let i = 0; i < 22; i++) { const x = 20 + i * 10; ctx.beginPath(); ctx.moveTo(x - 6, 300); ctx.quadraticCurveTo(x + (i % 2 ? 8 : -8), 250 - (i % 3) * 18, x + 2, 220 - (i % 4) * 12); ctx.lineTo(x + 5, 300); ctx.fill(); }
  ctx.fillStyle = P.fabric_terracotta; ctx.fillRect(0, 300, 256, 40);
  textC(ctx, 'TOUCH', 128, 70, 56, P.ink); textC(ctx, 'GRASS', 128, 130, 56, P.ink);
  textC(ctx, 'handmade here', 128, 180, 22, P.ink, 500);
}));

function piece(w, h, y, tex, opts) { return { w, make: (L, sl) => framed(L, sl, tex(), w, h, y, opts) }; }

const tryAiTexture = () => once('tryai', () => canvasPiece(256, 340, (ctx) => {
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, 256, 340);
  ctx.fillStyle = P.screen_cyan; ctx.fillRect(0, 0, 256, 120);
  ctx.fillStyle = P.ink;
  ctx.textAlign = 'center';
  ctx.font = '700 64px Fredoka, sans-serif';
  ctx.fillText('TRY', 128, 200);
  ctx.fillText('AI', 128, 262);
  ctx.font = '600 22px Fredoka, sans-serif';
  ctx.fillText('ask it anything*', 128, 300);
  ctx.font = '500 14px Fredoka, sans-serif';
  ctx.fillText('*results may vary', 128, 326);
  ctx.fillStyle = P.paper;
  ctx.beginPath(); ctx.arc(128, 60, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = P.screen_cyan;
  ctx.beginPath(); ctx.arc(116, 54, 6, 0, Math.PI * 2); ctx.arc(140, 54, 6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = P.screen_cyan; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(128, 64, 16, 0.2, Math.PI - 0.2); ctx.stroke();
}));

let dustTex = null;
function dustTexture() {
  if (dustTex) return dustTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  dustTex = new THREE.CanvasTexture(c);
  return dustTex;
}


function sabbaticalTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 150;
  const ctx = c.getContext('2d');
  ctx.fillStyle = P.paper;
  ctx.fillRect(0, 0, 256, 150);
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 140);
  ctx.fillStyle = P.ink;
  ctx.textAlign = 'center';
  ctx.font = '700 40px Fredoka, sans-serif';
  ctx.fillText('ON', 128, 62);
  ctx.font = '700 34px Fredoka, sans-serif';
  ctx.fillText('SABBATICAL', 128, 108);
  ctx.fillStyle = P.leaf;
  ctx.beginPath(); ctx.arc(128, 130, 7, 0, Math.PI * 2); ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Declared last: it references piece textures defined throughout this file.
const ERA_PIECES = {
  classic: [piece(0.75, 1.0, 1.8, catPoster), piece(1.4, 0.92, 1.8, monthBoard, { frameMat: 'wood_honey' }), { w: 0.5, make: wallClock }],
  chatgbt: [piece(0.75, 1.0, 1.8, tryAiTexture), piece(1.5, 0.59, 1.95, aiSign, { glow: true, frameMat: 'metal_dark' }), piece(0.75, 1.0, 1.8, promptPoster)],
  agents: [piece(1.6, 0.94, 1.8, agentBoard, { glow: true, frameMat: 'metal_dark' }), piece(0.75, 1.0, 1.8, cookPoster), piece(0.75, 1.0, 1.8, loopPoster)],
  consolidation: [piece(2.4, 0.56, 2.0, mergerBanner, { frameMat: 'metal_soft' }), piece(0.75, 1.0, 1.8, compliance, { frameMat: 'metal_soft' }), piece(1.2, 0.9, 1.8, orgChart, { frameMat: 'metal_soft' })],
  plateau: [piece(1.4, 0.92, 1.75, () => once('pin', pinboardTexture)), { w: 1.1, make: plantShelf }, piece(0.75, 1.0, 1.8, grassPoster, { frameMat: 'wood_honey' })],
};
