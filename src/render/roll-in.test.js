import { describe, expect, it } from 'vitest';
import { cartGap, offCart } from './cart-way.js';
import { cartFloor, rollIn } from './roll-in.js';
import { createNav } from './layout.js';

const L = { W: 14, D: 10 }, half = { x: 0.64, z: 0.33 }, from = { x: 6, z: 4 }, to = { x: -3, z: -1 }, yaw = Math.PI / 4;
const plan = ({ rects = [], ...o } = {}) => rollIn({ from, to, yaw, half, L, solid: rects, seconds: 2.2, ...o });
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
    for (const p of play(plan({ rects: [desks] }))) expect(cartGap(p, p.yaw, half, desks)).toBeGreaterThan(0);
  });

  it.each([['finds none', { rects: [{ x0: 0.6, x1: 2.4, z0: -5, z1: 5 }] }], ['is told so', { reached: false }]])('pops up in its place where there is no way, when it %s', (_, o) => {
    const cart = plan(o);
    expect(cart).toMatchObject({ rolls: false, size: 0, parked: false, x: to.x, z: to.z, yaw });
    let most = 0;
    for (const p of play(cart, (t, c) => { most = Math.max(most, c.size); return []; })) expect(p).toMatchObject({ x: to.x, z: to.z, yaw });
    expect(most).toBeGreaterThan(1);
    expect(cart).toMatchObject({ parked: true, size: 1 });
    expect(plan()).toMatchObject({ rolls: true, size: 1 });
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

  it('squeezes past people in place where there is no room for a wide berth', () => {
    // A gap of 1.2 m between two of them, in a wall of furniture.
    const pair = [{ x: 0.75, z: 0.9 }, { x: 0.75, z: 2.1 }], wall = [{ x0: 0.6, x1: 0.9, z0: -5, z1: 0.8 }, { x0: 0.6, x1: 0.9, z0: 2.2, z1: 5 }];
    for (const p of play(plan({ standing: pair, rects: wall }))) for (const q of pair) expect(offCart(q, p, p.yaw, half)).toBeGreaterThan(0.1);
  });

  it('is never held up for long, however many people cross its way', () => {
    // A stream of them, to and fro over the middle of the room.
    const crowd = (t) => Array.from({ length: 12 }, (_, i) => ({ x: -1 + (i % 4) * 0.8, z: -4 + ((t * 1.5 + i * 0.7) % 8) }));
    const walkers = crowd(0).map((q) => ({ ...q, path: [{ x: q.x, z: 4 }, { x: q.x, z: -4 }, { x: q.x, z: 4 }], speed: 1.5 }));
    const was = play(plan({ walkers }), crowd);
    expect(was.at(-1).t).toBeLessThan(4);
  });

  it('says how far a point is from the floor it rolls over next', () => {
    const cart = plan();
    while (cart.s < 2) cart.update(1 / 30);
    const dir = Math.atan2(to.x - cart.x, to.z - cart.z), at = (d) => ({ x: cart.x + Math.sin(dir) * d, z: cart.z + Math.cos(dir) * d });
    expect(cart.off(at(1.5))).toBeLessThan(0.05);
    expect(cart.off(at(-1.5))).toBeGreaterThan(0.5);
    // Its place is further off than that yet.
    expect(cart.off(to)).toBeGreaterThan(0.3);
    while (cart.s < 6) cart.update(1 / 30);
    expect(cart.off(to)).toBe(0);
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
