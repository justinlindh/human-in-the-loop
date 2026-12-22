import { PALETTE, SKINS, ROLE_COLORS } from './palette.js';

// A character's look, from the sim's appearance and role: the single source for the office
// characters (character.js) and anything drawn flat (UI portraits). No three.js here.
//
// characterLook(appearance, role, roleColor?, voice?) -> {      // voice: their voice's set, 'fem' or 'masc'
//   skin, hairColor, shirt, pants, hatColor: '#rrggbb' (null without a hat),
//   hair: 0..12 (the style drawn), build: 0..2, accessory: 'none'|'glasses'|'headphones'|'beanie'|'cap',
//   capBack: bool, print: a chest graphic id or null, garment: 'hood'|'hood_tucked'|'scarf'|'blazer'|'headset'|'vest'|'jacket'|null,
//   roleColor: '#rrggbb',
//   face: { age, eyes, brow, marks, iris: a palette key, beard, tall: -2..2 },   // see faceLook
//   linear: { skin, hairColor, shirt, pants, hatColor, beard }   // [r, g, b] in linear light, for rendering
// }
//
// Rules: appearance colors are muted a little and kept off pure black; a shirt too close to the
// role color is swapped for a palette fabric; support wears only its headset (glasses allowed); a
// hat takes a color (and, for a cap, a direction) from a hash of the look; an engineer with long hair
// wears the hoodie without its hood. The sim picks hair 0..7; a hash of the look moves some people
// onto the extra styles 8..12, and gives most people in a role that shows its shirt a role graphic.

const toLinear = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
const toSRGB = (c) => (c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 0.41666) - 0.055);
function lin(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [toLinear(((n >> 16) & 255) / 255), toLinear(((n >> 8) & 255) / 255), toLinear((n & 255) / 255)];
}
function hexOf(c) {
  const b = (v) => Math.max(0, Math.min(255, Math.round(toSRGB(Math.max(0, v)) * 255)));
  return `#${((b(c[0]) << 16) | (b(c[1]) << 8) | b(c[2])).toString(16).padStart(6, '0')}`;
}
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const luma = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const INK = lin(PALETTE.ink);
const INK_L = luma(INK);

// Appearance colors come from sim data: kept off pure black and slightly muted so the palette's
// saturated accents stay special.
export function characterColor(hex, mute = 0.15) {
  let c = lin(hex);
  const l = luma(c);
  if (l < INK_L) c = lerp(c, INK, 1 - l / Math.max(INK_L, 1e-4));
  return lerp(c, [l, l, l], mute);
}

// A shirt close to the role color would swallow the role garment, so it is swapped for another
// palette fabric far from that color; the pick follows the original shirt, so a person keeps theirs.
const SHIRT_SWAPS = ['fabric_teal', 'fabric_mustard', 'fabric_terracotta', 'fabric_sage', 'wood_light'];
const CLASH = 0.35;
export function shirtColor(hex, roleHex) {
  const c = characterColor(hex);
  const r = lin(roleHex);
  if (dist(c, r) >= CLASH) return c;
  const ok = SHIRT_SWAPS.map((k) => characterColor(PALETTE[k])).filter((s) => dist(s, r) >= CLASH);
  let h = 0;
  for (const ch of String(hex)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return ok.length ? ok[h % ok.length] : c;
}

const HAT_COLORS = ['fabric_teal', 'fabric_terracotta', 'fabric_mustard', 'fabric_slate', 'fabric_sage', 'wood_walnut'];
export function hashLook(a) {
  const s = `${a.hairColor}|${a.shirt}|${a.pants}|${a.skin}|${a.hair}`;
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

// Extra hair styles: 8 afro, 9 space buns, 10 mohawk, 11 buzz cut, 12 pigtails. Only the buzz cut
// fits under a band and ear cups (headphones, or support's headset).
const EXTRA_HAIR = [8, 9, 10, 11, 12];
const HEADPHONE_HAIR = new Set([11]);
function hairStyle(a, accessory, role, h) {
  const base = Math.max(0, Math.min(7, a.hair ?? 0));
  if (a.style != null) return a.style;
  const k = (h >>> 5) % 13;
  if (k < 8) return base;
  const style = EXTRA_HAIR[k - 8];
  return (accessory === 'headphones' || role === 'support') && !HEADPHONE_HAIR.has(style) ? base : style;
}

// Chest graphics by role, for the roles whose shirt front shows: sales wears a tie, security a vest,
// and a marketer's blazer closes over the chest.
export const PRINTS = {
  engineer: ['brackets', 'branch', 'terminal'],
  designer: ['pen', 'swatches', 'bezier'],
  support: ['heart', 'chat'],
};
function printFor(a, role, h) {
  if (a.print !== undefined) return a.print;
  const list = PRINTS[role];
  if (!list || (h >>> 9) % 3 === 0) return null;
  return list[(h >>> 11) % list.length];
}

// The features that tell two people apart: age, eyes, brows, marks, facial hair and height. Each comes
// from its own stream of the look's hash, so none follows another, the role, the skin, the hair or the
// build. An appearance can name any of them (`face: { eyes: 'narrow', beard: 'full' }`).
export const EYES = ['round', 'wide', 'narrow', 'tall', 'soft', 'keen'];
export const BROWS = ['plain', 'fine', 'heavy', 'arched', 'flat'];
export const BEARDS = ['none', 'stubble', 'moustache', 'goatee', 'short', 'full'];
export const MARKS = ['none', 'freckles', 'mole', 'blush'];
export const AGES = ['young', 'adult', 'older'];
const IRIS = ['iris', 'iris_dark', 'iris_hazel', 'iris_green', 'iris_blue', 'iris_grey'];
const WEIGHTS = {
  age: [22, 56, 22], eyes: [20, 16, 18, 14, 17, 15], brow: [26, 18, 20, 18, 18], marks: [46, 20, 16, 18],
  beard: [46, 14, 11, 8, 13, 8], iris: [28, 22, 15, 12, 13, 10], tall: [14, 22, 28, 22, 14],
};
function stream(h, salt) {
  let x = Math.imul(h ^ (salt * 0x9e3779b1), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
function weighted(weights, u) {
  let left = u * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((left -= weights[i]) < 0) return i;
  return weights.length - 1;
}
// Whether facial hair goes only to people who speak with a 'masc' voice; false lets it go to anyone.
const BEARD_FOLLOWS_VOICE = true;
export function faceLook(a, h = hashLook(a), voice = null) {
  const set = a.face ?? {};
  const roll = (key, salt, list) => set[key] ?? list[weighted(WEIGHTS[key], stream(h, salt))];
  const age = roll('age', 1, AGES);
  return {
    age, eyes: roll('eyes', 2, EYES), brow: roll('brow', 3, BROWS), marks: roll('marks', 4, MARKS), iris: roll('iris', 5, IRIS),
    // Nobody young has more than stubble.
    beard: set.beard ?? (BEARD_FOLLOWS_VOICE && voice === 'fem' ? 'none' : age === 'young' ? BEARDS[weighted([76, 24], stream(h, 6))] : roll('beard', 6, BEARDS)),
    side: stream(h, 9) < 0.5 ? -1 : 1,
    tall: set.tall ?? weighted(WEIGHTS.tall, stream(h, 7)) - 2,      // -2 short .. 2 tall
  };
}

// Older people's hair has gone some way to grey; how far is theirs.
const SILVER = lin('#c9c6c0');

// Facial hair is the hair's colour, kept apart from the skin round it so the jaw and mouth still read
// from afar: lighter than dark skin, darker than light skin.
function beardColor(hair, skin) {
  const l = luma(hair), s = luma(skin);
  const to = s < 0.2 ? Math.max(l, s * 1.5 + 0.03) : Math.min(l, s * 0.5);
  if (Math.abs(to - l) < 1e-4) return hair;
  const c = hair.map((v) => v * (to / Math.max(l, 1e-4)));
  return lerp(c, [to * 1.12, to * 0.98, to * 0.86], 0.45);
}

const GARMENT = { engineer: 'hood', designer: 'scarf', marketer: 'blazer', support: 'headset', security: 'vest', sales: 'jacket' };
const LONG_HAIR = 2, BRAIDS = 12;

export function characterLook(appearance = {}, role = null, roleColor = null, voice = null) {
  const a = appearance ?? {};
  const roleHex = roleColor ?? ROLE_COLORS[role] ?? PALETTE.role_engineer;
  const accessory = role === 'support' && a.accessory !== 'glasses' ? 'none' : a.accessory ?? 'none';
  const hat = accessory === 'beanie' || accessory === 'cap';
  const h = hashLook(a);
  const hair = hairStyle(a, accessory, role, h);
  const linear = {
    skin: lin(SKINS[a.skin ?? 1] ?? SKINS[1]),
    hairColor: characterColor(a.hairColor ?? '#4a3222', 0.05),
    shirt: shirtColor(a.shirt ?? '#4f8cff', roleHex),
    pants: characterColor(a.pants ?? '#2e3440', 0.1),
    hatColor: hat ? lin(PALETTE[HAT_COLORS[h % HAT_COLORS.length]]) : null,
  };
  const face = faceLook(a, h, voice);
  if (face.age === 'older') {
    const grey = 0.08 + 0.8 * stream(h, 8) ** 1.4, c = lerp(linear.hairColor, SILVER, grey), l = luma(c);
    linear.hairColor = lerp(c, [l, l * 0.98, l * 0.93], Math.min(1, grey * 1.3));     // it loses its red as it pales
  }
  linear.beard = beardColor(linear.hairColor, linear.skin);
  let garment = GARMENT[role] ?? null;
  const down = hair === LONG_HAIR || (hat && hair === BRAIDS);      // under a hat, braids fall loose too
  if (garment === 'hood' && down) garment = 'hood_tucked';
  return {
    skin: hexOf(linear.skin), hairColor: hexOf(linear.hairColor), shirt: hexOf(linear.shirt), pants: hexOf(linear.pants),
    hatColor: linear.hatColor ? hexOf(linear.hatColor) : null,
    hatName: hat ? HAT_COLORS[h % HAT_COLORS.length] : null,
    hair, hairDown: down, build: Math.max(0, Math.min(2, a.build ?? 1)), accessory,
    capBack: accessory === 'cap' && (a.capBack ?? h % 4 === 1),
    garment, print: printFor(a, role, h), roleColor: roleHex, face, linear,
  };
}
