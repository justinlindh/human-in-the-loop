import * as THREE from 'three';
import { bakedMaterial, bakeParts } from './bake.js';
import { mat } from './materials.js';
import { getTemplate } from './models.js';
import { mesh, roundedBox } from './prims.js';
import PRINTER_LEFT from './printer-left.js';

// The office printer (blender/props/printer.py), whole, in pieces or wrecked. Standing still it is one
// mesh; for the smash it is one mesh a part. Both are drawn with the material people are baked with, so
// the printer never adds a shader of its own.

// What each part hangs on and how much it takes (parts.js).
export const PRINTER_PARTS = {
  shell: { fixed: true },
  lid: { on: 'shell', hold: 0.6, hinge: 'back', toss: [0, 1.4, -1.5] },   // clear of the case, to lie flat behind it
  panel: { on: 'shell', hold: 2.9 },
  side_l: { on: 'shell', hold: 1.1, hinge: 'bottom' },
  side_r: { on: 'shell', hold: 1.1, hinge: 'bottom' },
  tray: { on: 'shell', hold: 2 },
  paper: { on: 'tray', hold: 1.1 },
  drawer: { on: 'shell', hold: 1.9 },
  toner: { on: 'shell', hold: 1.3, behind: 'lid' },
  roller: { on: 'shell', hold: 2, behind: 'lid' },
  gear_small: { on: 'shell', hold: 1.7, behind: 'lid' },
  gear_big: { on: 'shell', hold: 9, behind: 'lid' },
  board: { on: 'shell', hold: 2, behind: 'lid', cable: 0.03 },
};
const JAM = { on: 'shell', hold: 0.3 };       // the sheet stuck in the slot, when there is one

// The blows of the smash: how hard each lands, how far down the bat is going, and its height on the
// printer. The lid pops first, then the side the bat comes from, then the insides, and the last takes
// nearly everything and one foot.
const BLOWS = [
  { power: 0.95, down: 0.5, y: 0.4 },
  { power: 1.1, down: 0.2, y: 0.3 },
  { power: 1.2, down: 0.8, y: 0.36 },
  { power: 2.2, down: 0.6, y: 0.3 },
];
const SAG = THREE.MathUtils.degToRad(12), SAG_LIFT = 0.072;
// Where the board's lead catches at the last blow: on the rail of the side the bat has opened, so it
// hangs over the edge with its chips outward.
const overRail = (sx) => [-1, 1].map((e) => [sx * 0.3, 0.345, -0.02 - sx * e * 0.115]);

// Lands blow i on a printer coming apart, from a batter standing at `from` in the world. lens: where a
// camera close by stands, if one films it.
export function strikePrinter(parts, root, i, from, lens = null) {
  const blow = BLOWS[Math.min(i, BLOWS.length - 1)];
  root.updateWorldMatrix(true, false);
  const to = root.worldToLocal(from.clone()).setY(0).normalize();
  // Where the line from the batter meets the case, just inside its edge.
  const reach = 0.85 / Math.max(Math.abs(to.x) / 0.31, Math.abs(to.z) / 0.25);
  const at = new THREE.Vector3(to.x * reach, blow.y, to.z * reach).applyMatrix4(root.matrixWorld);
  const dir = new THREE.Vector3(-to.x, -blow.down, -to.z).transformDirection(root.matrixWorld);
  const [here, there] = to.x > 0 ? ['side_r', 'side_l'] : ['side_l', 'side_r'];
  const last = i >= BLOWS.length - 1;
  const sure = [{ hang: ['lid'] }, { off: ['lid'], hang: [here] }, { off: [here] }, { off: ['lid', 'panel', 'tray', here], hang: [there, 'board'], hooks: { board: overRail(Math.sign(to.x) || 1) } }][Math.min(i, 3)];
  const out = parts.hit(at, dir, blow.power, { ...sure, lens });
  if (last) parts.lean(to.x > 0 ? 0.31 : -0.31, to.z > 0 ? 0.25 : -0.25, SAG, SAG_LIFT);
  return out;
}

// The screen lies on the panel, and goes where the panel goes.
const SCREEN = new THREE.Matrix4().compose(new THREE.Vector3(0.08, 0.418, 0.192), new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.42, 0, 0)), new THREE.Vector3(1, 1, 1));
const SCREEN_GEO = new THREE.PlaneGeometry(0.33, 0.062);

let material = null;
const surface = () => (material ??= bakedMaterial({ least: false }));
const baked = new Map();       // what is drawn together -> its geometry, shared by every printer

// The sheet stuck in the slot on the front, clear of the body and left of the screen.
function jammedSheet() {
  const jam = mesh(roundedBox(0.24, 0.004, 0.2, 0.002, 1), mat('paper'), -0.12, 0.3, 0.345);
  jam.rotation.set(0.9, 0.2, 0.15);
  return jam;
}
// One part's own meshes, where they are on a whole printer.
function source(name) {
  if (name === 'jam') return jammedSheet();
  const o = getTemplate('printer')?.getObjectByName(name);
  if (!o) throw new Error(`printer: the model has no part named ${name}`);
  return o.clone(true);
}
function bake(names, places) {
  const nodes = names.map((n) => {
    const at = new THREE.Group();
    if (places?.[n]) places[n].decompose(at.position, at.quaternion, at.scale);
    return at.add(source(n));
  });
  return bakeParts(nodes, new THREE.Group(), surface(), () => false).geometry;
}
function shared(key, names, places) {
  if (!baked.has(key)) baked.set(key, bake(names, places));
  return baked.get(key);
}
const drawn = (geometry) => mesh(geometry, surface());
const partNames = (jammed) => [...Object.keys(PRINTER_PARTS), ...(jammed ? ['jam'] : [])];

function screenOn(screen, place = null) {
  const s = new THREE.Mesh(SCREEN_GEO, screen);
  s.applyMatrix4(place ? new THREE.Matrix4().multiplyMatrices(place, SCREEN) : SCREEN);
  return s;
}

// The printer in one piece. screen: its material. jammed: with a sheet stuck in the slot.
export function printerWhole({ screen, jammed = false }) {
  const g = new THREE.Group();
  g.add(drawn(shared(jammed ? 'jammed' : 'whole', partNames(jammed))), screenOn(screen));
  g.userData.exactBox = true;      // one mesh: turned, its box's empty corners would count as printer (props.js)
  return g;
}

// The printer with every part a mesh of its own, for taking apart: the group, the meshes and boxes by
// part name, and what each part hangs on.
export function printerInParts({ screen, jammed = false }) {
  const group = new THREE.Group(), meshes = {}, boxes = {};
  for (const name of partNames(jammed)) {
    const m = meshes[name] = drawn(shared(name, [name]));
    m.name = name;
    m.geometry.computeBoundingBox();
    boxes[name] = m.geometry.boundingBox.clone();
    group.add(m);
  }
  meshes.panel.add(screenOn(screen));
  return { group, meshes, boxes, spec: jammed ? { ...PRINTER_PARTS, jam: JAM } : PRINTER_PARTS };
}

// What a smash left, in one piece again. places: part name -> its place (a Matrix4 in the printer's
// frame); a part it leaves out is gone. The geometry belongs to the caller.
export function printerRemains({ screen, places }) {
  const g = new THREE.Group(), geometry = bake(Object.keys(places), places);
  geometry.userData.own = true;
  g.add(drawn(geometry));
  if (places.panel) g.add(screenOn(screen, places.panel));
  return g;
}

// The wreck when nobody saw the smash, its parts lying where the same blows left them on a bare floor.
const LEFT = Object.fromEntries(Object.entries(PRINTER_LEFT).map(([n, [x, y, z, ...q]]) => [n, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(...q), new THREE.Vector3(1, 1, 1))]));
export function printerWreck({ screen }) {
  const g = new THREE.Group();
  g.add(drawn(shared('wreck', Object.keys(LEFT), LEFT)));
  if (LEFT.panel) g.add(screenOn(screen, LEFT.panel));
  return g;
}
