// The whole office with the row of buildings behind it, for a window of any shape. A wide window gets
// one view, far enough back for the park and the street; it looks past the board the world stands on,
// so it needs the ground outdoors.js carries on with (reach). In a tall one that view leaves a small
// office between sky and bare ground, so this picks the view that keeps both lower corners on the
// board, with the office large and a strip of sky on top.

const { sin, cos, tan, hypot, abs, log, max, min, PI } = Math;
export const BOARD = [17.25, 15.25];   // the least ground there is past the office's floor, in x and in z
const GROUND = -0.3;
const roofs = (size) => (size < 12 ? 6 : 13);   // how high the buildings behind stand, about: houses, then towers
const ANGLE = 0.67, PITCH = 0.39, LENS = 40, FAR = 1.5, LIFT = 4;   // the view a wide window gets
// Between these shapes it comes closer, so the office keeps its share of the width. Any closer and the
// near corner of the smallest office would be under the picture.
const CLOSER = [16 / 9, 2.17];
// A tall window may turn the view along the office, climb, and widen the lens, in full from the second
// shape on.
const TALL = [1.3, 0.5], TALL_LENS = 50;
const TURNS = [0, 1, 2, 3, 4].map((i) => ANGLE + i * 0.145), CLIMBS = [0, 1, 2, 3, 4, 5, 6].map((j) => PITCH + j * 0.085);

// W and D are the office's floor. -> { angle: from z toward x, pitch, dist, back: how far past the
// middle it looks, lift: how far above the floor, fov in degrees }. Each side of the office gets the
// same view, mirrored.
export function wideView(W, D, aspect) {
  const size = hypot(W, D), roof = roofs(size);
  if (aspect >= TALL[0]) return { angle: ANGLE, pitch: PITCH, dist: ((9 + FAR * size) * CLOSER[0]) / min(CLOSER[1], max(CLOSER[0], aspect)), back: 0, lift: LIFT, fov: LENS };
  const tall = min(1, (TALL[0] - aspect) / (TALL[0] - TALL[1])), fov = LENS + (TALL_LENS - LENS) * tall;
  let best = null, least = Infinity;
  for (const angle of TURNS) for (const pitch of CLIMBS) {
    const h = tan((fov * PI) / 360), sa = sin(angle), ca = cos(angle), sp = sin(pitch), cp = cos(pitch);
    for (let far = 0.6; far < 3.4; far *= 1.12) for (let back = -4; back <= 16; back += 2) {
      const dist = 9 + far * size, up = dist * sp, out = dist * cp - back;
      const seen = (x, y, z) => {
        const d = out - x * sa - z * ca, e = up - y, f = d * cp + e * sp;
        return [(x * ca - z * sa) / f / h / aspect, (d * sp - e * cp) / f / h];
      };
      // The ground at both sides of the picture, at height v in it.
      const grounded = (v) => {
        const down = sp - v * h * cp;
        if (down <= 0) return true;
        const t = (up - GROUND) / down, near = out - t * (cp + v * h * sp), side = t * h * aspect;
        return [1, -1].every((q) => abs(sa * near + ca * side * q) < W / 2 + BOARD[0] && abs(ca * near - sa * side * q) < D / 2 + BOARD[1]);
      };
      const middle = seen(0, GROUND, 0)[1];
      if (!grounded(-1) || (middle > -1 && !grounded(middle))) continue;
      let wide = 0, low = 0;
      for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) {
        const [u, v] = seen(x, 0, z);
        wide = max(wide, abs(u)); low = min(low, v);
      }
      const sky = (1 - max(seen(0, roof, -D / 2 - BOARD[1])[1], seen(-W / 2 - BOARD[0], roof, 0)[1])) / 2;
      const cost = 4 * max(0, wide - 0.95) + 4 * max(0, -0.85 - low) + 3 * max(0, 0.12 - sky) + 3 * max(0, sky - 0.22)
        + max(0, 0.8 - max(wide, -low)) + 0.5 * (angle - ANGLE) + 0.8 * abs(pitch - PITCH) + 0.01 * abs(back) + 0.35 * (1 - tall) * abs(log(far / FAR));
      if (cost < least) { least = cost; best = { angle, pitch, dist, back, lift: 0, fov }; }
    }
  }
  return best;
}
