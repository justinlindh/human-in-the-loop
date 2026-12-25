// The way for something long on wheels from the door to its place, planned for its whole outline and not
// only its middle: it is a turned box, and has to clear the furniture while it turns too.

const { abs, atan2, cos, floor, hypot, max, min, round, sin, PI } = Math;
const CELL = 0.2, TURNS = 8, TURN = PI / TURNS;   // the steps it is planned in: metres, and turns within half a circle (a box looks the same after that)
const AIR_M = 0.04, EASY_M = 0.2;             // it keeps this far from furniture, and this far where it can
const BODY_M = 0.25, WIDE_M = 0.45;           // and the same for people standing: half a body with a little air, and a step more
const THROUGH = 400, ONTO = 30, NEAR = 1.5;   // what a metre through furniture, over somebody or close by costs, in metres of open floor
const SIDEWAYS = 0.8, TURN_M = 0.4;           // what rolling broadside costs on top, and a turn, in metres a radian
const EAGER = 1.3;                            // how much it heads for the door: above 1 the search is quicker and the way a little longer
const ASIDE_M = 1.5, ASIDE = 5;               // how far from the door it may come in where it can't stand there, and what a metre of that costs
const FINE_M = 0.1, SPANS = [16, 8, 4, 2, 1], PASSES = 8;   // the finished way: how far apart its points are, and how it is pulled straight, long stretches first
const EASY = NEAR / 2;                        // how near things that may bring it
const ALONG = 0.3, SWING_M = 1.2;             // how firmly it turns along its way, and from how far out it turns into its place
const mix = (a, b, k) => a + (b - a) * k;

// How far a point lies from the cart standing at `at`; 0 inside it.
export function offCart(p, at, yaw, half) {
  const x = p.x - at.x, z = p.z - at.z;
  return hypot(max(0, abs(x * cos(yaw) - z * sin(yaw)) - half.x), max(0, abs(x * sin(yaw) + z * cos(yaw)) - half.z));
}

// How far apart a cart at `at` and an upright rectangle are, at least; below 0 how deep it is in it.
export function cartGap(at, yaw, half, r) {
  const c = cos(yaw), s = sin(yaw), a = (r.x1 - r.x0) / 2, b = (r.z1 - r.z0) / 2, x = r.x0 + a - at.x, z = r.z0 + b - at.z;
  return max(
    abs(x) - a - half.x * abs(c) - half.z * abs(s),
    abs(z) - b - half.x * abs(s) - half.z * abs(c),
    abs(x * c - z * s) - half.x - a * abs(c) - b * abs(s),
    abs(x * s + z * c) - half.z - a * abs(s) - b * abs(c),
  );
}

const walls = ({ W, D }) => [
  { x0: -W / 2 - 1, x1: -W / 2, z0: -D, z1: D }, { x0: W / 2, x1: W / 2 + 1, z0: -D, z1: D },
  { x0: -W, x1: W, z0: -D / 2 - 1, z1: -D / 2 }, { x0: -W, x1: W, z0: D / 2, z1: D / 2 + 1 },
];

// Whether a cart can stand at `at` with this much air between it and any furniture or wall.
export const cartFits = (at, yaw, half, L, solid, air = AIR_M) => [...solid, ...walls(L)].every((r) => cartGap(at, yaw, half, r) > air);

//   from, to  { x, z }: the door and its place; yaw: how it stands there; half { x, z }: its half sizes, x along its long side
//   L         the office's { W, D }; solid: the furniture's rectangles, { x0, x1, z0, z1 }
//   standing  [{ x, z }]: where anyone stands or will stand; it keeps off them where it can
// { points: [{ x, z, yaw }], clear }: clear is false when there is no way but through furniture, and the
// points then go through as little of it as they can.
export function planCartWay({ from, to, yaw, half, L, solid, standing = [] }) {
  const rects = [...solid, ...walls(L)], reach = hypot(half.x, half.z) + EASY_M;
  // The grid lies with one of its points on the cart's place, and is as large as the office.
  const i0 = floor((-L.W / 2 - to.x) / CELL), k0 = floor((-L.D / 2 - to.z) / CELL);
  const nx = floor((L.W / 2 - to.x) / CELL) - i0 + 1, nz = floor((L.D / 2 - to.z) / CELL) - k0 + 1, N = nx * nz;
  const nearby = new Array(N);
  // What a metre costs with the cart standing like this.
  function rate(x, z, a, cell) {
    const [boxes, people] = nearby[cell] ??= [
      rects.filter((r) => x > r.x0 - reach - CELL && x < r.x1 + reach + CELL && z > r.z0 - reach - CELL && z < r.z1 + reach + CELL),
      standing.filter((p) => hypot(p.x - x, p.z - z) < reach + WIDE_M + CELL),
    ];
    const at = { x, z };
    let gap = EASY_M, off = WIDE_M;
    for (const r of boxes) gap = min(gap, cartGap(at, a, half, r));
    for (const p of people) off = min(off, offCart(p, at, a, half));
    return (gap < AIR_M ? THROUGH : NEAR * (1 - gap / EASY_M)) + (off < BODY_M ? ONTO : NEAR * (WIDE_M - off) / (WIDE_M - BODY_M));
  }

  // From its place out to the door, cheapest first. A state is a point of the grid and one of the turns.
  const cost = new Float32Array(N * TURNS).fill(Infinity), came = new Int32Array(N * TURNS).fill(-1), done = new Uint8Array(N * TURNS), rates = new Float32Array(N * TURNS).fill(-1);
  const X = (i) => to.x + (i + i0) * CELL, Z = (k) => to.z + (k + k0) * CELL;
  const heap = [];
  const push = (n, f) => {
    let j = heap.push({ n, f }) - 1;
    for (let up; j && heap[up = (j - 1) >> 1].f > f; j = up) { heap[j] = heap[up]; heap[up] = { n, f }; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (!heap.length) return top;
    let j = 0;
    for (;;) {
      let kid = 2 * j + 1;
      if (kid + 1 < heap.length && heap[kid + 1].f < heap[kid].f) kid++;
      if (kid >= heap.length || heap[kid].f >= last.f) break;
      heap[j] = heap[kid]; j = kid;
    }
    heap[j] = last;
    return top;
  };
  const rateAt = (i, k, h) => { const n = (i + k * nx) * TURNS + h; return rates[n] >= 0 ? rates[n] : (rates[n] = rate(X(i), Z(k), yaw + h * TURN, i + k * nx)); };
  const start = (-i0 + -k0 * nx) * TURNS;
  cost[start] = 0; push(start, 0);
  let end = -1, least = Infinity;
  while (heap.length) {
    const { n, f } = pop();
    if (f >= least) break;
    if (done[n]) continue;
    done[n] = 1;
    const h = n % TURNS, cell = (n - h) / TURNS, i = cell % nx, k = (cell - i) / nx, x = X(i), z = Z(k);
    const here = rateAt(i, k, h);
    // It may come in a step aside of the door, where it can stand.
    const aside = max(0, hypot(x - from.x, z - from.z) - CELL * 0.75);
    if (aside < ASIDE_M && (here < THROUGH || !aside) && cost[n] + aside * ASIDE < least) { least = cost[n] + aside * ASIDE; end = n; }
    for (let di = -1; di <= 1; di++) for (let dk = -1; dk <= 1; dk++) for (let dh = -1; dh <= 1; dh++) {
      const a = i + di, b = k + dk;
      if (!(di || dk || dh) || a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const g = (h + dh + TURNS) % TURNS, m = (a + b * nx) * TURNS + g;
      if (done[m]) continue;
      const d = hypot(di, dk) * CELL, turned = yaw + (h + dh / 2) * TURN, far = d + abs(dh) * TURN * TURN_M;
      const broad = d ? abs(di * sin(turned) + dk * cos(turned)) * CELL / d : 0, flat = cost[n] + d * broad * SIDEWAYS;
      if (flat + far * (1 + here) >= cost[m]) continue;
      const there = max(here, rateAt(a, b, g));
      if (flat + far * (1 + there) >= cost[m]) continue;
      // Halfway there too: a corner swings out furthest between two steps.
      const c = flat + far * (1 + max(there, rate(x + di * CELL / 2, z + dk * CELL / 2, turned, cell)));
      if (c < cost[m]) { cost[m] = c; came[m] = n; push(m, c + EAGER * hypot(X(a) - from.x, Z(b) - from.z)); }
    }
  }
  if (end < 0) return { points: [{ ...from, yaw }, { x: to.x, z: to.z, yaw }], clear: false };

  // The states back from its place, the turn followed from step to step so that it never jumps by half a circle.
  const states = [];
  for (let n = end; n >= 0; n = came[n]) states.push(n);
  let turn = 0, was = 0;
  const steps = states.reverse().map((n) => {
    const h = n % TURNS, cell = (n - h) / TURNS, i = cell % nx;
    turn += (h - was + TURNS * 1.5) % TURNS - TURNS / 2; was = h;
    return { x: X(i), z: Z((cell - i) / nx), yaw: yaw + turn * TURN };
  }).reverse();
  const first = steps[0], atDoor = hypot(first.x - from.x, first.z - from.z) <= CELL * 0.75 && cartFits(from, first.yaw, half, L, solid);
  return finish(atDoor ? [{ x: from.x, z: from.z, yaw: first.yaw }, ...steps] : steps);

  // The way in points close together, pulled straight and turned along itself as far as the room allows.
  function finish(way) {
    const fine = (pts) => pts.slice(0, 1).concat(...pts.slice(1).map((b, j) => {
      const a = pts[j], n = max(1, Math.ceil(max(hypot(b.x - a.x, b.z - a.z), abs(b.yaw - a.yaw) * TURN_M) / FINE_M - 1e-6));
      return Array.from({ length: n }, (_, q) => ({ x: mix(a.x, b.x, (q + 1) / n), z: mix(a.z, b.z, (q + 1) / n), yaw: mix(a.yaw, b.yaw, (q + 1) / n) }));
    }));
    const priceAt = (p) => rate(p.x, p.z, p.yaw, max(0, min(nx - 1, round((p.x - to.x) / CELL) - i0)) + max(0, min(nz - 1, round((p.z - to.z) / CELL) - k0)) * nx);
    const searched = fine(way), pts = [...searched], price = pts.map(priceAt), last = pts.length - 1;
    for (const span of SPANS) for (let pass = 0; pass < PASSES; pass++) for (let j = 0; j < last; j++) {
      const reach = min(span, j, last - j), a = pts[max(0, j - max(1, reach))], b = pts[j + max(1, reach)], p = pts[j];
      // Along its way, whichever end goes first; near its place, on toward how it stands there.
      const turn = atan2(b.x - a.x, b.z - a.z) - PI / 2 - p.yaw, k = ALONG * min(1, hypot(p.x - to.x, p.z - to.z) / SWING_M) ** 2;
      const q = { x: j ? mix(p.x, (a.x + b.x) / 2, 0.5) : p.x, z: j ? mix(p.z, (a.z + b.z) / 2, 0.5) : p.z, yaw: mix(j ? mix(p.yaw, (a.yaw + b.yaw) / 2, 0.5) : b.yaw, p.yaw + turn - PI * round(turn / PI), k) };
      const c = priceAt(q);
      if (c <= max(price[j], EASY)) { pts[j] = q; price[j] = c; }
    }
    // Checked again as it will be rolled, between the points too.
    const pulled = fine(pts), most = (list) => list.reduce((n, p) => max(n, priceAt(p)), 0), best = most(pulled) <= max(EASY, most(searched)) ? pulled : searched;
    return { points: best, clear: most(best) < THROUGH };
  }
}
