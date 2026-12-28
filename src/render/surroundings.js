import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { mergeStatic } from './prims.js';
import { getModel } from './models.js';
import { eraBillboard, ERA_ADS, ERA_STREET } from './era-art.js';
import { layOutdoors } from './outdoors-stages.js';
import { buildOutdoors, streetCar } from './outdoors.js';
import { ROAD } from './outdoors-layout.js';

// The world round the office diorama, per stage: a garage on a suburban street; the Office Floor as a
// storey of a building in a city block; HQ on its campus. The scenery comes from outdoors-stages.js
// and outdoors.js. This file adds what the era puts in it (the billboard, a data centre, scooters,
// bikes, drones), the clouds, and the traffic.
//
// createSurroundings({ parent, low, lighting }) -> { setStage(stage, L), setQuality(), setViewYaw(yaw), update(dt, env), draw(renderer), windowView }
//
// The scenery shows each thing only in the turns where it stands clear of the office. An era piece
// belongs to one side of the office (+x, -x, +z, -z) and shows while that side faces away from the
// camera, as the cutaway walls do. Low quality thins out the scenery, drops clouds, cars, passers-by
// and birds, and draws the era pieces with backdrop materials (below) instead of the full lighting model.

const T = 0.25;                    // wall thickness margin round the office footprint
const GROUND_Y = -0.3;           // board top on the ground-level stages
const FLOOR_UP = 7.5;              // how far the Office Floor sits above its plaza
// The height of the ground outside an office stage; its floor is at 0.
export const groundY = (stage) => GROUND_Y - (stage === 1 ? FLOOR_UP : 0);
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

// Backdrop materials for Low: unlit materials shaded per vertex by the sun and hemisphere only,
// the same diffuse terms MeshStandardMaterial computes for these rough, unshadowed surfaces, but
// without evaluating every interior lamp for every pixel.
const LIT = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uSky: { value: new THREE.Color() },
  uGround: { value: new THREE.Color() },
};
const backdropMats = new Map();
function backdropMaterial(std) {
  let b = backdropMats.get(std);
  if (b) return b;
  b = new THREE.MeshBasicMaterial({ color: std.color, map: std.map ?? null });
  b.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LIT);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir, uSunColor, uSky, uGround;\nvarying vec3 vLit;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 wn = normalize(mat3(modelMatrix) * normal);
        vLit = (uSunColor * max(dot(wn, uSunDir), 0.0) + mix(uGround, uSky, 0.5 * wn.y + 0.5)) * RECIPROCAL_PI;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLit;')
      .replace('#include <envmap_fragment>', 'outgoingLight *= vLit;\n#include <envmap_fragment>');
  };
  b.customProgramCacheKey = () => 'hitl-backdrop';
  backdropMats.set(std, b);
  return b;
}
const tmpDir = new THREE.Vector3();
function updateBacklight({ sun, hemi }) {
  LIT.uSunDir.value.copy(tmpDir.copy(sun.position).sub(sun.target.position).normalize());
  LIT.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity);
  LIT.uSky.value.copy(hemi.color).multiplyScalar(hemi.intensity);
  LIT.uGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity);
}

const CAR_W = 1.05;                // a car's body, across its heading
const BUS_L = 3.64;                // the longest vehicle, which sizes a lane's ends for the checks
const EDGE_FADE = 1.2;             // metres over which a vehicle grows in at the board's edge
const BIKE_L = 1.1, BIKE_W = 0.45; // a bike with its rider and box
// The data centre's plot per stage: x and z from the office's outer walls, then width, height, depth.
const DC_PLOT = [(hw, hd) => [hw - 2.8, -hd - 4.7, 4.2, 3.2, 4], (hw, hd) => [hw - 7.5, -hd - 9, 6, 9, 5], (hw, hd) => [2.5, -hd - 4.6, 5, 4.2, 4]];
// era_sock_billboard's frame width and its feet's depth, and the scale that keeps the whole board clear of the
// HUD's left column at the default garage camera.
const BILLBOARD_W = 3.4, BILLBOARD_D = 0.66, BILLBOARD_SCALE = 0.8;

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
  let cur = null;          // { group, scenery, sides: { px, nx, pz, nz }, movers, clouds, ... }
  let viewYaw = Math.PI / 4, inside = false;
  let want = null;         // { stage, L, from } to show
  let built = null;        // { stage, L, lite } of the current build, or null when it is out of date
  let era = null;
  let throwback = false;
  let far = null;          // how much the ground carries on past the board's edges (outdoors.js reach)

  function clear() {
    if (!cur) return;
    root.remove(cur.group);
    cur.scenery.dispose();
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

  // A new stage, era or quality only marks the scenery out of date, so several in one frame build it once.
  // from: the old office's size while it still stands here, until landed().
  function setStage(stage, L, from = null) { want = { stage, L, from }; built = null; }
  function landed() {
    if (!want?.from) return;
    want.from = null;
    cur?.scenery.landed();
  }
  function ready() {
    if (want && !built) build(want.stage, want.L);
    return cur;
  }
  function build(stage, L) {
    clear();
    built = { stage, L, lite: low() };
    const group = new THREE.Group();
    const flat = new THREE.Group();
    const sides = { px: new THREE.Group(), nx: new THREE.Group(), pz: new THREE.Group(), nz: new THREE.Group() };
    const dyn = new THREE.Group();
    const clouds = [], glows = [], owned = [], signMats = [], paintMats = [];
    const lite = low();
    const tall = (obj, x, z) => { obj.position.x = x; obj.position.z = z; sides[sideOf(L, x, z)].add(obj); return obj; };
    const onFlat = (obj, x, y, z) => { obj.position.set(x, y, z); flat.add(obj); return obj; };

    const hw = L.W / 2 + T, hd = L.D / 2 + T;
    const up = stage === 1 ? FLOOR_UP : 0;
    const gy = GROUND_Y - up;
    const M = stage === 0 ? 9 : stage === 1 ? 12 : 14;   // how far past the office clouds and drones cross
    const BW = 2 * (hw + M);

    const life = (era && ERA_STREET[era]) || null;
    // The Throwback pack (#547) puts the pre-internet pager billboard up where no era has its own.
    const signEra = era ?? (throwback ? 'preinternet' : null);
    const site = life?.datacentre ? DC_PLOT[stage](hw, hd) : null;
    const plot = site && { x0: site[0] - site[2] / 2, x1: site[0] + site[2] / 2, z0: site[1] - site[4] / 2, z1: site[1] + site[4] / 2 };
    // feet: floor rectangles of the larger standing things (for checks): { id, x0, x1, z0, z1 }.
    const layout = layOutdoors({ stage, L, hw, hd, up, gy, plot, life, sign: !!signEra, lite }), { ext, feet, streets, rentalFront } = layout;
    const foot = (id, x, z, w, d) => feet.push({ id, x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    // Cars and bikes drive the street's full length: a metre in from the board's edges.
    const EAST = ext.x1 - 1, WEST = ext.x0 + 1;
    const movers = lite ? [] : layout.cars.map(({ z, dir, speed, gap }) => ({ make: (taken) => streetCar(rnd(), lite, stage > 0, taken), z, y: gy - ROAD, x0: dir > 0 ? WEST : EAST, x1: dir > 0 ? EAST : WEST, speed, gap }));

    // Modern eras turn one neighbour into a data centre: the model (6 x 3.2 x 4.5 m) is stretched
    // to the plot it takes over.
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

    if (site) datacentre(...site);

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
          z: z0 + width - 0.14, y: gy - ROAD, x0: WEST, x1: EAST, speed: life.cyclists ? 1.4 : 1.9, gap: life.bikes, bike: true,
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
    // No shadows either way: the sun's shadow map is fitted to the office, and these would take acne
    // stripes outside it.
    for (const g of Object.values(merged)) {
      g.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false; o.receiveShadow = false;
        // Glowing palette parts (the data centre's status strip, a crane's warning light) keep their glow.
        const glowing = o.material.emissiveIntensity > 0 && o.material.emissive?.getHex() !== 0;
        if (lite && lighting && o.material.isMeshStandardMaterial && !o.material.userData.keepLit && !glowing) o.material = backdropMaterial(o.material);
      });
    }
    group.add(merged.flat, merged.px, merged.nx, merged.pz, merged.nz, dyn);
    root.add(group);
    const scenery = buildOutdoors(layout, { parent: group, scene: parent, root, from: want.from });
    if (far !== null) scenery.reach(far);
    cur = { group, scenery, sides: { px: merged.px, nx: merged.nx, pz: merged.pz, nz: merged.nz }, movers: movers.map((mv) => ({ ...mv, t: rnd() * mv.gap[1], car: null })), clouds, drones, glows, feet, dyn, owned, signMats, paintMats, rentalFront, gy, street: streets[0] };
    applyYaw();
  }

  function applyYaw() {
    if (!cur) return;
    const cx = Math.sin(viewYaw), cz = Math.cos(viewYaw);
    const show = { px: cx < 0.3, nx: cx > -0.3, pz: cz < 0.3, nz: cz > -0.3 };
    for (const k of Object.keys(cur.sides)) cur.sides[k].visible = inside || show[k];
    cur.scenery.applyYaw(viewYaw, inside);
  }

  // The overhead view's turn, and whether the camera is inside the office instead, where nothing
  // outside can hide it.
  function setViewYaw(yaw, within = false) {
    if (Math.abs(yaw - viewYaw) < 1e-3 && within === inside) return;
    viewYaw = yaw;
    inside = within;
    applyYaw();
  }

  // A quality change rebuilds the scenery only when it changes what Low leaves out.
  function setQuality() {
    if (built?.lite !== low()) built = null;
  }

  // The era whose billboard and street art stand outside, or null when era art is off.
  function setEra(id) {
    if (era === id) return;
    era = id;
    built = null;
  }
  function setThrowback(on) {
    if (throwback === on) return;
    throwback = on;
    if (!era) built = null;
  }

  function update(dt, env) {
    if (!ready()) return;
    const night = env?.night ?? 0;
    for (const { material, color } of cur.signMats) material.color.copy(color).multiplyScalar(0.8 + night * 0.2);
    const light = lighting?.outside ?? lighting;
    if ((built?.lite || era) && light) updateBacklight(light);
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
        mv.car = mv.make(cur.movers.map((o) => o.car?.userData.paint));
        mv.car.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
        mv.car.position.set(mv.x0, mv.y, mv.z);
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
        continue;
      }
      // Vehicles grow in and shrink out at the board's edges.
      mv.car.scale.setScalar(Math.max(0.001, Math.min(1, Math.abs(mv.car.position.x - mv.x0) / EDGE_FADE, Math.abs(mv.x1 - mv.car.position.x) / EDGE_FADE)));
    }
    // The Plateau's town keeps fewer lights on at night.
    const windows = era && ERA_STREET[era]?.quiet ? 0.3 : 1;
    if (light) cur.scenery.update(dt, night, { lighting: light, yaw: viewYaw, windows, vehicles: cur.movers.filter((mv) => mv.car).map((mv) => mv.car) });
  }

  // The scenery's own passes. Called only for a frame that is drawn; update never draws.
  function draw(renderer) { if (lighting) cur?.scenery.draw(renderer); }

  // Checks: the standing things' floor rectangles and each moving car's rectangle right now.
  function exterior() {
    if (!ready()) return null;
    const size = (mv) => (mv.bike ? [BIKE_L, BIKE_W] : [mv.car?.userData.len ?? BUS_L, CAR_W]);
    const cars = cur.movers.filter((mv) => mv.car).map((mv) => { const [l, w] = size(mv); return { bike: !!mv.bike, x0: mv.car.position.x - l / 2, x1: mv.car.position.x + l / 2, z0: mv.z - w / 2, z1: mv.z + w / 2 }; });
    const lanes = cur.movers.map((mv) => { const [l, w] = size(mv); return { bike: !!mv.bike, z0: mv.z - w / 2, z1: mv.z + w / 2, x0: Math.min(mv.x0, mv.x1) - l / 2, x1: Math.max(mv.x0, mv.x1) + l / 2 }; });
    const signEra = era ?? (throwback ? 'preinternet' : null);
    return { era, billboard: signEra ? eraBillboard(signEra)[0] : null, fascia: era === 'preinternet' ? cur.rentalFront : null, feet: cur.feet, cars, lanes, gy: cur.gy, street: cur.street };
  }

  // More ground past the board's edges, while a view takes them in: 0 clear to 1, null for none.
  function reach(k) {
    far = k;
    if (k !== null ? ready() : cur) cur.scenery.reach(k);
  }

  // Nothing new drives in for this many seconds (a camera is on the road).
  function holdTraffic(s) { for (const mv of cur?.movers ?? []) if (!mv.car) mv.t = Math.max(mv.t, s); }

  return { setStage, landed, setEra, setThrowback, setQuality, setViewYaw, update, draw, exterior, holdTraffic, reach, get group() { return root; }, get windowView() { return cur?.scenery.view ?? null; } };
}
