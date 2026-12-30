import * as THREE from 'three';
import { GROWTH, DEAL } from './growth-tune.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getTemplate } from './models.js';
import { mat, color, paletteMaterial } from './materials.js';
import { pill, roundedBox, roundedCylinder } from './prims.js';
import { ROLE_COLORS, PALETTE } from './palette.js';
import { characterLook, HEADSCARF } from './look.js';
import { printParts, wardrobePrintParts } from './prints.js';
import { wardrobeLook } from './wardrobe.js';
import { emoteBob, emoteMaterial, emotePop } from './emotes.js';
import { bakedMaterial, bakeParts } from './bake.js';
import { createTrail, hairTrail, SCARF_TRAIL } from './trail.js';
import { rigClips, rigEnabled } from './rig.js';
import { createFaceGeometry, eyeColors, faceWeights, closeEyes, EYE_SHAPES, bakeFace, poseFace, EXPRESSIONS, MORPHS, OWN_GAZE } from './face.js';
import { draw } from './rand.js';
import { rousedPose, tiredPose, tiredTurn } from './tired.js';

// Chibi assembly from the named parts in chibi.glb, animated with plain transforms.
// Pivots: neck (head parts), waist (torso parts), shoulder (arm), wrist (hand), hip (leg), ankle (shoe).

const LEG_L = 0.25;
const SHOE_H = 0.06;
const SHOE_LIFT = 0.021;                    // the soles ride just over the desk mats' height
const HIP_Y = LEG_L + SHOE_H;
const TALL_STEP = 0.022;                    // metres of leg for each step of height (look.js)
const TORSO_H = 0.30;
const BUILD_W = [0.26, 0.3, 0.36];
const SHOULDER_X = [0.148, 0.166, 0.194];   // shoulder pivots, out from the spine (chibi.py)
// The camera looks down on everyone, so a chin held a little high shows more of the face. Typing leans
// the body in, so the chin comes up further to keep the face level with the screen; someone studying a
// laptop (opts.looksDown) looks down at it instead.
const CHIN_UP = 0.12, CHIN_TYPE = 0.24, CHIN_LAPTOP = 0.06;
const SEAT_HIP_Y = 0.47;
const HEAD_TOP = HIP_Y + TORSO_H + 0.43;
// Seconds into the slap anim when the hand lands (robot.js times the robot's jolt to it).
export const SLAP_AT = 0.5;

const ANIMS = ['idle', 'typing', 'walk', 'run', 'slumped', 'burnout', 'celebrate', 'sip', 'cupsip', 'eat', 'recoil', 'peer', 'shoulder', 'swing', 'sigh', 'fan', 'despair', 'readpaper', 'readpapersit', 'slump', 'fanfrantic', 'carryhold', 'shoulderwalk', 'batswing', 'hide', 'flinch', 'pointscreen', 'wave', 'carry',
  'lie', 'sit', 'sprawl', 'play', 'paddle', 'browse', 'water', 'groan', 'playsit', 'read', 'study', 'nap', 'tired', 'desknap', 'point', 'press', 'whisper', 'shake', 'facepalm', 'facepalmsit', 'pet', 'fidget', 'dilemma',
  'dance_polka', 'dance_robot', 'dance_bossa', 'dance_lofi', 'dance_bob', 'dance_stiff', 'growthpump', 'growthpumpsit', 'growthclap', 'growthclapsit', 'rackfix', 'slap', 'deal', 'dealsit', 'push', 'pushsit', 'hurlspin', 'hurlthrow', 'tapsit', 'tapsitl', 'tablesit', 'gamesit', 'gamestare', 'reachbag', 'studyup', 'showplate', 'putplate', 'holdcheck', 'holdcheckwalk', 'bouncecheck', 'headshake', 'gotit', 'shrug', 'nodsit', 'fridgepull', 'fridgepush', 'fridgestare', 'fridgetake', 'suspect', 'cower', 'hoistl', 'hoistr', 'holddip', 'boost', 'bring', 'clapoff', 'lookoutl', 'lookoutr', 'prizehold', 'prizeup', 'prizecheer'];
// Dances always play their authored clips (rig on or off); the procedural pose is a stand-in bounce
// for the moment before the rig model has loaded.
const ALWAYS_CLIP = /^dance_/;
// Shaking the head: radians each way (more than shows, as the pose eases after it), and seconds for both shakes.
const HEADSHAKE = { turn: 0.6, s: 1.2 };
// Shoulder angle that puts seated hands on the keys, before subtracting the pose's forward lean.
const TYPE_REACH = -1.32;
// The game pose at a desk: lean, head bow, extra mouse-arm reach, keys-hand spread, mouse-arm pitch and spread.
const GAME_SIT = [0.3, 0.16, 0, 0.18, 0.18, -0.25];
const GAME_STARE_LEAN = 0.14;
// Bending to a bag beside the foot on the carrying hand's side: body height, legs, lean, twist, that arm forward and out, the other arm out, head.
const REACH_BAG = [-0.05, -0.2, 0.4, -0.35, -0.35, 0.6, -0.3, -0.2];
// A seated tap on a laptop screen: the arm reaches forward to screen height, turned out toward a
// laptop off to that side, and lifts off the screen between taps.
const TAP_SIT_X = -2.1;
const TAP_SIT_OUT = 0.2;
const TAP_SIT_LIFT = 0.18;
const BLEND_S = 0.3;
// A mug, cup or slice appears once the arm has blended out of the last pose: mid-blend from a walk
// the hand still swings by the hip, inside the belly.
const HAND_PROP_IN_S = BLEND_S;
// Ground speed of the walk clip at its authored rate (chibi_rig.py): playback scales from it with
// the walker's speed so feet do not slide.
const WALK_CLIP_SPEED = 0.875;
export const LYING = new Set(['lie', 'nap', 'sprawl']);
const CROUCHED = new Set(['hide', 'flinch', 'cower']);
// The face (face.js): the shapes a person's face blends between are worked out once from their look and
// kept while recently used. Each character draws its own copy, whose points are rewritten only while
// the face moves, so faces need no morph textures. Darker skins get a warm red mouth, which an ink
// mouth would vanish against.
const FACES = new Map();         // look -> the face's shapes, most recent last
const FACES_KEPT = 96;
const FACE_MOUTH_DARK = new THREE.Color('#d0646e');
const DARK_SKIN_LUMA = 0.4;      // skins darker than this (sRGB luma) take that mouth
// The part that stands for each hairstyle under a hat; a mohawk has nothing to show.
const UNDER_HAT = { 0: 'under_short', 1: 'under_bob', 2: 'under_long', 3: 'under_short', 4: 'under_short', 5: 'under_short', 6: 'under_curly',
  7: 'under_short', 8: 'under_curly', 9: 'under_short', 11: 'hair_11', 12: 'under_long',
  13: 'under_bob', 14: 'hair_14', 16: 'under_short', 18: 'under_curly', 19: 'under_long' };
// How far a drinker's beard or headscarf moves the mug's path, as a share of the most it moves: arm lift
// and arm out, in radians.
const SIP_BEARD = { short: 0.4, full: 1 };
const SIP_WIDE = { lift: -0.15, out: 0.15, scarf: 1 };
const FRAME_PARTS = { round: 'acc_glasses', square: 'acc_glasses_square', cat: 'acc_glasses_cat' };
const BALD = 17;
const BEARD_PARTS =new Set(['moustache', 'goatee', 'short', 'full']);   // stubble is drawn on the face
const BLUSH = new THREE.Color(PALETTE.blush);
function faceFor(look, skin, hair, ink, shine, head) {
  const f = look.face, light = !!getTemplate('chibi').userData.light, key = [f.eyes, f.brow, f.age, f.marks, f.iris, f.beard === 'stubble', f.side, look.skin, look.hairColor, head?.geometry.id, light].join('|');
  let g = FACES.get(key);
  if (!g) {
    const s = skin.clone().convertLinearToSRGB(), dark = 0.2126 * s.r + 0.7152 * s.g + 0.0722 * s.b < DARK_SKIN_LUMA;
    const on = (color, tint = false) => ({ ...ink, color, tint, roughness: tint ? 0.75 : ink.roughness });
    const eye = eyeColors(skin, mat(f.iris).color);
    g = createFaceGeometry({
      ink, shine, iris: on(eye.iris), ring: eye.ring && on(eye.ring), white: on(eye.white), mouth: dark ? on(FACE_MOUTH_DARK) : ink,
      // Brows follow the hair, darkened enough to read on any skin.
      brow: on(hair.clone().lerp(ink.color, 0.5)),
      skin: on(skin, true), mark: on(skin.clone().multiplyScalar(dark ? 0.42 : 0.6), true), mole: on(skin.clone().multiplyScalar(0.22), true),
      blush: on(skin.clone().lerp(BLUSH, dark ? 0.3 : 0.55), true), stubble: on(skin.clone().lerp(hair.clone().lerp(ink.color, 0.6), dark ? 0.7 : 0.6), true),
    }, head, { ...f, light });
  }
  FACES.delete(key);
  FACES.set(key, g);
  if (FACES.size > FACES_KEPT) FACES.delete(FACES.keys().next().value);
  return g;
}
let faceMorphs = true;
export function setFaceMorphs(on) { faceMorphs = !!on; }
const BLINK = MORPHS.indexOf('blink');
const EYE_IDX = new Set(EYE_SHAPES.map((k) => MORPHS.indexOf(k)));
const LOOK_X = MORPHS.indexOf('lookX'), LOOK_UP = MORPHS.indexOf('lookUp'), LOOK_DOWN = MORPHS.indexOf('lookDown');
const TALK = MORPHS.indexOf('talk');
const FACE_BLEND_S = 0.18;   // default seconds an expression takes to blend in or out
const ROLL_HEAD = [0.32, 0.22];   // eye-roll head tip back and side swing (radians)
// What the head does while a strong reaction lasts, so it reads at default zoom where a mouth is a few
// pixels: how far it lifts off the desk and tilts to the side, and a shake about one axis (radians, and
// radians per second). Only in poses that leave the head and hands free.
const FACE_HEAD = {
  delighted: { up: 0.4, shake: ['headX', 0.07, 13] },
  beaming: { up: 0.3 },
  shocked: { up: 0.34 },
  panicked: { up: 0.22, shake: ['headY', 0.2, 11] },
  gritted: { up: 0.12, shake: ['headZ', 0.05, 24] },
  sad: { up: 0.06, tilt: 0.3 },
  frustrated: { up: 0.16, shake: ['headY', 0.24, 8] },
};
const HEAD_FREE = new Set(['idle', 'typing', 'walk', 'sit', 'tablesit']);
// 'batswing': arm pitch at the top and at the blow, the lean at the top, and the arms' outward spread
// at the top and at the blow (negative brings the hands in).
const BAT_SWING = [-2.7, -1.75, -0.12, 0.2, -0.1];
const CLAP_OFF = { at: [0.3, 0.8], reach: 1.85, open: -0.75, shut: 0.8 };   // seconds into it each clap lands, and the arms' angles
const LOOKOUT = [-2.52, 0.2, 0.07];             // the arm's angles, with the elbow out so that it shows from behind
const ROLL_SWING_S = 1.2;         // seconds the eye-roll's side swing takes
// The head toward a lookAt target: radians it turns either way and tips up at most, the angle past
// which a target counts as right behind, and how fast it follows and eases in and out, per second.
const HEAD_LOOK = { yaw: 0.7, up: 0.25, behind: 2.6, follow: 7, ease: 9 };
// Poses that need the head where they put it: asleep, or something held to the face or a hand under it.
const HEAD_BUSY = new Set(['lie', 'nap', 'desknap', 'tired', 'sprawl', 'hide', 'flinch', 'cower', 'facepalm', 'facepalmsit', 'despair', 'sip', 'cupsip', 'eat', 'browse', 'whisper', 'dilemma', 'lookoutl', 'lookoutr']);
// Squeezing past someone (setPass), at its tightest: radians the shoulders turn, the body leans
// sideways and forward or back, and the head turns on top of the shoulders; the share of the sideways
// lean the head keeps out of; where the near arm goes; and how fast it all follows, per second, and
// lets go when something else takes the body over.
const PASS = { twist: 0.95, roll: 0.34, bow: 0.24, look: 0, level: 0.4, armX: -0.95, armZ: 0.4, rate: 9, offRate: 12 };
// Easy passes stay calm: the turn grows slowly until there is little room, then fast.
const tighten = (k) => { const a = Math.min(1, Math.abs(k)); return Math.sign(k) * a * a * (3 - 2 * a); };
const PASSING = new Set(['walk', 'run', 'idle', 'fidget']);
const SLEEPING = new Set(['lie', 'nap', 'desknap']);
const NAP_HIGH = { lean: 0.3, headX: 0.42, arm: -2.15 };   // a nap at a desk too high to lie down on (setNap)
// Facepalm shoulder pitch, lift and spread for the palm hand, then head bow and body lean, standing and seated.
const PALM_STAND = [-3.0, 0.14, 0.2, -0.6, 0.08];
const HOIST = [-0.45, 2.15];      // an arm held up beside the head: how far forward, and how far up from hanging
const PALM_SHOULDER_REF = 0.166;  // metres from the spine to the shoulder of the middle build
const PALM_BUILD_K = 3;
const PALM_SIT = [-3.0, 0.14, 0.2, -0.6, 0.08];
// The deal bell: the raised arm's shoulder roll (up and out, so the bell stands beside the head on
// screen, not over it) and pitch (back, clear of the face), the ringing swing, the chin lift, the
// bounce in the chair and the shoulder's lift (metres), so the bell clears the hat.
const DEAL_POSE = [2.5, -0.3, 0.25, 0.2, 0.03, 0.16];
// Pressing the launch button (gesture 'push'), seconds from its start: the hand drops, and is on the
// button. up and on: the arm's pitch and its spread away from the body.
export const PUSH = { drop: 0.8, hit: 0.92, up: [-2.95, 0.7], on: [-1.35, 0.5], lean: 0.15 };
const SEATED = new Set(['growthpumpsit', 'growthclapsit', 'dealsit', 'pushsit', 'typing', 'slumped', 'burnout', 'sit', 'sprawl', 'playsit', 'read', 'study', 'tired', 'desknap', 'recoil', 'sigh', 'readpapersit', 'facepalmsit', 'tapsit', 'tapsitl', 'tablesit', 'gamesit', 'gamestare', 'nodsit']);

const roleMats = new Map();
// A role's own colour shares the palette material; any other colour (an advisor's accent) gets its own.
function roleMaterial(role, hex) {
  const own = !!ROLE_COLORS[role] && (!hex || hex === ROLE_COLORS[role]);
  const key = own ? role : `${role}:${hex}`;
  let m = roleMats.get(key);
  if (!m) {
    m = own ? mat(`role_${role}`) : new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.7 });
    roleMats.set(key, m);
  }
  return m;
}
const ringMats = new Map();
let ringsShown = true;
function ringMaterial(role, hex) {
  const key = role ?? hex;
  let m = ringMats.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: new THREE.Color(ROLE_COLORS[role] ?? hex), transparent: true, opacity: 0.55, depthWrite: false, visible: ringsShown });
    ringMats.set(key, m);
  }
  return m;
}
// Everyone's floor rings on or off at once (the dev flying camera hides them).
export function setRingsShown(on) {
  ringsShown = !!on;
  for (const m of ringMats.values()) m.visible = ringsShown;
}
const ringGeo = new THREE.RingGeometry(0.27, 0.33, 32).rotateX(-Math.PI / 2);
// Two hands on a sledgehammer's shaft: shoulder pitch for the leading and the supporting arm, how
// far a swing strokes them, its period in seconds, and how far each arm turns in toward the shaft. The
// leading hand is high enough that the shaft clears the widest hair.
const HAMMER_GRIP = { leadX: -1.4, supportX: -1.65, swing: 0.55, swingS: 1.1, inward: 0.18 };
// Poses that aim at something in the world (petting an animal), left out of the standalone lineup.
export const WORLD_ANIMS = new Set(['pet']);
// The dilemma pose: how far the head turns each way (radians) and how fast it swings, and the
// hovering hand's shoulder pitch, bob and rate.
const DILEMMA = { look: 0.85, lookRate: 1.3, handUp: -1.75, hover: 0.22, hoverRate: 2.6, sway: 0.07 };
const HAND_TIP = new THREE.Vector3(0, -0.06, 0);   // the hand's centre below the wrist pivot
const boxGeo = new RoundedBoxGeometry(0.34, 0.24, 0.26, 2, 0.025);
// Pizza slice: a wedge pointing at the mouth (-z) with a rounded crust along its back.
// A paper cup for 'cupsip' (the water cooler), held like the mug: wider at the rim.
const CUP_GEO = new THREE.CylinderGeometry(0.03, 0.022, 0.075, 12);
const SLICE_GEO = new THREE.CylinderGeometry(0.075, 0.075, 0.012, 3, 1, false, -Math.PI / 6, Math.PI / 3).translate(0, 0, -0.02);
const CRUST_GEO = new THREE.CapsuleGeometry(0.012, 0.07, 4, 8).rotateZ(Math.PI / 2);
const pickGeo = new THREE.CylinderGeometry(0.3, 0.3, 1.15, 8).translate(0, 0.58, 0);
let haloMat = null;

const _hands = [new THREE.Vector3(), new THREE.Vector3()];
const haloGeo = new THREE.TorusGeometry(0.14, 0.022, 8, 28).rotateX(Math.PI / 2);
// The deal bell, rung in the pumping fist: a chibi arm can't lift a fist above the head, so the bell
// is what clears the hat from above. Built in the wrist's frame (down the arm is -y): handle in the
// fist, the cup flaring out past it, so it rings from the wrist.
const BELL_GEO = {
  handle: new THREE.CylinderGeometry(0.016, 0.016, 0.13, 8).translate(0, -0.065, 0),
  cup: new THREE.CylinderGeometry(0.03, 0.075, 0.11, 16).translate(0, -0.185, 0),
  lip: new THREE.TorusGeometry(0.075, 0.01, 6, 20).rotateX(Math.PI / 2).translate(0, -0.24, 0),
  clapper: new THREE.SphereGeometry(0.02, 8, 6).translate(0, -0.255, 0),
};
const BELL_RING = { rate: 16, swing: 0.35 };
let bellMetal = null;
// A boxed-software sale raises the product's retail box in the same fist: a fat shrink-wrapped box
// that reads as a box from any side, with a paper band across the front and the fist at its foot.
const RETAIL_BOX_GEO = {
  body: new THREE.BoxGeometry(0.15, 0.2, 0.1).translate(0, -0.17, 0),
  band: new THREE.BoxGeometry(0.156, 0.055, 0.106).translate(0, -0.2, 0),
};
const RETAIL_BOX_SHAKE = { rate: 7, swing: 0.12 };
// A product's box is one of these colours, so two products' boxes tell apart.
export const RETAIL_BOX_TINTS = ['marker_blue', 'marker_green', 'marker_orange', 'marker_purple'];
const retailBoxMats = new Map();
const retailBoxMat = (tint) => {
  const key = RETAIL_BOX_TINTS.includes(tint) ? tint : RETAIL_BOX_TINTS[0];
  if (!retailBoxMats.has(key)) retailBoxMats.set(key, new THREE.MeshStandardMaterial({ color: color(key), roughness: 0.3 }));
  return retailBoxMats.get(key);
};

// Parts are modeled in their pivot's space, so the node transform from the file is kept as is.
function part(tpl, name) {
  const o = tpl.getObjectByName(name);
  return o ? o.clone(true) : new THREE.Group();
}

// A small generator for one character's animation timing (phase, blinks, breaths). Seeded from the
// staff id, a person moves the same way however much else was randomised before they appeared.
function timingRandom(seed) {
  if (seed == null) return () => draw('timing');
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let x = Math.imul(h ^ (h >>> 15), 1 | h);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function createCharacter(appearance = {}, roleColor = PALETTE.role_engineer, opts = {}) {
  const rand = timingRandom(opts.seed);
  // Parts shown only now and then are detached while hidden, so the per-frame matrix pass skips them.
  const attach = (o, parent, on) => { if (on && o.parent !== parent) parent.add(o); else if (!on && o.parent) o.removeFromParent(); };
  const tpl = getTemplate('chibi');
  const role = opts.role ?? null;
  const look = characterLook(appearance, role, roleColor, opts.voice ?? null);
  const wardrobe = wardrobeLook(appearance, opts.wardrobe);
  const attire = getTemplate('era_attire');
  const build = look.build;
  // Support's headset is its headwear: no hat or headphones over it (glasses are fine).
  const acc = wardrobe?.glasses && look.accessory === 'glasses' ? 'none' : look.accessory;
  const hairIdx = look.hair;
  // Headphones press curly hair flat under the band; long hair covers the hood of a hoodie.
  const hairPart = hairIdx === 6 && acc === 'headphones' ? 'hair_6_hp' : `hair_${hairIdx}`;
  const hat = acc === 'beanie' || acc === 'cap';

  // Per-character materials (tintable); everything else is shared.
  const own = {
    skin: new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...look.linear.skin), roughness: 0.75 }),
    hair: new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...look.linear.hairColor), roughness: 0.6 }),
    shirt: new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...look.linear.shirt), roughness: 0.85 }),
    pants: new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...look.linear.pants), roughness: 0.85 }),
    beard: new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...look.linear.beard), roughness: 0.7 }),
  };
  if (look.linear.scarf) own.scarf = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...look.linear.scarf), roughness: 0.85 });
  const base = Object.fromEntries(Object.entries(own).map(([k, m]) => [k, m.color.clone()]));
  if (wardrobe) {
    own.shirt.color.set(wardrobe.shirt);
    own.pants.color.set(wardrobe.pants);
  }
  const roleMat = roleMaterial(role, roleColor);

  // Only the big shapes cast shadows. Everything but the tiny face and badge details stays in the
  // AO depth pass: AO is applied from that depth, so a part missing from it gets the shading of
  // whatever is behind it and reads as see-through.
  function skinMats(o, cast = false, ao = true) {
    o.traverse((m) => {
      if (!m.isMesh) return;
      const pick = (mm) => {
        const n = (mm?.name ?? '').toLowerCase();
        if (n.startsWith('pal_skin')) return own.skin;
        if (n.startsWith('pal_hair')) return own.hair;
        if (n.startsWith('pal_scarf')) return own.scarf ?? own.hair;
        if (n.startsWith('pal_shirt')) return own.shirt;
        if (n.startsWith('pal_pants')) return own.pants;
        if (n.startsWith('pal_role')) return roleMat;
        if (n.startsWith('pal_trim')) return mat(wardrobe?.tee?.trim ?? 'paper');
        return paletteMaterial(mm?.name) ?? mm;
      };
      m.material = Array.isArray(m.material) ? m.material.map(pick) : pick(m.material);
      m.castShadow = cast;
      m.receiveShadow = true;
      if (!ao) m.userData.noAO = true;
    });
    return o;
  }
  const CASTERS = /^(head|hair_|torso_|leg|acc_beanie|acc_cap)/;
  const TINY = /^(eyes|eye_shine|blush|mouth_|lanyard|badge)/;
  const P = (name) => (tpl ? skinMats(part(tpl, name), CASTERS.test(name), !TINY.test(name)) : new THREE.Group());
  const E = (name) => (attire ? skinMats(part(attire, `attire_${name}`), /^(shirt|polo|fleece|khaki|cargo_|jeans)/.test(name)) : new THREE.Group());

  // Swap one palette material of a part for another.
  const recolor = (o, from, to) => { o.traverse((m) => { if (m.isMesh && m.material === mat(from)) m.material = mat(to); }); return o; };

  const root = new THREE.Group();
  root.name = 'character';
  const body = new THREE.Group();
  const hips = new THREE.Group();
  // Height is all in the legs, so a pose's hands and head meet the same way at any height, and everyone
  // sits alike.
  const rise = look.face.tall * TALL_STEP;
  hips.position.y = HIP_Y + rise;
  root.add(body);
  body.add(hips);

  const legs = [-1, 1].map((sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.075 * (0.85 + build * 0.12), 0, 0);
    const leg = wardrobe ? E(wardrobe.leg === 'cargo' ? `cargo_${sx < 0 ? 'l' : 'r'}` : wardrobe.leg) : P('leg');
    const shoe = recolor(P('shoe'), 'plastic_charcoal', look.shoes);
    leg.scale.y = 1 + rise / LEG_L;
    shoe.position.y = SHOE_LIFT - LEG_L - rise;
    pivot.add(leg, shoe);
    hips.add(pivot);
    pivot.userData.parts = [leg, shoe];
    return pivot;
  });

  const torso = new THREE.Group();
  hips.add(torso);
  const torsoMesh = P(`torso_${build}`);
  torso.add(torsoMesh);
  const wScale = BUILD_W[build] / BUILD_W[1];
  const lanyard = P('lanyard');
  const badge = P('badge');
  const bdepth = [0.9, 1, 1.15][build], wide = [0.9, 1, 1.15][build];   // clothes made for the middle build
  lanyard.scale.set(wide, 1, bdepth);
  badge.position.z = (bdepth - 1) * 0.115;
  const torsoParts = [torsoMesh];
  let topCloth = null;
  if (!wardrobe) {
    torso.add(lanyard, badge);
    torsoParts.push(lanyard, badge);
    if (look.top.cut === 'stripes' || look.top.cut === 'block') {
      topCloth = recolor(P(`top_${look.top.cut}_${build}`), 'paper', look.top.trim);
      torso.add(topCloth); torsoParts.push(topCloth);
    }
  }
  let garment = null;
  if (wardrobe) {
    if (wardrobe.cut === 'hoodie') {
      garment = P(look.hairDown ? 'role_engineer_tucked' : 'role_engineer');
      garment.traverse((o) => { if (o.isMesh && o.material === roleMat) o.material = own.shirt; });
    } else if (wardrobe.cut !== 'tee') garment = E(wardrobe.cut);
    if (garment) {
      garment.scale.set(wide, 1, bdepth);
      torso.add(garment);
      torsoParts.push(garment);
    }
    if (wardrobe.cut === 'hoodie') {
      const id = E('lanyard');
      id.scale.set(wide, 1, bdepth);
      torso.add(id); torsoParts.push(id);
    }
    if (wardrobe.print && wardrobe.cut !== 'hoodie' && attire) {
      const art = part(attire, `${wardrobe.cut === 'tee' ? 'print' : 'badge'}_${wardrobe.print}`);
      const targets = garment && wardrobe.cut === 'fleece' ? [garment] : [torsoMesh];
      const polo = wardrobe.cut !== 'tee';
      for (const m of wardrobePrintParts(art, torso, targets, `${build}|${wardrobe.cut}|${wardrobe.print}`, wScale, polo)) {
        torso.add(m); torsoParts.push(m);
      }
      if (wardrobe.tee?.allOver) {
        for (const m of wardrobePrintParts(art, torso, targets, `${build}|back|${wardrobe.print}`, wScale, false, true)) {
          torso.add(m); torsoParts.push(m);
        }
      }
      if (wardrobe.tee?.neckline) {
        const trim = E(wardrobe.tee.neckline === 'raglan' ? `raglan_${build}` : 'ringer');
        torso.add(trim); torsoParts.push(trim);
      }
    }
  } else if (role && role !== 'support' && look.garment) {
    garment = P(look.garment === 'hood_tucked' ? 'role_engineer_tucked' : `role_${role}`);
    garment.scale.set(wide, 1, bdepth);
    if (role === 'designer') garment.userData.trail = SCARF_TRAIL;
    torso.add(garment);
    torsoParts.push(garment);
  }
  // A role graphic on the shirt front (the engineer's goes on the hoodie pouch).
  if (!wardrobe && look.print) {
    const targets = [torsoMesh, ...(role === 'engineer' && garment ? [garment] : []), ...(topCloth ? [topCloth] : [])];
    for (const m of printParts(look.print, role, torso, targets, `${build}|${look.garment}|${!!topCloth}`, wScale)) { torso.add(m); torsoParts.push(m); }
  }

  const neck = new THREE.Group();
  neck.position.y = TORSO_H - 0.01;
  neck.rotation.x = -CHIN_UP;
  torso.add(neck);
  const headGroup = new THREE.Group();
  neck.add(headGroup);
  const headParts = [P('head')];
  headGroup.add(headParts[0]);
  const eyes = P('eyes');
  // Where the eyes are in the head's frame (the part is modelled in place), for staging checks.
  eyes.geometry.computeBoundingBox();
  const eyeLocal = eyes.geometry.boundingBox.getCenter(new THREE.Vector3()).add(eyes.position);
  const shine = P('eye_shine');
  // Under a hat only the hair below its edge is drawn; whole styles would push through it.
  const showing = hat ? UNDER_HAT[hairIdx] : hairIdx === BALD ? null : hairPart;
  if (showing) { const h = P(showing); h.userData.trail = hairTrail(showing); headGroup.add(h); headParts.push(h); }
  if (BEARD_PARTS.has(look.face.beard)) { const b = P(`beard_${look.face.beard}`); b.traverse((o) => { if (o.isMesh) o.material = own.beard; }); headGroup.add(b); headParts.push(b); }
  if (acc !== 'none') {
    const a = P(acc === 'glasses' ? FRAME_PARTS[look.frames.shape] : `acc_${look.hat?.part ?? acc}`);
    if (acc === 'glasses') recolor(a, 'plastic_charcoal', look.frames.color);
    // Hats take a shape and colours picked from the person's look, so a row of cap wearers are not clones.
    if (hat) {
      const body = new Set([mat('fabric_teal'), mat('fabric_terracotta')]), trim = mat('fabric_mustard');
      a.traverse((m) => { if (m.isMesh) m.material = body.has(m.material) ? mat(look.hat.color) : m.material === trim ? mat(look.hat.trim) : m.material; });
      if (look.hat.pom) { const p = P('acc_beanie_pom'); headGroup.add(p); headParts.push(p); }
    }
    // Most caps face forward; about one person in four wears theirs backwards.
    if (look.capBack) a.rotateY(Math.PI);
    headGroup.add(a);
    headParts.push(a);
  }
  if (look.ears.kind !== 'none') {
    const e = recolor(P(`ear_${look.ears.kind}`), look.ears.kind === 'aids' ? 'fabric_teal' : 'gold', look.ears.color);
    headGroup.add(e); headParts.push(e);
  }
  if (wardrobe?.glasses) { const glasses = E('glasses'); headGroup.add(glasses); headParts.push(glasses); }
  if (role === 'support') { const h = P('role_support'); headGroup.add(h); headParts.push(h); }

  const arms = [-1, 1].map((sx) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * SHOULDER_X[build], TORSO_H - 0.06, 0);
    const tee = wardrobe?.tee;
    const arm = tee && !tee.longSleeve ? E('tee_arm') : P('arm');
    // A jacket has sleeves of its own colour.
    if (!wardrobe && (role === 'marketer' || role === 'sales')) arm.traverse((o) => { if (o.isMesh && o.material === own.shirt) o.material = roleMat; });
    if (!wardrobe && look.top.cut === 'sleeves') arm.traverse((o) => { if (o.isMesh && o.material === own.shirt) o.material = mat(look.top.trim); });
    const stripes = !wardrobe && look.top.cut === 'stripes' ? recolor(P('sleeve_stripes'), 'paper', look.top.trim) : null;
    if (stripes) shoulder.add(stripes);
    if (tee?.neckline === 'raglan') arm.traverse(o => {
      if (o.isMesh && o.material === own.shirt) o.material = mat(tee.trim);
    });
    const wrist = new THREE.Group();
    wrist.position.y = -0.2;
    const hand = P('hand');
    wrist.add(hand);
    shoulder.add(arm, wrist);
    const cuff = wardrobe ? E('cuff') : null;
    if (cuff && tee) {
      if (tee.neckline === 'ringer') cuff.traverse(o => { if (o.isMesh) o.material = mat(tee.trim); });
      else { cuff.scale.y = 0.45; cuff.position.y = tee.longSleeve ? -0.139 : -0.05; }
    }
    if (cuff) shoulder.add(cuff);
    const pattern = tee?.allOver ? E('pattern_sleeve') : null;
    if (pattern) shoulder.add(pattern);
    torso.add(shoulder);
    return { shoulder, wrist, parts: [arm, hand, ...(stripes ? [stripes] : []), ...(cuff ? [cuff] : []), ...(pattern ? [pattern] : [])] };
  });
  const mug = P('mug');
  mug.position.set(0, -0.06, 0.04);
  if (look.mug) mug.traverse((o) => { if (o.isMesh && o.material === mat('mug')) o.material = mat(look.mug); });
  const mugParent = arms[1].wrist;
  const cup = new THREE.Mesh(CUP_GEO, mat('paper_sheet'));
  cup.position.copy(mug.position);
  // A slice of pizza for 'eat', held like the mug: a flat wedge, crust out.
  const slice = new THREE.Group();
  const cheese = new THREE.Mesh(SLICE_GEO, mat('fabric_mustard'));
  const crust = new THREE.Mesh(CRUST_GEO, mat('wood_honey'));
  crust.position.set(0, 0, 0.055);
  slice.add(cheese, crust);
  slice.position.set(0, -0.07, 0.05);
  slice.rotation.set(0.3, 0, 0);

  const box = new THREE.Mesh(boxGeo, mat('cardboard'));
  // Held out in front of the chest: its back face just clear of the widest build's torso.
  box.position.set(0, TORSO_H * 0.35, 0.31);
  box.castShadow = true;
  const boxParent = torso;

  // The pivots authored clips drive (rig.js bone names).
  const pivots = { body, hips, legL: legs[0], legR: legs[1], torso, head: headGroup, armL: arms[0].shoulder, armR: arms[1].shoulder };
  const pivotList = Object.values(pivots);

  // Bake the rigid parts under each pivot into one mesh (about 10 draws a person, not 20).
  const bm = bakedMaterial();
  const trails = [];
  if (hairTrail(showing)) trails.push(createTrail(headGroup, [0, -0.05, -0.12], 'hair', bm.userData.trail[0].value));
  if (garment?.userData.trail) trails.push(createTrail(torso, [0.04, 0.16, 0.12], 'scarf', bm.userData.trail[1].value));
  const ownSet = new Set(Object.values(own));
  const tintable = (m) => ownSet.has(m);
  const baked = [];
  for (const l of legs) baked.push(bakeParts(l.userData.parts, l, bm, tintable));
  baked.push(bakeParts(torsoParts, torso, bm, tintable));
  baked.push(bakeParts(headParts, headGroup, bm, tintable));
  for (const a of arms) baked.push(bakeParts(a.parts, a.shoulder, bm, tintable));
  ['legL', 'legR', 'torso', 'head', 'armL', 'armR'].forEach((n, i) => { if (baked[i]) baked[i].userData.part = n; });
  // The face: one mesh on the head, its expression blended on the processor (face.js). The per-person
  // tint lives on the material.
  const src = (o) => { const m = o.isMesh ? o.material : o.children.find((c) => c.isMesh)?.material; return { color: m?.color ?? new THREE.Color(0.1, 0.1, 0.1), roughness: m?.roughness, metalness: m?.metalness, tint: m ? tintable(m) : false }; };
  const FACE_GEO = tpl ? faceFor(look, base.skin, base.hair, src(eyes), src(shine), headParts[0].isMesh ? headParts[0] : null) : null;
  const faceMesh = new THREE.Mesh(FACE_GEO ? bakeFace(FACE_GEO, faceWeights('ok')) : new THREE.BufferGeometry(), bm);
  faceMesh.name = 'baked';
  faceMesh.receiveShadow = true;
  faceMesh.userData.noAO = true;
  faceMesh.userData.part = 'face';
  if (FACE_GEO) headGroup.add(faceMesh);
  baked.push(faceMesh);
  const faceW = new Float32Array(MORPHS.length);      // blended weights shown now
  const faceWant = new Float32Array(MORPHS.length);   // the weights being blended toward
  let faceMood = 'ok';
  let faceExpr = null;      // { name, t: seconds left, blend }
  let faceLook = null;      // { target: Object3D | Vector3, t: seconds left }
  let faceTalk = 0;         // mouth opening for speech, 0..1
  const faceDrawn = faceWeights('ok');                // the weights its points were last written with
  const _look = new THREE.Vector3(), _lookHead = new THREE.Vector3();
  function faceName() {
    if (anim === 'facepalm' || anim === 'facepalmsit') return 'burnout';
    return faceExpr?.name ?? faceMood;
  }
  // Blends toward the current expression (plus blink, gaze and talk) and shows it.
  function updateFace(dt, closed) {
    if (!FACE_GEO) return;
    const name = faceName();
    faceWeights(name, faceWant);
    if (closed) closeEyes(faceWant);
    if (faceLook && !closed && !OWN_GAZE.has(name)) {
      const tg = faceLook.target;
      _look.copy(tg.isVector3 ? tg : tg.getWorldPosition(_look));
      headGroup.worldToLocal(_look).sub(eyeLocal);
      const yaw = Math.atan2(_look.x, Math.max(1e-3, _look.z)), pitch = Math.atan2(_look.y, Math.hypot(_look.x, _look.z));
      faceWant[LOOK_X] = Math.max(-1, Math.min(1, yaw / 0.7));
      faceWant[LOOK_UP] = Math.max(0, Math.min(1, pitch / 0.5));
      faceWant[LOOK_DOWN] = Math.max(0, Math.min(1, -pitch / 0.5));
    }
    faceWant[TALK] = Math.max(faceWant[TALK], faceTalk);
    // Blends over time, or with morphs off (Low quality) shows each expression whole.
    if (!faceMorphs) faceW.set(faceWant);
    else {
      const k = 1 - Math.exp(-dt / Math.max(0.02, faceExpr?.blend ?? FACE_BLEND_S) * 3);
      // A blink shuts and reopens in one step, eye shapes with it, so a short blink closes every face fully.
      const snapEyes = closed || eyesShut;
      eyesShut = closed;
      for (let i = 0; i < faceW.length; i++) {
        faceW[i] += (faceWant[i] - faceW[i]) * (i === BLINK || (snapEyes && EYE_IDX.has(i)) ? 1 : k);
        if (Math.abs(faceWant[i] - faceW[i]) < 0.01) faceW[i] = faceWant[i];
      }
    }
    // The points are written only when the face has changed since they last were.
    let moved = false;
    for (let i = 0; i < faceW.length && !moved; i++) moved = faceW[i] !== faceDrawn[i];
    if (moved) { poseFace(faceMesh.geometry, FACE_GEO, faceW); faceDrawn.set(faceW); }
  }
  // Shows an expression for `hold` seconds (Infinity: until cleared with express(null)), blending
  // in and out over `blend` seconds. A name that isn't in EXPRESSIONS clears it.
  function express(name, { hold = 2, blend = FACE_BLEND_S } = {}) {
    faceExpr = name && EXPRESSIONS[name] ? { name, t: hold, blend } : null;
  }
  // The eyes follow a target (an object or a world point) for `hold` seconds; null stops.
  function lookAt(target, { hold = 2 } = {}) { faceLook = target ? { target, t: hold } : null; }
  // Wrists hold nothing once the hands are baked into the arms; only the right one carries the mug.
  arms[0].wrist.removeFromParent();

  // Invisible hit proxy for picking (raycasts ignore visibility, rendering skips it).
  const pickProxy = new THREE.Mesh(pickGeo, new THREE.MeshBasicMaterial());
  pickProxy.visible = false;
  pickProxy.userData.noAO = true;
  root.add(pickProxy);

  const ring = new THREE.Mesh(ringGeo, ringMaterial(role, roleColor));
  ring.position.y = 0.012;
  ring.renderOrder = 1;
  root.add(ring);

  const emote = new THREE.Sprite(emoteMaterial('sparkle'));
  emote.position.y = HEAD_TOP + 0.3;
  emote.center.set(0.5, 0.1);
  emote.visible = false;
  emote.renderOrder = 10;

  let halo = null;

  // Animation state
  let anim = 'idle';
  let rouseTo = false, roused = false, armsClear = false;   // a tired person sat up for somebody (rouse)
  let t = rand() * 10;
  let animT = 0;
  let blinkIn = 2 + rand() * 3;
  let blinkT = 0;
  let blinkHeld = null;   // true or false: the eyes follow setBlink instead of blinking on their own
  let eyesShut = false;   // the eyes were closed last face update
  let rollT = 0;          // seconds into the current eye-roll
  let faceX = 0, faceY = 0, faceZ = 0;   // how far a reaction has moved the head
  let lookX = 0, lookY = 0, lookW = 0, lookV = 0;   // where a lookAt target has the head, how much of it shows, and how fast that grows
  let emoteKind = null;
  let emoteT = 0;
  let tint = 0;
  let mood = 'ok';
  let tired = false, napSide = 1, napHigh = false;
  const cur = { bodyY: 0, bodyZ: 0, pitch: 0, lean: 0, headX: 0, headY: 0, headZ: 0, legL: 0, legR: 0, armLX: 0, armLY: 0, armLZ: 0.1, armRX: 0, armRY: 0, armRZ: -0.1, squash: 1, twist: 0, tip: 0 };
  let passTo = 0, pass = 0;   // which side someone is squeezing past on (1 their left, -1 their right) and how tightly
  let passBowTo = 0, passBow = 0;   // the same in front (up to 1) or behind (down to -1)
  let passLeanTo = 1, passLean = 1;   // how much of the sideways lean there is room for
  let headSteady = false;   // a scene has given them something to face, so a reaction leaves the head be
  const tgt = { ...cur };
  const phase = rand() * Math.PI * 2;

  // Authored clips: when the rig is on and has a clip for this pose, a mixer plays it. The mixer
  // animates a bare proxy of the pivots that is copied onto them each frame (it skips writing
  // values that have not changed since its last write, so it must own what it animates).
  // Switching between a clip and the procedural pose, either way, blends over BLEND_S from the
  // pivots' last transforms, so nothing pops.
  let mixer = null;
  let proxy = null;
  let rigClip = null;
  let rigAction = null;
  let moveSpeed = WALK_CLIP_SPEED;
  let blendT = BLEND_S;
  const snap = pivotList.map(() => ({ q: new THREE.Quaternion(), p: new THREE.Vector3() }));
  const tmpQ = new THREE.Quaternion();
  // Variants the clips do not cover stay procedural: the drooping idle, the tired walk and the turns
  // somebody tired takes at their desk.
  const RIG_PROCEDURAL = { idle: () => tired || mood === 'coasting', walk: () => tired, tired: () => true };
  function rigPose(dt) {
    const clip = (rigEnabled() || ALWAYS_CLIP.test(anim)) && !RIG_PROCEDURAL[anim]?.() ? rigClips()?.get(anim) ?? null : null;
    if (clip !== rigClip) {
      pivotList.forEach((o, i) => { snap[i].q.copy(o.quaternion); snap[i].p.copy(o.position); });
      blendT = 0;
      mixer?.stopAllAction();
      rigClip = clip;
      if (clip) {
        if (!proxy) {
          proxy = new THREE.Group();
          for (const k of Object.keys(pivots)) { const g = new THREE.Group(); g.name = `rig_${k}`; proxy.add(g); }
          mixer = new THREE.AnimationMixer(proxy);
        }
        const a = mixer.clipAction(clip);
        rigAction = a;
        a.play();
        a.time = (phase / (Math.PI * 2)) * clip.duration;
      }
    }
    if (!clip) return false;
    rigAction.timeScale = anim === 'walk' ? Math.min(2.5, Math.max(0.5, moveSpeed / WALK_CLIP_SPEED)) : animRate;
    mixer.update(dt);
    proxy.children.forEach((g, i) => { pivotList[i].quaternion.copy(g.quaternion); });
    body.position.copy(proxy.children[0].position);
    return true;
  }
  function blendIn(dt) {
    if (blendT >= BLEND_S) return;
    blendT += dt;
    const k = Math.min(1, blendT / BLEND_S);
    const e = k * k * (3 - 2 * k);
    pivotList.forEach((o, i) => {
      tmpQ.copy(o.quaternion);
      o.quaternion.slerpQuaternions(snap[i].q, tmpQ, e);
      o.position.lerpVectors(snap[i].p, o.position.clone(), e);
    });
  }

  // Following a target turns the head part of the way, on top of a clip or a procedural pose alike;
  // the eyes do the rest (updateFace).
  function lookPose(dt) {
    const on = faceLook && !HEAD_BUSY.has(anim) && !ALWAYS_CLIP.test(anim) && !OWN_GAZE.has(faceName());
    if (on) {
      const tg = faceLook.target;
      _lookHead.copy(tg.isVector3 ? tg : tg.getWorldPosition(_lookHead));
      headGroup.parent.worldToLocal(_lookHead).sub(headGroup.position);
      const yaw = Math.atan2(_lookHead.x, _lookHead.z), up = Math.atan2(_lookHead.y, Math.hypot(_lookHead.x, _lookHead.z));
      // Something right behind them keeps the side they already turned to.
      const side = Math.abs(yaw) > HEAD_LOOK.behind && lookW > 0.05 ? Math.sign(lookY) || 1 : Math.sign(yaw);
      const y = side * Math.min(HEAD_LOOK.yaw, Math.abs(yaw)), x = -Math.max(0, Math.min(HEAD_LOOK.up, up));
      const k = lookW < 0.02 ? 1 : 1 - Math.exp(-dt * HEAD_LOOK.follow);
      lookY += (y - lookY) * k; lookX += (x - lookX) * k;
    }
    // A critically damped spring, so a turn starts as softly as it ends.
    const to = on ? 1 : 0, off = lookW - to, push = (lookV + HEAD_LOOK.ease * off) * dt, fade = Math.exp(-HEAD_LOOK.ease * dt);
    lookW = to + (off + push) * fade;
    lookV = (lookV - HEAD_LOOK.ease * push) * fade;
    if (!on && lookW < 0.005) { lookW = 0; lookV = 0; return; }
    headGroup.rotation.y += (lookY - headGroup.rotation.y) * lookW;
    headGroup.rotation.x += lookX * lookW;
  }

  // A reaction moves the head too, on top of a clip or a procedural pose alike.
  function facePose(k, dt) {
    let x = 0, y = 0, z = 0;
    // An eye-roll tips the head back and swings it once to the side with the eyes, so it reads from
    // behind a monitor at default zoom.
    rollT = faceName() === 'eyeroll' ? rollT + dt : 0;
    if (rollT > 0) {
      x = -ROLL_HEAD[0] * Math.min(1, rollT / 0.25);
      z = ROLL_HEAD[1] * Math.sin(Math.min(1, rollT / ROLL_SWING_S) * Math.PI);
    }
    const f = faceExpr && !headSteady && HEAD_FREE.has(anim) ? FACE_HEAD[faceExpr.name] : null;
    if (f) {
      x -= f.up;
      z += f.tilt ?? 0;
      if (f.shake) {
        const by = f.shake[1] * Math.sin(t * f.shake[2]);
        if (f.shake[0] === 'headX') x += by; else if (f.shake[0] === 'headY') y += by; else z += by;
      }
    }
    faceX += (x - faceX) * k; faceY += (y - faceY) * k; faceZ += (z - faceZ) * k;
    if (Math.abs(faceX) + Math.abs(faceY) + Math.abs(faceZ) < 0.002) return;
    headGroup.rotation.x += faceX; headGroup.rotation.y += faceY; headGroup.rotation.z += faceZ;
  }

  // Squeezing past someone, on top of a clip or a procedural pose alike: the near shoulder turns
  // back, the body leans away, the near arm tucks in across the front and the head turns to them.
  // Someone passing right behind or in front of a stander has them lean forward or back out of the way.
  function passPose(dt) {
    const on = PASSING.has(anim) && !held ? 1 - Math.exp(-dt * PASS.rate) : 1 - Math.exp(-dt * PASS.offRate);
    pass += ((PASSING.has(anim) && !held ? passTo : 0) - pass) * on;
    passBow += ((PASSING.has(anim) && !held ? passBowTo : 0) - passBow) * on;
    passLean += (passLeanTo - passLean) * on;
    const p = Math.abs(pass);
    if (p < 0.01 && Math.abs(passBow) < 0.01) return;
    torso.rotation.x -= passBow * PASS.bow;
    torso.rotation.y += pass * PASS.twist;
    const roll = pass * PASS.roll * passLean;
    torso.rotation.z += roll;
    // The head stays more upright than the body, so the face still shows.
    headGroup.rotation.z -= roll * PASS.level;
    if (!faceLook) headGroup.rotation.y += pass * PASS.look;
    const near = arms[pass > 0 ? 1 : 0].shoulder.rotation;
    near.x += (PASS.armX - near.x) * p;
    near.z += (PASS.armZ * -Math.sign(pass) - near.z) * p;
  }

  function pose(dt) {
    const s = Math.sin;
    Object.assign(tgt, { bodyY: 0, bodyZ: 0, pitch: 0, lean: 0, headX: 0, headY: 0, headZ: 0, legL: 0, legR: 0, armLX: 0, armLY: 0, armLZ: 0.12, armRX: 0, armRY: 0, armRZ: -0.12, squash: 1, twist: 0, tip: 0 });
    const seated = SEATED.has(anim);
    if (seated) {
      tgt.bodyY = SEAT_HIP_Y - HIP_Y;
      tgt.legL = tgt.legR = -1.45;
    }
    switch (anim) {
      case 'dilemma': {
        // Torn between two things: the head swings from one side to the other and lingers on each,
        // a hand hovers up in front as if about to press something and keeps not pressing it, and
        // the other hand grips the hem.
        const look = Math.tanh(3 * s(t * DILEMMA.lookRate + phase));
        tgt.headY = look * DILEMMA.look;
        tgt.headZ = -look * 0.08;
        tgt.headX = 0.05;
        tgt.twist = look * 0.12;
        tgt.bodyZ = look * DILEMMA.sway;
        tgt.armRX = DILEMMA.handUp + s(t * DILEMMA.hoverRate) * DILEMMA.hover;
        tgt.armRZ = -0.45;
        tgt.armLX = -0.25;
        tgt.armLZ = 0.22;
        tgt.bodyY = Math.abs(s(t * 4 + phase)) * 0.006;
        break;
      }
      case 'fidget':
        // Standing, nervous: hands wrung together in front, a quick shallow bob, the head held still
        // and a little down, so where they look stays where they were turned.
        tgt.bodyY = Math.abs(s(t * 5 + phase)) * 0.008;
        tgt.headX = 0.08;
        tgt.armLX = tgt.armRX = -0.5;
        tgt.armLZ = 0.32 + s(t * 6) * 0.04;
        tgt.armRZ = -0.32 - s(t * 6) * 0.04;
        break;
      case 'idle':
        tgt.bodyY = s(t * 2.2 + phase) * 0.006;
        tgt.headZ = s(t * 0.7 + phase) * 0.06;
        tgt.armLX = s(t * 1.1) * 0.05;
        tgt.armRX = -s(t * 1.1) * 0.05;
        break;
      case 'typing': {
        tgt.lean = 0.18;
        tgt.headX = 0.12 + s(t * 1.3 + phase) * 0.04;
        tgt.armLX = tgt.armRX = TYPE_REACH - 0.18;
        tgt.armLZ = 0.18; tgt.armRZ = -0.18;
        // Fingers tap: the hands lift off the keys and come back down, never below them.
        tgt.armLX -= Math.abs(s(t * 22)) * 0.06;
        tgt.armRX -= Math.abs(s(t * 22 + 2)) * 0.06;
        tgt.bodyY += Math.abs(s(t * 11)) * 0.004;
        break;
      }
      case 'slumped':
        // Leaning poses sit back in the chair so the torso stays clear of the desk edge.
        tgt.bodyZ = -0.06;
        tgt.lean = 0.37;
        tgt.headX = 0.5 + s(t * 0.6 + phase) * 0.05;
        tgt.headZ = 0.12;
        // Arm angles are relative to the leaning torso: hands rest on the keys, typing slowly.
        tgt.armLX = tgt.armRX = TYPE_REACH - 0.37 - 0.22;
        tgt.armLZ = 0.22; tgt.armRZ = -0.22;
        tgt.armLX -= Math.abs(s(t * 5)) * 0.05;
        tgt.bodyY -= 0.015;
        break;
      case 'burnout': {
        const sigh = Math.max(0, s(t * 1.4 + phase)) ** 6;
        tgt.bodyZ = -0.15;
        tgt.lean = 0.45 - sigh * 0.16;
        tgt.headX = 0.45;
        tgt.headZ = 0.35;
        // Head down on folded arms that lie on the desk.
        tgt.armLX = tgt.armRX = -2.6;
        tgt.armLZ = 0.55; tgt.armRZ = -0.55;
        tgt.bodyY -= 0.02 - sigh * 0.03;
        break;
      }
      case 'walk':
      case 'run': {
        const run = anim === 'run';
        const f = run ? 13 : tired ? 6 : 8;
        const a = run ? 0.75 : 0.45;
        tgt.legL = s(t * f) * a;
        tgt.legR = -s(t * f) * a;
        tgt.armLX = -s(t * f) * a * 0.9;
        tgt.armRX = s(t * f) * a * 0.9;
        tgt.bodyY = Math.abs(s(t * f)) * (run ? 0.05 : 0.025);
        tgt.lean = run ? 0.22 : tired ? 0.2 : 0.04;
        if (tired && !run) { tgt.headX = 0.25; tgt.armLZ = 0.05; tgt.armRZ = -0.05; }
        tgt.twist = s(t * f) * 0.08;
        break;
      }
      case 'push':
      case 'pushsit': {
        // The big button: the hand goes up beside the head, hangs there, and comes down on it and stays.
        // Sitting, the other hand stays on the keyboard.
        const down = animT >= PUSH.drop, [x, z] = down ? PUSH.on : PUSH.up;
        const rest = anim === 'push' ? [0.1, 0.12] : [TYPE_REACH - (down ? PUSH.lean : 0.02), 0.18];
        tgt.lean = down ? PUSH.lean : 0.02;
        tgt.headX = down ? 0.2 : -0.02;
        tgt.bodyY += down ? -0.01 : 0.012;
        if (gestureSide > 0) {
          tgt.armLX = x; tgt.armLZ = -z;
          tgt.armRX = rest[0]; tgt.armRZ = -rest[1];
        } else {
          tgt.armRX = x; tgt.armRZ = z;
          tgt.armLX = rest[0]; tgt.armLZ = rest[1];
        }
        break;
      }
      case 'growthpump':
      case 'growthpumpsit': {
        // A cheer: both arms swing up sideways over the head (as a celebration's do, clear of the desk
        // in front), pumping, the chin lifted; standing, with a hop.
        const pump = s(animT * GROWTH.pumpRate) * GROWTH.pumpSwing;
        tgt.armRZ = GROWTH.standAngle + pump;
        tgt.armLZ = -GROWTH.standAngle - pump;
        if (!seated) tgt.bodyY += Math.max(0, s(animT * GROWTH.pumpRate)) * GROWTH.pumpHop;
        tgt.headX = -GROWTH.pumpLift;
        break;
      }
      case 'deal':
      case 'dealsit': {
        // A closed deal: the camera-side arm up and out with the shoulder lifted, ringing the deal bell
        // (syncBell) above the head, a bounce in the chair, the chin up; seated, the other hand stays
        // on the keys.
        const pump = s(animT * DEAL.pumpRate);
        const up = DEAL_POSE[0] + pump * DEAL_POSE[2];
        tgt.bodyY += Math.max(0, pump) * DEAL_POSE[4];
        if (gestureSide > 0) {
          tgt.armLZ = -up; tgt.armLX = DEAL_POSE[1]; tgt.armLY = DEAL_POSE[5];
          if (seated) { tgt.armRX = TYPE_REACH - 0.1; tgt.armRZ = -0.18; }
        } else {
          tgt.armRZ = up; tgt.armRX = DEAL_POSE[1]; tgt.armRY = DEAL_POSE[5];
          if (seated) { tgt.armLX = TYPE_REACH - 0.1; tgt.armLZ = 0.18; }
        }
        if (seated) tgt.lean = 0.1;
        tgt.headX = -DEAL_POSE[3];
        break;
      }
      case 'growthclap':
      case 'growthclapsit': {
        const clap = GROWTH.clapAngle + s(animT * GROWTH.clapRate) * GROWTH.clapSwing;
        tgt.armLX = tgt.armRX = -GROWTH.clapReach;
        tgt.armLZ = clap; tgt.armRZ = -clap;
        break;
      }
      case 'celebrate': {
        const j = Math.max(0, s(t * 7));
        tgt.bodyY = j * 0.22;
        tgt.squash = j > 0.02 ? 1 + j * 0.06 : 0.9;
        tgt.armLZ = -2.7 + s(t * 14) * 0.15;
        tgt.armRZ = 2.7 - s(t * 14) * 0.15;
        tgt.headX = -0.15;
        break;
      }
      case 'sip':
      case 'cupsip': {
        const cyc = (t % 4) / 4;
        const up = cyc < 0.45 ? Math.sin((cyc / 0.45) * Math.PI) : 0;
        // Someone with a beard or a headscarf to clear stops a little lower and further out.
        const by = Math.max(SIP_BEARD[look.face.beard] ?? 0, hairIdx === HEADSCARF ? SIP_WIDE.scarf : 0);
        tgt.armRX = -0.6 - up * (1.4 + by * SIP_WIDE.lift);
        // Between sips the mug rests out from the belly; it crosses in only on the way to the mouth.
        tgt.armRZ = 0.05 - up * (0.5 - by * SIP_WIDE.out);
        tgt.headX = -up * 0.25;
        tgt.bodyY = s(t * 2.2 + phase) * 0.006;
        break;
      }
      case 'eat': {
        // Quicker bites than a sip, with a small chew between them.
        const cyc = (t % 2.4) / 2.4;
        const up = cyc < 0.4 ? Math.sin((cyc / 0.4) * Math.PI) : 0;
        tgt.armRX = -0.7 - up * 1.3;
        tgt.armRZ = -0.25 - up * 0.2;
        tgt.headX = -up * 0.2 + (cyc > 0.4 ? Math.abs(s(t * 9)) * 0.03 : 0);
        tgt.bodyY = s(t * 2.2 + phase) * 0.006;
        break;
      }
      case 'pet':
        tgt.lean = 0.08;
        tgt.headX = 0.05;
        tgt.armLX = -0.4;
        break;
      case 'peer':
        // Crouched over something on the floor, hands on knees, the head up enough to show the face.
        tgt.bodyY = -0.12;
        tgt.lean = 0.42;
        tgt.headX = 0.08 + s(t * 1.3 + phase) * 0.05;
        tgt.headZ = s(t * 0.9) * 0.12;
        tgt.legL = -0.5; tgt.legR = -0.5;
        tgt.armLX = tgt.armRX = -0.55;
        tgt.armLZ = 0.18; tgt.armRZ = -0.18;
        break;
      case 'shoulder':
      case 'shoulderwalk':
        // Something heavy resting on the right shoulder: the hand at the shoulder, the load behind.
        tgt.armRX = -1.8; tgt.armRZ = -0.45;
        tgt.headX = CHIN_UP - 0.05;
        tgt.bodyY = s(t * 2.2 + phase) * 0.006;
        if (anim === 'shoulderwalk') {
          tgt.legL = Math.sin(t * 7) * 0.4; tgt.legR = -Math.sin(t * 7) * 0.4;
          tgt.armLX = -Math.sin(t * 7) * 0.3;
          tgt.bodyY = Math.abs(Math.sin(t * 7)) * 0.02;
        }
        break;
      case 'swing': {
        // Wind up overhead, then bring it down hard, once a second, the first blow 0.6 s after it starts.
        const cyc = (animT % 1.1) / 1.1;
        const down = cyc < 0.55 ? cyc / 0.55 : cyc < 0.7 ? 1 : 1 - (cyc - 0.7) / 0.3;
        const e = down * down;
        tgt.armRX = tgt.armLX = -3.0 + e * 2.3;
        tgt.armRZ = -0.1; tgt.armLZ = 0.1;
        tgt.lean = -0.12 + e * 0.4;
        tgt.bodyY = -e * 0.03;
        break;
      }
      case 'hurlspin':
        // Turning on the spot with something heavy held out in front: feet braced wide, leaning
        // back against its pull.
        tgt.legL = 0.32; tgt.legR = -0.28;
        tgt.lean = -0.22; tgt.bodyY = -0.025;
        tgt.headX = -0.08;
        break;
      case 'hurlthrow': {
        // Just let go: arms flung forward and up after it, chest following through, then easing back.
        const k = Math.min(1, animT / 0.18), back = Math.min(1, Math.max(0, (animT - 0.6) / 0.6));
        tgt.armLX = tgt.armRX = -1.2 - k * 1.2 + back * 1.2;
        tgt.armLZ = 0.25; tgt.armRZ = -0.25;
        tgt.lean = 0.3 * k - back * 0.2;
        tgt.legL = 0.4 - back * 0.3; tgt.legR = -0.2 + back * 0.1;
        break;
      }
      case 'slap': {
        // One firm open-handed slap across something at chest height in front (the office robot's
        // head): the right hand winds up out to the side, sweeps across at SLAP_AT seconds, holds,
        // and comes back down.
        const w = Math.min(1, animT / SLAP_AT), wu = w * w * (3 - 2 * w);
        const hit = Math.min(1, Math.max(0, (animT - SLAP_AT) / 0.12));
        const back = Math.min(1, Math.max(0, (animT - SLAP_AT - 0.45) / 0.4));
        tgt.armRX = -1.2 - wu * 1.1 + hit * 0.6 + back * 1.6;
        tgt.armRZ = -0.12 + wu * 1.12 - hit * 1.5 + back * 0.5;
        tgt.twist = -wu * 0.2 + hit * 0.35 - back * 0.15;
        tgt.lean = 0.04 + hit * 0.1 - back * 0.1;
        tgt.headX = 0.08 + CHIN_UP;
        break;
      }
      case 'batswing': {
        // Two-handed overhead, brought down onto something at waist height in front: the stroke ends
        // with the arms just below level, so what they hold lands flat on its top. One blow a second,
        // the first 0.6 s after it starts.
        const cyc = (animT % 1.1) / 1.1;
        const down = cyc < 0.55 ? cyc / 0.55 : cyc < 0.7 ? 1 : 1 - (cyc - 0.7) / 0.3;
        const e = down * down;
        tgt.armRX = tgt.armLX = BAT_SWING[0] + e * (BAT_SWING[1] - BAT_SWING[0]);
        // The hands part at the top, either side of the head, and meet again on the blow.
        tgt.armRZ = BAT_SWING[3] + e * (BAT_SWING[4] - BAT_SWING[3]); tgt.armLZ = -tgt.armRZ;
        tgt.lean = BAT_SWING[2] + e * 0.3;
        // Eyes on the target through the whole stroke, against the body's lean.
        tgt.headX = CHIN_UP + 0.3 - e * 0.18;
        tgt.bodyY = -e * 0.03;
        break;
      }
      case 'hide': {
        // Crouched low behind cover, hands on it; now and then a peek up and out to one side, then
        // back down.
        const cyc = ((t + phase) % 3.4) / 3.4;
        const k = cyc < 0.45 ? 0 : cyc < 0.55 ? (cyc - 0.45) / 0.1 : cyc < 0.8 ? 1 : cyc < 0.9 ? 1 - (cyc - 0.8) / 0.1 : 0;
        const peek = k * k * (3 - 2 * k);
        tgt.bodyY = -0.3 + peek * 0.12;
        tgt.legL = tgt.legR = -1.2 + peek * 0.35;
        tgt.lean = 0.3 - peek * 0.15;
        tgt.headX = -0.2 - peek * 0.15;
        tgt.headZ = peek * 0.35;
        tgt.armLX = tgt.armRX = -1.2;
        tgt.armLZ = 0.25; tgt.armRZ = -0.25;
        break;
      }
      case 'flinch':
        // Caught out: ducking down, hands up at the face.
        tgt.bodyY = -0.26;
        tgt.legL = tgt.legR = -1.0;
        tgt.lean = -0.2;
        tgt.headX = 0.3;
        tgt.armLX = tgt.armRX = -2.3;
        tgt.armLZ = 0.4; tgt.armRZ = -0.4;
        break;
      case 'cower': {
        // Dropped to the knees, bent over, the hands up at the head, trembling.
        const shake = s(t * 34 + phase) * 0.014;
        tgt.bodyY = -0.23;
        tgt.legL = tgt.legR = 1.76;
        tgt.lean = 0.3;
        tgt.headX = 0.02 + shake;
        tgt.headZ = shake;
        tgt.armLX = tgt.armRX = -2.75 + shake;
        tgt.armLZ = -0.12; tgt.armRZ = 0.12;
        break;
      }
      case 'pointscreen': {
        // Leaning over someone's shoulder, jabbing a finger at their screen; the other hand on the hip.
        const jab = Math.max(0, s(t * 5.5 + phase));
        tgt.lean = 0.28;
        tgt.headX = 0.2;
        tgt.armRX = -1.3 - jab * 0.12;
        tgt.armRZ = 0.05;
        tgt.armLX = -0.2; tgt.armLZ = -0.55;
        tgt.bodyY = s(t * 2.2 + phase) * 0.006;
        break;
      }
      case 'sigh': {
        // Seated, a long breath out: shoulders drop and the head sinks, then comes back up.
        const cyc = (t % 3.2) / 3.2;
        const b = Math.sin(Math.min(1, cyc / 0.6) * Math.PI);
        tgt.lean = 0.2 + b * 0.12;
        tgt.headX = 0.2 + b * 0.35;
        tgt.headZ = -0.25;
        tgt.armLX = tgt.armRX = TYPE_REACH - 0.2 - b * 0.15;
        tgt.armLZ = 0.2; tgt.armRZ = -0.2;
        tgt.bodyY -= b * 0.01;
        break;
      }
      case 'despair':
        // Standing, both arms flung up in a V, head back then down, rocking: bad news. Hands on the
        // head would hide behind the chibi head; a V shows from any angle.
        tgt.armLX = tgt.armRX = -0.3;
        tgt.armLZ = -2.3 - s(t * 2.2 + phase) * 0.2; tgt.armRZ = 2.3 + s(t * 2.2 + phase) * 0.2;
        tgt.headX = 0.3 + s(t * 1.6 + phase) * 0.1;
        tgt.headZ = s(t * 1.1 + phase) * 0.26;
        tgt.lean = 0.08;
        tgt.bodyY = s(t * 1.6 + phase) * 0.006;
        break;
      case 'readpaper':
      case 'readpapersit':
        // A sheet held low in both hands and tipped up toward the face, head bent to read it.
        tgt.armLX = tgt.armRX = seated ? -2.25 : -2;
        tgt.armLZ = 0.15; tgt.armRZ = -0.15;
        tgt.headX = 0.34 +s(t * 0.9 + phase) * 0.03;
        tgt.lean = 0.02;
        break;
      case 'showplate':
        // Standing tall with a nameplate held out in both hands, for whoever is looking.
        tgt.armLX = tgt.armRX = -1.2;
        tgt.armLZ = 0.05; tgt.armRZ = -0.05;
        tgt.headX = -0.06;
        tgt.headZ = s(t * 2 + phase) * 0.07;
        tgt.bodyY = Math.abs(s(t * 4)) * 0.008;
        break;
      case 'putplate':
        // Both hands up and over the desk with it.
        tgt.armLX = tgt.armRX = -2.2;
        tgt.armLZ = 0.15; tgt.armRZ = -0.15;
        tgt.lean = 0.2;
        tgt.headX = -0.1;
        break;
      case 'holdcheck':
      case 'holdcheckwalk':
      case 'bouncecheck':
        // Both hands on the top edge of something wide held up in front, the face over it (million.js):
        // still, walking with it, and bouncing it up and down with a hop.
        tgt.armLX = tgt.armRX = -1.95;
        tgt.armLZ = -0.15; tgt.armRZ = 0.15;
        tgt.headX = -0.12;
        if (anim === 'holdcheckwalk') {
          tgt.legL = s(t * 8) * 0.4; tgt.legR = -s(t * 8) * 0.4;
          tgt.bodyY = Math.abs(s(t * 8)) * 0.02;
        } else if (anim === 'bouncecheck') {
          const up = Math.max(0, s(animT * 7));
          tgt.bodyY = up * 0.12;
          tgt.armLX = tgt.armRX = -1.95 - up * 0.35;
          tgt.headX = -0.18;
        }
        break;
      case 'slump':
        // Standing, deflated: shoulders forward, head hanging, arms dangling.
        // Head hangs only a little, so the camera still sees the face.
        tgt.lean = 0.18;
        tgt.headX = 0.18 + s(t * 1.2 + phase) * 0.05;
        tgt.headZ = 0.15;
        tgt.bodyY = -0.035;
        tgt.armLX = tgt.armRX = 0.25;
        tgt.armLZ = -0.05; tgt.armRZ = 0.05;
        break;
      case 'fanfrantic': {
        // Fanning fumes away in a hurry: both hands up in front, flapping fast and small, leaning back
        // with the head turned away. Speed is what separates it from a wave.
        const f = s(t * 26);
        // One hand flaps up by the face, the other out toward the fumes, so both show.
        tgt.armLX = -2.1 + f * 0.3; tgt.armRX = -1.4 - f * 0.25;
        tgt.armLZ = -0.75 + f * 0.25; tgt.armRZ = 0.5 + f * 0.3;
        tgt.lean = -0.22;
        tgt.headX = CHIN_UP - 0.18;
        tgt.headZ = 0.45;
        tgt.bodyY = Math.abs(s(t * 13)) * 0.012;
        break;
      }
      case 'fan':
        // Waving something away from the face with one hand, leaning back from it.
        // A big sweep out to the side and back, so it reads from any angle.
        tgt.armRX = -0.5;
        tgt.armRZ = 2.2 + s(t * 7) * 0.45;
        tgt.armLX = -0.6; tgt.armLZ = -0.4;
        tgt.lean = -0.1;
        tgt.headX = -0.1; tgt.headZ = 0.2;
        break;
      case 'clapoff': {
        // Two claps up beside the face, as for a lamp that listens: CLAP_OFF.at seconds in, and again.
        const near = Math.max(...CLAP_OFF.at.map((k) => Math.exp(-(((animT - k) / 0.08) ** 2))));
        tgt.armLX = tgt.armRX = -CLAP_OFF.reach;
        tgt.armLZ = CLAP_OFF.open + (CLAP_OFF.shut - CLAP_OFF.open) * near; tgt.armRZ = -tgt.armLZ;
        tgt.headX = -0.08; tgt.bodyY = near * 0.015;
        break;
      }
      case 'lookoutl': case 'lookoutr': {
        // Looking out over something, a flat hand (the left or the right) over the eyes against the light.
        const [x, y, z] = LOOKOUT;
        if (anim === 'lookoutr') { tgt.armRX = x; tgt.armRY = y; tgt.armRZ = z; tgt.armLX = -0.1; tgt.armLZ = 0.14; } else { tgt.armLX = x; tgt.armLY = y; tgt.armLZ = -z; tgt.armRX = -0.1; tgt.armRZ = -0.14; }
        tgt.lean = 0.1;
        tgt.headX = -0.06; tgt.headY = s(t * 1.7) * 0.12;
        break;
      }
      case 'carryhold':
        // Standing with something held low in front in both arms (the walking version is 'carry').
        tgt.armLX = tgt.armRX = -1.05;
        tgt.armLZ = 0.35; tgt.armRZ = -0.35;
        tgt.lean = 0.06;
        tgt.bodyY = s(t * 2.2 + phase) * 0.006;
        break;
      case 'holddip':
        // The same with the knees bent, about to jump.
        tgt.armLX = tgt.armRX = -0.85;
        tgt.armLZ = 0.35; tgt.armRZ = -0.35;
        tgt.lean = 0.2;
        tgt.headX = -0.3;
        tgt.squash = 0.84;
        break;
      case 'hoistl': case 'hoistr': {
        // As high as one arm goes, out beside the head, with something on the palm; the feet are off the
        // floor and kick. The other arm is out for balance.
        const left = anim === 'hoistl', kick = s(t * 11);
        if (left) { tgt.armLX = HOIST[0]; tgt.armLZ = -HOIST[1]; tgt.armRX = -0.5; tgt.armRZ = 0.5; }
        else { tgt.armRX = HOIST[0]; tgt.armRZ = HOIST[1]; tgt.armLX = -0.5; tgt.armLZ = -0.5; }
        tgt.legL = kick * 0.45; tgt.legR = -kick * 0.45;
        tgt.headX = -0.16; tgt.headZ = left ? -0.1 : 0.1;
        tgt.squash = 1.05;
        break;
      }
      case 'boost':
        // Holding somebody up in front, with all their strength.
        tgt.armLX = tgt.armRX = -1.75;
        tgt.armLZ = 0.12; tgt.armRZ = -0.12;
        tgt.lean = -0.1;
        tgt.headX = -0.06; tgt.headZ = s(t * 23) * 0.025;
        tgt.bodyY = s(t * 31) * 0.004;
        tgt.legL = -0.18; tgt.legR = 0.18;
        break;
      case 'facepalm': case 'facepalmsit': {
        // The palm covers the camera-side eye and brow, in front of the face, with the head bowed into it.
        const sit = anim === 'facepalmsit';
        const [ax, ay, az0, bow, lean] = sit ? PALM_SIT : PALM_STAND;
        // Wider shoulders start the arm further out, so the spread brings the palm back to the same eye.
        const az = az0 + PALM_BUILD_K * (Math.abs(arms[0].shoulder.position.x) - PALM_SHOULDER_REF);
        tgt.lean = lean;
        tgt.headX = bow + s(t * 1.2 + phase) * 0.03;
        const hz = 0.15 + s(t * 0.8) * 0.04;
        if (gestureSide > 0) {
          tgt.headZ = hz;
          tgt.armLX = ax; tgt.armLY = ay; tgt.armLZ = az;
          tgt.armRX = -0.35; tgt.armRZ = -0.08;
        } else {
          tgt.headZ = -hz;
          tgt.armRX = ax; tgt.armRY = ay; tgt.armRZ = -az;
          tgt.armLX = -0.35; tgt.armLZ = 0.08;
        }
        break;
      }
      case 'recoil':
        // Seated, pushed back from the desk by what is on the screen: lean back, hands half up.
        tgt.bodyZ = -0.08;
        tgt.lean = -0.14;
        tgt.headX = -0.22;
        tgt.headZ = s(t * 3 + phase) * 0.08;
        tgt.armLX = tgt.armRX = -0.95;
        tgt.armLZ = 0.32; tgt.armRZ = -0.32;
        break;
      case 'bring':       // the same with something other than the box
      case 'carry': {
        const f = 7;
        tgt.legL = Math.sin(t * f) * 0.4;
        tgt.legR = -Math.sin(t * f) * 0.4;
        tgt.armLX = tgt.armRX = -1.05;
        tgt.armLZ = 0.35; tgt.armRZ = -0.35;
        tgt.bodyY = Math.abs(Math.sin(t * f)) * 0.02;
        tgt.lean = 0.06;
        break;
      }
      case 'lie': {
        // Flat on the back, centered on the spot; a slow breathing rise.
        tgt.pitch = -Math.PI / 2;
        tgt.bodyZ = 0.5;
        tgt.bodyY = 0.1 + s(t * 1.2 + phase) * 0.008;
        tgt.armLZ = 0.25; tgt.armRZ = -0.25;
        tgt.headZ = 0.25;
        break;
      }
      case 'tired':
        // Slumping again waits for the turn on one elbow, which is the shortest way down from there.
        if (rouseTo) roused = true; else if (roused && tiredTurn(t, phase).turn === 'prop') roused = false;
        armsClear = roused && rousedPose(tgt, cur, TYPE_REACH);
        if (!roused) tiredPose(tgt, t, phase, TYPE_REACH);
        break;
      case 'desknap': {
        // A short nap on folded arms, gently breathing: sat back like burnout so the head rests on
        // the arms on the desk rather than in it.
        tgt.bodyZ = -0.12;
        // The arms fold on the desk first and the body follows them down.
        const folded = Math.max(cur.armLX, cur.armRX) < -2;
        tgt.lean = !folded ? 0.2 : napHigh ? NAP_HIGH.lean : 0.55;
        tgt.headX = napHigh ? NAP_HIGH.headX : 0.42;
        tgt.headZ = 0.45 * napSide;
        tgt.armLX = tgt.armRX = napHigh ? NAP_HIGH.arm : -2.6;
        tgt.armLZ = 0.6; tgt.armRZ = -0.6;
        tgt.bodyY -= 0.02 - s(t * 1.1 + phase) * 0.006;
        break;
      }
      case 'point':
        tgt.armRX = -1.85; tgt.armRZ = -0.12;
        tgt.lean = 0.06;
        tgt.headX = -0.05;
        break;
      case 'rackfix': {
        // Working a rack's console standing up: both hands tapping at chest height, the head
        // glancing up at the lights now and then.
        const tap = s(t * 9 + phase), up = Math.max(0, s(t * 0.7 + phase) - 0.4) / 0.6;
        tgt.lean = 0.1;
        tgt.armLX = -1.2 + Math.max(0, tap) * 0.12;
        tgt.armRX = -1.2 + Math.max(0, -tap) * 0.12;
        tgt.armLZ = 0.24; tgt.armRZ = -0.24;
        tgt.headX = 0.1 - up * 0.3;
        tgt.bodyY = s(t * 2.2 + phase) * 0.005;
        break;
      }
      case 'press':
        // Both hands up against the glass.
        tgt.armLX = tgt.armRX = -1.55;
        tgt.armLZ = 0.4; tgt.armRZ = -0.4;
        tgt.lean = 0.14;
        break;
      case 'whisper':
        tgt.lean = 0.12;
        tgt.headZ = 0.32;
        tgt.armRX = -1.25; tgt.armRZ = -0.7;
        break;
      case 'shake':
        tgt.headZ = s(t * 7) * 0.22;
        tgt.headX = 0.12;
        tgt.armLZ = 0.05; tgt.armRZ = -0.05;
        break;
      case 'headshake': {
        // No use: two turns of the head each way with both hands open, then the shoulders drop.
        const k = Math.min(1, Math.max(0, (animT - HEADSHAKE.s) / 0.3));
        tgt.headY = k < 1 ? s(animT * Math.PI * 4 / HEADSHAKE.s) * HEADSHAKE.turn * (1 - k) : 0;
        tgt.headX = 0.05 + 0.2 * k;
        tgt.lean = 0.05 * k;
        tgt.armLX = tgt.armRX = -0.55 + 0.35 * k;
        tgt.armRZ = 0.85 - 0.75 * k; tgt.armLZ = -tgt.armRZ;
        break;
      }
      case 'gotit': {
        // All is well: a fist comes up beside the head with two nods.
        const up = Math.min(1, animT / 0.2);
        tgt.armRX = -0.5 * up; tgt.armRZ = 2.2 * up + s(Math.min(animT, 0.9) * Math.PI * 4 / 0.9) * 0.18;
        tgt.headX = -0.06 + Math.max(0, s(Math.min(animT, 0.9) * Math.PI * 4 / 0.9)) * 0.38;
        tgt.armLX = -0.15; tgt.armLZ = 0.2;
        break;
      }
      case 'nap':
        // Lying on the back, the upper body inclined so the head rests up on an armrest.
        tgt.pitch = -Math.PI / 2 + 0.3;
        tgt.bodyZ = 0.5;
        tgt.bodyY = 0.1 + s(t * 1.2 + phase) * 0.006;
        tgt.headX = 0.3;
        tgt.armLZ = 0.35; tgt.armRZ = -0.35;
        tgt.armLX = -0.3; tgt.armRX = -0.3;
        break;
      case 'sit':
        tgt.lean = -0.18;
        tgt.headX = CHIN_UP;
        tgt.headZ = s(t * 0.5 + phase) * 0.08;
        tgt.armLX = tgt.armRX = -0.5;
        tgt.armLZ = 0.3; tgt.armRZ = -0.3;
        break;
      case 'sprawl':
        tgt.bodyY = 0.24 - HIP_Y;
        tgt.lean = -0.55;
        tgt.legL = -1.1; tgt.legR = -0.95;
        tgt.armLZ = 1.25; tgt.armRZ = -1.25;
        tgt.headX = -0.2 + s(t * 0.8 + phase) * 0.04;
        break;
      case 'play': {
        tgt.lean = 0.12;
        tgt.headX = 0.1;
        tgt.armLX = -1.15 + s(t * 17) * 0.1;
        tgt.armRX = -1.15 + s(t * 13 + 1) * 0.12;
        tgt.armLZ = 0.2; tgt.armRZ = -0.2;
        tgt.twist = s(t * 3 + phase) * 0.06;
        tgt.bodyY = Math.abs(s(t * 6)) * 0.01;
        break;
      }
      case 'playsit':
        tgt.lean = 0.1;
        tgt.headX = -0.05;
        tgt.armLX = -1.2 + s(t * 17) * 0.1;
        tgt.armRX = -1.2 + s(t * 13 + 1) * 0.12;
        tgt.armLZ = 0.2; tgt.armRZ = -0.2;
        tgt.twist = s(t * 3 + phase) * 0.05;
        break;
      case 'gamesit': {
        // Playing a game at the desk: leaning in, head forward, one hand tapping the keys and the
        // other out on the mouse, nudging it about.
        const [lean, head, reach, keysZ, mouseX, mouseZ] = GAME_SIT;
        tgt.lean = lean;
        tgt.headX = head + s(t * 0.9 + phase) * 0.03;
        tgt.armRX = TYPE_REACH - lean + Math.abs(s(t * 14)) * -0.05;
        tgt.armRZ = -keysZ;
        tgt.armLX = TYPE_REACH - lean + reach + mouseX + s(t * 3.1 + phase) * 0.03;
        tgt.armLZ = mouseZ + s(t * 2.3 + phase) * 0.04;
        tgt.twist = s(t * 1.7 + phase) * 0.03;
        break;
      }
      case 'gamestare': {
        // Burnt out in front of the game: sat back a little, hands resting on keys and mouse, still.
        const [, , reach, keysZ, mouseX, mouseZ] = GAME_SIT;
        const lean = GAME_STARE_LEAN;
        tgt.lean = lean;
        tgt.headX = 0.04;
        tgt.armRX = TYPE_REACH - lean;
        tgt.armRZ = -keysZ;
        tgt.armLX = TYPE_REACH - lean + reach + mouseX;
        tgt.armLZ = mouseZ;
        break;
      }
      case 'read':
        tgt.lean = -0.1;
        tgt.headX = 0.35 + s(t * 0.3 + phase) * 0.04;
        tgt.armLX = tgt.armRX = -0.95;
        tgt.armLZ = 0.35; tgt.armRZ = -0.35;
        break;
      // At a desk, a book held up in both hands (training-props.js), read from page to page.
      case 'study':
      case 'studyup':
        tgt.lean = 0.02;
        tgt.headX = 0.24 + s(t * 0.9 + phase) * 0.03;
        tgt.headY = s(t * 1.8 + phase) * 0.09;
        tgt.armLX = tgt.armRX = -1.05;
        tgt.armLZ = 0.2; tgt.armRZ = -0.2;
        break;
      case 'paddle': {
        const sw = s(t * 6.5 + phase);
        tgt.armRX = -0.9 + sw * 0.6;
        tgt.armRZ = -0.1 - sw * 0.25;
        tgt.armLX = -0.4;
        tgt.twist = sw * 0.28;
        tgt.lean = 0.1;
        tgt.bodyY = Math.abs(s(t * 6.5)) * 0.03;
        tgt.legL = s(t * 6.5) * 0.15; tgt.legR = -s(t * 6.5) * 0.15;
        break;
      }
      case 'browse': {
        const reach = Math.max(0, s(t * 0.7 + phase));
        tgt.armRX = -1.0 - reach * 1.1;
        tgt.armLX = -0.7;
        tgt.headX = 0.2 - reach * 0.45;
        tgt.headZ = s(t * 0.4) * 0.12;
        break;
      }
      // At the fridge (fridge.js): a hand on the handle, weight back; the same hand pushing it shut; the
      // long look, one hand up on the door, the head going from shelf to shelf; and a hand going in.
      case 'fridgepull':
        tgt.armRX = -1.45; tgt.armRZ = -0.1;
        tgt.lean = -0.1;
        tgt.headX = 0.05;
        break;
      case 'fridgepush':
        tgt.armLX = -1.5; tgt.armLZ = -0.25;
        tgt.lean = 0.1;
        break;
      case 'fridgestare': {
        const shelf = Math.tanh(2.5 * s(t * 0.9 + phase));
        tgt.armRX = -0.95; tgt.armRZ = -0.7;     // a hand to the chin, thinking about it
        tgt.armLX = 0.1; tgt.armLZ = 0.25;
        tgt.headX = 0.06 + shelf * 0.16;
        tgt.headY = s(t * 0.6 + phase) * 0.14;
        tgt.headZ = s(t * 0.45 + phase) * 0.14;
        tgt.lean = 0.1;
        tgt.bodyY = s(t * 1.6 + phase) * 0.006;
        break;
      }
      case 'fridgetake':
        tgt.armRX = -1.6; tgt.armRZ = -0.05;
        tgt.armLX = -1.2; tgt.armLZ = -0.75;
        tgt.lean = 0.24;
        tgt.headX = 0.05;
        break;
      // Which of them was it: arms down, leaning in a little, the head going slowly along the room.
      case 'suspect':
        tgt.headY = s(t * 1.5) * 0.55;
        tgt.headZ = 0.1;
        tgt.lean = 0.12;
        tgt.armLX = tgt.armRX = 0.15;
        tgt.armLZ = 0.35; tgt.armRZ = -0.35;
        break;
      case 'water':
        tgt.lean = 0.2;
        tgt.headX = 0.25;
        tgt.armRX = -1.25 + s(t * 2) * 0.12;
        tgt.armRZ = -0.15;
        break;
      case 'groan':
        tgt.lean = 0.28;
        tgt.headX = 0.3;
        tgt.headZ = s(t * 1.5) * 0.12;
        tgt.armLZ = 0.05; tgt.armRZ = -0.05;
        break;
      case 'dance_polka': case 'dance_robot': case 'dance_bossa': case 'dance_lofi': case 'dance_bob': case 'dance_stiff':
        tgt.bodyY = Math.abs(s(t * 6 + phase)) * 0.03;
        tgt.headX = Math.abs(s(t * 6 + phase)) * 0.08;
        tgt.armLZ = -0.3; tgt.armRZ = 0.3;
        break;
      case 'wave':
        tgt.armRZ = 2.5 + s(t * 10) * 0.35;
        tgt.headZ = -0.1;
        tgt.bodyY = s(t * 2.2 + phase) * 0.006;
        break;
      case 'shrug': {
        // Standing, shoulders up and both hands out to the sides: no idea.
        const up = Math.min(1, animT * 4);
        tgt.armLX = tgt.armRX = -0.55 * up;
        tgt.armLZ = -0.95 * up; tgt.armRZ = 0.95 * up;
        tgt.bodyY = 0.012 * up;
        tgt.headZ = 0.26 * up;
        tgt.headX = -0.04;
        break;
      }
      case 'nodsit':
        // Seated, hands in the lap, nodding along to whoever explains.
        tgt.lean = -0.02;
        tgt.headX = -0.04 + Math.max(0, s(t * 7.5)) * 0.3;
        tgt.armLX = tgt.armRX = -0.75;
        tgt.armLZ = 0.16; tgt.armRZ = -0.16;
        break;
      // Something brought home (training-prizes.js), held in both hands in front of the chest; and as high
      // as one arm goes, out beside the head, the other arm out and a hop in the knees.
      case 'prizehold':
        tgt.armLX = tgt.armRX = -1.05;
        tgt.armLZ = 0.22; tgt.armRZ = -0.22;
        tgt.headX = -0.05;
        tgt.headZ = s(t * 1.7 + phase) * 0.05;
        tgt.bodyY = s(t * 2.2 + phase) * 0.006;
        break;
      case 'prizeup': {
        const hop = Math.max(0, s(animT * 9)) * Math.max(0, 1 - animT / 1.1);
        tgt.armRX = HOIST[0]; tgt.armRZ = HOIST[1];
        tgt.armLX = -0.4; tgt.armLZ = -0.75;
        tgt.headX = -0.12; tgt.headZ = 0.1;
        tgt.bodyY = hop * 0.1;
        tgt.squash = 1 + hop * 0.05;
        break;
      }
      // Everybody cheering at once: it stays in front of them, so nobody's face is behind it, and the other
      // arm throws the cap.
      case 'prizecheer': {
        const j = Math.max(0, s(t * 7));
        tgt.armRX = -1.05; tgt.armRZ = -0.22;
        tgt.armLZ = -2.6 + s(t * 14) * 0.15;
        tgt.bodyY = j * 0.14;
        tgt.squash = j > 0.02 ? 1 + j * 0.05 : 0.93;
        tgt.headX = -0.15;
        break;
      }
      // Bending down to a bag on the floor beside them, to set it down or take it.
      case 'reachbag':
        [tgt.bodyY, tgt.legL, tgt.lean, tgt.twist, tgt.armRX, tgt.armRZ, tgt.armLZ, tgt.headX] = REACH_BAG;
        tgt.legR = tgt.legL;
        break;
      // Seated at a table, leaning in to tap a laptop screen ahead and to the right ("hello?"); the
      // other forearm rests on the table.
      case 'tapsit': {
        const tap = Math.max(0, s(t * 9)) * TAP_SIT_LIFT;
        tgt.lean = 0.22;
        tgt.headX = 0.08; tgt.headZ = -0.1;
        tgt.armRX = TAP_SIT_X - tap; tgt.armRZ = TAP_SIT_OUT;
        tgt.armLX = TYPE_REACH - 0.2; tgt.armLZ = 0.3;
        break;
      }
      // The same tap with the left hand, at a screen ahead and to the left.
      case 'tapsitl': {
        const tap = Math.max(0, s(t * 9)) * TAP_SIT_LIFT;
        tgt.lean = 0.22;
        tgt.headX = 0.08; tgt.headZ = 0.1;
        tgt.armLX = TAP_SIT_X - tap; tgt.armLZ = -TAP_SIT_OUT;
        tgt.armRX = TYPE_REACH - 0.2; tgt.armRZ = -0.3;
        break;
      }
      // Seated at a table, forearms resting on it and hands together, leaning in to listen.
      case 'tablesit':
        tgt.lean = 0.08;
        tgt.headX = 0.04 + s(t * 0.7 + phase) * 0.03;
        tgt.headZ = s(t * 0.5 + phase) * 0.06;
        tgt.armLX = tgt.armRX = TYPE_REACH - 0.2;
        tgt.armLZ = 0.36; tgt.armRZ = -0.36;
        break;
      default:
        break;
    }
    if (mood === 'coasting' && !seated && anim === 'idle') { tgt.headX += 0.25; tgt.lean += 0.12; }
    if (tired && !seated && anim === 'idle') { tgt.headX += 0.3; tgt.lean += 0.15; tgt.bodyY -= 0.015; }
    const k = 1 - Math.exp(-dt * 16);
    for (const key in cur) cur[key] += (tgt[key] - cur[key]) * k;

    body.scale.set(1 / Math.sqrt(cur.squash), cur.squash, 1 / Math.sqrt(cur.squash));
    const up = HIP_Y + (SEATED.has(anim) || LYING.has(anim) || CROUCHED.has(anim) ? 0 : rise);
    hips.position.y += (up - hips.position.y) * k;
    // The neck carries the chin, so a rig clip keeps it too.
    const chin = (anim !== 'typing' ? CHIN_UP : opts.looksDown ? CHIN_LAPTOP : CHIN_TYPE) + neck.rotation.x;
    if (Math.abs(chin) > 1e-4) { neck.rotation.x -= chin * Math.min(1, dt * 8); neck.updateMatrix(); }
    // Shoulder lifts settle back on either path, so a rig clip never keeps a gesture's raised shoulder.
    arms[0].shoulder.position.y = TORSO_H - 0.06 + cur.armLY;
    arms[1].shoulder.position.y = TORSO_H - 0.06 + cur.armRY;
    if (!rigPose(dt)) {
      body.position.set(0, cur.bodyY, cur.bodyZ);
      body.rotation.set(cur.pitch, 0, 0);
      torso.rotation.set(cur.lean, cur.twist, cur.tip);
      headGroup.rotation.set(cur.headX, cur.headY, cur.headZ);
      legs[0].rotation.set(cur.legL, 0, 0);
      legs[1].rotation.set(cur.legR, 0, 0);
      arms[0].shoulder.rotation.set(cur.armLX, 0, cur.armLZ);
      arms[1].shoulder.rotation.set(cur.armRX, 0, cur.armRZ);
    }
    lookPose(dt);
    facePose(k, dt);
    passPose(dt);
    blendIn(dt);
    if (held?.userData.handSpan) {
      // Keep both palms on the shaft while the legs retain their walking animation.
      const stroke = anim === 'swing' ? Math.sin(animT * Math.PI * 2 / HAMMER_GRIP.swingS) : 0;
      const primary = held.userData.primaryHand ?? 1;
      const G = HAMMER_GRIP;
      arms[1].shoulder.rotation.set((primary === 1 ? G.leadX : G.supportX) + stroke * G.swing, 0, -G.inward);
      arms[0].shoulder.rotation.set((primary === 0 ? G.leadX : G.supportX) + stroke * G.swing, 0, G.inward);
      root.updateMatrixWorld(true);
      const palm = (a, out) => a.shoulder.localToWorld(out.copy(a.wrist.position).add(HAND_TIP));
      const grip = mugParent.worldToLocal(palm(arms[primary], gripAt));
      const support = mugParent.worldToLocal(palm(arms[1 - primary], supportAt));
      held.position.copy(grip);
      held.quaternion.setFromUnitVectors(petDown, support.sub(grip).normalize());
    }
    if (anim === 'pet' && petTarget) {
      headGroup.rotation.y = 0.5 * Math.min(1, animT / 0.3);
      // Aim the short arm at the crown; a small fore-and-aft stroke reads as petting.
      root.updateMatrixWorld(true);
      const arm = arms[1].shoulder;
      petAim.copy(petTarget);
      petAim.z += Math.cos(root.rotation.y) * Math.sin(t * 7) * 0.035;
      petAim.x += Math.sin(root.rotation.y) * Math.sin(t * 7) * 0.035;
      arm.parent.worldToLocal(petAim).sub(arm.position).normalize();
      petRotation.setFromUnitVectors(petDown, petAim);
      arm.quaternion.slerp(petRotation, Math.min(1, animT / 0.3));
    }
  }

  // A gesture plays over whatever the person is doing for a few seconds (gesture()), then their own
  // animation comes back; setAnim meanwhile only records what that is.
  let gesture = null, gestureSide = 1, wanted = anim;
  let petTarget = null;
  const petAim = new THREE.Vector3(), petDown = new THREE.Vector3(0, -1, 0), petRotation = new THREE.Quaternion();
  const gripAt = new THREE.Vector3(), supportAt = new THREE.Vector3();
  function setAnim(name) {
    if (!ANIMS.includes(name)) return;
    wanted = name;
    if (!gesture) applyAnim(name);
  }
  // A gesture has a standing form and a seated one (name + 'sit'), picked by what they're doing.
  // side -1 mirrors a one-handed gesture onto the right hand (the facepalm, when the right cheek faces the camera).
  function playGesture(name, seconds, side = 1) {
    const sit = SEATED.has(wanted) && ANIMS.includes(`${name}sit`) ? `${name}sit` : name;
    if (!ANIMS.includes(sit)) return;
    gesture = { t: seconds };
    gestureSide = side < 0 ? -1 : 1;
    applyAnim(sit);
  }
  function handProps() {
    const out = animT >= HAND_PROP_IN_S;
    attach(mug, mugParent, out && (anim === 'sip' || anim === 'water'));
    attach(cup, mugParent, out && anim === 'cupsip');
    attach(slice, mugParent, out && anim === 'eat');
  }
  function applyAnim(name) {
    if (name === anim) return;
    anim = name;
    animT = 0;
    handProps();
    if (held) attach(held, mugParent, true);
    // Lying people are lifted onto furniture with their root, and the floor ring would float with them.
    ring.visible = !LYING.has(name);
    attach(box, boxParent, name === 'carry' || (!!packed && name === 'carryhold'));
  }
  // The box they carry holds years of desk: a plant and a framed picture stick out of it. From then on
  // it stays in their arms standing still too.
  let packed = null;
  function packBox() {
    if (packed) return;
    packed = new THREE.Group();
    const part = (geo, name, x, y, z, rx = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat(name));
      m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = true;
      packed.add(m);
    };
    part(roundedCylinder(0.042, 0.034, 0.06, 0.008, 14), 'pot_terracotta', -0.09, 0.13, 0.02);
    // Fat upright leaves, fanned out from the pot.
    for (const [name, x, y, z, rx, rz] of [['leaf', 0, 0.215, 0, 0, 0], ['leaf_light', -0.032, 0.2, 0.012, 0.25, 0.55], ['leaf_light', 0.032, 0.2, 0.012, 0.25, -0.55], ['leaf', -0.02, 0.2, -0.022, -0.5, 0.3], ['leaf', 0.018, 0.195, 0.032, 0.6, -0.2]]) {
      part(pill(0.02, 0.07, 12), name, -0.09 + x, y, 0.02 + z, rx, rz);
    }
    part(roundedBox(0.13, 0.15, 0.016, 0.006), 'wood_honey', 0.075, 0.15, -0.02, -0.14, -0.12);
    part(roundedBox(0.1, 0.12, 0.006, 0.002), 'paper_sheet', 0.0765, 0.1512, -0.0102, -0.14, -0.12);
    box.add(packed);
  }

  function setEmote(kind) {
    if (kind === emoteKind) return;
    emoteKind = kind;
    emoteT = 0;
    if (kind) emote.material = emoteMaterial(kind);
    emote.visible = !!kind;
    attach(emote, root, !!kind);
  }

  // Something carried in the right hand (moments.js: a sledgehammer), or null.
  let held = null;
  // What the deal gesture raises in arm `side` (0 left, 1 right) while it plays, -1 puts it away:
  // the bell, or for a boxed-software sale (setDealProp('box')) the retail box.
  let bell = null, retailBox = null, bellT = 0, dealProp = 'bell', boxTint = null;
  function buildDealProp(kind) {
    const g = new THREE.Group();
    if (kind === 'box') {
      g.add(new THREE.Mesh(RETAIL_BOX_GEO.body, retailBoxMat(boxTint)),new THREE.Mesh(RETAIL_BOX_GEO.band, mat('paper')));
    } else {
      bellMetal ??= new THREE.MeshStandardMaterial({ color: color('metal_soft'), emissive: color('metal_soft'), emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.5 });
      g.add(new THREE.Mesh(BELL_GEO.handle, mat('alarm_red')), new THREE.Mesh(BELL_GEO.cup, bellMetal), new THREE.Mesh(BELL_GEO.lip, bellMetal), new THREE.Mesh(BELL_GEO.clapper, mat('ink')));
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return g;
  }
  function syncBell(side, dt) {
    // Put away, it leaves the arm: nothing hidden stays hung in the hand.
    if (side < 0) { bell?.removeFromParent(); retailBox?.removeFromParent(); return; }
    const prop = dealProp === 'box' ? (retailBox ??= buildDealProp('box')) : (bell ??= buildDealProp('bell'));
    const other = prop === retailBox ? bell : retailBox;
    other?.removeFromParent();
    if (prop === retailBox) prop.children[0].material = retailBoxMat(boxTint);
    // The left wrist is dropped once the hands are baked; the prop puts it back to hang from.
    const { shoulder, wrist } = arms[side];
    if (wrist.parent !== shoulder) shoulder.add(wrist);
    if (prop.parent !== wrist) wrist.add(prop);
    prop.visible = true;
    bellT += dt;
    const ring = prop === retailBox ? RETAIL_BOX_SHAKE : BELL_RING;
    prop.rotation.x = Math.sin(bellT * ring.rate) * ring.swing;
  }
  // tint: one of RETAIL_BOX_TINTS for the box.
  function setDealProp(kind, tint = null) { dealProp = kind === 'box' ? 'box' : 'bell'; boxTint = tint; }

  function setHeld(obj) {
    if (held === obj) return;
    if (held) held.removeFromParent();
    held = obj ?? null;
    if (held) attach(held, mugParent, true);
  }

  function setTint(g) {
    tint = Math.max(0, Math.min(1, g));
    bm.userData.tint.value = tint;
  }

  function setMood(m) {
    mood = m;
    const face = m === 'burnout' ? 'burnout' : m === 'coasting' ? 'coasting' : 'ok';
    faceMood = face;
    setTint(m === 'burnout' ? 0.7 : m === 'coasting' ? 0.4 : 0);
  }
  setMood('ok');

  // Low Energy: slower, slouched walk and a drooping idle (the seated pose is chosen by sync).
  function setTired(on) { tired = !!on; }
  // How they nap at a desk: which way the head tips (1 or -1, or 0 for straight down onto the arms), and
  // whether the desk is a high one, which they doze at sitting up straighter.
  function setNap(side, high) { napSide = side; napHigh = high; }

  // grow: how big the halo is as it comes on, 1 at rest; below that it is still on its way down.
  function setLegend(on, grow = 1) {
    if (on && !halo) {
      haloMat ??= new THREE.MeshStandardMaterial({ color: color('gold'), emissive: color('gold'), emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.4 });
      halo = new THREE.Mesh(haloGeo, haloMat);
      halo.position.y = HEAD_TOP + 0.08;
      halo.castShadow = false;
      root.add(halo);
    }
    if (!halo) return;
    halo.visible = !!on;
    halo.scale.setScalar(Math.max(0.001, grow));
    halo.position.y = HEAD_TOP + 0.08 + Math.max(0, 1 - grow) * 0.3;
  }

  function update(dt) {
    t += dt;
    if (gesture && (gesture.t -= dt) <= 0) { gesture = null; applyAnim(wanted); }
    animT += dt;
    handProps();
    pose(dt);
    for (const s of trails) s.update(dt);
    syncBell(anim === 'deal' || anim === 'dealsit' ? (gestureSide > 0 ? 0 : 1) : -1, dt);
    blinkIn -= dt;
    // The burnout stare barely blinks.
    if (blinkIn <= 0) { blinkT = 0.12; blinkIn = (mood === 'burnout' ? 7 : 2.5) + rand() * 3.5; }
    if (faceExpr && (faceExpr.t -= dt) <= 0) faceExpr = null;
    if (faceLook && (faceLook.t -= dt) <= 0) faceLook = null;
    const closed = (blinkHeld ?? blinkT > 0) || SLEEPING.has(anim) || anim === 'facepalm' || anim === 'facepalmsit';
    if (blinkT > 0) blinkT -= dt;
    updateFace(dt, closed);
    if (emote.visible) {
      emoteT += dt;
      // The mark of a workshop stays up all week, so it is large enough to read at normal zoom.
      const size = emoteKind === 'study' ? 0.64 : 0.42, s = size * emotePop(emoteT);
      emote.scale.set(s, s, 1);
      emote.position.y = HEAD_TOP + 0.01 + size / 2 + emoteBob(t) + cur.bodyY;
    }
    if (halo?.visible) {
      halo.rotation.y += dt * 1.2;
      halo.position.y = HEAD_TOP + 0.1 + cur.bodyY + Math.sin(t * 2) * 0.015;
    }
  }

  // While the game is paused everything holds its pose; only a faint breath shows it is alive.
  let breathT = rand() * 6;
  function breathe(dt) {
    breathT += dt;
    // A playing clip holds its own frame; the offset below is for procedural poses.
    if (rigClip) return;
    body.position.y = cur.bodyY + Math.sin(breathT * 1.8 + phase) * 0.004;
  }

  // Low quality drops character shadows (a pass per person) to save draw calls.
  let shadows = true;
  function setShadows(on) { shadows = on; for (const b of baked) if (b) b.castShadow = on && b.userData.cast; }

  let currentWardrobe = opts.wardrobe ?? null;
  function setWardrobe(era) {
    if (era === currentWardrobe) return;
    // Replace only the baked surfaces. Animation, contacts, labels and movement keep their pivots.
    const dressed = createCharacter(appearance, roleColor, { ...opts, wardrobe: era });
    const next = new Map();
    dressed.root.traverse((o) => { if (o.userData.part) next.set(o.userData.part, o); });
    for (const old of baked) {
      const replacement = next.get(old?.userData.part);
      if (!replacement) continue;
      old.geometry.dispose();
      old.geometry = replacement.geometry.clone();
      old.geometry.userData.shared = false;
      old.userData.cast = replacement.userData.cast;
    }
    dressed.dispose();
    currentWardrobe = era;
    root.userData.wardrobe = era;
    setShadows(shadows);
  }

  function dispose() {
    if (mixer) { mixer.stopAllAction(); mixer.uncacheRoot(proxy); }
    for (const m of Object.values(own)) m.dispose();
    for (const b of baked) if (b && !b.geometry.userData.shared) b.geometry.dispose();
    bm.dispose();
    pickProxy.material.dispose();
    root.removeFromParent();
  }

  function setRingScale(s) {
    if (ring.scale.x === s) return;
    ring.scale.set(s, 1, s);
    ring.updateMatrix();
  }
  // Walking speed in m/s, for the walk clip's playback rate.
  function setMoveSpeed(v) { moveSpeed = v; }
  // Playback rate for clips other than the walk (a dance at the music's tempo).
  let animRate = 1;
  function setAnimRate(k) { animRate = k; }

  // Parts that never move relative to their pivot keep their local matrix instead of recomposing
  // it every frame (the ring recomposes itself when its scale changes).
  for (const o of [...baked, ring, pickProxy, headGroup.parent]) {
    if (!o) continue;
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  }
  update(0);
  root.userData.wardrobe = currentWardrobe;
  return {
    setWardrobe,
    gesture: playGesture,
    root, head: headGroup, dealBell: () => (dealProp === 'box' ? retailBox : bell), setDealProp, setShadows, setAnim, setHeld, packBox, setMoveSpeed, setAnimRate, update, breathe, setEmote, setTint, setMood, setLegend, setTired, setNap, setRingScale, dispose, pickProxy,
    express, lookAt,
    // Someone is squeezing past: on the left (up to 1) or right (down to -1), and in front (up to 1) or
    // behind (down to -1), nearer 0 the more room there is. `lean` is the share of the sideways lean
    // there is room for: beside a shelf the shoulders still turn, but the head stays over the feet.
    setPass(side, ahead = 0, lean = 1) { passTo = tighten(side); passBowTo = tighten(ahead); passLeanTo = lean; },
    get pass() { return { side: pass, ahead: passBow }; },
    // Somebody has a tired person's attention: they sit up from the desk, and slump again some seconds after.
    // `leaning` is whether their arms are still on it.
    rouse(on) { rouseTo = on; },
    get roused() { return anim === 'tired' && roused; },
    get leaning() { return anim === 'tired' && !(roused && armsClear); },
    // While on, a strong reaction shows on the face only: the head keeps facing what a scene set it to.
    setHeadSteady(on) { headSteady = !!on; },
    // Mouth opening for speech, 0..1 (a voice take's loudness envelope).
    setTalk(v) { faceTalk = Math.max(0, Math.min(1, v)); },
    // Eyes shut (true) or open (false) from now on, with no blinks of their own; null hands blinking back.
    setBlink(closed) { blinkHeld = closed == null ? null : !!closed; },
    // One eye's centre in world space (side -1 left, 1 right, 0 between them), written into `out`.
    eyeWorld(out, side = 0) {
      const bb = eyes.geometry.boundingBox;
      out.copy(eyeLocal);
      out.x += side * (bb.max.x - bb.min.x) / 4;
      return headGroup.localToWorld(out);
    },
    // Blends the face alone (talk, expression) with every timer held: speech while the game is paused.
    faceOnly(dt) { updateFace(dt, SLEEPING.has(anim) || anim === 'facepalm' || anim === 'facepalmsit'); },
    // The expression shown now (a reaction, else the mood's face), cheap enough to read every frame.
    get expression() { return faceName(); },
    // The face's current expression name and blended morph weights, for checks and portraits.
    get face() { return { name: faceName(), weights: Object.fromEntries(MORPHS.map((m, i) => [m, +faceW[i].toFixed(3)])) }; },
    setPetTarget(target) { petTarget = target; },
    // Both wrists in world space, left then right (shared vectors: copy them to keep them).
    hands() { return arms.map((a, i) => a.wrist.getWorldPosition(_hands[i])); },
    // The shoulder joints, left then right, for hand-posed stills (the meme studio). A pose set on
    // them lasts until the next update.
    shoulders() { return arms.map((a) => a.shoulder); },
    // Every pivot's world position, fresh vectors, for pose measurements: the hip, torso, neck and
    // head pivots, each leg at the hip, each arm at the shoulder, and each wrist (from its shoulder,
    // as it may be detached once the hand is placed).
    joints() {
      root.updateMatrixWorld(true);
      const at = (o) => o.getWorldPosition(new THREE.Vector3());
      const wrist = (a) => a.shoulder.localToWorld(a.wrist.position.clone());
      return {
        hips: at(hips), torso: at(torso), neck: at(neck), head: at(headGroup),
        legL: at(legs[0]), legR: at(legs[1]), armL: at(arms[0].shoulder), armR: at(arms[1].shoulder),
        wristL: wrist(arms[0]), wristR: wrist(arms[1]),
      };
    },
    get anim() { return anim; },
    // Staging measurements (probe.js), in world space: the eyes, the way the face points, the hands.
    probe() {
      root.updateMatrixWorld(true);
      const q = headGroup.getWorldQuaternion(new THREE.Quaternion());
      const hand = (a) => a.shoulder.localToWorld(a.wrist.position.clone().add(HAND_TIP));
      return {
        eyes: headGroup.localToWorld(eyeLocal.clone()),
        forward: new THREE.Vector3(0, 0, 1).applyQuaternion(q),
        // Where they look, which the raised chin (held for the camera's sake) doesn't change.
        sight: new THREE.Vector3(0, Math.sin(neck.rotation.x), Math.cos(neck.rotation.x)).applyQuaternion(q),
        head: headGroup.getWorldPosition(new THREE.Vector3()),
        hands: [hand(arms[0]), hand(arms[1])],
        anim,
      };
    },
    get emote() { return emoteKind; },
    get mood() { return mood; },
    get seated() { return SEATED.has(anim); },
  };
}

export { ANIMS };
