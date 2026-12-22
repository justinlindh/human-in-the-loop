import * as THREE from 'three';

// Loose hair and scarf ends trail behind a moving person and settle with a small bounce. One spring for
// the head and one for the torso give an offset; how far each vertex follows it is baked into the mesh
// (bake.js), so nothing is simulated per strand.

const TRAIL = { hz: 1.6, damp: 0.27, max: 0.14, step: 0.012, jump: 1 };
// How much of the offset is kept toward the body (hair would sink into the back, tails into the chest)
// and along the strand (which would stretch it).
const INWARD = { hair: 0.45, scarf: 0 };
const ALONG = 0.45;

const HEAD_Y = 0.22;   // the head's centre above the neck pivot (blender/characters/chibi.py)
const ramp = (x, a, b) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

// What moves in each hairstyle, by share: `fall` hangs below the ears, `back` stands out behind the
// head (a tail or a bunch), `puff` is the outside of a round style. A style not named here is too short
// or too stiff to move.
const STYLES = {
  hair_1: { fall: 0.5 }, hair_2: { fall: 1 }, hair_3: { back: 1 }, hair_6: { puff: 0.3 }, hair_6_hp: { puff: 0.2 },
  hair_8: { puff: 0.3 }, hair_12: { fall: 1 }, hair_13: { fall: 0.85 }, hair_14: { fall: 0.8 }, hair_18: { fall: 0.45, puff: 0.2 },
  hair_19: { fall: 1 }, under_bob: { fall: 0.5 }, under_long: { fall: 1 }, under_curly: { fall: 0.4 },
};

// The bake rule for a hair part, in the head pivot's space, or null for one that holds still.
export function hairTrail(part) {
  const s = STYLES[part];
  if (!s) return null;
  return {
    channel: 0,
    weight: (x, y, z) => Math.max(
      (s.fall ?? 0) * ramp(0.15 - y, 0, 0.3),
      (s.back ?? 0) * ramp(-z, 0.22, 0.35),
      (s.puff ?? 0) * ramp(Math.hypot(x, y - HEAD_Y, z), 0.24, 0.36),
    ),
  };
}

// The same for the two tails of the wound scarf, in the torso's space.
export const SCARF_TRAIL = { channel: 1, weight: (x, y, z) => ramp(0.26 - y, 0, 0.18) * ramp(z, 0.07, 0.11) };

const _at = new THREE.Vector3(), _d = new THREE.Vector3(), _turn = new THREE.Matrix3();

// Whether anything trails now: off on Low and for anyone who asked for less motion (index.js).
let wanted = () => true;
export function setTrailing(fn) { wanted = fn; }

// A spring that follows a point `at` fixed to `pivot`; `out` gets how far it lags, in the pivot's space.
export function createTrail(pivot, at, kind, out) {
  const anchor = new THREE.Vector3(...at), p = new THREE.Vector3(), v = new THREE.Vector3();
  const inward = INWARD[kind], away = Math.sign(at[2]);
  let set = false;
  const w = Math.PI * 2 * TRAIL.hz;
  function reset() { set = false; out.set(0, 0, 0); }
  return {
    reset,
    update(dt) {
      if (!wanted()) { if (set) reset(); return; }
      if (!(dt > 0)) return;
      _at.copy(anchor).applyMatrix4(pivot.matrixWorld);
      // Someone placed somewhere new did not swing there.
      if (!set || p.distanceTo(_at) > TRAIL.jump) { p.copy(_at); v.set(0, 0, 0); out.set(0, 0, 0); set = true; return; }
      const n = Math.max(1, Math.ceil(Math.min(dt, 0.1) / TRAIL.step)), h = Math.min(dt, 0.1) / n;
      for (let i = 0; i < n; i++) {
        v.addScaledVector(_d.copy(_at).sub(p), w * w * h).multiplyScalar(Math.max(0, 1 - 2 * TRAIL.damp * w * h));
        p.addScaledVector(v, h);
      }
      _d.copy(p).sub(_at);
      const far = _d.length();
      if (far > TRAIL.max) { _d.multiplyScalar(TRAIL.max / far); p.copy(_at).add(_d); }
      _d.applyMatrix3(_turn.setFromMatrix4(pivot.matrixWorld).invert());
      _d.y *= ALONG;
      if (_d.z * away < 0) _d.z *= inward;
      out.copy(_d);
    },
  };
}
