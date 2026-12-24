import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { paletteMaterial } from './materials.js';
import { ERA_ART_MODELS, ERA_MODELS_AT_START } from './era-art.js';
import { WARDROBE_MODELS } from './wardrobe.js';
import { FRIDGE_MODELS } from './fridge.js';

// The era art and clothes: loaded with the rest under `?eras`, otherwise once a company needs them.
export const ERA_MODELS = [...ERA_ART_MODELS, ...WARDROBE_MODELS];

// The boombox has one look per office stage (garage, floor, HQ) rather than per level. Like the era
// models it loads at the start under `?eras` (the check harness), otherwise once a game has a radio.
export const BOOMBOX_MODELS = [1, 2, 3].map((l) => `boombox_l${l}`);

export const PROP_NAMES = [
  ...(ERA_MODELS_AT_START ? [...ERA_MODELS, ...BOOMBOX_MODELS] : []),
  'desk', 'chair', 'monitor', 'laptop', 'server_rack', 'plant_tall', 'plant_small',
  'whiteboard', 'couch', 'bookshelf', 'garage_door', 'window_frame', 'water_cooler', 'water_cooler_jug', 'water_cooler_web2', 'water_cooler_agents', 'ping_pong_table', 'foosball', 'balloons', 'waffle_station', 'printer',
  ...FRIDGE_MODELS,
  'left_duck', 'left_cactus', 'left_globe',
];

export const ITEM_IDS = [
  'espresso', 'plant_wall', 'nap_pod', 'arcade', 'standing_desk', 'trophy_case', 'server_rack', 'library',
  'monitoring_wall', 'whiteboard_wall', 'noc', 'office_robot', 'disk_duplicator', 'retail_shelf', 'dotcom_banner',
];
export const itemModelName = (itemId, level) => `${itemId}_l${Math.max(1, Math.min(3, level | 0))}`;
const ITEM_MODELS = ITEM_IDS.flatMap((id) => [1, 2, 3].map((l) => itemModelName(id, l)));
const loader = new GLTFLoader();
const templates = new Map();
const pending = new Map();

function prepare(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const swap = (m) => paletteMaterial(m?.name) ?? m;
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    const glowing = [].concat(o.material).some((m) => m.transparent || (m.emissiveIntensity > 0 && m.emissive && m.emissive.getHex() !== 0));
    o.castShadow = !glowing;
    o.receiveShadow = true;
  });
  return root;
}

// Low quality draws people, their era clothes, the party's dancers and the chairs from models with fewer
// triangles (the same parts). They are chosen when a model first loads; changing quality later keeps the
// one that is loaded.
const LIGHT = new Set(['chibi', 'era_attire', 'chair', 'mascots']);
let lightKit = false;
export function useLightKit(on) { lightKit = on; }

function loadOne(name) {
  let p = pending.get(name);
  if (!p) {
    const light = lightKit && LIGHT.has(name);
    const url = `${import.meta.env.BASE_URL}models/${name}${light ? '_low' : ''}.glb`;
    p = loader.loadAsync(url).then(
      (gltf) => { gltf.scene.userData.clips = gltf.animations; gltf.scene.userData.light = light; templates.set(name, prepare(gltf.scene)); },
      (err) => { console.warn(`models: could not load ${name}: ${err?.message ?? err}`); },
    );
    pending.set(name, p);
  }
  return p;
}

// Loads each named model once (cached per name) and resolves when all of them are ready.
export function loadModels(names = [...PROP_NAMES, ...ITEM_MODELS, 'chibi', 'pets', 'robot', 'out_kit']) {
  return Promise.all(names.map(loadOne)).then(() => templates);
}

export function hasModel(name) {
  return templates.has(name);
}

// A clone sharing geometry and palette materials. Returns an empty Group if the model is missing.
// Materials are shared across every clone (all LEDs share one, all screens share one): to drive
// one instance, assign a new material to that clone's mesh; never mutate the shared material.
export function getModel(name) {
  const t = templates.get(name);
  if (!t) {
    const g = new THREE.Group();
    g.name = `${name}_missing`;
    return g;
  }
  const c = t.clone(true);
  c.name = name;
  return c;
}

// The template itself, for reading part geometry (characters assemble from named parts).
export function getTemplate(name) {
  return templates.get(name) ?? null;
}
