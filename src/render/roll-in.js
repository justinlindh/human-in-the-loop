// A cart that rolls in from the door for a scene (the waffles, the music night's speakers). It comes by a
// way clear of furniture (cart-way.js), or pops up in its place where there is none, sets off when it will meet nobody, and turns into its place at the end.
import { offCart, planCartWay } from './cart-way.js';

const { abs, cos, hypot, max, min, sin } = Math;
const TURN_M = 0.4;
const BODY_M = 0.25, PLAN_M = 0.4;            // a person's radius with a little air, and the room to plan with
const LOOK_S = 0.2, LOOK_M = 0.5;             // how far ahead it looks: this long at its speed, and this much more
const SETTLE_S = 0.7;                         // of its time goes to slowing down at the end
const BRAKE = 45, SLOWEST = 0.5;
const WAIT_MAX_S = 1.2, WAIT_STEP_S = 0.2;    // how long it may wait at the door for people to pass
const DELAY_MAX_S = 1.4;                     // and how long people hold it up in all, the door included
const CLEAR_S = 1, STEP_M = 0.25;             // walkers keep off the floor it rolls over next, this long ahead
const POP_S = 0.25, POP_TOP = 0.6, POP_OVER = 1.15;   // how long it takes to pop up, and how far over its size it goes on the way
const TILE_M = 0.25;                        // half a square of the floor it stands on

// The floor a parked cart covers, as squares along its long side, for the walk grid. half: its half sizes.
export function cartFloor(at, yaw, half) {
  const run = max(0, half.x - TILE_M), n = max(1, Math.ceil(run / TILE_M));
  return Array.from({ length: 2 * n + 1 }, (_, i) => {
    const s = (i / n - 1) * run, x = at.x + cos(yaw) * s, z = at.z - sin(yaw) * s;
    return { x0: x - TILE_M, x1: x + TILE_M, z0: z - TILE_M, z1: z + TILE_M };
  });
}

// Where a line of points ([{ x, z, yaw }]) is at a distance along it. A turn counts as TURN_M a radian, so
// that turning on the spot takes time too.
function line(pts) {
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) + TURN_M * abs(pts[i].yaw - pts[i - 1].yaw || 0));
  return { long: at.at(-1), point(d) {
    if (pts.length < 2) return pts[0];
    let i = 1;
    while (i < pts.length - 1 && at[i] < d) i++;
    const a = pts[i - 1], b = pts[i], k = min(1, max(0, (d - at[i - 1]) / (at[i] - at[i - 1] || 1)));
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + (b.yaw - a.yaw) * k };
  } };
}

//   from, to   where it comes in and where it stands; yaw: the way it stands there
//   half       { x, z }: its half sizes, x along its long side
//   L, solid   the office's { W, D }, and the furniture's rectangles
//   standing   [{ x, z }]: where anyone stands or will stand
//   walkers    [{ x, z, path, speed }]: whoever is on their way somewhere
//   seconds    how long it takes with nobody in its way
//   reached    false when it is known that it can't get there (cart-way.js cartReach)
// x, z and yaw are where it is now, wait how long it stays at the door first, and parked is true once it is
// there. rolls is false when there is no way but through furniture: it then pops up in its place, and size, its
// share of its full size, goes from 0 to 1.
export function rollIn({ from, to, yaw, half, L, solid = [], standing = [], walkers = [], seconds, reached = true }) {
  const way = reached ? planCartWay({ from, to, yaw, half, L, solid, standing }) : null, rolls = !!way;
  const { long, point: pose } = line(way ?? [{ x: to.x, z: to.z, yaw }]), cruise = long / max(0.5, seconds - SETTLE_S);
  const start = () => ({ ...pose(0), s: 0, v: 0, parked: false });

  // One step of its way; want: the speed it may have, when something holds it back.
  function move(c, dt, most = Infinity) {
    const want = min(most, max(SLOWEST, min(cruise, (long - c.s) * 4)));
    c.v = want < c.v ? max(want, c.v - BRAKE * dt) : min(want, c.v + BRAKE * dt);
    c.s = min(long, c.s + c.v * dt);
    // Turned as planned, to the letter: a corner that lags behind is a corner in a desk.
    Object.assign(c, pose(c.s));
    c.parked = c.s >= long;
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

  const cart = { ...start(), rolls, size: rolls ? 1 : 0, half, wait, held: 0, holding: false, floor: cartFloor(to, yaw, half), update };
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
    if (!rolls) {
      const q = min(1, (age - wait) / POP_S);
      cart.size = q < POP_TOP ? q / POP_TOP * POP_OVER : POP_OVER + (1 - POP_OVER) * (q - POP_TOP) / (1 - POP_TOP);
      cart.parked = q === 1;
      return;
    }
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
