import * as THREE from 'three';
import { getTemplate } from './models.js';
import { PALETTE } from './palette.js';

// Baking and shading for the world outside the office. Everything that stands still is written into
// a few vertex soups that share one material, so a whole city block is one draw call. Each vertex
// carries its colour, a surface kind (procedural brick, paving, grass, ...) and a glow that comes on
// once night passes the vertex's own threshold, so windows light one by one.
//
// A colour argument is a palette key, or a '#rrggbb' that mix() made from palette keys.

export const KIND = { plain: 0, grass: 1, paving: 2, asphalt: 3, boards: 4, water: 5, brick: 6, siding: 7, shingle: 8, gravel: 9, mown: 10, leaf: 11, plaza: 12, concrete: 13, glass: 14 };
const LIMB = { legl: 1, legr: 2, arml: 3, armr: 4 };   // moving parts of a walker, stored 32 kinds apart

// A small seeded generator, so every layout is the same on every load.
export function seeded(seed) {
  let s = (seed * 48271 + 11) % 2147483647 || 7;
  const next = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  next(); next();
  return next;
}
const hash = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };

const rgbCache = new Map();
export function rgb(color) {
  let c = rgbCache.get(color);
  if (c) return c;
  const hex = PALETTE[color] ?? color;
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`outdoors: unknown colour ${color}`);
  const n = parseInt(hex.slice(1), 16);
  c = [n >> 16, (n >> 8) & 255, n & 255];
  rgbCache.set(color, c);
  return c;
}
export function mix(a, b, t) {
  const p = rgb(a), q = rgb(b);
  return `#${p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
const NO_GLOW = [0, 0, 0, 255];

// A window: its glass by day, and whether, when and how warmly it is lit at night. `lit` is the share
// of windows that light up at all.
const GLASS = [0, 0.12, 0.24, 0.36].map((t) => mix('out_window', 'out_car_glass', t));
const WARM = [mix('lamp_warm', 'out_headlight', 0.4), 'lamp_warm', mix('lamp_warm', 'lamp_cool', 0.25)];
export function pane(seed, n, lit = 0.5) {
  const a = hash(seed, n), b = hash(seed + 9.1, n * 1.7), c = hash(seed + 3.3, n * 2.9);
  const col = GLASS[Math.floor(b * GLASS.length)];
  if (a >= lit) return { col, glow: NO_GLOW };
  const hue = rgb(c < 0.1 ? 'lamp_cool' : WARM[Math.floor(c * WARM.length)]), k = 0.5 + 0.5 * b;
  return { col, glow: [hue[0] * k, hue[1] * k, hue[2] * k, 255 * (0.15 + 0.6 * (a / lit))] };
}

// ---- kit pieces -------------------------------------------------------------------------------

// A kit material's name says how to colour it (the list is in blender/props/out_kit.py):
// '<type>:<key>[:<percent>][~<kind>][-<limb>]'.
export function readMaterial(name) {
  const m = /^([cswg]):([a-z0-9_]+)(?::(\d+))?(?:~(\d+))?(?:-([a-z]+))?$/.exec(name);
  if (!m) throw new Error(`outdoors: kit material ${name}`);
  const [, type, key, at = 0, kind = 0, limb] = m;
  if (limb && !LIMB[limb]) throw new Error(`outdoors: unknown limb in ${name}`);
  return { type, key, at: Number(at) / 100, kind: (type === 'w' ? KIND.glass : Number(kind)) + 32 * (LIMB[limb] ?? 0) };
}

// Which triangles face down so steeply that the overhead view, 35 degrees down, never sees their front.
function undersides(pos) {
  return Uint8Array.from({ length: pos.length / 9 }, (_, t) => {
    const i = t * 9, ax = pos[i + 3] - pos[i], ay = pos[i + 4] - pos[i + 1], az = pos[i + 5] - pos[i + 2], bx = pos[i + 6] - pos[i], by = pos[i + 7] - pos[i + 1], bz = pos[i + 8] - pos[i + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    return ny < -0.82 * Math.hypot(nx, ny, nz) ? 1 : 0;
  });
}

const flat = new Map();
// A piece as parts of loose triangles, one part for each of its materials.
function partsOf(name) {
  let parts = flat.get(name);
  if (parts) return parts;
  const root = getTemplate('out_kit')?.getObjectByName(name);
  if (!root) return null;
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert(), mw = new THREE.Matrix4();
  parts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(mw.multiplyMatrices(inv, o.matrixWorld));
    const pos = g.attributes.position.array;
    parts.push({ pos, nor: g.attributes.normal.array, n: g.attributes.position.count, under: undersides(pos), ...readMaterial(o.material.name) });
  });
  flat.set(name, parts);
  return parts;
}
export const hasPiece = (name) => !!partsOf(name);

const boxes = new Map();
// The floor rectangle and height of a piece: { x0, x1, z0, z1, y1 }.
export function pieceBox(name) {
  let b = boxes.get(name);
  if (b) return b;
  b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, y1: 0 };
  for (const { pos, n } of partsOf(name)) {
    for (let i = 0; i < n * 3; i += 3) {
      b.x0 = Math.min(b.x0, pos[i]); b.x1 = Math.max(b.x1, pos[i]);
      b.y1 = Math.max(b.y1, pos[i + 1]);
      b.z0 = Math.min(b.z0, pos[i + 2]); b.z1 = Math.max(b.z1, pos[i + 2]);
    }
  }
  boxes.set(name, b);
  return b;
}

// ---- the soup ---------------------------------------------------------------------------------

const UP = [0, 1, 0];
export class Soup {
  // seenFrom: the lowest height anybody looks from; kit pieces lose the undersides below it.
  constructor(verts = 4096, seenFrom = -Infinity) { this.n = 0; this.seenFrom = seenFrom; this.alloc(verts); }

  alloc(cap) {
    const grow = (T, k, old) => { const a = new T(cap * k); if (old) a.set(old.subarray(0, this.n * k)); return a; };
    this.pos = grow(Float32Array, 3, this.pos);
    this.nor = grow(Int8Array, 4, this.nor);
    this.col = grow(Uint8Array, 4, this.col);
    this.glow = grow(Uint8Array, 4, this.glow);
    this.cap = cap;
  }

  vert(x, y, z, nx, ny, nz, c, kind, g, k = 1) {
    if (this.n === this.cap) this.alloc(this.cap * 2);
    const i = this.n++, a = i * 3, b = i * 4;
    this.pos[a] = x; this.pos[a + 1] = y; this.pos[a + 2] = z;
    this.nor[b] = nx * 127; this.nor[b + 1] = ny * 127; this.nor[b + 2] = nz * 127;
    this.col[b] = c[0] * k; this.col[b + 1] = c[1] * k; this.col[b + 2] = c[2] * k; this.col[b + 3] = kind;
    this.glow[b] = g[0]; this.glow[b + 1] = g[1]; this.glow[b + 2] = g[2]; this.glow[b + 3] = g[3];
  }

  // A triangle facing n, whichever way its corners were given.
  tri(p, q, r, n, c, kind = 0, g = NO_GLOW) {
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2];
    const facing = (ay * bz - az * by) * n[0] + (az * bx - ax * bz) * n[1] + (ax * by - ay * bx) * n[2];
    for (const v of facing < 0 ? [p, r, q] : [p, q, r]) this.vert(v[0], v[1], v[2], n[0], n[1], n[2], c, kind, g);
  }

  quad(a, b, c, d, n, color, kind = 0, g = NO_GLOW) {
    const k = rgb(color);
    this.tri(a, b, c, n, k, kind, g);
    this.tri(a, c, d, n, k, kind, g);
  }

  // An upright box on y0; its underside is never seen. `sides` is a mask of the faces to draw: 1 +x,
  // 2 -x, 4 +z, 8 -z, before the turn `ry`.
  box(x, y0, z, w, h, d, color, { kind = 0, top = color, topKind = 0, ry = 0, sides = 15 } = {}) {
    const c = Math.cos(ry), s = Math.sin(ry), a = w / 2, b = d / 2, y1 = y0 + h;
    const at = (px, pz, y) => [x + px * c + pz * s, y, z - px * s + pz * c];
    const face = (px, pz, qx, qz, nx, nz) => this.quad(at(px, pz, y0), at(qx, qz, y0), at(qx, qz, y1), at(px, pz, y1), [nx * c + nz * s, 0, -nx * s + nz * c], color, kind);
    if (sides & 1) face(a, b, a, -b, 1, 0);
    if (sides & 2) face(-a, -b, -a, b, -1, 0);
    if (sides & 4) face(-a, b, a, b, 0, 1);
    if (sides & 8) face(a, -b, -a, -b, 0, -1);
    this.quad(at(-a, b, y1), at(a, b, y1), at(a, -b, y1), at(-a, -b, y1), UP, top, topKind);
  }

  // A convex outline [[x, z], ...] lying flat at y.
  poly(pts, y, color, kind = 0) {
    const c = rgb(color), p = pts.map(([x, z]) => [x, y, z]);
    for (let i = 1; i < p.length - 1; i++) this.tri(p[0], p[i], p[i + 1], UP, c, kind);
  }
  rect(x0, x1, z0, z1, y, color, kind = 0) { this.poly([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y, color, kind); }
  disc(x, z, r, y, color, kind = 0, n = 28) {
    this.poly(Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; return [x + r * Math.cos(t), z + r * Math.sin(t)]; }), y, color, kind);
  }

  // The flat band between two outlines with the same number of points.
  band(outer, inner, y, color, kind = 0) {
    const at = ([x, z]) => [x, y, z];
    outer.forEach((p, i) => { const j = (i + 1) % outer.length; this.quad(at(p), at(outer[j]), at(inner[j]), at(inner[i]), UP, color, kind); });
  }

  // The wall under a convex outline, facing outward.
  skirt(pts, y0, y1, color, kind = 0) {
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    pts.forEach(([x, z], i) => {
      const [X, Z] = pts[(i + 1) % pts.length], l = Math.hypot(X - x, Z - z);
      if (l < 1e-4) return;
      let nx = (Z - z) / l, nz = (x - X) / l;
      if (nx * ((x + X) / 2 - cx) + nz * ((z + Z) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
      this.quad([x, y0, z], [X, y0, Z], [X, y1, Z], [x, y1, z], [nx, 0, nz], color, kind);
    });
  }

  // A kit piece, placed, turned, scaled and coloured. slots: { wall: colour }; lit: the share of its
  // windows lit at night; haze: [colour, amount] for things far away. Points on the floor are darker,
  // the soft contact shade the office gets from its occlusion pass.
  kit(name, x, y, z, { ry = 0, s = 1, sy = s, slots = {}, seed = 1, lit = 0.6, haze = null } = {}) {
    const parts = partsOf(name);
    if (!parts) return false;
    const c = Math.cos(ry), q = Math.sin(ry);
    for (const p of parts) {
      let color = p.key, g = NO_GLOW;
      if (p.type === 's') {
        color = slots[p.key];
        if (!color) throw new Error(`outdoors: ${name} needs a colour for ${p.key}`);
      } else if (p.type === 'w') {
        ({ col: color, glow: g } = pane(seed, Number(p.key) + 1, lit));
      } else if (p.type === 'g') {
        g = [...rgb(p.key), p.at * 255];
      }
      const k = rgb(haze ? mix(color, haze[0], haze[1]) : color);
      for (let i = 0; i < p.n; i++) {
        if (i % 3 === 0 && p.under[i / 3] && y + p.pos[i * 3 + 1] * sy < this.seenFrom) { i += 2; continue; }
        const a = i * 3, px = p.pos[a] * s, py = p.pos[a + 1], pz = p.pos[a + 2] * s, nx = p.nor[a], nz = p.nor[a + 2];
        this.vert(x + px * c + pz * q, y + py * sy, z - px * q + pz * c, nx * c + nz * q, p.nor[a + 1], -nx * q + nz * c, k, p.kind, g, py < 0.04 ? 0.82 : 1);
      }
    }
    return true;
  }

  // Whatever reaches the board's edges carried on `by` metres past them: its roads, pavements and grass.
  // Nothing under `low` counts.
  apron({ x0, x1, z0, z1 }, by, low) {
    const out = new Soup(512), E = 1e-3;
    const carry = (from, axis, edge, dir) => {
      const other = 2 - axis;
      for (let t = 0, last = from.n; t < last; t += 3) {
        const n = [0, 1, 2].map((k) => from.nor[t * 4 + k] / 127);
        if (Math.abs(n[axis]) > 0.5 || n[1] < -0.5) continue;
        for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
          const ends = [t + i, t + j].map((v) => [0, 1, 2].map((k) => from.pos[v * 3 + k]));
          if (!ends.every((p) => (p[axis] - edge) * dir > -E && p[1] > low)) continue;
          if (Math.abs(ends[0][other] - ends[1][other]) + Math.abs(ends[0][1] - ends[1][1]) < E) continue;
          const at = (p, far) => p.map((v, k) => (k === axis ? edge + far * dir : v));
          const c = [0, 1, 2].map((k) => from.col[t * 4 + k]), kind = from.col[t * 4 + 3], [p, q] = ends;
          out.tri(at(p, 0), at(q, 0), at(q, by), n, c, kind);
          out.tri(at(p, 0), at(q, by), at(p, by), n, c, kind);
        }
      }
    };
    carry(this, 0, x0, -1); carry(this, 0, x1, 1);
    // Along z from the wider ground, so the corners are filled as well.
    for (const from of [out, this]) { carry(from, 2, z0, -1); carry(from, 2, z1, 1); }
    return out;
  }

  // lastFirst: triangles in the reverse of the order they were added, for layers built bottom up.
  geometry(lastFirst = false) {
    const g = new THREE.BufferGeometry(), n = this.n;
    const part = (all, k) => {
      const a = all.slice(0, n * k), step = k * 3;
      if (lastFirst) for (let t = 0; t < a.length; t += step) a.set(all.subarray(n * k - t - step, n * k - t), t);
      return a;
    };
    g.setAttribute('position', new THREE.BufferAttribute(part(this.pos, 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(part(this.nor, 4), 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(part(this.col, 4), 4, true));
    g.setAttribute('aGlow', new THREE.BufferAttribute(part(this.glow, 4), 4, true));
    return g;
  }

  // The same triangles as one geometry per `cell` metres of ground, so what is off screen can be
  // skipped. Blocks under `least` corners share one geometry between them instead of a draw each.
  geometries(cell, least = 1500) {
    const blocks = new Map(), of = new Int32Array(this.n / 3);
    const key = (t) => (Math.floor((this.pos[t * 9] + this.pos[t * 9 + 3] + this.pos[t * 9 + 6]) / (3 * cell)) + 512) * 1024 + Math.floor((this.pos[t * 9 + 2] + this.pos[t * 9 + 5] + this.pos[t * 9 + 8]) / (3 * cell)) + 512;
    for (let t = 0; t < of.length; t++) { of[t] = key(t); blocks.set(of[t], (blocks.get(of[t]) ?? 0) + 3); }
    const whole = [...blocks].filter(([, n]) => n >= least).map(([k]) => k), parts = new Map(whole.map((k) => [k, new Soup(blocks.get(k))]));
    let rest = null;
    for (let t = 0; t < of.length; t++) {
      const s = parts.get(of[t]) ?? (rest ??= new Soup(2048));
      if (s.n + 3 > s.cap) s.alloc(s.cap * 2);
      s.pos.set(this.pos.subarray(t * 9, t * 9 + 9), s.n * 3);
      for (const k of ['nor', 'col', 'glow']) s[k].set(this[k].subarray(t * 12, t * 12 + 12), s.n * 4);
      s.n += 3;
    }
    return [...parts.values(), ...(rest ? [rest] : [])].map((s) => s.geometry());
  }
}

// ---- shading ----------------------------------------------------------------------------------

// Uniforms shared by every outdoor material. uAir pales the picture drawn for the office windows.
// uHome: the office's half width and depth, and how strongly it glows onto what is near it at night.
export const OUT = {
  uHome: { value: new THREE.Vector3(1, 1, 0) }, uLamp: { value: new THREE.Color(PALETTE.lamp_warm) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() },
  uSky: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
  uNight: { value: 0 }, uWin: { value: 1 }, uTime: { value: 0 }, uCloud: { value: 0 },
  uSunMap: { value: null }, uSunM: { value: new THREE.Matrix4() }, uTexel: { value: 1 / 2048 }, uAir: { value: new THREE.Vector4(0, 0, 0, 0) },
};

const VERT = /* glsl */`
attribute vec4 aCol; attribute vec4 aGlow;
varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying vec4 vGlow; flat varying float vKind;
void main() {
  float tag = floor(aCol.w * 255.0 + 0.5), limb = floor(tag / 32.0);
  vKind = tag - limb * 32.0;
  vCol = pow(aCol.rgb, vec3(2.2));
  vGlow = vec4(pow(aGlow.rgb, vec3(2.2)), aGlow.a);
  vec3 p = position, n = normal.xyz;
  if (limb > 0.5) {
    // Limbs swing about the hip or shoulder by the distance walked, so feet never slide on the spot.
    float side = (limb < 1.5 || limb > 3.5) ? 1.0 : -1.0, pivot = limb < 2.5 ? 0.32 : 0.6;
    float a = sin((modelMatrix[3].x + modelMatrix[3].z) * 7.0) * 0.55 * side, c = cos(a), s = sin(a);
    p = vec3(p.x * c - (p.y - pivot) * s, p.x * s + (p.y - pivot) * c + pivot, p.z);
  }
  vec4 w = modelMatrix * vec4(p, 1.0);
  vW = w.xyz;
  vN = mat3(modelMatrix) * n;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */`
uniform vec3 uSunDir, uSunColor, uSky, uGround, uHome, uLamp;
uniform float uNight, uWin, uTime, uCloud, uTexel; uniform vec4 uAir;
uniform sampler2DShadow uSunMap; uniform mat4 uSunM;
varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying vec4 vGlow; flat varying float vKind;
float h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
// A line of width w every whole step of x, fading out before it gets thinner than a pixel.
float ln(float x, float w) { float f = fwidth(x); float d = abs(fract(x - 0.5) - 0.5); return (1.0 - smoothstep(w, w + f * 1.4, d)) * (1.0 - smoothstep(0.25, 0.6, f)); }
float sunlight(vec3 w, vec3 n) {
  vec4 q = uSunM * vec4(w + n * 0.07 + uSunDir * 0.03, 1.0);
  vec3 c = q.xyz * 0.5 + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  float s = 0.0;
  for (int i = 0; i < 9; i++) s += texture(uSunMap, vec3(c.xy + (vec2(float(i % 3), float(i / 3)) - 1.0) * uTexel * 1.3, c.z));
  return s / 9.0;
}
// The patterns, by KIND. g is the ground position; along runs level across a wall.
vec3 surface(vec3 c, float k, vec3 w, vec3 n) {
  vec2 g = w.xz; float along = dot(w.xz, normalize(vec2(n.z, -n.x) + 1e-5));
  if (k < 0.5) return c;
  if (k < 1.5 || (k > 9.5 && k < 10.5)) {
    c *= 0.9 + 0.13 * ns(g * 0.45) + 0.09 * ns(g * 2.3 + 7.0);
    if (k > 9.5) c *= 1.0 + 0.045 * (smoothstep(0.45, 0.55, abs(fract(g.x * 0.42 + g.y * 0.42) - 0.5) * 2.0) - 0.5);
    return c * (0.96 + 0.08 * ns(g * 9.0));
  }
  if (k < 2.5) { vec2 t = vec2(g.x / 0.8 + 0.5 * mod(floor(g.y / 0.5), 2.0), g.y / 0.5); c *= 0.965 + 0.07 * h2(floor(t)); return c * (1.0 - 0.16 * max(ln(t.x, 0.018), ln(t.y, 0.028))); }
  if (k < 3.5) return c * (0.93 + 0.1 * ns(g * 0.7) + 0.05 * h2(floor(g * 28.0)));
  if (k < 4.5) { float t = (abs(n.y) > 0.5 ? g.y : along) / 0.17; return c * (0.94 + 0.12 * h2(vec2(floor(t), 3.0))) * (1.0 - 0.25 * ln(t, 0.05)); }
  if (k < 5.5) { float r = ns(g * 2.2 + vec2(uTime * 0.22, uTime * 0.13)) + ns(g * 3.1 - vec2(uTime * 0.17, -uTime * 0.2)); return c * (0.88 + 0.12 * r) + vec3(0.32, 0.36, 0.36) * smoothstep(1.42, 1.56, r); }
  if (k < 6.5) { float r = w.y / 0.17; vec2 t = vec2(along / 0.42 + 0.5 * mod(floor(r), 2.0), r); c *= 0.93 + 0.14 * h2(floor(t)); return c * (1.0 + 0.13 * max(ln(t.x, 0.035), ln(t.y, 0.075))); }
  if (k < 7.5) { float r = fract(w.y / 0.23); return c * (0.95 + 0.07 * r) * (1.0 - 0.13 * ln(w.y / 0.23, 0.05)); }
  if (k < 8.5) { float r = floor(w.y / 0.16); float t = along / 0.34 + 0.5 * mod(r, 2.0); return c * (0.9 + 0.17 * h2(vec2(floor(t), r))) * (1.0 - 0.14 * ln(t, 0.04)); }
  if (k < 9.5) return c * (0.92 + 0.08 * ns(g * 1.1) + 0.08 * h2(floor(g * 15.0)));
  if (k < 11.5) return c * (0.76 + 0.4 * ns(g * 4.2 + w.y * 3.1) + 0.12 * ns(vec2(w.y * 9.0, g.x * 8.0 + g.y * 5.0)));
  if (k < 12.5) { vec2 t = g / 1.15; c *= 0.97 + 0.06 * h2(floor(t)); return c * (1.0 - 0.13 * max(ln(t.x, 0.014), ln(t.y, 0.014))); }
  if (k < 13.5) { c *= 0.95 + 0.09 * ns(g * 0.9 + w.y); return n.y > 0.5 ? c * (1.0 - 0.12 * max(ln(g.x / 1.5, 0.008), ln(g.y / 1.5, 0.008))) : c; }
  if (k < 14.5) return c * (0.86 + 0.26 * (0.5 + 0.5 * sin(along * 0.55 + w.y * 0.8 + 1.3)));
  return c;
}
void main() {
  vec3 n = normalize(vN);
  vec3 c = surface(vCol, vKind, vW, n);
  float s = max(dot(n, uSunDir), 0.0);
  if (s > 0.0) s *= sunlight(vW, n);
  if (uCloud > 0.0) { vec2 p = (vW.xz - uSunDir.xz * vW.y) * 0.075 + vec2(uTime * 0.016, uTime * 0.007); s *= 1.0 - uCloud * smoothstep(0.52, 0.78, ns(p) * 0.72 + ns(p * 2.7) * 0.28); }
  vec3 o = c * (uSunColor * s + mix(uGround, uSky, 0.5 * n.y + 0.5)) * RECIPROCAL_PI;
  // A touch less colour than indoors, so the office stays the most vivid thing in view.
  o = mix(vec3(dot(o, vec3(0.3, 0.59, 0.11))), o, 0.92);
  float home = max(0.0, 1.0 - length(max(abs(vW.xz) - uHome.xy, 0.0)) / 7.0);
  o += c * uLamp * (uHome.z * home * home * smoothstep(0.15, 0.6, uNight));
  float on = smoothstep(vGlow.a, vGlow.a + 0.1, uNight);
  o = mix(o, o * 0.3, on * step(0.02, vGlow.r)) + vGlow.rgb * on * uWin;
  if (uAir.w > 0.0) o = mix(o, uAir.rgb, uAir.w * (0.45 + 0.55 * smoothstep(3.0, 22.0, distance(vW, cameraPosition))));
  gl_FragColor = vec4(o, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Low: the scenery fills most of the screen, so everything but the shadow is worked out at the
// corners, tone mapped there too. A pixel reads the shadow once and picks between the corner's
// colours in sun and in shade. Nothing has a pattern, and no moving thing has limbs.
const VERT_LITE = /* glsl */`
#include <common>
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
attribute vec4 aCol; attribute vec4 aGlow;
uniform vec3 uSunDir, uSunColor, uSky, uGround, uLamp; uniform float uNight, uWin; uniform vec4 uAir; uniform mat4 uSunM;
varying vec3 vLit, vShade, vAt; varying vec2 vG; varying vec3 vLamp;
vec3 shown(vec3 o) { return uAir.w > 0.0 ? o : sRGBTransferOETF(vec4(NeutralToneMapping(o), 1.0)).rgb; }
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * normal.xyz), c = pow(aCol.rgb, vec3(2.2)), glow = pow(aGlow.rgb, vec3(2.2));
  float on = smoothstep(aGlow.a, aGlow.a + 0.1, uNight), dim = 1.0 - 0.7 * on * step(0.02, glow.r);
  vec3 o = c * mix(uGround, uSky, 0.5 * n.y + 0.5) * RECIPROCAL_PI, s = c * uSunColor * max(dot(n, uSunDir), 0.0) * RECIPROCAL_PI;
  o = mix(vec3(dot(o, vec3(0.3, 0.59, 0.11))), o, 0.92) * dim + glow * on * uWin;
  s = mix(vec3(dot(s, vec3(0.3, 0.59, 0.11))), s, 0.92) * dim + o;
  if (uAir.w > 0.0) { float far = uAir.w * (0.45 + 0.55 * smoothstep(3.0, 22.0, distance(w.xyz, cameraPosition))); o = mix(o, uAir.rgb, far); s = mix(s, uAir.rgb, far); }
  vShade = shown(o); vLit = shown(s);
  vLamp = (shown(o + c * uLamp * smoothstep(0.15, 0.6, uNight)) - vShade) * (uAir.w > 0.0 ? 0.5 : 1.0);
  vG = w.xz;
  vAt = (uSunM * vec4(w.xyz + n * 0.07 + uSunDir * 0.03, 1.0)).xyz * 0.5 + 0.5;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG_LITE = /* glsl */`
uniform vec3 uHome; uniform float uNight; uniform sampler2DShadow uSunMap;
varying vec3 vLit, vShade, vAt; varying vec2 vG; varying vec3 vLamp;
void main() {
  vec3 o = mix(vShade, vLit, any(greaterThan(abs(vAt - 0.5), vec3(0.5))) ? 1.0 : texture(uSunMap, vAt));
  // The colours are tone mapped already, so lamp light fills only the room left under white: added
  // whole, it would clip bright ground to a pure yellow.
  if (uNight > 0.15 && uHome.z > 0.0) { float home = max(0.0, 1.0 - length(max(abs(vG) - uHome.xy, 0.0)) / 7.0); o += (1.0 - min(o, 1.0)) * vLamp * (uHome.z * home * (0.55 + 0.65 * home)); }
  gl_FragColor = vec4(o, 1.0);
}`;

const sceneryMats = {};
export function sceneryMaterial(lite) {
  return (sceneryMats[lite ? 'lite' : 'full'] ??= new THREE.ShaderMaterial(lite
    ? { name: 'outdoors_lite', uniforms: OUT, vertexShader: VERT_LITE, fragmentShader: FRAG_LITE }
    : { name: 'outdoors', uniforms: OUT, vertexShader: VERT, fragmentShader: `#include <common>\n${FRAG}` }));
}

// The same ground past the board's edges, thinning into the sky. uBoard: the edges, x0, x1, z0, z1;
// uThin: how far out of them it starts to thin and where it is gone; uShown: all of it, 0 clear to 1.
const apronMats = {};
export const APRON = { uBoard: { value: new THREE.Vector4() }, uThin: { value: new THREE.Vector2() }, uShown: { value: 1 } };
export function apronMaterial(lite) {
  const thin = (src, at) => src
    .replace('void main() {', 'uniform vec4 uBoard; uniform vec2 uThin; uniform float uShown;\nvoid main() {')
    .replace('gl_FragColor = vec4(o, 1.0);', `gl_FragColor = vec4(o, uShown - uShown * smoothstep(uThin.x, uThin.y, length(max(vec2(max(uBoard.x - ${at}.x, ${at}.x - uBoard.y), max(uBoard.z - ${at}.y, ${at}.y - uBoard.w)), 0.0))));`);
  return (apronMats[lite ? 'lite' : 'full'] ??= new THREE.ShaderMaterial({
    name: 'outdoors_apron', uniforms: { ...OUT, ...APRON }, transparent: true,
    vertexShader: lite ? VERT_LITE : VERT, fragmentShader: lite ? thin(FRAG_LITE, 'vG') : `#include <common>\n${thin(FRAG, 'vW.xz')}`,
  }));
}

// Pools of light on the ground at night, and soft shadows under moving things: flat quads with a
// round falloff, drawn over the scenery.
const POOL_VERT = /* glsl */`
attribute vec2 aAt; attribute vec3 aTint; varying vec2 vAt; varying vec3 vTint;
void main() {
  vAt = aAt; vTint = pow(aTint, vec3(2.2));
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
  p = instanceMatrix * p;
  #endif
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
}`;
let poolMat = null, blobMat = null;
export function poolMaterial() {
  return (poolMat ??= new THREE.ShaderMaterial({
    name: 'outdoors_pools', uniforms: OUT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: POOL_VERT,
    fragmentShader: /* glsl */`
uniform float uNight; varying vec2 vAt; varying vec3 vTint;
void main() {
  float r = max(0.0, 1.0 - length(vAt));
  gl_FragColor = vec4(vTint * r * r * smoothstep(0.15, 0.6, uNight), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  }));
}
export function blobMaterial() {
  return (blobMat ??= new THREE.ShaderMaterial({
    name: 'outdoors_blobs', uniforms: OUT, transparent: true, depthWrite: false, vertexShader: POOL_VERT,
    fragmentShader: /* glsl */`
uniform float uNight; varying vec2 vAt; varying vec3 vTint;
void main() { float r = max(0.0, 1.0 - length(vAt)); gl_FragColor = vec4(vTint, 0.62 * smoothstep(0.0, 0.75, r) * (1.0 - 0.5 * uNight)); }`,
  }));
}

// A batch of those quads: `rx` by `rz` metres to the edge of the falloff, turned by ry.
export class Pools {
  constructor() { this.pos = []; this.at = []; this.tint = []; }
  add(x, y, z, rx, rz, color, k = 1, ry = 0) {
    const c = rgb(color).map((v) => (v / 255) * k), co = Math.cos(ry), si = Math.sin(ry);
    for (const [u, v] of [[-1, 1], [1, 1], [1, -1], [-1, 1], [1, -1], [-1, -1]]) {
      const px = u * rx, pz = v * rz;
      this.pos.push(x + px * co + pz * si, y, z - px * si + pz * co);
      this.at.push(u, v);
      this.tint.push(...c);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aAt', new THREE.Float32BufferAttribute(this.at, 2));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 3));
    return g;
  }
}

// ---- the scenery's own sun shadow -------------------------------------------------------------
// The office's shadow map is fitted to the office. The world round it barely changes, so it gets a
// map of its own, redrawn only when the sun has moved or a side has been shown or hidden.
export function createSunMap() {
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const mat = new THREE.ShaderMaterial({ name: 'outdoors_caster', side: THREE.DoubleSide, vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }' });
  const box = new THREE.Box3(), dir = new THREE.Vector3(), mid = new THREE.Vector3(), corner = new THREE.Vector3();
  // `maps`: the one in use, and with a `share` a second that the next is drawn into over several frames.
  let maps = [], size = 0, share = Infinity, sunKey = '', shownKey = '', casters = [], left = null;
  function target(n) {
    const depth = new THREE.DepthTexture(n, n, THREE.UnsignedShortType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    // Only the depth is read, so the colour that has to come with it is one byte a texel.
    return new THREE.WebGLRenderTarget(n, n, { depthTexture: depth, generateMipmaps: false, format: THREE.RedFormat });
  }
  function resize(n, count) {
    if (n === size && count === maps.length) return;
    for (const m of maps) { m.depthTexture.dispose(); m.dispose(); }
    size = n;
    maps = Array.from({ length: count }, () => target(n));
    OUT.uTexel.value = 1 / n;
  }
  function clear() { for (const c of casters) scene.remove(c.mesh); casters = []; sunKey = shownKey = ''; left = null; }

  // Draws casters off the front of `left`, about `most` triangles of them, and says whether it is done.
  function drawSome(renderer, into, first, most) {
    for (const c of casters) c.mesh.visible = false;
    for (let n = 0; left.length && n < most;) { const c = left.shift(); c.mesh.visible = true; n += c.tris; }
    const was = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(into);
    if (first) renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(was);
    renderer.autoClear = auto;
    if (left.length) return false;
    left = null;
    return true;
  }

  return {
    clear,
    // list: [{ geometry, of }]; the caster shows and hides with the scene object `of`, when it has one.
    // most: the triangles to draw in one frame when only the sun has moved.
    set(list, bounds, n, most = Infinity) {
      clear();
      share = most;
      casters = list.map(({ geometry, of }) => ({ mesh: new THREE.Mesh(geometry, mat), of, tris: (geometry.index ?? geometry.attributes.position).count / 3 }));
      for (const c of casters) { c.mesh.frustumCulled = false; scene.add(c.mesh); }
      box.copy(bounds);
      resize(n, most < Infinity ? 2 : 1);
    },
    // Redraws what is out of date. whole: in one go, for a picture that can't wait a few frames.
    draw(renderer, sunDir, whole = false) {
      if (!maps.length || !casters.length) return;
      const shown = casters.filter((c) => !c.of || c.of.visible), sun = sunDir.toArray().map((v) => v.toFixed(2)).join(), who = shown.map((c) => casters.indexOf(c)).join();
      const now = who !== shownKey, start = now || ((whole || !left) && sun !== sunKey);
      if (!start && !left) return;
      if (start) { left = shown; shownKey = who; sunKey = sun; aim(sunDir); }
      const into = maps[maps.length - 1];
      if (!drawSome(renderer, into, start, now || whole ? Infinity : share)) return;
      maps.unshift(maps.pop());
      OUT.uSunMap.value = into.depthTexture;
      OUT.uSunM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    },
  };

  function aim(sunDir) {
    box.getCenter(mid);
    cam.position.copy(mid).addScaledVector(dir.copy(sunDir).normalize(), 90);
    cam.lookAt(mid);
    cam.updateMatrixWorld();
    let x = 0, y = 0;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(cam.matrixWorldInverse);
      x = Math.max(x, Math.abs(corner.x)); y = Math.max(y, Math.abs(corner.y));
    }
    cam.left = -x; cam.right = x; cam.top = y; cam.bottom = -y;
    cam.updateProjectionMatrix();
  }
}
