import * as THREE from 'three';

// The face: eyes, eye shine, brows and mouth in one mesh laid on the front of the head, with a
// morph target per facial shape. Expressions are weight sets over those targets, so one shared
// geometry blends between any of them and each character draws its face in one call.
//
// Face-plane coordinates: x across the face (+x is the character's left as the camera sees a
// front view, matching the head part), dz up from the head centre, out off the head surface.
// A point maps to head space as (x, HEAD_C + dz, surface z + out); the head faces +z.
//
// createFaceGeometry(colors, head?, type?) -> BufferGeometry with morphAttributes.position, in MORPHS
//   order: the shapes a face blends between. It is not drawn itself.
//   colors: { ink: { color, roughness, metalness, tint }, shine: { ... }, and the iris, mouth, brow, skin,
//   mark, mole, blush and stubble the same way } (any left out takes ink's colour). white: a crescent
//   low in the eye. ring: the eye's rim and lid line, for a skin an ink ring would sink into.
//   head: the head part's mesh, whose front the face is laid on.
//   type: { eyes, brow, age, marks, beard, side }, as look.js picks them; side 1 or -1 places a mole.
//   light: draw the eye with fewer triangles.
// EXPRESSIONS: name -> { morph: weight }. MORPHS: the morph target names.
// faceWeights(name, out?) -> Float32Array of MORPHS.length weights for an expression.
// bakeFace(geometry, weights) -> a copy to draw, with those weights applied and no morph targets.
// poseFace(drawn, geometry, weights) moves such a copy to other weights.
// faceMetrics(geometry, weights) -> { shine, mouthCorner, mouthOpen, browTilt, browLift, lidGap, gazeX, gazeY },
//   the measures checks use, in metres (browTilt: inner end above the outer end, positive is sad).

const HEAD_C = 0.22, HEAD_S = [0.218, 0.2, 0.196];   // head centre and half-axes (chibi.py)
const EX = 0.09, EZ = 0.002;             // eye centres
const EYE = [0.046, 0.065];              // eye half-width, half-height
const MZ = -0.082, MW = 0.036, MH = 0.0078;     // mouth centre, half-width, line half-thickness
const BROW = { z: 0.088, inner: 0.05, outer: 0.112, h: 0.0085 };   // below most fringes
const LID = { inner: 0.2, outer: 1.06, w: 0.3 };   // the lid line's ends, in half-turns, and its width against the eye
const WHITE = { out: 0.95, w: 0.19 };    // its outer edge and thickness, as shares of the way out to the rim
const RINGS = [1 / 3, 2 / 3, 1];         // the eye's rings of points; a light face leaves out the inner one
const SEGS = 16, MOUTH_N = 13, BROW_N = 5, IRIS_N = 11, LID_N = 9, WHITE_N = 9;

// The front of the head as a grid of surface depths read off the head part, so the face lies on
// whatever shape is modelled. Without a head part the face sits on a plain ellipsoid.
const GRID = 72, REACH = 0.2;            // cells a side, and how far from the centre they reach
let front = null;
const cell = (v) => (v / REACH + 1) / 2 * (GRID - 1);
function readFront(head) {
  const p = head.geometry.attributes.position, ix = head.geometry.index, at = head.position;
  const z = new Float32Array(GRID * GRID), v = [0, 1, 2].map(() => [0, 0, 0]);
  const n = ix ? ix.count : p.count;
  for (let t = 0; t < n; t += 3) {
    for (let k = 0; k < 3; k++) {
      const i = ix ? ix.getX(t + k) : t + k;
      v[k][0] = cell(p.getX(i) + at.x); v[k][1] = cell(p.getY(i) + at.y - HEAD_C); v[k][2] = p.getZ(i) + at.z;
    }
    const [a, b, c] = v, area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))), x1 = Math.min(GRID - 1, Math.floor(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))), y1 = Math.min(GRID - 1, Math.floor(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const u = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area;
      const w = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
      if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
      z[y * GRID + x] = Math.max(z[y * GRID + x], u * a[2] + w * b[2] + (1 - u - w) * c[2]);
    }
  }
  return z;
}
function gridZ(x, dz) {
  const lim = (q) => Math.min(GRID - 1.001, Math.max(0, cell(q)));
  const u = lim(x), v = lim(dz), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * GRID + i;
  return (front[k] * (1 - a) + front[k + 1] * a) * (1 - b) + (front[k + GRID] * (1 - a) + front[k + GRID + 1] * a) * b;
}

export const MORPHS = [
  'blink', 'lidHalf', 'happyEyes', 'wide', 'lookX', 'lookUp', 'lookDown',
  'browUp', 'browAngry', 'browSad', 'browSkew',
  'smile', 'frown', 'open', 'smirk', 'wobble', 'talk', 'dull', 'roll',
  'laugh', 'gasp', 'bare',
];

export const EXPRESSIONS = {
  ok: { smile: 0.75 },
  coasting: { lidHalf: 0.6, browSkew: 0.15 },
  // A hollow stare: open eyes with no shine, heavy lids, gaze sunk.
  burnout: { dull: 1, lidHalf: 0.45, lookDown: 0.4, frown: 0.55, browSad: 0.35 },
  flat: { lidHalf: 0.6, browSkew: 0.15 },
  // The strong ones have to carry across the office: a wide-open mouth, and brow weights past 1.
  delighted: { laugh: 1, happyEyes: 0.85, browUp: 0.6 },
  // The same laugh with the eyes open, for a camera close enough to look into them.
  beaming: { laugh: 1, browUp: 0.7 },
  shocked: { gasp: 1, wide: 1, browUp: 1 },
  panicked: { bare: 0.9, wide: 0.8, browSad: 1.8 },
  gritted: { bare: 1, browAngry: 1.9, lidHalf: 0.45 },
  sad: { frown: 1.8, browSad: 1.8, lidHalf: 0.3, lookDown: 0.5 },
  smug: { smirk: 1, lidHalf: 0.45, browSkew: 0.7 },
  sideeye: { lookX: 1, lidHalf: 0.4, frown: 0.25, browAngry: 0.35 },
  // Voice bark faces: a puzzled lift of one brow, and worn-out heavy lids.
  questioning: { browSkew: 1, browUp: 0.5, wide: 0.3, lookUp: 0.3 },
  tired: { lidHalf: 0.85, browSad: 0.5, lookDown: 0.35 },
  // A decision hanging: brows knit up in the middle, a wavering closed mouth, eyes off to the side.
  worried: { browSad: 0.8, browUp: 0.3, wobble: 0.6, frown: 0.25, lookX: 0.6 },
  // Phew: eyes squeezed shut in a smile, brows tipped up, the mouth a little open on the exhale.
  relieved: { happyEyes: 1, browSad: 0.55, smile: 0.7, open: 0.3 },
  // Fed up: brows down in the middle, a hard frown, lids lowered, glaring off to one side.
  frustrated: { browAngry: 1.7, frown: 1.9, lidHalf: 0.3, lookX: -0.6 },
  // Pleased with themselves: a broad closed smile, lids eased down, brows and chin up.
  proud: { smile: 1, lidHalf: 0.8, browUp: 0.9, lookUp: 0.2 },
  // Taking in something big: mouth a little open, eyes wide and raised, brows up.
  awed: { open: 0.5, wide: 0.6, browUp: 0.8, lookUp: 0.8 },
  // Caught out: a crooked smile, brows tipped up, eyes down and away.
  // The gaze weights go past 1: the look morphs are sized for following a target, and an averted
  // look has to carry the whole face.
  sheepish: { smirk: 0.7, browSad: 0.7, lookDown: 1.2, lookX: 1.2 },
  // Not this again: eyes rolled up under the lids, one brow cocked, a flat mouth.
  eyeroll: { roll: 1, lookUp: 0.9, lookX: 0.4, browSkew: 1, frown: 0.25 },
};

// The colours of an eye on a skin (THREE.Colors in linear light) -> { iris, ring, white }; a null ring
// is as dark as the eye. A near-black eye with a brown iris is one dark patch on any skin that is dark
// itself, or turns dark in an outage's red light. There the ring and the lid line are a deeper shade of
// the skin, and an iris too near the ink, or too near a dark skin, is brightened. A brown one would turn
// pink on the way, so past BRIGHTEN times its own brightness it goes toward honey instead.
const RING_SKIN = 0.5, DARK_SKIN = 0.18;                     // skins under these brightnesses
const RING = 0.36, IRIS_OVER = 2.4, IRIS_LEAST = 0.11, BRIGHTEN = 1.6;   // shares of the skin's brightness, a brightness, and a share of the iris's
const EYE_WHITE = new THREE.Color('#efe7dc'), HONEY = new THREE.Color('#e2a558');
const bright = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
export function eyeColors(skin, iris) {
  const b = bright(skin);
  if (b >= RING_SKIN) return { iris, ring: null, white: EYE_WHITE };
  const least = b < DARK_SKIN ? IRIS_OVER * b : IRIS_LEAST, own = iris.clone().multiplyScalar(THREE.MathUtils.clamp(least / bright(iris), 1, BRIGHTEN));
  return { iris: own.lerp(HONEY, Math.max(0, (least - bright(own)) / (bright(HONEY) - bright(own)))), ring: skin.clone().multiplyScalar(RING), white: EYE_WHITE };
}

// Expressions whose look away is the point: their gaze holds even while the eyes follow a target.
export const OWN_GAZE = new Set(['eyeroll', 'sheepish']);

function surfZ(x, dz) {
  if (front) return gridZ(x, dz);
  return HEAD_S[1] * Math.sqrt(Math.max(0, 1 - (x / HEAD_S[0]) ** 2 - (dz / HEAD_S[2]) ** 2));
}
// Unit normal of the head at a head-space point.
function surfNormal(x, y, z, out) {
  if (front) {
    const e = 0.012, dz = y - HEAD_C;
    return out.set((gridZ(x - e, dz) - gridZ(x + e, dz)) / (2 * e), (gridZ(x, dz - e) - gridZ(x, dz + e)) / (2 * e), 1).normalize();
  }
  const [a, c, b] = HEAD_S;
  return out.set(x / (a * a), (y - HEAD_C) / (b * b), z / (c * c)).normalize();
}

// What makes one face not another (look.js picks them). Eyes: width and height against the plain eye,
// the height of the upper half on its own, how far the outer corner rises, and the lid line's weight.
const EYE_TYPES = {
  round: {}, wide: { w: 1.16, h: 0.98 }, narrow: { w: 1.1, h: 0.86, top: 0.8, lid: 0.8 },
  tall: { w: 0.86, h: 1.1, lid: 1.5 }, soft: { w: 1.02, h: 0.96, tilt: -0.24, lid: 1.15 }, keen: { w: 1.08, h: 0.88, tilt: 0.28, lid: 1.8 },
};
const BROW_TYPES = {
  plain: {}, fine: { h: 0.55, len: 0.94 }, heavy: { h: 1.75, len: 1.06 }, arched: { h: 0.9, arch: 2.3, lift: 0.003 }, flat: { h: 1.25, arch: -0.2, lift: -0.003 },
};
// Young eyes are larger and sit lower on the face; older ones are a little smaller under fuller brows.
const AGE_TYPES = { young: { eye: 1.1, drop: 0.009, gap: 0.002, brow: 0.8 }, adult: {}, older: { eye: 0.88, drop: -0.002, brow: 1.25, lines: true } };
let V = null;                             // the face being built
function faceType({ eyes = 'round', brow = 'plain', age = 'adult', marks = 'none', beard = 'none', side = 1 } = {}) {
  const e = { w: 1, h: 1, top: 1, tilt: 0, lid: 1, ...EYE_TYPES[eyes] }, b = { h: 1, arch: 1, len: 1, lift: 0, ...BROW_TYPES[brow] };
  const a = { eye: 1, drop: 0, gap: 0, brow: 1, lines: false, ...AGE_TYPES[age] };
  return { ...e, w: e.w * a.eye, h: e.h * a.eye, drop: a.drop, gap: a.gap, lines: a.lines, brow: { ...b, h: b.h * a.brow }, marks, stubble: beard === 'stubble', side };
}
// Moves a point of the plain eye to where this face's eye has it.
function eyeType(s, [x, z, out]) {
  const dx = (x - s * EX) * V.w, dz = (z - EZ) * V.h * (z > EZ ? V.top : 1);
  return [s * (EX + V.gap) + dx, EZ - V.drop + dz + V.tilt * s * dx, out];
}

// Each feature returns its vertices' face-plane points for a given single morph (null: basis),
// as [x, dz, out] triples, and its triangles; every call returns the same count in the same order.
// eyeAt gives a point of the eye by its share of the way out to the rim and its angle; the lid line
// runs just past the rim, so it bends with the eye in every shape. The eye is a low dome whose rim
// stays clear of the skin: sunk any lower, the head's facets show through as pinholes.
const dome = (r2, lift) => 0.006 * Math.sqrt(Math.max(0, 1 - r2)) + lift;
function eyeAt(s, m) {
  return (rho, th, out = dome(rho * rho, 0.0012)) => {
    let x = EYE[0] * rho * Math.cos(th), z = EYE[1] * rho * Math.sin(th);
    if (m === 'blink') z = z * 0.1 - 0.006;
    if (m === 'lidHalf' && z > 0) z *= 0.3;
    if (m === 'happyEyes') z = z * 0.12 + 0.014 * (1 - (x / EYE[0]) ** 2) - 0.004;
    if (m === 'wide') { x *= 1.15; z *= 1.18; }
    if (m === 'lookX') x += 0.0075;
    if (m === 'lookUp') z += 0.008;
    if (m === 'lookDown') z -= 0.009;
    // Rolled up: the dark of the eye goes up under the lid, and the rim stays open round the white.
    if (m === 'roll' && z < 0) z *= rho < 0.8 ? 0.12 : 0.75;
    return [s * EX + x, EZ + z, out];
  };
}
function eye(s, m) {
  const at = eyeAt(s, m), pts = [];
  pts.push(at(0, 0));
  for (const r of V.rings) for (let i = 0; i < SEGS; i++) pts.push(at(r, (i / SEGS) * Math.PI * 2));
  return pts;
}
function eyeTris(base) {
  const t = [];
  for (let i = 0; i < SEGS; i++) t.push([base, base + 1 + i, base + 1 + ((i + 1) % SEGS)]);
  for (let r = 1; r < V.rings.length; r++) for (let i = 0; i < SEGS; i++) {
    const a = base + 1 + (r - 1) * SEGS + i, b = base + 1 + (r - 1) * SEGS + ((i + 1) % SEGS);
    const c = a + SEGS, d = b + SEGS;
    t.push([a, c, d], [a, d, b]);
  }
  return t;
}
// A dark lid line over the eye, thickest toward the outer corner, so the eye still reads from afar.
function lid(s, m) {
  const at = eyeAt(s, m), pts = [];
  for (let i = 0; i < LID_N; i++) {
    const u = i / (LID_N - 1), th = Math.PI * (LID.inner + (LID.outer - LID.inner) * u);   // from the inner corner to the outer
    const a = s > 0 ? Math.PI - th : th;
    // Three points across, each clear of the skin, or its facets show through the line.
    const edge = 1 + LID.w * V.lid * (0.15 + 0.85 * u) * Math.min(1, 6 * (1 - u) + 0.35);
    pts.push(at(edge, a, 0.002), at((edge + 0.86) / 2, a, 0.0035), at(0.86, a, 0.004));
  }
  return pts;
}
function lidTris(base, flip) {
  const t = [];
  for (let i = 0; i < LID_N - 1; i++) for (const k of [0, 1]) {
    const a = base + i * 3 + k, b = a + 1, c = a + 3, d = a + 4;
    t.push(flip ? [a, c, b] : [a, b, c], flip ? [b, c, d] : [b, d, c]);
  }
  return t;
}
// A warm crescent low in the eye and a small second glint. Both sink under the eye when it closes.
const EYE_SHUT = new Set(['blink', 'happyEyes', 'roll', 'dull']);
function iris(s, m) {
  const pts = [], half = m === 'lidHalf' ? 0.75 : 1, sink = EYE_SHUT.has(m) ? 0.02 : 0;
  const dx = m === 'lookX' ? 0.009 : 0, dz = m === 'lookUp' ? 0.009 : m === 'lookDown' ? -0.006 : 0;
  // A bright iris shows every speck of the eye under it, which swells as it opens wide.
  const lift = m === 'wide' ? 0.0046 : 0.0026;
  for (let i = 0; i < IRIS_N; i++) {
    const u = i / (IRIS_N - 1), a = Math.PI * (1.08 + 0.84 * u), outer = 0.8;
    for (const r of [outer, outer - 0.34 * Math.sin(Math.PI * u)]) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r * half;
      pts.push([s * EX + dx + EYE[0] * x, EZ + dz + EYE[1] * z, dome(x * x + z * z, lift) - sink]);
    }
  }
  return pts;
}
// The white of the eye, round the lower half of it outside the iris, thickest at the bottom. It is all
// that is left to see in a hollow stare. When the eyes roll it fills the eye up to the dark.
function white(s, m) {
  const at = eyeAt(s, m), sink = EYE_SHUT.has(m) && m !== 'dull' && m !== 'roll' ? 0.02 : 0, pts = [];
  for (let i = 0; i < WHITE_N; i++) {
    const u = i / (WHITE_N - 1), a = Math.PI * (0.94 + 1.12 * u), inner = WHITE.out - WHITE.w * Math.sin(Math.PI * u) ** 0.6;
    pts.push(at(WHITE.out, a, dome(WHITE.out ** 2, 0.0024) - sink));
    if (m === 'roll') pts.push([s * EX + EYE[0] * WHITE.out * Math.cos(a), EZ + EYE[1] * (0.18 - 0.3 * Math.sin(a) ** 2), 0.0078]);
    else pts.push(at(inner, a, dome(inner * inner, 0.0024) - sink));
  }
  return pts;
}
function glint(s, m) {
  const shut = EYE_SHUT.has(m) || m === 'lidHalf', k = shut ? 0 : 1, sink = shut ? 0.02 : 0;
  const cx = s * EX - 0.012 + (m === 'lookX' ? 0.009 : 0), cz = EZ - 0.02 + (m === 'lookUp' ? 0.009 : m === 'lookDown' ? -0.008 : 0);
  const pts = [[cx, cz, 0.0085 - sink]];
  for (let i = 0; i < 8; i++) { const th = (i / 8) * Math.PI * 2; pts.push([cx + 0.006 * k * Math.cos(th), cz + 0.007 * k * Math.sin(th), 0.0078 - sink]); }
  return pts;
}
function shine(s, m) {
  let cx = s * EX + 0.011, cz = EZ + 0.016, k = 1;
  if (m === 'blink' || m === 'happyEyes' || m === 'dull' || m === 'roll') k = 0;
  if (m === 'lidHalf') { cz -= 0.014; k = 0.7; }
  if (m === 'wide') { cx = s * EX + 0.011 * 1.15; cz = EZ + 0.016 * 1.18; k = 1.15; }
  if (m === 'lookX') cx += 0.011;
  if (m === 'lookUp') cz += 0.01;
  if (m === 'lookDown') cz -= 0.012;
  // 'dull' also sinks the shine under the skin, so other morphs' scaling can't bring a sliver back.
  const sink = m === 'dull' ? -0.013 : 0;
  const pts = [[cx, cz, 0.0085 + sink]];
  for (let i = 0; i < 8; i++) { const th = (i / 8) * Math.PI * 2; pts.push([cx + 0.011 * k * Math.cos(th), cz + 0.013 * k * Math.sin(th), 0.0075 + sink]); }
  return pts;
}
function shineTris(base) { const t = []; for (let i = 0; i < 8; i++) t.push([base, base + 1 + i, base + 1 + ((i + 1) % 8)]); return t; }
function brow(s, m) {
  const pts = [];
  for (let i = 0; i < BROW_N; i++) {
    const u = i / (BROW_N - 1);   // 0 inner, 1 outer
    const x = s * (BROW.inner + (BROW.outer - BROW.inner) * V.brow.len * u);
    let z = BROW.z + V.brow.lift + 0.008 * V.brow.arch * Math.sin(u * Math.PI);
    if (m === 'browUp') z += 0.014;
    if (m === 'browAngry') z += -0.013 * (1 - u) + 0.005 * u;
    if (m === 'browSad') z += 0.013 * (1 - u) - 0.006 * u;
    if (m === 'browSkew') z += s < 0 ? 0.013 : -0.004;
    const h = BROW.h * V.brow.h * (1 - 0.35 * u);
    pts.push([x, z + h, 0.004], [x, z - h, 0.004]);
  }
  return pts;
}
function stripTris(base, n, flip) {
  const t = [];
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
    t.push(flip ? [a, c, b] : [a, b, c], flip ? [b, c, d] : [b, d, c]);
  }
  return t;
}
// The wide-open mouths of the strong expressions, which show a dark inside and teeth. t runs -1 to 1
// across the mouth, e = 1 - t * t; teeth: how much of the opening the upper and lower rows cover.
const LIP = 0.0055;
const TALK_OUT = 0.005;     // how far a talking mouth, lips and inside together, moves off the skin to clear a day's beard
export const OPEN_MOUTHS = {
  // bare is clenched: a wide, tall block with square ends and corners pulled down.
  laugh: { w: 0.064, up: (t) => 0.02 * t * t + 0.01, h: (e) => 0.056 * Math.sqrt(e), teeth: [0.3, 0] },
  gasp: { w: 0.038, up: (t, e) => 0.03 * Math.sqrt(e), h: (e) => 0.068 * Math.sqrt(e), teeth: [0, 0] },
  bare: { w: 0.06, up: (t, e) => 0.019 * Math.min(1, 5 * e) - 0.008 * t * t, h: (e) => 0.038 * Math.min(1, 5 * e), teeth: [0.45, 0.45] },
};
// A band inside the mouth, between two shares of the way down the opening. It lies under the skin
// until one of the open mouths brings it out, and follows the jaw when the mouth talks.
function inside(m, top, low, out) {
  const pts = [], o = OPEN_MOUTHS[m];
  for (let i = 0; i < MOUTH_N; i++) {
    const t = (i / (MOUTH_N - 1)) * 2 - 1, e = 1 - t * t;
    const up = o ? o.up(t, e) : 0, h = o ? o.h(e) : 0, lip = Math.min(LIP, h / 2);
    for (const k of [top, low]) {
      if (o) pts.push([t * (o.w - LIP), MZ + up - lip - (h - 2 * lip) * k, out]);
      else pts.push([t * MW, MZ - (m === 'talk' ? 0.028 * Math.sqrt(e) * k : 0), -0.014 + (m === 'talk' ? TALK_OUT : 0)]);
    }
  }
  return pts;
}
const teeth = (m, row) => { const k = OPEN_MOUTHS[m]?.teeth[row] ?? 0; return row ? inside(m, 1 - k, 1, 0.0085) : inside(m, 0, k, 0.0085); };
function mouth(m) {
  const pts = [], o = OPEN_MOUTHS[m];
  for (let i = 0; i < MOUTH_N; i++) {
    const t = (i / (MOUTH_N - 1)) * 2 - 1, e = 1 - t * t;
    const taper = MH * (0.55 + 0.45 * Math.sqrt(e));
    let w = MW, up = taper, lo = -taper;
    if (o) { w = o.w; up = o.up(t, e); lo = up - o.h(e); }
    if (m === 'smile') { const c = 0.02 * t * t - 0.008; up += c; lo += c; }
    if (m === 'frown') { const c = -0.016 * t * t + 0.006; up += c; lo += c; }
    if (m === 'open') { w = MW * 0.85; up = 0.019 * Math.sqrt(e); lo = -0.027 * Math.sqrt(e); }
    if (m === 'smirk') { const c = 0.016 * Math.max(0, -t) ** 2 - 0.004; up += c; lo += c; }
    if (m === 'wobble') { const c = 0.0045 * Math.sin(3 * Math.PI * t); up = c + taper * 0.8; lo = c - taper * 0.8; }
    if (m === 'talk') { w = MW * 0.9; up += 0.006 * Math.sqrt(e); lo -= 0.028 * Math.sqrt(e); }
    // A tall mouth stands further off the skin, or the head's own facets come through it.
    const out = o ? 0.0055 : 0.003 + (m === 'talk' || m === 'open' ? TALK_OUT : 0);
    pts.push([t * w, MZ + up, out], [t * w, MZ + lo, out]);
  }
  return pts;
}

// A round spot: its centre, then its rim. `soft` spots fade from their colour to the skin at the rim.
const SPOT_N = 8;
const spot = (x, z, r, rz = r, out = 0.0022) => [[x, z, out], ...Array.from({ length: SPOT_N }, (_, i) => {
  const th = (i / SPOT_N) * Math.PI * 2;
  return [x + r * Math.cos(th), z + rz * Math.sin(th), out];
})];
const fades = (n) => Array.from({ length: n }, (_, i) => (i ? 0 : 1));
// A thin tapering line through three points.
function crease(a, b, c, w = 0.0026) {
  const pts = [], n = 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n, k = 1 - t, h = w * Math.sin(Math.PI * (0.12 + 0.76 * t));
    const x = k * k * a[0] + 2 * k * t * b[0] + t * t * c[0], z = k * k * a[1] + 2 * k * t * b[1] + t * t * c[1];
    const dx = 2 * k * (b[0] - a[0]) + 2 * t * (c[0] - b[0]), dz = 2 * k * (b[1] - a[1]) + 2 * t * (c[1] - b[1]), l = Math.hypot(dx, dz);
    pts.push([x - (dz / l) * h, z + (dx / l) * h, 0.0024], [x + (dz / l) * h, z - (dx / l) * h, 0.0024]);
  }
  return pts;
}
const creaseTris = (b) => stripTris(b, 7, false);
const FRECKLES = [[0.052, -0.05], [0.07, -0.063], [0.088, -0.052], [0.106, -0.066], [0.124, -0.054], [0.014, -0.037]];
// A day's beard: a patch round the jaw that narrows up to a sideburn at each ear and fades at its
// edges. Clear of the mouth it stands further off, so the head's own facets don't come through.
const STUBBLE = { x: 19, z: 8 };
function stubble() {
  const pts = [], fade = [];
  for (let j = 0; j < STUBBLE.z; j++) for (let i = 0; i < STUBBLE.x; i++) {
    const t = (i / (STUBBLE.x - 1)) * 2 - 1, u = j / (STUBBLE.z - 1);
    // It starts over the lip and climbs the cheeks: from the game's camera the chin itself curves out of sight.
    const top = -0.036 - 0.026 * Math.exp(-(((Math.abs(t) - 0.42) / 0.16) ** 2)) + 0.045 * t * t, low = -0.172 + 0.05 * t * t + 0.115 * t ** 6;
    const away = Math.min(1, Math.max(0, (u - 0.6) / 0.25, (Math.abs(t) - 0.55) / 0.2));
    pts.push([t * 0.19, top + (low - top) * u, 0.0026 + 0.0022 * away]);
    fade.push(Math.min(1, 0.45 + 4 * u, 5 * (1 - u), 0.12 + 3.2 * (1 - Math.abs(t))));
  }
  return { pts, fade };
}
function stubbleTris(base) {
  const t = [], n = STUBBLE.x;
  for (let j = 0; j < STUBBLE.z - 1; j++) for (let i = 0; i < n - 1; i++) { const a = base + j * n + i; t.push([a, a + n, a + 1], [a + 1, a + n, a + n + 1]); }
  return t;
}

// Every feature in mesh order: its point function and triangles, and which colour it takes (`fade`:
// how much of that colour each vertex has against the skin's). Parts of an eye name its side.
function features() {
  const list = [];
  const still = (id, color, pts, tris, fade) => list.push({ pts: () => pts, tris, color, id, fade });
  if (V.stubble) { const { pts, fade } = stubble(); still('stubble', 'stubble', pts, stubbleTris, fade); }
  if (V.marks === 'blush') for (const s of [-1, 1]) still(`blush${s}`, 'blush', spot(s * 0.128, -0.06, 0.04, 0.027, 0.0018), shineTris, fades(SPOT_N + 1));
  if (V.marks === 'freckles') for (const s of [-1, 1]) FRECKLES.forEach(([x, z], i) => still(`freckle${s}${i}`, 'mark', spot(s * x, z, 0.0048), shineTris));
  if (V.marks === 'mole') still('mole', 'mole', spot(V.side * 0.074, -0.062, 0.0066), shineTris);
  if (V.lines) for (const s of [-1, 1]) {
    still(`smileLine${s}`, 'mark', crease([s * 0.05, -0.038], [s * 0.076, -0.056], [s * 0.074, -0.094], 0.0032), creaseTris);
    still(`eyeLine${s}`, 'mark', crease([s * (EX - 0.03), -0.062], [s * EX, -0.076], [s * (EX + 0.034), -0.058], 0.0026), creaseTris);
    still(`crowA${s}`, 'mark', crease([s * 0.142, 0.012], [s * 0.156, 0.018], [s * 0.168, 0.03]), creaseTris);
    still(`crowB${s}`, 'mark', crease([s * 0.142, -0.006], [s * 0.156, -0.01], [s * 0.168, -0.02]), creaseTris);
  }
  for (const s of [-1, 1]) list.push({ eye: s, pts: (m) => eye(s, m), tris: eyeTris, color: 'ink', rim: 1 + (V.rings.length - 1) * SEGS, id: `eye${s}` });
  for (const s of [-1, 1]) {
    list.push({ eye: s, pts: (m) => white(s, m), tris: (b) => stripTris(b, WHITE_N, true), color: 'white', id: `white${s}` });
    list.push({ eye: s, pts: (m) => iris(s, m), tris: (b) => stripTris(b, IRIS_N, true), color: 'iris', id: `iris${s}` });
    list.push({ eye: s, pts: (m) => glint(s, m), tris: shineTris, color: 'shine', id: `glint${s}` });
    list.push({ eye: s, pts: (m) => lid(s, m), tris: (b) => lidTris(b, s < 0), color: 'ring', id: `lid${s}` });
  }
  for (const s of [-1, 1]) list.push({ eye: s, pts: (m) => shine(s, m), tris: shineTris, color: 'shine', id: `shine${s}` });
  for (const s of [-1, 1]) list.push({ pts: (m) => brow(s, m), tris: (b) => stripTris(b, BROW_N, s < 0), color: 'brow', id: `brow${s}` });
  list.push({ pts: (m) => mouth(m), tris: (b) => stripTris(b, MOUTH_N, false), color: 'mouth', id: 'mouth' });
  const band = (id, color, pts) => list.push({ pts, tris: (b) => stripTris(b, MOUTH_N, false), color, id });
  band('throatTop', 'ink', (m) => inside(m, 0, 0.5, 0.0065));
  band('throatLow', 'ink', (m) => inside(m, 0.5, 1, 0.0065));
  band('teethTop', 'shine', (m) => teeth(m, 0));
  band('teethLow', 'shine', (m) => teeth(m, 1));
  return list;
}

const toHead = ([x, dz, out], n = new THREE.Vector3()) => {
  const z = surfZ(x, dz);
  surfNormal(x, HEAD_C + dz, z, n);
  return [x + n.x * out, HEAD_C + dz + n.y * out, z + n.z * out];
};

// Which vertex ranges belong to which feature, for the checks.
let RANGES = null;

const fronts = new WeakMap();             // head geometry -> its depth grid
function frontOf(head) {
  if (!fronts.has(head.geometry)) fronts.set(head.geometry, readFront(head));
  return fronts.get(head.geometry);
}

export function createFaceGeometry(colors, head = null, type = {}) {
  front = head ? frontOf(head) : null;
  V = { ...faceType(type), rings: RINGS.slice(type.light ? 1 : 0) };
  const mixed = new THREE.Color();
  const feats = features().map((f) => (f.eye ? { ...f, pts: (m) => f.pts(m).map((p) => eyeType(f.eye, p)) } : f));
  const pos = [], nor = [], col = [], surf = [], idx = [];
  const morph = MORPHS.map(() => []);
  const n = new THREE.Vector3();
  RANGES = {};
  for (const f of feats) {
    const base = pos.length / 3, basis = f.pts(null);
    RANGES[f.id] = [base, base + basis.length];
    const c = colors[f.color] ?? colors.ink;
    basis.forEach((p, i) => {
      const h = toHead(p, n);
      pos.push(...h); nor.push(n.x, n.y, n.z);
      mixed.copy(i >= f.rim && colors.ring ? colors.ring.color : c.color);
      if (f.fade && colors.skin) mixed.lerp(colors.skin.color, 1 - f.fade[i]);
      col.push(mixed.r, mixed.g, mixed.b);
      surf.push(c.roughness ?? 0.8, c.metalness ?? 0, c.tint ? 1 : 0);
    });
    MORPHS.forEach((m, k) => {
      const pm = f.pts(m);
      for (let i = 0; i < pm.length; i++) {
        const a = toHead(pm[i]), b = toHead(basis[i]);
        morph[k].push(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      }
    });
    for (const t of f.tris(base)) idx.push(...t);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSurf', new THREE.Float32BufferAttribute(surf, 3));
  g.setIndex(idx);
  g.morphAttributes.position = morph.map((d, k) => { const a = new THREE.Float32BufferAttribute(d, 3); a.name = MORPHS[k]; return a; });
  g.morphTargetsRelative = true;
  g.computeBoundingSphere();
  g.userData.ranges = RANGES;
  return g;
}

export function faceWeights(name, out = new Float32Array(MORPHS.length)) {
  out.fill(0);
  const e = EXPRESSIONS[name] ?? EXPRESSIONS.ok;
  MORPHS.forEach((m, k) => { out[k] = e[m] ?? 0; });
  return out;
}

// The morphs that reshape the eye itself; a blink clears them so every face closes to the same line.
export const EYE_SHAPES = ['lidHalf', 'happyEyes', 'wide', 'roll'];
export function closeEyes(w) {
  w[MORPHS.indexOf('blink')] = 1;
  for (const k of EYE_SHAPES) w[MORPHS.indexOf(k)] = 0;
  return w;
}

// Positions with the morphs applied, into `out`.
function applied(geo, w, out = new Float32Array(geo.attributes.position.array.length)) {
  out.set(geo.attributes.position.array);
  geo.morphAttributes.position.forEach((a, k) => {
    const d = a.array, v = w[k];
    if (v) for (let i = 0; i < out.length; i++) out[i] += d[i] * v;
  });
  return out;
}

export function bakeFace(geo, w) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(applied(geo, w), 3).setUsage(THREE.DynamicDrawUsage));
  for (const k of ['normal', 'color', 'aSurf']) g.setAttribute(k, geo.attributes[k].clone());
  g.setAttribute('aTrail', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));   // a face never trails (bake.js)
  g.setIndex(geo.index.clone());
  g.computeBoundingSphere();
  g.boundingSphere.radius += 0.02;           // room for the features to move
  return g;
}
export function poseFace(drawn, geo, w) {
  applied(geo, w, drawn.attributes.position.array);
  drawn.attributes.position.needsUpdate = true;
}

export function faceMetrics(geo, w) {
  const p = applied(geo, w), R = geo.userData.ranges;
  const v = (i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
  const ys = (r) => { const out = []; for (let i = r[0]; i < r[1]; i++) out.push(v(i)); return out; };
  const mouthV = ys(R.mouth);
  const mid = Math.floor(MOUTH_N / 2);
  const centreY = (mouthV[mid * 2][1] + mouthV[mid * 2 + 1][1]) / 2;
  const cornerY = (mouthV[0][1] + mouthV[1][1] + mouthV[mouthV.length - 2][1] + mouthV[mouthV.length - 1][1]) / 4;
  const mouthOpen = mouthV[mid * 2][1] - mouthV[mid * 2 + 1][1];
  // The camera's left brow (x < 0): inner pair first, outer pair last.
  const b = ys(R['brow-1']);
  const inner = (b[0][1] + b[1][1]) / 2, outer = (b[b.length - 2][1] + b[b.length - 1][1]) / 2;
  const basisBrow = BROW.z + HEAD_C;
  const e = ys(R['eye-1']);
  const eyeYs = e.map((q) => q[1]), eyeXs = e.map((q) => q[0]), darkYs = eyeYs.slice(0, -SEGS);   // the dark is all inside the rim
  const sh = ys(R['shine-1']);
  const shineR = Math.max(...sh.slice(1).map((q) => Math.hypot(q[0] - sh[0][0], q[1] - sh[0][1])));
  return {
    shine: +shineR.toFixed(4),
    mouthCorner: +(cornerY - centreY).toFixed(4),
    mouthOpen: +mouthOpen.toFixed(4),
    browTilt: +(inner - outer).toFixed(4),
    browLift: +(((inner + outer) / 2) - basisBrow).toFixed(4),
    lidGap: +(Math.max(...eyeYs) - Math.min(...eyeYs)).toFixed(4),
    gazeX: +(((Math.max(...eyeXs) + Math.min(...eyeXs)) / 2) + EX).toFixed(4),
    gazeY: +(((Math.max(...darkYs) + Math.min(...darkYs)) / 2) - (HEAD_C + EZ)).toFixed(4),
  };
}
