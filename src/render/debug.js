import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { PALETTE } from './palette.js';
import { mat, glow, glass } from './materials.js';
import { loadModels, getModel, PROP_NAMES, ITEM_IDS, itemModelName } from './models.js';
import { createCharacter, ANIMS, WORLD_ANIMS } from './character.js';
import { EXPRESSIONS } from './face.js';
import { EMOTES } from './emotes.js';
import { wardrobeEra, WARDROBE_MODELS, TEE_PRINTS } from './wardrobe.js';
import { putOnCap } from './training-props.js';
import { ROLE_COLORS } from './palette.js';
import { roundedBox, roundedCylinder, pill, lathe, blob, mesh, mergeStatic } from './prims.js';

// Debug lineups selected by URL params (kit=1). Each builder fills a group and returns bounds.

const FAMILIES = [
  ['Structure', /^(ink|paper|wall_|baseboard|slab_|floor_|rug_)/],
  ['Furniture', /^(wood_|laminate|metal_|plastic_|fabric_|cardboard|paper_sheet|whiteboard|marker_|glass_frame|gold|mug|coffee)/],
  ['Nature', /^(leaf|pot_|soil)/],
  ['People', /^(skin_|eye|blush|role_)/],
];
const EMISSIVE = ['screen_blue', 'screen_cyan', 'screen_green', 'screen_amber', 'screen_pink', 'led_green', 'led_amber', 'led_red', 'alarm_red', 'lamp_warm', 'city_lit', 'window_day'];

function label(text, x, y, z) {
  const el = document.createElement('div');
  el.textContent = text;
  el.style.cssText = `font:600 15px Fredoka, sans-serif;color:${PALETTE.ink};background:${PALETTE.paper};padding:2px 10px;border-radius:10px;box-shadow:0 2px 0 ${PALETTE.baseboard};white-space:nowrap`;
  const o = new CSS2DObject(el);
  o.position.set(x, y, z);
  return o;
}

export function buildKitBoard(group) {
  const names = Object.keys(PALETTE);
  const rows = FAMILIES.map(([title, re]) => [title, names.filter((n) => re.test(n))]);
  const COLS = 14, STEP = 1.0;
  const statics = new THREE.Group();
  let z = 0;
  const rowZ = [];
  for (const [title, list] of rows) {
    for (let i = 0; i < list.length; i++) {
      const cx = (i % COLS) * STEP, cz = z + Math.floor(i / COLS) * STEP;
      statics.add(mesh(roundedBox(0.8, 0.22, 0.8), mat(list[i]), cx, 0.11, cz));
      statics.add(mesh(new THREE.SphereGeometry(0.22, 24, 16), mat(list[i]), cx, 0.44, cz));
    }
    rowZ.push([title, z]);
    z += Math.ceil(list.length / COLS) * STEP + 0.4;
  }
  // Emissives
  for (let i = 0; i < EMISSIVE.length; i++) {
    const m = mesh(roundedBox(0.8, 0.22, 0.8), mat('plastic_charcoal'), i * STEP, 0.11, z);
    statics.add(m);
    const g = mesh(roundedBox(0.5, 0.5, 0.08), glow(EMISSIVE[i], 2), i * STEP, 0.5, z, { cast: false });
    statics.add(g);
  }
  rowZ.push(['Emissive', z]);
  z += STEP + 0.4;
  // Primitives and toon comparison
  const prims = [
    [roundedBox(0.7, 0.5, 0.7), 'wood_honey'],
    [roundedCylinder(0.3, 0.3, 0.55, 0.05), 'pot_terracotta'],
    [roundedCylinder(0.18, 0.32, 0.5, 0.04), 'pot_cream'],
    [pill(0.2, 0.3), 'role_engineer'],
    [lathe([[0, 0], [0.28, 0], [0.3, 0.05], [0.24, 0.35], [0.26, 0.5], [0, 0.5]], 24, 'kitvase'), 'fabric_teal'],
    [blob(0.3, 2, 0.14, 3), 'leaf'],
  ];
  prims.forEach(([geo, name], i) => {
    const y = geo.type === 'RoundedBoxGeometry' ? 0.25 : geo.type === 'IcosahedronGeometry' ? 0.3 : 0;
    statics.add(mesh(geo, mat(name), i * STEP, y, z));
    statics.add(mesh(geo, mat(name, { toon: true }), (i + 7) * STEP, y, z));
  });
  const pane = mesh(roundedBox(0.8, 0.8, 0.05), glass(), 13 * STEP, 0.4, z, { cast: false });
  pane.userData.dynamic = true;
  statics.add(pane);
  rowZ.push(['Primitives (standard | toon)', z]);
  z += STEP;

  const w = COLS * STEP;
  statics.add(mesh(roundedBox(w + 1, 0.3, z + 1, 0.08), mat('slab_side'), (COLS - 1) * STEP / 2, -0.15, (z - STEP) / 2));
  const merged = mergeStatic(statics);
  merged.position.set(-(COLS - 1) * STEP / 2, 0, -(z - STEP) / 2);
  group.add(merged);
  for (const [title, rz] of rowZ) group.add(label(title, -(COLS - 1) * STEP / 2 - 0.6, 0.3, rz - (z - STEP) / 2 - 0.55));
  group.userData.windowMaterials = [];
  return new THREE.Box3(new THREE.Vector3(-w / 2 - 0.5, 0, -z / 2 - 0.5), new THREE.Vector3(w / 2 + 0.5, 0.8, z / 2 + 0.5));
}

// Every Blender prop on a slab, labeled, with the shop items and their tiers beside it.
export function buildPropLineup(group) {
  const items = new THREE.Group();
  const ib = buildItemLineup(items);
  const perRow = 4, stepX = 3.0, stepZ = 3.0;
  const w = perRow * stepX, d = 4 * stepZ;
  // Both slabs overhang their content by 0.3; leave a clear 1 m gap between them.
  const ix = w / 2 + 0.3 + 1.0 + 0.3 + (ib.max.x - ib.min.x) / 2;
  items.position.x = ix;
  group.add(items);
  group.add(mesh(roundedBox(w + 0.6, 0.3, d + 0.6, 0.08), mat('slab_side'), 0, -0.15, 0));
  group.add(mesh(roundedBox(w + 0.4, 0.04, d + 0.4, 0.02), mat('floor_wood'), 0, 0.02, 0));
  group.userData.windowMaterials = [];
  loadModels().then(() => {
    PROP_NAMES.forEach((name, i) => {
      const x = (i % perRow - (perRow - 1) / 2) * stepX;
      const z = (Math.floor(i / perRow) - 1.5) * stepZ;
      const m = getModel(name);
      m.position.set(x, 0.04, z);
      group.add(m);
      group.add(label(name, x + 0.55, 0, z + 0.55));
    });
  });
  return new THREE.Box3(new THREE.Vector3(-w / 2, 0, ib.min.z), new THREE.Vector3(ix + ib.max.x, 2.4, ib.max.z));
}

// Every shop item: one row per item, tiers 1 to 3 left to right.
export function buildItemLineup(group) {
  const stepX = 3.2, stepZ = 2.6;
  const rows = ITEM_IDS.length;
  const w = 3 * stepX, d = rows * stepZ;
  group.add(mesh(roundedBox(w + 0.6, 0.3, d + 0.6, 0.08), mat('slab_side'), 0, -0.15, 0));
  group.add(mesh(roundedBox(w + 0.4, 0.04, d + 0.4, 0.02), mat('floor_tile'), 0, 0.02, 0));
  group.userData.windowMaterials = [];
  loadModels().then(() => {
    ITEM_IDS.forEach((id, r) => {
      for (let l = 1; l <= 3; l++) {
        const x = (l - 2) * stepX;
        const z = (r - (rows - 1) / 2) * stepZ;
        const m = getModel(itemModelName(id, l));
        m.position.set(x, 0.04, z);
        group.add(m);
        if (l === 1) group.add(label(id, x - stepX * 0.5 - 0.4, 0, z + 0.4));
      }
    });
  });
  return new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, 2.2, d / 2));
}

const HAIRC = ['#2b1d16', '#4a3222', '#7a4b2a', '#c68b4e', '#e8c170', '#b8b8b8', '#1c1c24', '#a3442f'];
const SHIRTS = ['#4f8cff', '#ff7eb6', '#ffb020', '#34c38f', '#e5484d', '#9b6bff', '#f2efe6', '#2f3a4a', '#7fc8c0', '#d98c5f'];
const PANTS = ['#2e3440', '#4b5563', '#6b4f3a', '#1f3b5c', '#8a7f6a', '#3b3b46'];
const ROLES = Object.keys(ROLE_COLORS);

// Character lineup: hair, accessories and builds, skins, roles, animations, emotes and Legend.
export function buildCharLineup(group) {
  const step = 1.1, rowStep = 1.9;
  const rows = 6, cols = 9;
  const w = cols * step + 1, d = rows * rowStep;
  group.add(mesh(roundedBox(w + 0.6, 0.3, d + 0.6, 0.08), mat('slab_side'), 0, -0.15, 0));
  group.add(mesh(roundedBox(w + 0.4, 0.04, d + 0.4, 0.02), mat('floor_wood'), 0, 0.02, 0));
  group.userData.windowMaterials = [];
  const chars = [];
  group.userData.update = (dt) => { for (const c of chars) c.update(dt); };
  const at = (col, row) => [(col - (cols - 1) / 2) * step, (row - (rows - 1) / 2) * rowStep];
  const add = (col, row, app, role, setup) => {
    const c = createCharacter({ skin: 1, hair: 0, hairColor: HAIRC[1], shirt: SHIRTS[0], pants: PANTS[0], accessory: 'none', build: 1, ...app }, ROLE_COLORS[role], { role, seed: `lineup-${col}-${row}` });
    const [x, z] = at(col, row);
    c.root.position.set(x, 0.04, z);
    c.root.rotation.y = Math.PI / 4;
    group.add(c.root);
    setup?.(c, x, z);
    chars.push(c);
    return c;
  };
  loadModels(['chibi', 'desk', 'chair', 'monitor']).then(() => {
    for (let i = 0; i < 8; i++) add(i, 0, { hair: i, hairColor: HAIRC[i], skin: i % 6, shirt: SHIRTS[i] }, ROLES[i % 6]);
    const accs = ['none', 'glasses', 'headphones', 'beanie', 'cap'];
    accs.forEach((a, i) => add(i, 1, { accessory: a, hair: [0, 2, 3, 1, 7][i], hairColor: HAIRC[(i + 3) % 8], shirt: SHIRTS[(i + 5) % 10], build: 1 }, 'engineer'));
    for (let b = 0; b < 3; b++) add(5 + b, 1, { build: b, hair: 5, hairColor: HAIRC[2], shirt: SHIRTS[8], pants: PANTS[b + 1] }, 'sales');
    for (let k = 0; k < 6; k++) add(k, 2, { skin: k, hair: (k * 3) % 8, hairColor: HAIRC[(k * 5) % 8], shirt: SHIRTS[(k + 2) % 10] }, ROLES[(k + 2) % 6]);
    ROLES.forEach((r, i) => add(i, 3, { hair: (i * 2 + 1) % 8, hairColor: HAIRC[i % 8], shirt: SHIRTS[(i * 3) % 10], skin: (i + 2) % 6, build: i % 3 }, r));
    ANIMS.filter((a) => !WORLD_ANIMS.has(a)).forEach((a, i) => add(i, 4, { hair: i % 8, hairColor: HAIRC[(i + 1) % 8], shirt: SHIRTS[(i + 4) % 10], skin: (i * 2) % 6 }, ROLES[i % 6], (c, x, z) => {
      if (a === 'typing' || a === 'slumped' || a === 'burnout') {
        // Seated at a desk that faces the camera side, so the face stays visible.
        c.root.rotation.y = Math.PI / 2;
        const chair = getModel('chair');
        chair.position.set(x, 0.04, z);
        chair.rotation.y = Math.PI / 2;
        const desk = getModel('desk');
        desk.position.set(x + 0.5, 0.04, z);
        desk.rotation.y = Math.PI / 2;
        const mon = getModel('monitor');
        mon.position.set(x + 0.62, 0.66, z);
        mon.rotation.y = -Math.PI / 2;
        group.add(chair, desk, mon);
        c.root.position.x -= 0.02;
      }
      c.setAnim(a);
      if (a === 'slumped') c.setMood('coasting');
      if (a === 'burnout') c.setMood('burnout');
    }));
    // Emotes past the tenth go to the free end of the roles row.
    EMOTES.forEach((e, i) => add(i < 10 ? i : 6 + (i - 10), i < 10 ? 5 : 3, { hair: (i + 4) % 8, hairColor: HAIRC[i % 8], shirt: SHIRTS[(i + 7) % 10], skin: (i + 1) % 6 }, ROLES[i % 6], (c) => c.setEmote(e)));
    // The extra hair styles, in the row ends the rows above leave free (no support: its headset only
    // takes the buzz cut).
    [[8, 0], [8, 1], [6, 2], [7, 2], [8, 2]].forEach(([col, row], i) => add(col, row, { hair: i, style: 8 + i, hairColor: HAIRC[(i * 3 + 2) % 8], skin: (i * 2 + 1) % 6, shirt: SHIRTS[(i + 6) % 10] }, ['designer', 'sales', 'engineer', 'marketer', 'security'][i]));
    add(8, 5, { hair: 7, hairColor: HAIRC[4], shirt: SHIRTS[5], skin: 3, accessory: 'glasses' }, 'engineer', (c) => { c.setLegend(true); c.setAnim('celebrate'); });
  });
  return new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, 1.4, d / 2));
}

// The monitor game switch (monitor-game.js): `?game=1` starts a session as soon as anyone sits
// free at their desk and starts another whenever one ends, `?game=stall` plays the burnt-out stare,
// `?game=<staff id>` picks who plays. Returns null without the query.
export function gameSwitch() {
  const v = new URLSearchParams(globalThis.location?.search ?? '').get('game');
  if (!v) return null;
  return v === '1' ? {} : v === 'stall' ? { stall: true } : { id: v };
}

// Every facial expression (face.js), one person each, all facing the camera, across skins and
// hair styles. Query `look=1` turns the eyes toward the board's centre; `face=a,b` shows only those
// expressions (one name frames a single close-up); `who=N` gives every expression to the same person,
// `beard=full` (look.js) that beard to everyone, and `talk=0.5` holds their mouths at that loudness.
export function buildFaceBoard(group) {
  const only = new URLSearchParams(location.search).get('face');
  const who = new URLSearchParams(location.search).get('who');
  const beard = new URLSearchParams(location.search).get('beard');
  const talk = Number(new URLSearchParams(location.search).get('talk') ?? 0);
  const names = only ? only.split(',').filter((n) => EXPRESSIONS[n]) : Object.keys(EXPRESSIONS);
  const cols = Math.min(6, names.length), rows = Math.ceil(names.length / cols);
  const w = cols * 0.8, d = rows * 1.1;
  group.add(mesh(roundedBox(w + 0.5, 0.22, d + 0.5, 0.06), mat('slab_side'), 0, -0.11, 0));
  group.add(mesh(roundedBox(w + 0.4, 0.04, d + 0.4, 0.02), mat('floor_wood'), 0, 0.02, 0));
  group.userData.windowMaterials = [];
  const chars = [];
  group.userData.update = (dt) => { for (const c of chars) c.update(dt); };
  const look = new URLSearchParams(location.search).get('look') === '1';
  loadModels(['chibi']).then(() => {
    names.forEach((name, n) => {
      const col = n % cols, row = Math.floor(n / cols), i = who == null ? Object.keys(EXPRESSIONS).indexOf(name) : Number(who);
      const c = createCharacter({ skin: i % 6, hair: i % 8, style: i % 8, hairColor: HAIRC[i % 8], shirt: SHIRTS[i % 10], pants: PANTS[0], accessory: 'none', build: 1, ...(beard && { face: { beard } }) }, ROLE_COLORS[ROLES[i % 6]], { role: ROLES[i % 6], seed: `face-${i}` });
      c.root.position.set((col - (cols - 1) / 2) * 0.8, 0.04, (row - (rows - 1) / 2) * 1.1);
      c.root.rotation.y = Math.PI / 4;
      c.root.name = `face-${name}`;
      c.express(name, { hold: Infinity, blend: 0.01 });
      if (talk) c.setTalk(talk);
      if (look) c.lookAt(new THREE.Vector3(0, 0.8, 0), { hold: Infinity });
      group.add(c.root);
      chars.push(c);
    });
  });
  if (names.length === 1) return new THREE.Box3(new THREE.Vector3(-0.25, 0.62, -0.25), new THREE.Vector3(0.25, 1.12, 0.25));
  return new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, 1.2, d / 2));
}

// Wardrobe rows cover every build; the print board uses the same camera angle and character kit.
export function buildWardrobeLineup(group) {
  const query = new URLSearchParams(location.search);
  const tees = query.get('chars') === '4';
  const cols = tees ? 4 : 6, rows = tees ? 2 : 3;
  const width = cols * 0.85, depth = rows * 1.4;
  group.add(mesh(roundedBox(width + 0.5, 0.22, depth + 0.5, 0.06), mat('slab_side'), 0, -0.11, 0));
  group.add(mesh(roundedBox(width + 0.4, 0.04, depth + 0.4, 0.02), mat('floor_wood'), 0, 0.02, 0));
  group.userData.windowMaterials = [];
  const chars = [];
  group.userData.update = (dt) => { for (const c of chars) c.update(dt); };
  loadModels(['chibi', ...WARDROBE_MODELS]).then(() => {
    const era = wardrobeEra({ era: { id: 'classic' } });
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const i = row * cols + col, role = ROLES[col % ROLES.length];
      const c = createCharacter({ skin: col % 6, hair: col % 8, style: col % 8,
        hairColor: HAIRC[col], shirt: SHIRTS[col], pants: PANTS[0], accessory: 'none',
        build: tees ? Number(query.get('build') ?? 1) : row,
        wardrobeVariant: tees ? 3 : [0, 1, 2, 3, 0, 3][col],
        eraPrint: tees ? TEE_PRINTS[i] : undefined,
      }, ROLE_COLORS[role], { role, seed: `wardrobe-${i}`, wardrobe: era });
      c.root.position.set((col - (cols - 1) / 2) * 0.85, 0.04, (row - (rows - 1) / 2) * 1.4);
      c.root.rotation.y = Math.PI / 4;
      if (query.get('pose')) c.setAnim(query.get('pose'));
      group.add(c.root);
      chars.push(c);
    }
  });
  return new THREE.Box3(new THREE.Vector3(-width / 2, 0, -depth / 2), new THREE.Vector3(width / 2, 1.25, depth / 2));
}

// One character at four headings, for checking the face and silhouette up close.
// Query: hair, acc, back (cap backwards), skin, hc (hair color), shirt, build, role, style (the hair
// style drawn, 0..12; defaults to hair, so a combination stays pinned), print (a chest design; none
// unless given).
export function buildCharTurnaround(group) {
  group.add(mesh(roundedBox(5, 0.3, 2, 0.08), mat('slab_side'), 0, -0.15, 0));
  group.add(mesh(roundedBox(4.8, 0.04, 1.8, 0.02), mat('floor_wood'), 0, 0.02, 0));
  group.userData.windowMaterials = [];
  const chars = [];
  group.userData.update = (dt) => { for (const c of chars) c.update(dt); };
  loadModels(['chibi']).then(() => {
    [0, 1, 2, 3].forEach((i) => {
      const acc = new URLSearchParams(location.search).get('acc') ?? 'none';
      const qp = new URLSearchParams(location.search);
      const role = qp.get('role') ?? 'designer';
      const c = createCharacter({ skin: Number(qp.get('skin') ?? 1), hair: Number(qp.get('hair') ?? 1), hairColor: HAIRC[Number(qp.get('hc') ?? 3)], shirt: SHIRTS[Number(qp.get('shirt') ?? 3)], pants: PANTS[0], accessory: acc, build: Number(qp.get('build') ?? 1), capBack: qp.get('back') === '1', style: Number(qp.get('style') ?? qp.get('hair') ?? 1), print: qp.get('print') || null }, ROLE_COLORS[role], { role, seed: `turn-${i}` });
      c.root.position.set((i - 1.5) * 1.1, 0.04, 0);
      c.root.rotation.y = Math.PI / 4 + i * Math.PI / 2;
      group.add(c.root);
      chars.push(c);
    });
  });
  return new THREE.Box3(new THREE.Vector3(-2.4, 0, -0.9), new THREE.Vector3(2.4, 1.2, 0.9));
}

// The character kit at a glance: every hair style once, then every hat, glasses and headphones, over
// every role, build and skin. Rows run across the screen, facing the camera.
// Query: turn (degrees round from facing the camera), only (entries by number), anim, row (how many a row).
const CAST = [
  // hair style, skin, hair colour, shirt, trousers, build, role, accessory
  [0, 0, 1, 0, 0, 1, 'engineer', 'none'], [1, 2, 6, 2, 3, 0, 'designer', 'none'], [2, 3, 2, 6, 5, 0, 'marketer', 'none'],
  [3, 1, 7, 3, 0, 1, 'support', 'none'], [4, 4, 0, 1, 1, 1, 'engineer', 'none'], [5, 5, 5, 5, 0, 0, 'sales', 'none'],
  [6, 3, 1, 4, 2, 1, 'designer', 'none'], [7, 1, 4, 6, 3, 2, 'sales', 'none'], [8, 5, 6, 9, 0, 2, 'security', 'none'],
  [9, 0, 3, 8, 5, 0, 'engineer', 'none'], [10, 2, 7, 7, 1, 1, 'marketer', 'none'], [11, 4, 0, 0, 4, 2, 'security', 'none'],
  [12, 0, 3, 1, 3, 0, 'support', 'none'], [0, 3, 6, 2, 0, 1, 'marketer', 'beanie'], [1, 1, 4, 3, 1, 0, 'designer', 'headphones'],
  [2, 2, 5, 5, 2, 1, 'engineer', 'glasses'], [4, 0, 5, 6, 2, 2, 'sales', 'cap'], [6, 5, 0, 8, 3, 1, 'engineer', 'headphones'],
];
export function buildCastBoard(group) {
  const qp = new URLSearchParams(location.search), only = qp.get('only')?.split(',').map(Number);
  const cast = (only ?? CAST.map((c, i) => i)).map((i) => [i, CAST[i]]).filter(([, c]) => c);
  const per = Math.max(1, Number(qp.get('row') ?? Math.min(6, cast.length))), rows = Math.ceil(cast.length / per);
  const dx = 0.72, dz = 1.25, w = per * dx + 0.4, d = rows * dz + 0.4;
  const board = new THREE.Group();
  board.rotation.y = Math.PI / 4;
  group.add(board);
  board.add(mesh(roundedBox(w, 0.3, d, 0.08), mat('slab_side'), 0, -0.15, 0), mesh(roundedBox(w - 0.1, 0.04, d - 0.1, 0.02), mat('floor_wood'), 0, 0.02, 0));
  group.userData.windowMaterials = [];
  const chars = [];
  group.userData.update = (dt) => { for (const c of chars) c.update(dt); };
  loadModels(['chibi']).then(() => cast.forEach(([i, [style, skin, hc, shirt, pants, build, role, accessory]], n) => {
    const c = createCharacter({ hair: style, style, skin, hairColor: HAIRC[hc], shirt: SHIRTS[shirt], pants: PANTS[pants], build, accessory, print: null }, ROLE_COLORS[role], { role, seed: `cast-${i}` });
    c.root.position.set((n % per - (per - 1) / 2) * dx, 0.04, (Math.floor(n / per) - (rows - 1) / 2) * dz);
    c.root.rotation.y = THREE.MathUtils.degToRad(Number(qp.get('turn') ?? 0));
    c.root.name = `cast-${i}`;
    if (qp.get('anim')) c.setAnim(qp.get('anim'));
    board.add(c.root);
    chars.push(c);
  }));
  const r = Math.max(w, d) * 0.36;
  return new THREE.Box3(new THREE.Vector3(-r, 0, -r), new THREE.Vector3(r, 1.2, r));
}

// A crowd to tell apart: real people, passed in rather than picked. Rows of `row`, facing the camera.
// Query: looks (JSON: [[name, role, appearance, voice?], ...], as a game's staff have them), turn, anim, row,
// capped (everybody wears the graduation cap).
export function buildCrowdBoard(group) {
  const qp = new URLSearchParams(location.search);
  const people = JSON.parse(qp.get('looks') ?? '[]');
  const per = Number(qp.get('row') ?? 8), rows = Math.ceil(people.length / per);
  const dx = 0.66, dz = 1.2, w = per * dx + 0.4, d = rows * dz + 0.4;
  const board = new THREE.Group();
  board.rotation.y = Math.PI / 4;
  group.add(board);
  board.add(mesh(roundedBox(w, 0.3, d, 0.08), mat('slab_side'), 0, -0.15, 0), mesh(roundedBox(w - 0.1, 0.04, d - 0.1, 0.02), mat('floor_wood'), 0, 0.02, 0));
  group.userData.windowMaterials = [];
  const chars = [];
  group.userData.update = (dt) => { for (const c of chars) c.update(dt); };
  loadModels(['chibi']).then(() => people.forEach(([name, role, appearance, voice], n) => {
    const c = createCharacter(appearance, ROLE_COLORS[role], { role, seed: name, voice: voice?.set });
    c.root.position.set((n % per - (per - 1) / 2) * dx, 0.04, (Math.floor(n / per) - (rows - 1) / 2) * dz);
    c.root.rotation.y = THREE.MathUtils.degToRad(Number(qp.get('turn') ?? 0));
    if (qp.get('anim')) c.setAnim(qp.get('anim'));
    if (qp.has('capped')) putOnCap(c);
    board.add(c.root);
    chars.push(c);
  }));
  const r = Math.max(w, d) * 0.36;
  return new THREE.Box3(new THREE.Vector3(-r, 0, -r), new THREE.Vector3(r, 1.2, r));
}

// Icon board: every picture in public/icons/items and topics at 16, 24, and 48 px on cream and ink.
export function buildIconBoard(group, overlayEl) {
  group.userData.windowMaterials = [];
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;inset:0;z-index:50;overflow:auto;padding:16px;background:${PALETTE.wall_cream};
    display:grid;grid-template-columns:repeat(4,max-content);gap:10px 26px;align-content:start;
    font:600 13px Fredoka,sans-serif;color:${PALETTE.ink}`;
  overlayEl?.appendChild(box);
  const list = (dir) => fetch(`${import.meta.env.BASE_URL}icons/${dir}/manifest.json`).then((r) => r.json());
  Promise.all(['items', 'topics'].map(list)).then((all) => {
    for (const [name, e] of all.flatMap((m) => Object.entries(m))) {
      const cell = document.createElement('div');
      cell.style.cssText = 'display:flex;gap:6px;align-items:center;width:max-content';
      for (const [bg, fg] of [[PALETTE.paper, PALETTE.ink], [PALETTE.ink, PALETTE.paper]]) {
        const p = document.createElement('div');
        p.style.cssText = `display:flex;gap:5px;align-items:center;padding:5px 7px;border-radius:9px;background:${bg};color:${fg}`;
        for (const s of [16, 24, 48]) {
          const img = document.createElement('img');
          img.src = `${import.meta.env.BASE_URL}icons/${e.file}`;
          img.width = img.height = s;
          p.appendChild(img);
        }
        cell.appendChild(p);
      }
      const t = document.createElement('span');
      t.textContent = name;
      cell.appendChild(t);
      box.appendChild(cell);
    }
  });
  return new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1));
}
