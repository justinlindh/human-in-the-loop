import * as THREE from 'three';

// The marks over the heads of people, pets and the robot: pictures of small moulded shapes on a cream
// bubble (the mark_* functions of blender/icons/topics.py), one texture and one material each, shared.
export const EMOTES = ['sweat', 'sparkle', 'storm', 'lightbulb', 'heart', 'zzz', 'exclamation', 'music', 'typing', 'tired', 'music_like', 'music_dislike', 'study'];

const textures = new Map();
const materials = new Map();
const loading = [];

// A picture that never arrives draws nothing.
export function emoteTexture(kind) {
  const id = EMOTES.includes(kind) ? kind : 'exclamation';
  let t = textures.get(id);
  if (t) return t;
  const img = typeof Image === 'undefined' ? null : new Image();
  if (img) img.src = `${import.meta.env?.BASE_URL ?? '/'}icons/topics/mark.${id}.webp`;
  t = new THREE.Texture(img);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  textures.set(id, t);
  // Only a browser decodes; elsewhere the mark stays blank and nothing waits for it.
  if (img?.decode) {
    loading.push(img.decode().then(() => { t.needsUpdate = true; },
      () => console.warn(`emotes: could not load ${id}`)));
  }
  return t;
}
// All start loading with this module, and the view waits for them, so none is missing when it first shows.
EMOTES.forEach(emoteTexture);
export const loadEmotes = () => Promise.all(loading);

export function emoteMaterial(kind) {
  let m = materials.get(kind);
  if (!m) {
    m = new THREE.SpriteMaterial({ map: emoteTexture(kind), depthTest: false, transparent: true, opacity: shown, visible: shown > 0 });
    materials.set(kind, m);
  }
  return m;
}

// Every mark in the office at once, 0 hidden to 1 shown: over a head they fill the picture when a
// camera comes in close (swoops.js). quietMarks keeps them all away whatever the camera does, behind an
// ending (ambition-scene.js). Whoever has a mark keeps it, and it shows again afterwards.
let near = 1, quiet = false, shown = 1;
function drawMarks() {
  const k = quiet ? 0 : near;
  if (k === shown) return;
  shown = k;
  for (const m of materials.values()) { m.opacity = k; m.visible = k > 0; }
}
export function showMarks(k) { near = k; drawMarks(); }
export function quietMarks(on) { quiet = on; drawMarks(); }

const still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const POP_S = 0.28;
// How big a mark is drawn `age` seconds after it appeared (it swells a little past full size and
// settles), and how far it floats up or down at time t. Under reduced motion it is just there.
export function emotePop(age) {
  if (still?.matches) return 1;
  const q = Math.min(1, age / POP_S) - 1;
  return Math.max(0.001, 1 + 2.4 * q ** 3 + 1.4 * q ** 2);
}
export const emoteBob = (t) => (still?.matches ? 0 : Math.sin(t * 2.6) * 0.022);
