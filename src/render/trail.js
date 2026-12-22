import * as THREE from 'three';

// Loose hair and scarf ends trail behind a moving person, swing past when they stop and settle. Each
// of the head and the torso has one spring for where it is and one for which way it faces; how far a
// vertex follows them is baked into the mesh (bake.js), so nothing is simulated per strand.
//
// A trail writes a Vector4 in its pivot's space: x and z are how far the ends lag sideways, y how far
// they lift, w how far they lag round the neck when the wearer turns (radians). TRAIL_GLSL applies it.

const SWAY = { hz: 1.35, damp: 0.14, lean: 0.075, max: 0.27 };   // lean: seconds of travel the ends hang behind a steady walk
const TURN = { hz: 1.5, damp: 0.17, max: 0.65 };
const STEP = 0.012, JUMP = 1;      // the springs' longest step in seconds; metres in one frame that mean "placed", not "moved"
const SETTLE = 0.5;                // seconds a new person's hair holds still
// A strand swings on an arc: its end rises by LIFT times the square of the reach, or it would stretch.
const LIFT = 1.5;
// How much of a rise or drop of the body reaches the ends: up lifts them and spreads them, down is held back.
const RISE = 1.3, DROP = 0.3, HOP = 0.14;     // HOP: the most either one moves them, in metres
// Hair hangs all round a head: it swings less toward the back than away from it. Scarf tails lie on the
// chest: they only ever swing off it, and out as they slide sideways.
const KIND = { hair: { spin: 1, z: (x, z) => (z > 0 ? z * 0.85 : z) }, scarf: { spin: 0.4, z: (x, z) => Math.max(0, z) + Math.abs(x) * 0.35 } };

const HEAD_Y = 0.22;   // the head's centre above the neck pivot (blender/characters/chibi.py)
const TIE = [0, 0.36, -0.23];   // where a ponytail is tied
const ramp = (x, a, b) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
// Down a strand of length l: it swings from its root like a pendulum, so the share grows evenly along it.
const hang = (x, l) => Math.max(0, Math.min(1, x / l)) ** 1.15;

// What moves in each hairstyle, by share: `fall` hangs below the ears, `back` stands out behind the
// head (a tail or a bunch), `puff` is the outside of a round style. A style not named here is too short
// or too stiff to move.
const STYLES = {
  hair_1: { fall: 0.35 }, hair_2: { fall: 1 }, hair_3: { back: 1 }, hair_6: { puff: 0.13 }, hair_6_hp: { puff: 0.1 },
  hair_8: { puff: 0.13 }, hair_12: { fall: 1 }, hair_13: { fall: 0.85 }, hair_14: { fall: 0.8 }, hair_18: { fall: 0.25, puff: 0.1 },
  hair_19: { fall: 1 }, under_bob: { fall: 0.35 }, under_long: { fall: 1 }, under_curly: { fall: 0.25 },
};

// The bake rule for a hair part, in the head pivot's space, or null for one that holds still.
export function hairTrail(part) {
  const s = STYLES[part];
  if (!s) return null;
  return {
    channel: 0,
    weight: (x, y, z) => Math.max(
      (s.fall ?? 0) * hang(0.16 - y, 0.36),
      (s.back ?? 0) * ramp(-z, 0.21, 0.27) * hang(Math.hypot(x, y - TIE[1], z - TIE[2]) - 0.05, 0.33),
      (s.puff ?? 0) * ramp(Math.hypot(x, y - HEAD_Y, z), 0.24, 0.36),
    ),
  };
}

// The same for the two tails of the wound scarf, in the torso's space.
export const SCARF_TRAIL = { channel: 1, weight: (x, y, z) => hang(0.26 - y, 0.24) * ramp(z, 0.07, 0.11) };

// Moves a vertex by its share k of a trail t. The ends slide round what they hang on, never further in
// than they rest: HEAD and, below the neck, SHOULDERS for hair, CHEST for a scarf. Each is an ellipse's
// half width and half depth, in metres, for the widest build.
const HEAD = [0.255, 0.255], SHOULDERS = [0.25, 0.15], CHEST = [0.2, 0.13];
const NECK = [0.02, -0.06];     // the height over which the head's outline gives way to the shoulders'
const f = (v) => v.toFixed(4), vec2 = ([a, b]) => `vec2(${f(a)}, ${f(b)})`;
export const TRAIL_GLSL = `
vec3 trailed(vec3 p, vec4 t, float k, vec2 body) {
  if (k <= 0.0) return p;
  float c = cos(t.w * k), s = sin(t.w * k), y = p.y + t.y * k;
  vec2 q = vec2(c * p.x + s * p.z, c * p.z - s * p.x) + t.xz * k;
  float r0 = min(length(p.xz / body), 1.0), r = max(length(q / body), 1e-3);
  q *= max(r, r0) / r;
  q *= 1.0 + max(t.y, 0.0) * k * 0.5 / max(length(q), 0.05);
  return vec3(q.x, y, q.y);
}
vec3 trailedHair(vec3 p, vec4 t, float k) {
  return trailed(p, t, k, mix(${vec2(SHOULDERS)}, ${vec2(HEAD)}, smoothstep(${f(NECK[1])}, ${f(NECK[0])}, p.y)));
}
vec3 trailedScarf(vec3 p, vec4 t, float k) { return trailed(p, t, k, ${vec2(CHEST)}); }`;
// The same move on the processor, for checks: writes into p. channel: 0 hair, 1 a scarf.
export function trailed(p, t, k, channel = 0) {
  if (k <= 0) return p;
  const h = Math.max(0, Math.min(1, (p.y - NECK[1]) / (NECK[0] - NECK[1]))), up = h * h * (3 - 2 * h);
  const [a, b] = channel ? CHEST : SHOULDERS.map((v, i) => v + (HEAD[i] - v) * up);
  const c = Math.cos(t.w * k), s = Math.sin(t.w * k);
  const x = c * p.x + s * p.z + t.x * k, z = c * p.z - s * p.x + t.z * k;
  const r0 = Math.min(Math.hypot(p.x / a, p.z / b), 1), r = Math.max(Math.hypot(x / a, z / b), 1e-3), g = Math.max(r, r0) / r;
  const out = g * (1 + (Math.max(t.y, 0) * k * 0.5) / Math.max(Math.hypot(x * g, z * g), 0.05));
  return p.set(x * out, p.y + t.y * k, z * out);
}

// Whether anything trails now: off on Low and for anyone who asked for less motion (index.js).
let wanted = () => true;
export function setTrailing(fn) { wanted = fn; }

const _at = new THREE.Vector3(), _to = new THREE.Vector3(), _d = new THREE.Vector3(), _turn = new THREE.Matrix3();
const soft = (v, max) => max * Math.tanh(v / max);

// Springs that follow a point `at` fixed to `pivot`, and the way the pivot faces; `out` gets the lag.
// kind: 'hair' or 'scarf'.
export function createTrail(pivot, at, kind, out) {
  const anchor = new THREE.Vector3(...at), last = new THREE.Vector3(), vel = new THREE.Vector3();
  const p = new THREE.Vector3(), v = new THREE.Vector3(), rule = KIND[kind];
  let set = false, yaw = 0, y = 0, vy = 0, settling = SETTLE;
  const w = Math.PI * 2 * SWAY.hz, wy = Math.PI * 2 * TURN.hz;
  function reset() { set = false; out.set(0, 0, 0, 0); }
  reset();
  return {
    reset,
    update(dt) {
      if (!wanted()) { if (set) reset(); return; }
      if (!(dt > 0)) return;
      const m = pivot.matrixWorld.elements;
      _at.copy(anchor).applyMatrix4(pivot.matrixWorld);
      const flat = Math.hypot(m[8], m[10]), faces = Math.atan2(m[8], m[10]);
      // Someone placed somewhere new did not swing there, and someone just made is still easing into a pose.
      settling = Math.max(0, settling - dt);
      if (!set || settling || last.distanceTo(_at) > JUMP) {
        p.copy(_at); last.copy(_at); v.set(0, 0, 0); vel.set(0, 0, 0); yaw = y = faces; vy = 0; out.set(0, 0, 0, 0); set = true;
        return;
      }
      const t = Math.min(dt, 0.1), n = Math.ceil(t / STEP), h = t / n;
      vel.lerp(_d.copy(_at).sub(last).divideScalar(dt), 1 - Math.exp(-t * 14));
      last.copy(_at);
      // Lying down, a head faces up and has no heading to turn from.
      if (flat > 0.5) { const turn = faces - yaw; yaw += Math.atan2(Math.sin(turn), Math.cos(turn)); }
      _to.copy(_at).addScaledVector(vel, -SWAY.lean);
      for (let i = 0; i < n; i++) {
        v.addScaledVector(_d.copy(_to).sub(p), w * w * h).multiplyScalar(Math.exp(-2 * SWAY.damp * w * h));
        p.addScaledVector(v, h);
        vy = (vy + (yaw - y) * wy * wy * h) * Math.exp(-2 * TURN.damp * wy * h);
        y += vy * h;
      }
      _d.copy(p).sub(_at).applyMatrix3(_turn.setFromMatrix4(pivot.matrixWorld).invert());
      const reach = Math.hypot(_d.x, _d.z), k = reach > 1e-6 ? soft(reach, SWAY.max) / reach : 1, spin = soft(y - yaw, TURN.max) * rule.spin;
      const x = _d.x * k, z = rule.z(x, _d.z * k);
      out.set(x, soft(_d.y * (_d.y > 0 ? RISE : DROP), HOP) + LIFT * (x * x + z * z + (0.2 * spin) ** 2), z, spin);
    },
  };
}
