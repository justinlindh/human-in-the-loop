import { describe, expect, it } from 'vitest';
import { cartFloor, offCart, rollIn } from './roll-in.js';
import { createNav } from './layout.js';

const L = { W: 14, D: 10 }, half = { x: 0.64, z: 0.33 }, from = { x: 6, z: 4 }, to = { x: -3, z: -1 }, yaw = Math.PI / 4;
const plan = ({ rects = [], ...o } = {}) => rollIn({ from, to, yaw, half, nav: createNav(L, rects), seconds: 2.2, ...o });
// Plays it to the end: every place it was in, with the time.
function play(cart, people = () => []) {
  const was = [];
  for (let t = 0; t < 12 && !cart.parked; t += 1 / 30) { cart.update(1 / 30, people(t, cart)); was.push({ t, x: cart.x, z: cart.z, yaw: cart.yaw }); }
  return was;
}

describe('a cart rolling in', () => {
  it('stands in its place, turned as it should, in about the time asked', () => {
    const cart = plan(), was = play(cart);
    expect(cart).toMatchObject({ parked: true, x: to.x, z: to.z, yaw });
    expect(was.at(-1).t).toBeGreaterThan(1.5);
    expect(was.at(-1).t).toBeLessThan(2.8);
  });

  it('goes round furniture', () => {
    const desks = { x0: -0.5, x1: 1.5, z0: -3, z1: 3 };
    for (const p of play(plan({ rects: [desks] }))) expect(p.x > desks.x0 && p.x < desks.x1 && p.z > desks.z0 && p.z < desks.z1).toBe(false);
  });

  it('goes round anyone standing in its way', () => {
    const who = { x: 1.5, z: 1.5 };
    for (const p of play(plan({ standing: [who] }))) expect(offCart(who, p, p.yaw, half)).toBeGreaterThan(0.05);
  });

  it('waits at the door for people who would cross its way, and meets none of them', () => {
    // They walk over the middle of the room in the first two seconds.
    const walkers = [-0.6, 0, 0.6, 1.2].map((x) => ({ x, z: -4, path: [{ x, z: 4 }], speed: 4 }));
    const cart = plan({ walkers });
    expect(cart.wait).toBeGreaterThan(0);
    expect(plan().wait).toBe(0);
    for (const p of play(cart)) for (const w of walkers) if (4 * p.t < 8) expect(offCart({ x: w.x, z: -4 + 4 * p.t }, p, p.yaw, half)).toBeGreaterThan(0.17);
  });

  it('stops for somebody who steps in front of it, and goes on when they are gone', () => {
    const cart = plan();
    let who = null, nearest = Infinity;
    play(cart, (t, c) => {
      if (t > 0.6 && t < 1.4) who ??= { x: c.x + (to.x - c.x) * 0.45, z: c.z + (to.z - c.z) * 0.45 };
      else who = null;
      if (who) nearest = Math.min(nearest, offCart(who, c, c.yaw, half));
      return who ? [who] : [];
    });
    expect(nearest).toBeGreaterThan(0.1);
    expect(cart.held).toBeGreaterThan(0.2);
    expect(cart.parked).toBe(true);
  });
});

describe('the floor under a parked cart', () => {
  const ways = [[{ x: -4, z: 0 }, { x: 4, z: 0 }], [{ x: 0, z: -4 }, { x: 0, z: 4 }], [{ x: -3, z: -3 }, { x: 3, z: 3 }], [{ x: -3, z: 3 }, { x: 3, z: -3 }]];
  it.each([0, 0.4, Math.PI / 4, 2.1])('keeps a walk across it off the cart, turned by %s', (turn) => {
    const at = { x: 0, z: 0 }, nav = createNav(L, cartFloor(at, turn, half));
    for (const [a, b] of ways) {
      const way = nav.path(a, b, 0.35, { soft: true });
      let nearest = Infinity;
      for (let i = 1; i < way.length; i++) for (let k = 0; k <= 20; k++) {
        nearest = Math.min(nearest, offCart({ x: way[i - 1].x + (way[i].x - way[i - 1].x) * k / 20, z: way[i - 1].z + (way[i].z - way[i - 1].z) * k / 20 }, at, turn, half));
      }
      expect(nearest).toBeGreaterThan(0.05);
    }
  });
});
