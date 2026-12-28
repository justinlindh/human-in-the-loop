// The nameplate a career path puts on someone's desk (#2550): a cream sign in a brass frame with the
// path's name on both sides, on top of their screen, or behind a laptop. Every plate in the office is one
// draw call.
//
// platePlace(obj)   where it stands on a desk, in the desk's own frame: { x, y, z }, x 0 if left out
// nameplate(pathId) one plate as its own mesh, its foot at the origin
// createNameplates({ office, recs, parent }) -> { sync(hidden), dispose() }
//   hidden(id)      whether that person's plate is not up yet.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PATHS } from '../data/paths.js';
import { PALETTE as P } from './palette.js';
import { solidHits } from './solid-hits.js';
import { cupSpot } from './tired.js';

const BAR = [0.5, 0.14, 0.03], FOOT = [0.53, 0.02, 0.055];
const PX = 512, ROW = 144;           // one name in the texture
const FRAME = 13, LETTERS = 104;     // the brass round it, and the largest letters, in the texture's pixels
const IDS = Object.keys(PATHS), ROWS = IDS.length + 1;   // the last row is plain: brass on the left, wood on the right
const BEHIND = -0.6, ASIDE = 0.19;   // where it stands behind a laptop
const LEVEL = 0.012;                 // how even a screen's top has to be to stand on

let material = null;
function plateMaterial() {
  if (material) return material;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = PX; c.height = ROW * ROWS;
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const draw = () => {
    g.fillStyle = P.gold; g.fillRect(0, 0, PX, c.height);
    g.fillStyle = P.wood_walnut; g.fillRect(PX / 2, ROW * IDS.length, PX / 2, ROW);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    IDS.forEach((id, i) => {
      g.fillStyle = P.paper;
      g.beginPath(); g.roundRect(FRAME, ROW * i + FRAME, PX - 2 * FRAME, ROW - 2 * FRAME, 12); g.fill();
      // As large as the name allows.
      g.fillStyle = P.screen_bg; g.font = `700 ${LETTERS}px Fredoka, sans-serif`;
      const px = Math.min(LETTERS, (LETTERS * (PX - 5 * FRAME)) / (g.measureText(PATHS[id].name)?.width || 1));
      g.font = `700 ${px}px Fredoka, sans-serif`;
      g.fillText(PATHS[id].name, PX / 2, ROW * (i + 0.5) + px * 0.04);
    });
    map.needsUpdate = true;
  };
  draw();
  document.fonts?.load?.('700 62px Fredoka').then(draw, () => {});
  return (material = new THREE.MeshStandardMaterial({ map, roughness: 0.42, metalness: 0.15 }));
}

// A box whose faces all show one spot of the texture, but for the named front and back.
function box([w, h, d], y, spot, row = null) {
  const geo = new THREE.BoxGeometry(w, h, d).translate(0, y + h / 2, 0), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    if (row !== null && i >= 16) uv.setXY(i, uv.getX(i), 1 - (row + 1 - uv.getY(i)) / ROWS);
    else uv.setXY(i, spot, 0.5 / ROWS);
  }
  return geo;
}
const geos = new Map();
function geometry(pathId) {
  if (!geos.has(pathId)) geos.set(pathId, mergeGeometries([box(BAR, FOOT[1], 0.25, IDS.indexOf(pathId)), box(FOOT, 0, 0.75)]));
  return geos.get(pathId);
}
export function nameplate(pathId) {
  const m = new THREE.Mesh(geometry(pathId), plateMaterial());
  m.name = 'nameplate';
  m.castShadow = true;
  return m;
}

const ray = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0), size = new THREE.Box3(), mid = new THREE.Vector3();
const places = new WeakMap();
export function platePlace(obj) {
  if (places.has(obj)) return places.get(obj);
  obj.updateMatrixWorld(true);
  const top = (x, z) => {
    ray.set(mid.set(x, 0, z).applyMatrix4(obj.matrixWorld).setY(3), DOWN);
    return solidHits(ray, obj)[0]?.point.y ?? 0;
  };
  // Every step back from the front of the screen: the first strip that is high, and level all along the foot.
  let at = null;
  const { screen } = obj.userData;
  if (screen) {
    size.setFromObject(screen);
    const high = size.max.y - 0.05;
    for (let z = -0.3; z > -0.62 && !at; z -= 0.01) {
      const ys = [], all = [-0.24, -0.12, 0, 0.12, 0.24].every((x) => [-0.018, 0.018].every((dz) => ys[ys.push(top(x, z + dz)) - 1] > high));
      if (all && Math.max(...ys) - Math.min(...ys) < LEVEL) at = { y: Math.max(...ys) - obj.position.y, z };
    }
  }
  if (!at) {
    // Beside the place kept for a tired person's cups, where it would stand on that. Cups in a corner leave it
    // the middle: on a deep monitor that is the top of its case.
    const cups = cupSpot(obj), under = cups && cups.foot + FOOT[0] / 2 > Math.abs(cups.x) && cups.foot + FOOT[2] / 2 > Math.abs(cups.z - BEHIND);
    const x = under ? ASIDE : 0;
    at = { x, y: top(x, BEHIND) - obj.position.y, z: BEHIND };
  }
  places.set(obj, at);
  return at;
}
// The place in the world, and which way the desk faces.
export function plateAt(obj) {
  const { x = 0, y, z } = platePlace(obj), turn = obj.rotation.y, c = Math.cos(turn), s = Math.sin(turn);
  return { x: obj.position.x + c * x + s * z, y: obj.position.y + y, z: obj.position.z - s * x + c * z, turn };
}

export function createNameplates({ office, recs, parent }) {
  let mesh = null, drawn = '';
  function sync(hidden = () => false) {
    const up = [];
    const desks = office.current?.desks ?? [];
    for (const r of recs.values()) {
      if (!r.staff?.path || r.seat == null || hidden(r.id) || !PATHS[r.staff.path]) continue;
      const d = desks.find((q) => q.id === r.seat);
      if (d) up.push({ path: r.staff.path, obj: d.obj });
    }
    const key = up.map(({ path, obj }) => `${path},${obj.id},${obj.position.x.toFixed(2)},${obj.position.z.toFixed(2)},${obj.position.y.toFixed(2)},${obj.rotation.y.toFixed(2)}`).join('|');
    if (key === drawn) return;
    drawn = key;
    mesh?.geometry.dispose();
    mesh?.removeFromParent();
    mesh = null;
    office.setPlates?.(null);
    if (!up.length) return;
    const m = new THREE.Matrix4();
    mesh = new THREE.Mesh(mergeGeometries(up.map(({ path, obj }) => { const p = plateAt(obj); return geometry(path).clone().applyMatrix4(m.makeRotationY(p.turn).setPosition(p.x, p.y, p.z)); })), plateMaterial());
    mesh.name = 'nameplates';
    mesh.castShadow = true;
    parent.add(mesh);
    office.setPlates?.(mesh);
  }
  return { sync, dispose() { mesh?.geometry.dispose(); mesh?.removeFromParent(); mesh = null; drawn = ''; office.setPlates?.(null); } };
}
