import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { roundedSheet } from './prims.js';

// The office's textured surfaces (blender/surfaces.py draws them). Shade maps are grey and take the
// material's colour; the rest carry their own. All load with the models, before the first office is
// built, so none pops in.
const METRES = { wood: 3.2, deck: 2.4, concrete: 3, tile: 2.4, carpet: 4, block: 2.4, brick: 2.4, plaster: 4, panel: 1.6, mat: 1 };
const ROUGHNESS = { wood: 0.6, tile: 0.65, concrete: 0.8, deck: 0.75, carpet: 0.95, mat: 0.95, panel: 0.8 };

const textures = new Map();
const loading = [];
export function surfaceTexture(name) {
  let t = textures.get(name);
  if (t) return t;
  const img = typeof Image === 'undefined' ? null : new Image();
  if (img) img.src = `${import.meta.env?.BASE_URL ?? '/'}models/surfaces/${name}.webp`;
  t = new THREE.Texture(img);
  t.name = `surface:${name}`;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.userData.repeat = METRES[name];
  textures.set(name, t);
  // Only a browser decodes; elsewhere the texture stays blank and the geometry is all that matters.
  if (img?.decode) {
    loading.push(img.decode().then(() => { t.needsUpdate = true; },
      () => console.warn(`surfaces: could not load ${name}`)));
  }
  return t;
}

export function loadSurfaces() {
  for (const name of Object.keys(METRES)) surfaceTexture(name);
  return Promise.all(loading);
}

const materials = new Map();
// One shared material per surface and colour. White suits the textures that carry their own colour.
export function surfaceMaterial(name, hex = '#ffffff') {
  const key = `${name}|${hex}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: hex, map: surfaceTexture(name), roughness: ROUGHNESS[name] ?? 0.85, metalness: 0 });
    m.name = `surface_${name}`;
    m.userData.shared = true;
    m.userData.surface = name;
    materials.set(key, m);
  }
  return m;
}

export const carpetColor = (era) => P[`carpet_${era === 'dotcom-bust' ? 'dotcom' : era}`] ?? P.carpet_classic;

// A copy of `geo` with texture coordinates in metres, from its positions moved by (x, y, z). A pattern
// keeps its size and lines up across the separate pieces of one wall.
export function metreUV(geo, name, x = 0, y = 0, z = 0) {
  const g = geo.clone(), tile = METRES[name];
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i) + x, py = p.getY(i) + y, pz = p.getZ(i) + z;
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay > ax && ay > az) uv.setXY(i, px / tile, pz / tile);
    else uv.setXY(i, (ax > az ? pz : px) / tile, py / tile);
  }
  return g;
}

// A floor mat: a flat sheet with its texture laid over it once. Shared by every mat of the size.
const sheets = new Map();
export function matSheet(w, d) {
  const key = `${w}|${d}`;
  if (!sheets.has(key)) {
    const g = roundedSheet(w, d).clone(), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getZ(i) / d + 0.5);
    sheets.set(key, g);
  }
  return sheets.get(key);
}
