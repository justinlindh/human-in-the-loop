import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { B } from '../sim/balance.js';
import { getModel, hasModel } from './models.js';
import { mergeStatic } from './prims.js';
import { PALETTE as P } from './palette.js';

// What the company is for, as a thing in the office (state.ambition): a pixel heart, a tree, a lighthouse or a
// rocket on 2 x 2 tiles that grows with each step reached, and a trophy on the wall for each one finished.
// The models hold all three stages (blender/props/ambition.py): a part named stageN_ comes with stage N, and
// one that ends in _untilM goes when stage M comes.

export const PIECE = 'ambition_piece';
const MODEL = { craft: 'ambition_heart', people: 'ambition_tree', trust: 'ambition_lighthouse', growth: 'ambition_rocket' };
const TROPHY = { craft: 'trophy_heart', people: 'trophy_tree', trust: 'trophy_lighthouse', growth: 'trophy_rocket' };
const TROPHIES = 'ambition_trophies';
// What stays when the rest turns see-through: too low to hide anybody.
const LOW = /^stage\d_(pad|cable|cone|rock|sign|plinth|heap|gifts|tub|bench)/;
// What moves by itself, each a group of its own in the model.
const MOVES = ['heart', 'lamp'];
const LAMP_TURN = 0.7;            // radians a second

// The one that stands in this company's office: { id, stage }, or null before the first step.
export function pieceOf(state) {
  const a = state?.ambition;
  return a && MODEL[a.id] && a.stage > 0 ? { id: a.id, stage: Math.min(3, a.stage) } : null;
}
export const lookKey = (look) => (look ? `${look.id}.${look.stage}` : '');

// The models a company needs: its piece from the day it picks what it is for, so that it is there by the first step.
export function ambitionModels(state) {
  const a = state?.ambition;
  if (!a) return [];
  return [...(MODEL[a.id] ? [MODEL[a.id]] : []), ...(a.finished?.length ? [TROPHIES] : [])];
}

// Whether a part of the model stands there at a stage.
export function standsAt(name, stage) {
  const from = /^stage(\d)_/.exec(name), until = /_until(\d)$/.exec(name);
  return !(from && +from[1] > stage) && !(until && +until[1] <= stage);
}

// Every named part of a piece's model: { name: Object3D }. A part of several materials is a group whose meshes
// have its name and a number.
function partsOf(model) {
  const parts = {};
  model.traverse((o) => { if (o !== model && o.name && !/_\d+$/.test(o.name)) parts[o.name] = o; });
  return parts;
}

function dressSign(parts) {
  for (const face of ['front', 'back']) {
    const m = parts[`stage1_sign_${face}_screen`];
    if (m) { m.material = signMaterial(); m.castShadow = false; }
  }
}

// The whole model with every part apart, those of other stages hidden: for a scene that builds or changes it.
export function openPiece(look) {
  const group = getModel(MODEL[look.id]), parts = partsOf(group);
  dressSign(parts);
  for (const [name, o] of Object.entries(parts)) o.visible = standsAt(name, look.stage);
  return { group, parts };
}

// The piece for the office (office.js merges it): what is tall in a group named <model>_tall, and what moves by
// itself in one marked dynamic. An empty group while there is nothing to show.
export function buildPiece(look) {
  const g = new THREE.Group();
  g.name = PIECE;
  if (!look || !hasModel(MODEL[look.id])) return g;
  const model = getModel(MODEL[look.id]), parts = partsOf(model), tall = new THREE.Group();
  dressSign(parts);
  tall.name = `${PIECE}_tall`;
  for (const [name, o] of Object.entries(parts)) if (!standsAt(name, look.stage)) o.removeFromParent();
  for (const name of MOVES) {
    const from = parts[name];
    if (!from) continue;
    const moves = mergeStatic(from);
    from.removeFromParent();
    if (!moves.children.length) continue;
    moves.name = `piece_${name}`;
    moves.position.copy(from.position);
    moves.userData.dynamic = true;
    tall.add(moves);
  }
  for (const o of [...model.children]) (LOW.test(o.name) ? g : tall).add(o);
  if (tall.children.length) g.add(tall);
  return g;
}

// Turns the heart to the camera and the lamp round. yaw: the camera's, or null to leave the heart as it is.
export function movePiece(obj, dt, yaw) {
  const heart = obj.getObjectByName('piece_heart'), lamp = obj.getObjectByName('piece_lamp');
  if (heart && yaw !== null) heart.rotation.y = yaw - obj.rotation.y;
  if (lamp) lamp.rotation.y = (lamp.rotation.y + dt * LAMP_TURN) % (Math.PI * 2);
}

// The tall part as something that gives way (office.js fadeBoards). It is too thick and too oddly shaped for a
// flat sheet, so it is seen through as itself: one skin without its inside, in its own colours. `boxes`: its
// outline in slices, in the item's own frame, for telling who is behind it.
const SLICE = 0.35;
export function piecePanel(obj, tops) {
  const meshes = [];
  for (const o of tops) o.traverse((m) => { if (m.isMesh) meshes.push(m); });
  if (!meshes.length) return null;
  obj.updateMatrixWorld(true);
  const back = new THREE.Matrix4().copy(obj.matrixWorld).invert(), m4 = new THREE.Matrix4(), v = new THREE.Vector3(), tri = new THREE.Box3(), slices = [];
  for (const m of meshes) {
    m4.multiplyMatrices(back, m.matrixWorld);
    const { index, attributes: { position } } = m.geometry, n = index ? index.count : position.count;
    for (let i = 0; i < n; i += 3) {
      tri.makeEmpty();
      for (let k = 0; k < 3; k++) tri.expandByPoint(v.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(m4));
      for (let s = Math.max(0, Math.floor(tri.min.y / SLICE)); s <= Math.floor(tri.max.y / SLICE); s++) {
        const b = slices[s] ??= new THREE.Box3();
        b.min.set(Math.min(b.min.x, tri.min.x), s * SLICE, Math.min(b.min.z, tri.min.z));
        b.max.set(Math.max(b.max.x, tri.max.x), (s + 1) * SLICE, Math.max(b.max.z, tri.max.z));
      }
    }
  }
  const boxes = slices.filter(Boolean), box = new THREE.Box3();
  for (const b of boxes) box.union(b);
  return { meshes, box, boxes, skin: createSkin(meshes), fade: 1, t: 0, whole: true, loose: false };
}

// Whether any of `boxes` stands between the camera and a face. `people`: floor positions.
const FACE_Y = 0.95;
const NEAR = 0.7;                 // metres from the middle: somebody at work on it, not behind it
const ray = new THREE.Ray(), toward = new THREE.Vector3(), met = new THREE.Vector3(), turn = new THREE.Quaternion();
export function hidesFace(boxes, obj, camera, people) {
  turn.copy(obj.quaternion).invert();
  for (const pos of people) {
    if (Math.hypot(pos.x - obj.position.x, pos.z - obj.position.z) < NEAR) continue;
    if (camera.isOrthographicCamera) camera.getWorldDirection(toward).negate();
    else toward.set(camera.position.x - pos.x, camera.position.y - FACE_Y, camera.position.z - pos.z);
    const far = camera.isOrthographicCamera ? Infinity : toward.length();
    ray.origin.set(pos.x - obj.position.x, FACE_Y, pos.z - obj.position.z).applyQuaternion(turn);
    ray.direction.copy(toward).normalize().applyQuaternion(turn);
    if (boxes.some((b) => ray.intersectBox(b, met) && met.distanceTo(ray.origin) < far)) return true;
  }
  return false;
}

// The see-through skin: its depth first, drawing nothing, then its colours on the nearest face only. After
// everything else that is see-through, which its depth would otherwise cut out behind it.
const SKIN_ORDER = 6;
const SKIN_THIN = 0.82;           // how much of a board's fading it takes: it should still be there
let skinMats = null;
function skinMaterials() {
  return (skinMats ??= {
    depth: new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true }),
    colour: new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: 0.9 }),
  });
}
function skinGeometry(list) {
  const geometry = mergeGeometries(list.map((m) => {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(), n = g.attributes.position.count;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    m.updateMatrix();
    g.applyMatrix4(m.matrix);
    const { r, g: green, b } = m.material.color, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([r, green, b], i * 3);
    return g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }), false);
  geometry.userData.merged = true;      // freed with the piece (office.js discardFurniture)
  return geometry;
}
// Returns show(fade): its opacity, 1 for not at all (the piece itself shows).
function createSkin(meshes) {
  let made = null;
  function make() {
    const by = new Map(), { depth, colour } = skinMaterials();
    for (const m of meshes) { if (!by.has(m.parent)) by.set(m.parent, []); by.get(m.parent).push(m); }
    made = [];
    for (const [parent, list] of by) {
      const geometry = skinGeometry(list);
      [depth, colour].forEach((material, i) => {
        const s = new THREE.Mesh(geometry, material);
        s.name = 'piece_skin';
        s.renderOrder = SKIN_ORDER + i;
        s.receiveShadow = i === 1;
        s.raycast = () => {};
        Object.assign(s.userData, { dynamic: true, noAO: true });
        parent.add(s);
        made.push(s);
      });
    }
  }
  return (fade) => {
    if (fade === 1 && !made) return;
    if (!made) make();
    for (const s of made) s.visible = fade < 1;
    skinMaterials().colour.opacity = 1 - (1 - fade) * SKIN_THIN;
  };
}

// Weeks since the last bad incident, by the sim's rule for the steps of 'trust': caught ones and small ones
// don't count. With none on record, the weeks the company has run.
const BAD = 3;
export function quietWeeks(state) {
  const severe = B.ambition?.badSeverity ?? BAD;
  const bad = state.flags?.badIncidentWeek ?? (state.incidentLog ?? []).findLast((x) => !x.caught && x.severity >= severe)?.week ?? 0;
  return Math.max(0, (state.week ?? 0) - bad);
}

// The lighthouse's sign, one for both faces.
const SIGN_W = 384, SIGN_H = 216;
let sign = null, signSays = 0;
function signMaterial() {
  if (sign) return sign.material;
  const canvas = document.createElement('canvas');
  canvas.width = SIGN_W; canvas.height = SIGN_H;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;               // as a glTF model's faces expect
  map.anisotropy = 4;
  sign = { canvas, map, material: new THREE.MeshStandardMaterial({ map, roughness: 0.85, name: 'ambition_sign' }) };
  drawSign();
  return sign.material;
}
function drawSign() {
  const ctx = sign.canvas.getContext('2d');
  const line = (text, y, px, weight = 600) => { ctx.font = `${weight} ${px}px Fredoka, sans-serif`; ctx.fillText(text, SIGN_W / 2, y); };
  ctx.fillStyle = P.paper; ctx.fillRect(0, 0, SIGN_W, SIGN_H);
  ctx.fillStyle = P.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  line(String(signSays), 68, 128, 700);
  line(signSays === 1 ? 'WEEK WITHOUT' : 'WEEKS WITHOUT', 150, 38);
  line('A BAD INCIDENT', 189, 38);
  sign.map.needsUpdate = true;
}
export function setSign(state) {
  const n = quietWeeks(state);
  if (n === signSays) return;
  signSays = n;
  if (sign) drawSign();
}

// The trophies for the wall, as pieces for the era's wall dressing (office.js eraDressing), two to a piece.
const TROPHY_W = 0.62, TROPHY_Y = 1.6;
export function trophyPieces(ids) {
  const known = ids.filter((id) => TROPHY[id]), out = [];
  if (!hasModel(TROPHIES)) return out;
  for (let i = 0; i < known.length; i += 2) {
    const pair = known.slice(i, i + 2);
    out.push({ w: TROPHY_W * pair.length, make(L, sl) {
      const g = new THREE.Group(), all = getModel(TROPHIES);
      pair.forEach((id, k) => {
        const t = all.getObjectByName(TROPHY[id]);
        t.position.set((k - (pair.length - 1) / 2) * TROPHY_W, 0, 0);
        g.add(t);
      });
      // Flat against the wall, their shadows barely show.
      g.traverse((c) => { if (c.isMesh) c.castShadow = false; });
      g.userData.shared = true;
      if (sl.wall === 'z') g.position.set(sl.at, TROPHY_Y, -L.D / 2);
      else { g.position.set(-L.W / 2, TROPHY_Y, sl.at); g.rotation.y = Math.PI / 2; }
      return g;
    } });
  }
  return out;
}
