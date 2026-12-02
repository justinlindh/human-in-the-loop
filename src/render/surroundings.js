import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { mat } from './materials.js';
import { roundedBox, roundedCylinder, mesh, mergeStatic } from './prims.js';
import { getModel } from './models.js';
import { eraBillboard, ERA_ADS, ERA_STREET } from './era-art.js';

// The world round the office diorama, per stage: a garage on a suburban lot with a street out
// front; the Office Floor as a storey of a building above a plaza, among neighbouring towers; HQ on
// a campus plaza under a skyline. Everything sits on one diorama board with a cut edge.
//
// createSurroundings({ parent, low, lighting }) -> { setStage(stage, L), setQuality(), setViewYaw(yaw), update(dt, env) }
//
// Only flat things (ground, streets, paving, low fences) stand on the camera's side. Anything tall
// belongs to one side of the office (+x, -x, +z, -z) and shows only while that side faces away from
// the camera, as the cutaway walls do, so the view can rotate without scenery hiding the office.
// Low quality keeps the board, streets and buildings and drops trees, clouds, cars and lamps, and
// draws what is left with backdrop materials (below) instead of the full lighting model.

const T = 0.25;                    // wall thickness margin round the office footprint
const GROUND_Y = -0.3;             // board top on the ground-level stages
const FLOOR_UP = 7.5;              // how far the Office Floor sits above its plaza
const EDGE = 0.8;                  // board left round the outermost building's footprint
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

export const COL = {
  grass: '#bccb9f', grass_dark: '#a8bb8a', asphalt: '#77737c', line: '#efe6d2', kerb: '#d9d0c2',
  paving: '#ddd0bb', paving_dark: '#cdbfa8', soil: '#8a6a52', fence: '#efe6d8',
  house: ['#efe2cc', '#dfe3e6', '#ecd6c8'], roof: ['#b9765c', '#8d8a9a', '#a9816a'],
  tower: ['#c9d3de', '#e0d2c0', '#c7cfe0', '#e6dccb', '#d6c9d9', '#c4d6cf'], car: ['#6f8fc0', '#d9a441', '#9ab58a', '#c78a8a'],
};
const mats = new Map();
function m(hex, opts = {}) {
  const key = `${hex}|${JSON.stringify(opts)}`;
  let x = mats.get(key);
  if (!x) { x = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.9, ...opts }); mats.set(key, x); }
  return x;
}

// Facade materials: one per wall colour, a 4x4 tile of windows that repeats across every wall of
// that colour (the UVs are scaled per face to the building's size), with a random share of panes
// lit in the emissive map for the night. Buildings of one colour share it, so they merge into one
// draw call per side.
const WIN_W = 1.1, WIN_H = 2.4, TILE = 4;
const facades = new Map();
function facade(wallHex) {
  let f = facades.get(wallHex);
  if (f) return f;
  const S = 256, cell = S / TILE;
  const make = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cc = make(), ec = make();
  const cx = cc.getContext('2d'), ex = ec.getContext('2d');
  cx.fillStyle = wallHex; cx.fillRect(0, 0, S, S);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, S, S);
  for (let r = 0; r < TILE; r++) for (let c = 0; c < TILE; c++) {
    const x = c * cell + cell * 0.2, y = r * cell + cell * 0.22, w = cell * 0.6, h = cell * 0.56;
    cx.fillStyle = '#9fb3c4'; cx.fillRect(x, y, w, h);
    cx.fillStyle = 'rgba(255,255,255,0.35)'; cx.fillRect(x, y, w * 0.35, h);
    if (rnd() < 0.45) { ex.fillStyle = rnd() < 0.8 ? P.lamp_warm : '#cfe7ff'; ex.fillRect(x, y, w, h); }
  }
  const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  f = new THREE.MeshStandardMaterial({ map: tex(cc), emissiveMap: tex(ec), emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0, roughness: 0.85 });
  facades.set(wallHex, f);
  return f;
}

// Backdrop materials for Low: unlit materials shaded per vertex by the sun and hemisphere only,
// the same diffuse terms MeshStandardMaterial computes for these rough, unshadowed surfaces, but
// without evaluating every interior lamp for every pixel. The scenery covers most of the screen,
// so on a fill-bound device this is most of the frame. Facades add their lit windows at night.
const LIT = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uSky: { value: new THREE.Color() },
  uGround: { value: new THREE.Color() },
  uNight: { value: 0 },
};
const backdropMats = new Map();
function backdropMaterial(std) {
  let b = backdropMats.get(std);
  if (b) return b;
  const windows = !!std.emissiveMap;
  b = new THREE.MeshBasicMaterial({ color: std.color, map: std.map ?? null });
  b.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LIT, windows ? { uWin: { value: std.emissiveMap } } : {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir, uSunColor, uSky, uGround;\nvarying vec3 vLit;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 wn = normalize(mat3(modelMatrix) * normal);
        vLit = (uSunColor * max(dot(wn, uSunDir), 0.0) + mix(uGround, uSky, 0.5 * wn.y + 0.5)) * RECIPROCAL_PI;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLit;${windows ? '\nuniform sampler2D uWin;\nuniform float uNight;' : ''}`)
      .replace('#include <envmap_fragment>', `outgoingLight *= vLit;${windows ? '\noutgoingLight += texture2D(uWin, vMapUv).rgb * uNight;' : ''}\n#include <envmap_fragment>`);
  };
  b.customProgramCacheKey = () => `hitl-backdrop-${windows ? 1 : 0}`;
  backdropMats.set(std, b);
  return b;
}
const tmpDir = new THREE.Vector3();
function updateBacklight(lighting, night, windows = 1.1) {
  const { sun, hemi } = lighting;
  LIT.uSunDir.value.copy(tmpDir.copy(sun.position).sub(sun.target.position).normalize());
  LIT.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity);
  LIT.uSky.value.copy(hemi.color).multiplyScalar(hemi.intensity);
  LIT.uGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity);
  LIT.uNight.value = night * windows;
}

// A building: facade walls (a box whose UVs count windows), a cap over the roof in the wall colour,
// and rooftop clutter. haze: 0 near, toward 1 far; far buildings fade toward the horizon colour.
// roof: false for the Office Floor's own building, whose roof is the office.
function building(w, h, d, wallHex, haze = 0, roof = true) {
  if (haze) wallHex = `#${new THREE.Color(wallHex).lerp(new THREE.Color(P.sky_day_bottom), haze).getHexString()}`;
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.clearGroups();
  const uv = geo.attributes.uv;
  // Faces in BoxGeometry order: +x, -x, +y, -y, +z, -z; four vertices each.
  const span = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, (uv.getX(i) * span[f][0]) / (WIN_W * TILE), (uv.getY(i) * span[f][1]) / (WIN_H * TILE));
  }
  const g = new THREE.Group();
  const walls = new THREE.Mesh(geo, facade(wallHex));
  walls.userData.facade = walls.material;
  g.add(walls);
  g.userData.facade = walls.material;
  if (!roof) return g;
  g.add(mesh(roundedBox(w + 0.12, 0.25, d + 0.12, 0.06, 1), m(wallHex), 0, h / 2 + 0.1, 0));
  g.add(mesh(roundedBox(Math.min(1.4, w * 0.3), 0.6, Math.min(1.1, d * 0.3), 0.08, 2), m('#b9b4bd'), w * 0.2, h / 2 + 0.5, -d * 0.15));
  if (h > 12) g.add(mesh(roundedCylinder(0.5, 0.5, 1.1, 0.1, 12), m('#a88f7a'), -w * 0.2, h / 2 + 0.2, d * 0.15));
  g.userData.facade = walls.material;
  return g;
}

function house(w, d, wallHex, roofHex) {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(w, 2.4, d, 0.06, 2), m(wallHex), 0, 1.2, 0));
  // A hip roof: a four-sided cone turned so its base edges run along the walls, then stretched to
  // the footprint plus an eave overhang. Turning before the stretch keeps the base a rectangle, and
  // flat normals give each face one shade.
  let roofGeo = new THREE.CylinderGeometry(0.01, 1, 1.5, 4, 1);
  roofGeo.rotateY(Math.PI / 4);
  const EAVE = 0.18;
  roofGeo.scale((w / 2 + EAVE) / Math.SQRT1_2, 1, (d / 2 + EAVE) / Math.SQRT1_2);
  roofGeo = roofGeo.toNonIndexed();
  roofGeo.computeVertexNormals();
  g.add(mesh(roofGeo, m(roofHex), 0, 2.4 + 0.75, 0));
  const door = mesh(roundedBox(0.8, 1.6, 0.06, 0.02, 1), m(P.wood_dark), 0, 0.8, d / 2 + 0.02);
  g.add(door);
  for (const sx of [-1, 1]) g.add(mesh(roundedBox(0.8, 0.8, 0.05, 0.02, 1), m('#9fb3c4'), sx * w * 0.28, 1.5, d / 2 + 0.02));
  return g;
}

function tree(h = 2.6) {
  const g = new THREE.Group();
  g.add(mesh(roundedCylinder(0.1, 0.14, h * 0.45, 0.03, 8), m(P.wood_dark), 0, 0, 0));
  const leaf = m(rnd() < 0.5 ? P.leaf : P.leaf_dark);
  for (const [x, y, z, r] of [[0, 0.62, 0, 0.5], [0.28, 0.5, 0.1, 0.36], [-0.25, 0.52, -0.1, 0.38], [0.05, 0.82, -0.05, 0.36]]) {
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r * h * 0.5, 1), leaf);
    s.position.set(x * h * 0.5, y * h, z * h * 0.5);
    g.add(s);
  }
  return g;
}

const CAR_L = 2.2, CAR_W = 1.05; // a car's body, along and across its heading
const BIKE_L = 1.1, BIKE_W = 0.45; // a bike with its rider and box
const DC_HQ_X = 2.5;               // the HQ data centre's x, right of centre behind the office
// era_sock_billboard's frame width and its feet's depth, and the scale that keeps the whole board clear of the
// HUD's left column at the default garage camera.
const BILLBOARD_W = 3.4, BILLBOARD_D = 0.66, BILLBOARD_SCALE = 0.8;
function car(hex) {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(CAR_L, 0.55, CAR_W, 0.14, 3), m(hex), 0, 0.42, 0));
  g.add(mesh(roundedBox(1.2, 0.45, 0.95, 0.14, 3), m('#dfe7ee'), -0.1, 0.88, 0));
  for (const x of [-0.7, 0.7]) for (const z of [-0.5, 0.5]) {
    const wh = mesh(roundedCylinder(0.2, 0.2, 0.16, 0.04, 12), m(P.ink), x, 0.2, z);
    wh.rotation.x = Math.PI / 2; wh.position.z += z > 0 ? -0.08 : 0.08;
    g.add(wh);
  }
  return g;
}

function lamp() {
  const g = new THREE.Group();
  g.add(mesh(roundedCylinder(0.05, 0.07, 3.2, 0.02, 8), m(P.metal_dark), 0, 0, 0));
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), new THREE.MeshStandardMaterial({ color: new THREE.Color(P.lamp_warm), emissive: new THREE.Color(P.lamp_warm), emissiveIntensity: 0 }));
  bulb.position.y = 3.25;
  bulb.userData.bulb = true;
  g.add(bulb);
  return g;
}

// Soft cloud sprites, shared texture.
let cloudTex = null;
function cloudTexture() {
  if (cloudTex) return cloudTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const x = c.getContext('2d');
  for (const [cx, cy, r] of [[40, 38, 22], [64, 30, 28], [90, 38, 20], [64, 44, 22]]) {
    const g = x.createRadialGradient(cx, cy, 2, cx, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 64);
  }
  cloudTex = new THREE.CanvasTexture(c);
  cloudTex.colorSpace = THREE.SRGBColorSpace;
  return cloudTex;
}

// A floodlit billboard face: three pools of light from lamps above, strongest at the top edge.
let washTex = null;
function washTexture() {
  if (washTex) return washTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const x = c.getContext('2d');
  for (const cx of [22, 64, 106]) {
    const g = x.createRadialGradient(cx, -6, 2, cx, -6, 62);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.55, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 64);
  }
  washTex = new THREE.CanvasTexture(c);
  washTex.colorSpace = THREE.SRGBColorSpace;
  return washTex;
}

let haloTex = null;
function haloTexture() {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  haloTex = new THREE.CanvasTexture(c);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  return haloTex;
}

function advertTexture(era) {
  const c = document.createElement('canvas'); c.width = 768; c.height = 384;
  const x = c.getContext('2d');
  const [title, second, third] = ERA_ADS[era] ?? ERA_ADS.classic;
  const paper = era === 'consolidation' || era === 'plateau';
  const bg = paper ? P.paper_sheet : P.screen_bg;
  const ink = paper ? P.ink : P.paper_sheet;
  const accent = era === 'plateau' ? P.fabric_teal : paper ? P.fabric_slate : P.screen_cyan;
  x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height);
  x.textBaseline = 'middle';
  const text = (label, px, py, size, color = ink, align = 'left') => {
    x.fillStyle = color; x.textAlign = align; x.font = `bold ${size}px sans-serif`; x.fillText(label, px, py);
  };
  const rect = (px, py, w, h, radius, color) => {
    x.fillStyle = color; x.beginPath(); x.roundRect(px, py, w, h, radius); x.fill();
  };
  const line = (points, color, width = 10) => {
    x.strokeStyle = color; x.lineWidth = width; x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath(); points.forEach(([px, py], i) => i ? x.lineTo(px, py) : x.moveTo(px, py)); x.stroke();
  };
  if (era === 'chatgbt') {
    // A briefcase with a prompt cursor makes the salary read as a hiring ad.
    rect(78, 120, 100, 70, 15, accent); rect(94, 136, 68, 46, 8, bg);
    rect(38, 164, 190, 142, 19, accent);
    text('>_', 132, 230, 76, bg, 'center');
    text(title, 263, 115, 52);
    text(second, 258, 230, 132, accent);
  } else if (era === 'agents') {
    // The thinking bot prints an overlong receipt below its meter.
    rect(40, 128, 145, 95, 20, accent);
    rect(63, 150, 100, 42, 9, bg); text('$$$', 113, 173, 35, accent, 'center');
    line([[113, 128], [113, 105]], accent, 8);
    for (const [cx, cy, r] of [[131, 81, 12], [153, 53, 17], [183, 37, 21]]) {
      x.fillStyle = accent; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
    }
    rect(75, 208, 78, 66, 2, P.paper_sheet);
    line([[93, 225], [135, 225]], P.ink, 5); line([[93, 244], [125, 244]], P.ink, 5);
    text(title, 217, 132, 62, accent);
    text(second, 217, 205, 53);
    text(third, 217, 275, 67);
  } else if (era === 'consolidation') {
    // A rubber stamp covers a stack of deeds.
    rect(32, 181, 172, 132, 6, P.wall_trim); rect(45, 165, 172, 132, 6, P.wall_warm);
    rect(76, 130, 124, 51, 7, accent); rect(111, 56, 53, 92, 15, accent);
    line([[70, 245], [182, 245]], accent, 12);
    text(title, 245, 89, 56);
    text(second, 245, 167, 61);
    text(third, 241, 265, 96, accent);
  } else if (era === 'plateau') {
    // Uneven finger lengths and a palm print make the human claim visible.
    x.fillStyle = accent;
    x.beginPath(); x.ellipse(133, 236, 54, 66, -0.1, 0, Math.PI * 2); x.fill();
    for (const [px, py, h, angle] of [[68, 130, 101, -0.25], [100, 98, 126, -0.08], [133, 91, 130, 0.06], [167, 120, 109, 0.19], [38, 199, 77, -0.65]]) {
      x.save(); x.translate(px, py); x.rotate(angle); rect(0, 0, 25, h, 12, accent); x.restore();
    }
    text(title, 250, 116, 78);
    text(second, 247, 211, 85, accent);
    text(third, 250, 305, 62);
  } else {
    // An ordinary Tuesday calendar gets the obligatory growth arrow.
    rect(35, 99, 177, 214, 16, P.paper_sheet); rect(35, 99, 177, 49, 12, accent);
    line([[73, 84], [73, 119]], P.fabric_mustard, 13);
    line([[174, 84], [174, 119]], P.fabric_mustard, 13);
    text('TUE', 123, 185, 43, P.ink, 'center');
    line([[68, 281], [111, 250], [143, 268], [186, 219]], P.fabric_teal, 14);
    line([[161, 220], [186, 219], [186, 244]], P.fabric_teal, 12);
    text(title, 245, 130, 86);
    text(second, 245, 235, 96, accent);
  }
  // A faint pixel grid suggests a panel without adding geometry or an animated texture.
  x.fillStyle = bg; x.globalAlpha = 0.18;
  for (let y = 0; y < 384; y += 6) x.fillRect(0, y, 768, 1);
  const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  return texture;
}

export function createSurroundings({ parent, low = () => false, lighting = null }) {
  const root = new THREE.Group();
  root.name = 'surroundings';
  parent.add(root);
  let cur = null;          // { group, sides: { px, nx, pz, nz }, facades, bulbs, movers, clouds }
  let viewYaw = Math.PI / 4;
  let built = null;        // { stage, L, lite } of the current build
  let era = null;
  let throwback = false;

  function clear() {
    if (!cur) return;
    root.remove(cur.group);
    cur.group.traverse((o) => { if (o.isMesh && o.geometry.userData.merged) o.geometry.dispose(); });
    for (const resource of cur.owned) {
      const backdrop = backdropMats.get(resource);
      if (backdrop) { backdrop.dispose(); backdropMats.delete(resource); }
      resource.dispose();
    }
    cur = null;
  }

  // The side of the office a point belongs to, for tall things.
  function sideOf(L, x, z) {
    const ox = Math.abs(x) - L.W / 2, oz = Math.abs(z) - L.D / 2;
    return ox > oz ? (x > 0 ? 'px' : 'nx') : (z > 0 ? 'pz' : 'nz');
  }

  function setStage(stage, L) {
    clear();
    built = { stage, L, lite: low() };
    const group = new THREE.Group();
    const flat = new THREE.Group();
    const sides = { px: new THREE.Group(), nx: new THREE.Group(), pz: new THREE.Group(), nz: new THREE.Group() };
    const dyn = new THREE.Group();
    const facadeMats = new Set(), bulbs = [], movers = [], clouds = [], glows = [], owned = [], signMats = [], paintMats = [];
    let rentalFront = null;
    // Floor rectangles of the larger standing things (for checks): { id, x0, x1, z0, z1 }.
    const feet = [];
    const foot = (id, x, z, w, d) => feet.push({ id, x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    const lite = low();
    const tall = (obj, x, z) => { obj.position.x = x; obj.position.z = z; sides[sideOf(L, x, z)].add(obj); if (obj.userData.facade) facadeMats.add(obj.userData.facade); return obj; };
    const onFlat = (obj, x, y, z) => { obj.position.set(x, y, z); flat.add(obj); return obj; };

    const hw = L.W / 2 + T, hd = L.D / 2 + T;
    const up = stage === 1 ? FLOOR_UP : 0;
    const gy = GROUND_Y - up;
    const M = stage === 0 ? 9 : stage === 1 ? 12 : 14;
    const BW = 2 * (hw + M), BD = 2 * (hd + M);

    // A street across the front (+z), kerbs and a dashed centre line. It is laid once the board's
    // width is known (below), edge to edge.
    const streets = [];
    const street = (z0, width) => { streets.push({ z0, width }); return z0 + width / 2; };

    // Modern eras turn one neighbour into a data centre: the model (6 x 3.2 x 4.5 m) is stretched
    // to the plot it takes over.
    const life = (era && ERA_STREET[era]) || null;
    const datacentre = (x, z, w, h, d) => {
      const dc = getModel(life.datacentre);
      const crane = life.datacentre === 'era_datacentre_build';
      // Only the finished building stretches to the plot's height; the empty plot and the building
      // site keep a believable cabin and crane.
      const stretch = { era_datacentre_plot: 1.2, era_datacentre_build: 1.6 }[life.datacentre] ?? Infinity;
      dc.scale.set(w / 6, Math.min(h / 3.2, stretch), d / 4.5);
      dc.position.y = gy;
      // Red halos on the crane's warning lights (model space: jib tip, mast head), lit at night.
      if (crane) for (const [lx, ly] of [[2.3, 8.06], [-3.9, 8.04]]) {
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: new THREE.Color(P.led_red), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
        owned.push(halo.material);
        halo.position.set(lx, ly, -1.85);
        halo.scale.set(1.1 / dc.scale.x, 1.1 / dc.scale.y, 1);
        halo.userData.dynamic = true;
        halo.visible = false;
        dc.add(halo);
        glows.push(halo);
      }
      tall(dc, x, z);
      foot('datacentre', x, z, w, d);
    };

    if (stage === 0) {
      // Suburban lot: lawn, the street out front, a driveway from the garage door, houses behind.
      const sz = street(hd + 3.2, 3.4);
      const garage = L.openings.find((o) => o.kind === 'garage');
      if (garage) {
        const dz = garage.at;
        onFlat(mesh(roundedBox(M - 0.4, 0.04, garage.width + 0.6, 0.01, 1), m(P.floor_concrete), 0, 0, 0, { cast: false }), -hw - (M - 0.4) / 2, gy + 0.01, dz);
        if (!lite) { tall(car(COL.car[0]), -hw - 3.2, dz).rotation.y = Math.PI / 2; foot('parkedCar', -hw - 3.2, dz, CAR_W, CAR_L); }
        for (const [i, dx] of [[0, 1.2], [1, 1.9]]) {
          tall(mesh(roundedBox(0.6, 1.05, 0.65, 0.08, 2), m(i ? P.leaf_dark : P.metal_dark), 0, 0.52, 0), -hw - dx, dz + garage.width / 2 + 0.9);
          foot(i ? 'hedge' : 'bin', -hw - dx, dz + garage.width / 2 + 0.9, 0.6, 0.65);
        }
      }
      // Picket fences along the back and left of the lot.
      const fence = (x0, z0, x1, z1) => {
        const len = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(len / 0.35);
        const g = new THREE.Group();
        for (let i = 0; i <= n; i++) g.add(mesh(roundedBox(0.1, 0.75, 0.05, 0.02, 1), m(COL.fence), (i / n - 0.5) * len, 0.37, 0));
        g.add(mesh(roundedBox(len, 0.06, 0.04, 0.01, 1), m(COL.fence), 0, 0.55, 0.03));
        g.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
        g.position.y = gy;
        return tall(g, (x0 + x1) / 2, (z0 + z1) / 2);
      };
      fence(-hw - M + 1, -hd - 2.5, hw + M - 1, -hd - 2.5);
      // Houses behind the fence and to the far left.
      [[-hw + 1, -hd - 6.5, 5, 4], [hw + 2.5, -hd - 6, 6, 4.5], [-hw - 7, -hd - 3, 4.5, 4]].forEach(([x, z, w, d], i) => {
        const h = house(w, d, COL.house[i % 3], COL.roof[i % 3]);
        h.position.y = gy;
        tall(h, x, z);
        if (i === 1) rentalFront = { x: x + w * 0.18, y: gy + 1.7, z: z + d / 2 + 0.08 };
      });
      // The empty lot behind the fence, between the two back houses, where the default camera sees it.
      if (life?.datacentre) datacentre(hw - 2.8, -hd - 4.7, 4.2, 3.2, 4);
      if (!lite) {
        for (const [x, z, s] of [[hw + 1.6, -hd - 1.2, 2.6], [-hw - 2.2, -hd - 1.4, 3], [hw + M - 2, hd - 1, 2.4], [-hw - M + 2.5, hd + 0.5, 2.8], [hw + 2.8, 1, 2.2]]) {
          const t = tree(s); t.position.y = gy; tall(t, x, z);
        }
        movers.push({ make: () => car(COL.car[1 + Math.floor(rnd() * 3)]), z: sz + 0.85, x0: -BW / 2 + 1, x1: BW / 2 - 1, speed: 3.2, gap: [8, 16] });
        movers.push({ make: () => car(COL.car[Math.floor(rnd() * 4)]), z: sz - 0.85, x0: BW / 2 - 1, x1: -BW / 2 + 1, speed: 2.8, gap: [10, 20] });
      }
    }

    if (stage === 1) {
      // A storey of a building: the facade runs down from the slab to the plaza below.
      const fh = up - 0.35;
      const shaft = building(2 * hw + 0.3, fh, 2 * hd + 0.3, COL.tower[1], 0, false);
      shaft.position.set(0, -0.35 - fh / 2, 0);
      flat.add(shaft);
      facadeMats.add(shaft.userData.facade);
      const sz = street(hd + 4.5, 4);
      // Neighbouring towers behind and to the sides, some rising above this floor.
      // Neighbours: a near row a storey or two taller than this floor, a hazier row further back.
      const towers = [[-hw - 3, -hd - 8, 5, 12, 5, 0], [hw - 4, -hd - 9, 6, 10, 5, 0], [0, -hd - 15, 8, 16, 6, 0.35], [hw + 6, -hd - 14, 6, 14, 6, 0.35],
        [-hw - 9, -2, 5, 11, 5, 0], [-hw - 14, hd - 4, 6, 15, 6, 0.35], [-hw - 8, -hd - 4, 4, 8, 4, 0]];
      towers.forEach(([x, z, w, h, d, hz], i) => {
        // Drawn in from the right edge and tall enough to clear this floor's own building.
        if (i === 1 && life?.datacentre) { datacentre(hw - 7.5, z, w, 9, d); return; }
        const b = building(w, h, d, COL.tower[i % COL.tower.length], hz); b.position.y = gy + h / 2; tall(b, x, z);
        if (i === 4) rentalFront = { x, y: gy + 3, z: z + d / 2 + 0.08 };
      });
      if (!lite) {
        for (const [x, z] of [[hw + 2, hd + 1.5], [-hw - 1.5, hd + 1.8], [hw + 3, -hd + 2]]) { const t = tree(2.4); t.position.y = gy; tall(t, x, z); }
        for (const x of [-hw, 0, hw]) { const l = lamp(); l.position.y = gy; bulbs.push(l.children[1]); tall(l, x, sz - 2.6); }
        movers.push({ make: () => car(COL.car[Math.floor(rnd() * 4)]), z: sz + 1, x0: -BW / 2 + 1, x1: BW / 2 - 1, speed: 3.6, gap: [5, 11] });
        movers.push({ make: () => car(COL.car[Math.floor(rnd() * 4)]), z: sz - 1, x0: BW / 2 - 1, x1: -BW / 2 + 1, speed: 3.2, gap: [6, 12] });
      }
    }

    if (stage === 2) {
      // Campus plaza: paving bands, planters with trees, lamps, a road, and a skyline behind.
      for (let i = 0; i < 6; i++) onFlat(mesh(roundedBox(BW - 1, 0.012, 0.5, 0.004, 1), m(COL.paving_dark), 0, 0, 0, { cast: false }), 0, gy + 0.01, hd + 1 + i * 1.6);
      const sz = street(hd + M - 4.5, 3.6);
      // Skyline: a near row of mid-rise blocks and a hazier far row of towers, behind and to the left.
      const sky = [];
      for (let i = 0; i < 9; i++) sky.push([-hw - 2 + (i / 8) * (2 * hw + 6), -hd - 9 - rnd() * 3, 4 + rnd() * 2, 7 + rnd() * 8, 4 + rnd() * 2, 0]);
      for (let i = 0; i < 6; i++) sky.push([-hw - 8 - rnd() * 3, -hd + (i / 5) * (2 * hd - 2), 4 + rnd() * 2, 6 + rnd() * 7, 4 + rnd() * 2, 0]);
      for (let i = 0; i < 10; i++) sky.push([-hw - 6 + (i / 9) * (2 * hw + 16), -hd - 17 - rnd() * 4, 5 + rnd() * 3, 16 + rnd() * 16, 5 + rnd() * 3, 0.45]);
      sky.forEach(([x, z, w, h, d, hz], i) => {
        const b = building(w, h, d, COL.tower[i % COL.tower.length], hz); b.position.y = gy + h / 2; tall(b, x, z);
        if (i === 14) rentalFront = { x, y: gy + 3, z: z + d / 2 + 0.08 };
      });
      // On the lawn behind the office, in the gap it leaves in the tree row, where the default camera sees it.
      if (life?.datacentre) datacentre(DC_HQ_X, -hd - 4.6, 5, 4.2, 4);
      // Lawn beds on the plaza in front (flat) and a green strip behind for the trees.
      for (const [x, z, w, d] of [[-hw + 3, hd + 2.3, 5, 1.6], [hw - 3, hd + 2.3, 5, 1.6], [hw + 2.4, 0, 1.6, 6]]) onFlat(mesh(roundedBox(w, 0.08, d, 0.04, 2), m(COL.grass), 0, 0, 0, { cast: false }), x, gy + 0.02, z);
      onFlat(mesh(roundedBox(2 * hw + 4, 0.08, 3, 0.04, 2), m(COL.grass), 0, 0, 0, { cast: false }), 0, gy + 0.02, -hd - 3);
      onFlat(mesh(roundedBox(3, 0.08, 2 * hd + 4, 0.04, 2), m(COL.grass), 0, 0, 0, { cast: false }), -hw - 3, gy + 0.02, 0);
      if (!lite) {
        const planters = [];
        for (let i = 0; i < 7; i++) {
          const t = tree(2.6 + rnd() * 1.2), x = -hw + 1 + (i / 6) * (2 * hw - 2), z = -hd - 3 + (rnd() - 0.5);
          if (life?.datacentre && Math.abs(x - DC_HQ_X) < 3.6) continue;
          t.position.y = gy; tall(t, x, z);
        }
        for (let i = 0; i < 5; i++) { const t = tree(2.6 + rnd() * 1.2); t.position.y = gy; tall(t, -hw - 3 + (rnd() - 0.5), -hd + 1 + (i / 4) * (2 * hd - 2)); }
        for (const [x, z] of planters) {
          const g = new THREE.Group();
          g.add(mesh(roundedBox(1.3, 0.5, 1.3, 0.1, 2), m(COL.kerb), 0, 0.25, 0));
          const t = tree(2.3); t.position.y = 0.45; g.add(t);
          g.position.y = gy;
          tall(g, x, z);
        }
        for (const x of [-hw + 4, 0, hw - 4]) { const l = lamp(); l.position.y = gy; bulbs.push(l.children[1]); tall(l, x, sz - 2.5); }
        movers.push({ make: () => car(COL.car[Math.floor(rnd() * 4)]), z: sz + 0.85, x0: -BW / 2 + 1, x1: BW / 2 - 1, speed: 3.4, gap: [6, 12] });
      }
    }

    // The Throwback pack (#547) puts the pre-internet pager billboard up where no era has its own.
    const signEra = era ?? (throwback ? 'preinternet' : null);
    if (signEra) {
      const [name, technology] = eraBillboard(signEra);
      const sign = getModel(name);
      sign.position.y = gy;
      if (technology === 'led') {
        const tex = advertTexture(era);
        const display = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
        owned.push(tex, display);
        sign.traverse((o) => { if (o.isMesh && o.name.endsWith('_screen')) o.material = display; });
      }
      if (technology === 'box') {
        const lit = new Map();
        sign.traverse((o) => {
          if (!o.isMesh || ['pal_wood_dark', 'pal_slab_edge', 'pal_metal_dark'].includes(o.material?.name)) return;
          let material = lit.get(o.material);
          if (!material) {
            material = new THREE.MeshBasicMaterial({ color: o.material.color, toneMapped: false });
            lit.set(o.material, material); owned.push(material); signMats.push({ material, color: material.color.clone() });
          }
          o.material = material;
        });
      }
      if (technology === 'painted') {
        // The wash sits between the painted face and its raised lettering, preserving dark ink.
        const lens = new THREE.MeshStandardMaterial({ color: new THREE.Color(P.lamp_warm), emissive: new THREE.Color(P.lamp_warm), emissiveIntensity: 0 });
        owned.push(lens);
        // The raised pictures and lettering stand in front of the wash, so they take the lamps as a self-tint
        // instead: emissive in their own colour, which keeps ink dark relative to the paint.
        const paint = new Map();
        sign.traverse((o) => {
          if (!o.isMesh) return;
          if (o.material?.name === 'pal_lamp_warm') { o.material = lens; return; }
          if (['pal_wood_dark', 'pal_slab_edge', 'pal_metal_dark', 'pal_wood_honey', 'pal_wall_cream'].includes(o.material?.name)) return;
          let material = paint.get(o.material);
          if (!material) {
            material = o.material.clone();
            material.emissive = o.material.color.clone();
            material.emissiveIntensity = 0;
            material.userData.keepLit = true;
            paint.set(o.material, material); owned.push(material); paintMats.push(material);
          }
          o.material = material;
        });
        lens.userData.keepLit = true;
        const wash = new THREE.Mesh(new THREE.PlaneGeometry(3.25, 1.65), new THREE.MeshBasicMaterial({ map: washTexture(), color: new THREE.Color(P.lamp_warm), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
        owned.push(wash.geometry, wash.material);
        wash.position.set(0, 2.05, 0.133);
        wash.userData.dynamic = true;
        wash.visible = false;
        sign.add(wash);
        glows.push(wash);
        // A soft halo on each lamp head (its lens faces the board, away from the camera).
        for (const x of [-1.1, 0, 1.1]) {
          const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: new THREE.Color(P.lamp_warm), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
          owned.push(halo.material);
          halo.position.set(x, 2.95, 0.6);
          halo.scale.setScalar(0.5);
          halo.userData.dynamic = true;
          halo.visible = false;
          sign.add(halo);
          glows.push(halo);
        }
      }
      // On the front lawn past the driveway, facing the street, clear of the parked car and bins.
      sign.scale.setScalar(BILLBOARD_SCALE);
      tall(sign, -hw - 1.7, hd + 1.2);
      foot('billboard', -hw - 1.7, hd + 1.2, BILLBOARD_W * BILLBOARD_SCALE, BILLBOARD_D * BILLBOARD_SCALE);
      if (era === 'preinternet') {
        const phone = getModel('era_payphone'); phone.position.y = gy;
        tall(phone, -hw - 0.85, hd + 0.20);
        foot('payphone', -hw - 0.85, hd + 0.20, 0.64, 0.56);
        // A rental-shop fascia on the neighbouring building, above its front windows.
        const video = getModel('era_video_sign');
        video.traverse((o) => { if (o.isMesh) o.material = backdropMaterial(o.material); });
        video.position.y = rentalFront.y;
        tall(video, rentalFront.x, rentalFront.z);
      }
    }

    const drones = [];
    if (life) {
      const { z0, width } = streets[0];
      // Hire scooters parked across the pavement by the kerb, right of centre and clear of the lamps.
      if (life.scooters) {
        const sx = stage === 0 ? -hw + 0.3 : 1.0, sz = z0 - 0.9;
        for (let i = 0; i < 4; i++) {
          const s = getModel('era_hire_scooter');
          s.scale.setScalar(1.25);
          s.rotation.y = -Math.PI / 2 + (i % 2 ? 0.12 : -0.08);
          onFlat(s, sx + i * 0.5, gy, sz);
        }
        foot('scooters', sx + 0.75, sz, 2.0, 0.8);
      }
      // Riders keep to the far kerb, outside the far car lane. The Plateau has fewer cars, and its
      // cyclists ride without the delivery box.
      if (life.quiet) for (const mv of movers) mv.gap = mv.gap.map((g) => g * 2);
      if (!lite) {
        movers.push({
          make: () => {
            const b = getModel('era_delivery_bike');
            if (life.cyclists) { const cube = b.getObjectByName('bike_box'); if (cube) cube.visible = false; }
            return b;
          },
          z: z0 + width - 0.14, x0: -BW / 2 + 1, x1: BW / 2 - 1, speed: life.cyclists ? 1.4 : 1.9, gap: life.bikes, bike: true,
        });
        // Parcel drones cross the sky behind the office, placed from the view each frame like the clouds.
        for (let i = 0; i < (life.drones ?? 0); i++) {
          const d = getModel('era_drone');
          // Larger than life so it reads from the diorama camera.
          d.scale.setScalar(1.8);
          d.userData.u = -BW / 2 + (i / Math.max(1, life.drones)) * BW;
          d.userData.depth = Math.max(hw, hd) + 2 + i * 1.6;
          d.userData.y = L.wallH + 0.9 + i * 0.7;
          d.userData.speed = 1.3 + i * 0.25;
          d.userData.noAO = true;
          d.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
          dyn.add(d);
          drones.push(d);
        }
        drones.bounds = [-BW / 2 - 4, BW / 2 + 4];
      }
    }

    // The diorama board covers everything that stands on it: at least the stage's margin round the
    // office, grown on any side where a building, tree or fence reaches further, so nothing overhangs
    // its edge from any view.
    const ext = { x0: -BW / 2, x1: BW / 2, z0: -BD / 2, z1: BD / 2 };
    const box = new THREE.Box3();
    for (const g of Object.values(sides)) for (const o of g.children) {
      box.setFromObject(o);
      ext.x0 = Math.min(ext.x0, box.min.x - EDGE); ext.x1 = Math.max(ext.x1, box.max.x + EDGE);
      ext.z0 = Math.min(ext.z0, box.min.z - EDGE); ext.z1 = Math.max(ext.z1, box.max.z + EDGE);
    }
    const bw = ext.x1 - ext.x0, bd = ext.z1 - ext.z0, bx = (ext.x0 + ext.x1) / 2, bz = (ext.z0 + ext.z1) / 2;
    const groundHex = stage === 0 ? COL.grass : COL.paving;
    // The soil slab's top sits under the ground plate, not level with it (no z-fighting).
    onFlat(mesh(roundedBox(bw, 0.8, bd, 0.25, 3), m(COL.soil), 0, 0, 0, { cast: false }), bx, gy - 0.45, bz);
    onFlat(mesh(roundedBox(bw - 0.05, 0.06, bd - 0.05, 0.03, 2), m(groundHex), 0, 0, 0, { cast: false }), bx, gy - 0.03, bz);
    const sx0 = ext.x0 + 0.2, sx1 = ext.x1 - 0.2;
    for (const { z0, width } of streets) {
      const cz = z0 + width / 2, len = sx1 - sx0, cx = (sx0 + sx1) / 2;
      onFlat(mesh(roundedBox(len, 0.04, width, 0.01, 1), m(COL.asphalt), 0, 0, 0, { cast: false }), cx, gy + 0.01, cz);
      for (const zz of [z0 - 0.35, z0 + width + 0.35]) onFlat(mesh(roundedBox(len, 0.08, 0.7, 0.02, 1), m(COL.kerb), 0, 0, 0, { cast: false }), cx, gy + 0.03, zz);
      for (let x = sx0 + 0.6; x < sx1 - 1; x += 2.2) onFlat(mesh(roundedBox(1.1, 0.012, 0.14, 0.004, 1), m(COL.line), 0, 0, 0, { cast: false }), x + 0.55, gy + 0.035, cz);
    }
    // Cars drive the street's full length.
    for (const mv of movers) { mv.x0 = mv.x0 < mv.x1 ? ext.x0 + 1 : ext.x1 - 1; mv.x1 = mv.x0 < 0 ? ext.x1 - 1 : ext.x0 + 1; }

    // Clouds drift slowly past high up behind the office.
    if (!lite) {
      const cm = new THREE.SpriteMaterial({ map: cloudTexture(), transparent: true, depthWrite: false, opacity: 0.8 });
      for (let i = 0; i < 5; i++) {
        const s = new THREE.Sprite(cm);
        s.scale.set(7 + rnd() * 5, 3 + rnd() * 1.5, 1);
        // Placed each frame from the view yaw (update): u across the view, depth behind the office.
        s.userData.u = -BW / 2 + rnd() * BW;
        s.userData.depth = Math.max(hw, hd) + M + 2 + rnd() * 6;
        s.position.y = 14 + rnd() * 6;
        s.userData.speed = 0.25 + rnd() * 0.3;
        s.userData.noAO = true;
        dyn.add(s);
        clouds.push(s);
      }
      clouds.bounds = [-BW / 2 - 8, BW / 2 + 8];
    }

    // Static parts merge per material; tall parts merge per side so each side hides as one.
    const merged = { flat: mergeStatic(flat) };
    for (const k of Object.keys(sides)) merged[k] = mergeStatic(sides[k]);
    // No shadows either way: the sun's shadow map is fitted to the office, and the board would take
    // acne stripes outside it.
    for (const g of Object.values(merged)) {
      g.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false; o.receiveShadow = false;
        // Glowing palette parts (the data centre's status strip, a crane's warning light) keep their glow.
        const glowing = !o.material.emissiveMap && o.material.emissiveIntensity > 0 && o.material.emissive?.getHex() !== 0;
        if (lite && lighting && o.material.isMeshStandardMaterial && !o.material.userData.keepLit && !glowing) o.material = backdropMaterial(o.material);
      });
    }
    group.add(merged.flat, merged.px, merged.nx, merged.pz, merged.nz, dyn);
    // Bulbs are emissive and change at night: they stay separate (mergeStatic keeps dynamic ones).
    root.add(group);
    cur = { group, sides: { px: merged.px, nx: merged.nx, pz: merged.pz, nz: merged.nz }, facadeMats, bulbs: collectBulbs(group), movers: movers.map((mv) => ({ ...mv, t: rnd() * mv.gap[1], car: null })), clouds, drones, glows, feet, dyn, gy, owned, signMats, paintMats, rentalFront };
    applyYaw();
  }

  function collectBulbs(g) {
    const out = [];
    g.traverse((o) => { if (o.isMesh && o.material?.emissive && o.material.color?.getHexString() === new THREE.Color(P.lamp_warm).getHexString()) out.push(o); });
    return out;
  }

  function applyYaw() {
    if (!cur) return;
    const cx = Math.sin(viewYaw), cz = Math.cos(viewYaw);
    const show = { px: cx < 0.3, nx: cx > -0.3, pz: cz < 0.3, nz: cz > -0.3 };
    for (const k of Object.keys(cur.sides)) cur.sides[k].visible = show[k];
  }

  function setViewYaw(yaw) {
    if (Math.abs(yaw - viewYaw) < 1e-3) return;
    viewYaw = yaw;
    applyYaw();
  }

  // A quality change rebuilds the scenery only when it changes what Low leaves out.
  function setQuality() {
    if (built && built.lite !== low()) setStage(built.stage, built.L);
  }

  // The era whose billboard and street art stand outside, or null when era art is off.
  function setEra(id) {
    if (era === id) return;
    era = id;
    if (built) setStage(built.stage, built.L);
  }
  function setThrowback(on) {
    if (throwback === on) return;
    throwback = on;
    if (built && !era) setStage(built.stage, built.L);
  }

  function update(dt, env) {
    if (!cur) return;
    const night = env?.night ?? 0;
    for (const { material, color } of cur.signMats) material.color.copy(color).multiplyScalar(0.8 + night * 0.2);
    // The Plateau's skyline keeps fewer lights on at night.
    const windows = era && ERA_STREET[era]?.quiet ? 0.3 : 1.1;
    if ((built?.lite || era) && lighting) updateBacklight(lighting, night, windows);
    for (const fm of cur.facadeMats) fm.emissiveIntensity = night * windows;
    for (const b of cur.bulbs) b.material.emissiveIntensity = night * 2.2;
    for (const pm of cur.paintMats) pm.emissiveIntensity = night * 0.35;
    for (const w of cur.glows) { w.material.opacity = night * (w.isSprite ? 0.9 : 0.7); w.visible = night > 0.02; }
    // Clouds stay in the half of the sky behind the office from wherever the camera looks, drifting
    // across the view, so a turned view never puts one between the camera and the office.
    const bx = -Math.sin(viewYaw), bz = -Math.cos(viewYaw), sx = Math.cos(viewYaw), sz = -Math.sin(viewYaw);
    for (const c of cur.clouds) {
      c.userData.u += c.userData.speed * dt;
      if (c.userData.u > cur.clouds.bounds[1]) c.userData.u = cur.clouds.bounds[0];
      c.position.x = bx * c.userData.depth + sx * c.userData.u;
      c.position.z = bz * c.userData.depth + sz * c.userData.u;
      c.material.opacity = 0.8 * (1 - night * 0.8);
    }
    for (const d of cur.drones) {
      d.userData.u += d.userData.speed * dt;
      if (d.userData.u > cur.drones.bounds[1]) d.userData.u = cur.drones.bounds[0];
      d.position.set(bx * d.userData.depth + sx * d.userData.u, d.userData.y + Math.sin(d.userData.u * 1.7) * 0.12, bz * d.userData.depth + sz * d.userData.u);
      d.rotation.y = Math.atan2(-sz, sx);
    }
    for (const mv of cur.movers) {
      if (!mv.car) {
        mv.t -= dt;
        if (mv.t > 0) continue;
        mv.car = mv.make();
        mv.car.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
        mv.car.position.set(mv.x0, cur.gy, mv.z);
        mv.car.rotation.y = mv.x1 > mv.x0 ? 0 : Math.PI;
        cur.dyn.add(mv.car);
        continue;
      }
      const dir = Math.sign(mv.x1 - mv.x0);
      mv.car.position.x += dir * mv.speed * dt;
      if ((mv.car.position.x - mv.x1) * dir > 0) {
        cur.dyn.remove(mv.car);
        mv.car = null;
        mv.t = mv.gap[0] + rnd() * (mv.gap[1] - mv.gap[0]);
      }
    }
  }

  // Checks: the standing things' floor rectangles and each moving car's rectangle right now.
  function exterior() {
    if (!cur) return null;
    const size = (mv) => (mv.bike ? [BIKE_L, BIKE_W] : [CAR_L, CAR_W]);
    const cars = cur.movers.filter((mv) => mv.car).map((mv) => { const [l, w] = size(mv); return { bike: !!mv.bike, x0: mv.car.position.x - l / 2, x1: mv.car.position.x + l / 2, z0: mv.z - w / 2, z1: mv.z + w / 2 }; });
    const lanes = cur.movers.map((mv) => { const [l, w] = size(mv); return { bike: !!mv.bike, z0: mv.z - w / 2, z1: mv.z + w / 2, x0: Math.min(mv.x0, mv.x1) - l / 2, x1: Math.max(mv.x0, mv.x1) + l / 2 }; });
    const signEra = era ?? (throwback ? 'preinternet' : null);
    return { era, billboard: signEra ? eraBillboard(signEra)[0] : null, fascia: era === 'preinternet' ? cur.rentalFront : null, feet: cur.feet, cars, lanes };
  }

  return { setStage, setEra, setThrowback, setQuality, setViewYaw, update, exterior, get group() { return root; } };
}
