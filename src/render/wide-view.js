// The whole office with the row of buildings behind it, for a window of any shape. The board the world
// stands on ends a little way out, so a view that only backs off until the office fits shows where the
// ground stops: under the office in a tall window, in the bottom corners of a wide one. This picks the
// view that keeps both lower corners on the board, with the office large and a strip of sky on top.

const { sin, cos, tan, hypot, abs, log, max, min, PI } = Math;
export const BOARD = [17.25, 15.25];   // the least ground there is past the office's floor, in x and in z
const GROUND = -0.3;
const roofs = (size) => (size < 12 ? 6 : 13);   // how high the buildings behind stand, about: houses, then towers
const ANGLE = 0.67, PITCH = 0.39, LENS = 40, FAR = 1.5;   // the view wanted, where the window allows it
// A tall window may turn the view along the office, climb, and widen the lens, in full from the second
// shape on. A wide one may come lower and widen the lens, to keep the roofs in.
const TALL = [1.3, 0.5], TALL_LENS = 50;
const TURNS = [0, 1, 2, 3, 4].map((i) => ANGLE + i * 0.145), CLIMBS = [0, 1, 2, 3, 4, 5, 6].map((j) => PITCH + j * 0.085);
const LOWER = [0.27, 0.31, 0.35, PITCH], WIDER = [LENS, 46, 52];

// W and D are the office's floor. -> { angle: from z toward x, pitch, dist, back: how far past the
// middle it looks, fov in degrees }. Each side of the office gets the same view, mirrored.
export function wideView(W, D, aspect) {
  const tall = min(1, max(0, (TALL[0] - aspect) / (TALL[0] - TALL[1]))), size = hypot(W, D), roof = roofs(size);
  const lenses = tall ? [LENS + (TALL_LENS - LENS) * tall] : WIDER;
  let best = null, least = Infinity;
  for (const fov of lenses) for (const angle of tall ? TURNS : [ANGLE]) for (const pitch of tall ? CLIMBS : LOWER) {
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
        + max(0, 0.8 - max(wide, -low)) + 0.5 * (angle - ANGLE) + 0.8 * abs(pitch - PITCH) + 0.01 * (fov - lenses[0]) + 0.01 * abs(back) + 0.35 * (1 - tall) * abs(log(far / FAR));
      if (cost < least) { least = cost; best = { angle, pitch, dist, back, fov }; }
    }
  }
  return best;
}
