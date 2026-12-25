// A cart that rolls in from the door for a scene (the waffles, the music night's speakers). It comes by a
// way clear of furniture, sets off when it will meet nobody, and turns into its place at the end.

const { abs, atan2, cos, exp, hypot, max, min, sin, PI } = Math;
const CLEAR_M = 0.35;                         // the way keeps this far from furniture where it can
const STANDING_M = [0.75, 0.55];              // and its middle this far from anyone standing still, the most there is room for
const BODY_M = 0.25, PLAN_M = 0.4;            // a person's radius with a little air, and the room to plan with
const LOOK_S = 0.2, LOOK_M = 0.5;             // how far ahead it looks: this long at its speed, and this much more
const SETTLE_S = 0.7;                         // of its time goes to slowing down at the end
const BRAKE = 45, SLOWEST = 0.5;
const SWING_M = 0.9, SWUNG_M = 0.2;           // it turns into its place between these distances from it
const WAIT_MAX_S = 1.2, WAIT_STEP_S = 0.2;    // how long it may wait at the door for people to pass
const DELAY_MAX_S = 1.4;                     // and how long people hold it up in all, the door included
const CLEAR_S = 1, STEP_M = 0.25;             // walkers keep off the floor it rolls over next, this long ahead
const TILE_M = 0.25;                         // half a square of the floor it stands on

// The floor a parked cart covers, as squares along its long side, for the walk grid. half: its half sizes.
export function cartFloor(at, yaw, half) {
  const run = max(0, half.x - TILE_M), n = max(1, Math.ceil(run / TILE_M));
  return Array.from({ length: 2 * n + 1 }, (_, i) => {
    const s = (i / n - 1) * run, x = at.x + cos(yaw) * s, z = at.z - sin(yaw) * s;
    return { x0: x - TILE_M, x1: x + TILE_M, z0: z - TILE_M, z1: z + TILE_M };
  });
}

// How far a point lies from the cart standing at `at`; 0 inside it.
export function offCart(p, at, yaw, half) {
  const x = p.x - at.x, z = p.z - at.z;
  return hypot(max(0, abs(x * cos(yaw) - z * sin(yaw)) - half.x), max(0, abs(x * sin(yaw) + z * cos(yaw)) - half.z));
}

// Where a line of points ([{ x, z }]) is at a distance along it, and the heading of that leg.
function line(pts) {
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return { long: at.at(-1), point(d) {
    if (pts.length < 2) return { ...pts[0], dir: 0 };
    let i = 1;
    while (i < pts.length - 1 && at[i] < d) i++;
    const a = pts[i - 1], b = pts[i], k = min(1, max(0, (d - at[i - 1]) / (at[i] - at[i - 1] || 1)));
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, dir: atan2(b.x - a.x, b.z - a.z) };
  } };
}

//   from, to   where it comes in and where it stands; yaw: the way it stands there
//   half       { x, z }: its half sizes, x along its long side
//   nav        the walk grid without the cart itself
//   standing   [{ x, z }]: where anyone stands or will stand
//   walkers    [{ x, z, path, speed }]: whoever is on their way somewhere
//   seconds    how long it takes with nobody in its way
// x, z and yaw are where it is now, wait how long it stays at the door first, and parked is true once it is there.
export function rollIn({ from, to, yaw, half, nav, standing = [], walkers = [], seconds }) {
  let found = null;
  for (const r of STANDING_M) {
    found ??= nav.path(from, to, CLEAR_M, { soft: true, avoid: standing.filter((p) => hypot(p.x - to.x, p.z - to.z) > r && hypot(p.x - from.x, p.z - from.z) > r).map((p) => ({ x: p.x, z: p.z, r })) });
  }
  found ??= nav.path(from, to, CLEAR_M, { soft: true });
  const way = line([{ x: from.x, z: from.z }, ...found.slice(1, -1), { x: to.x, z: to.z }]);
  const { long, point } = way, cruise = long / max(0.5, seconds - SETTLE_S);
  // Pushed along by its end, whichever way round is nearer to how it will stand.
  const along = (dir) => { const turn = dir - PI / 2 - yaw; return yaw + turn - PI * Math.round(turn / PI); };
  // Where it is at a distance along its way, and how it is turned there.
  const pose = (d) => {
    const p = point(d), end = min(1, max(0, (SWING_M - (long - d)) / (SWING_M - SWUNG_M)));
    return { x: p.x, z: p.z, yaw: along(p.dir) * (1 - end) + yaw * end };
  };
  const start = () => ({ x: from.x, z: from.z, yaw: along(point(0).dir), s: 0, v: 0, parked: false });

  // One step of its way; want: the speed it may have, when something holds it back.
  function move(c, dt, most = Infinity) {
    const want = min(most, max(SLOWEST, min(cruise, (long - c.s) * 4)));
    c.v = want < c.v ? max(want, c.v - BRAKE * dt) : min(want, c.v + BRAKE * dt);
    c.s = min(long, c.s + c.v * dt);
    const p = pose(c.s);
    c.x = p.x; c.z = p.z;
    c.yaw += (p.yaw - c.yaw) * (1 - exp(-dt * 18));
    if (c.s >= long) { c.parked = true; c.yaw = yaw; }
  }

  // How long to wait at the door: the shortest time after which it meets nobody on their way, or the one
  // with the least of it.
  const ways = walkers.filter((w) => w.path.length).map((w) => ({ speed: w.speed, ...line([{ x: w.x, z: w.z }, ...w.path]) }));
  function met(wait) {
    const c = start(), dt = 1 / 20;
    let n = 0;
    for (let t = wait; !c.parked && t < wait + 2 * seconds; t += dt) {
      move(c, dt);
      for (const w of ways) if (w.speed * t < w.long && offCart(w.point(w.speed * t), c, c.yaw, half) < PLAN_M) n++;
    }
    return n;
  }
  let wait = 0;
  for (let t = 0, least = Infinity; t <= WAIT_MAX_S && least > 0; t += WAIT_STEP_S) {
    const n = met(t);
    if (n < least) { least = n; wait = t; }
  }

  const cart = { ...start(), half, wait, held: 0, holding: false, floor: cartFloor(to, yaw, half), update };
  let age = 0;
  // How far a point is from the floor it will roll over in the next CLEAR_S.
  cart.off = (q) => {
    const from = cart.s, to = min(long, from + cruise * max(0, min(CLEAR_S, CLEAR_S + age - wait)));
    let least = offCart(q, cart, cart.yaw, half);
    for (let d = from + STEP_M; d < to + STEP_M && least > 0; d += STEP_M) {
      const p = pose(min(d, to));
      least = min(least, offCart(q, p, p.yaw, half));
    }
    return least;
  };
  // passing: [{ x, z }] of whoever is walking now. It stops for anyone it is about to run into, until it
  // has been held up for DELAY_MAX_S in all. Whoever stands still would only keep it there.
  function update(dt, passing = []) {
    if (cart.parked || (age += dt) <= wait) return;
    const look = min(long, cart.s + LOOK_M + half.x + cruise * LOOK_S);
    let ahead = false;
    if (wait + cart.held < DELAY_MAX_S) {
      const near = passing.map((q) => ({ q, room: min(BODY_M, offCart(q, cart, cart.yaw, half) - 0.01) })).filter(({ q, room }) => room > 0 && offCart(q, to, yaw, half) > 0.05);
      for (let d = cart.s + STEP_M; d <= look && !ahead; d += STEP_M) {
        const p = pose(d);
        ahead = near.some(({ q, room }) => offCart(q, p, p.yaw, half) < room);
      }
    }
    cart.holding = ahead;
    if (ahead) cart.held += dt;
    move(cart, dt, ahead ? 0 : Infinity);
  }
  return cart;
}
