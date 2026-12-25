import { describe, expect, it } from 'vitest';
import { cartFits, cartGap, offCart, planCartWay } from './cart-way.js';

const L = { W: 14, D: 10 }, half = { x: 0.64, z: 0.33 }, from = { x: 6, z: 4 }, to = { x: -3, z: -1 }, yaw = Math.PI / 4;
const plan = (o) => planCartWay({ from, to, yaw, half, L, solid: [], ...o });
// Whether a corner, a side's middle or the middle of the cart is in a rectangle: another way to tell than cartGap's.
const touches = (p, r) => [-1, -0.5, 0, 0.5, 1].some((u) => [-1, 0, 1].some((v) => {
  const a = u * half.x, b = v * half.z, x = p.x + a * Math.cos(p.yaw) + b * Math.sin(p.yaw), z = p.z - a * Math.sin(p.yaw) + b * Math.cos(p.yaw);
  return x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
}));
const wall = (z0, z1, x0 = 0.6, x1 = 2.4) => [{ x0, x1, z0: -5, z1: z0 }, { x0, x1, z0: z1, z1: 5 }];

describe('the way of a cart', () => {
  it('starts at the door and ends in its place, turned as it should, in small steps', () => {
    const { points, clear } = plan();
    expect(clear).toBe(true);
    expect(points[0]).toMatchObject(from);
    expect(points.at(-1)).toMatchObject({ ...to, yaw });
    for (let i = 1; i < points.length; i++) {
      expect(Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z)).toBeLessThan(0.11);
      expect(Math.abs(points[i].yaw - points[i - 1].yaw)).toBeLessThan(0.3);
    }
  });

  it('goes nearly straight over an open floor', () => {
    const { points } = plan(), long = points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i].x, p.z - points[i].z), 0);
    expect(long).toBeLessThan(1.06 * Math.hypot(from.x - to.x, from.z - to.z));
  });

  it.each([
    ['round a row of desks', [{ x0: -0.5, x1: 1.5, z0: -3, z1: 3 }]],
    ['lengthwise through a gap narrower than it is long', wall(1, 1.9)],
    ['round a pillar beside its place, turning', [{ x0: -2.2, x1: -1.2, z0: -1.4, z1: -0.4 }]],
    ['round two corners', [...wall(-5, -3.4, 1.5, 2), ...wall(3.4, 5, -1, -0.5)]],
  ])('goes %s with no corner in anything', (_, solid) => {
    const { points, clear } = plan({ solid });
    expect(clear).toBe(true);
    for (const p of points) for (const r of solid) { expect(touches(p, r)).toBe(false); expect(cartGap(p, p.yaw, half, r)).toBeGreaterThan(0); }
  });

  it('comes in beside the door where a plant leaves no room there', () => {
    const plant = { x0: 5.5, x1: 6.5, z0: 2.8, z1: 3.8 }, { points, clear } = plan({ solid: [plant] });
    expect(clear).toBe(true);
    for (const p of points) expect(cartGap(p, p.yaw, half, plant)).toBeGreaterThan(0);
    expect(Math.hypot(points[0].x - from.x, points[0].z - from.z)).toBeLessThan(0.5);
  });

  it('says so where there is no way but through furniture', () => {
    expect(plan({ solid: wall(1, 1.5) }).clear).toBe(false);
    expect(plan({ solid: wall(1, 1.5) }).points.at(-1)).toMatchObject(to);
  });

  it('keeps off people standing where it can, and goes past them where it must', () => {
    const who = { x: 1.5, z: 1.5 };
    for (const p of plan({ standing: [who] }).points) expect(offCart(who, p, p.yaw, half)).toBeGreaterThan(0.25);
    expect(plan({ standing: [{ x: 1.5, z: 1.45 }], solid: wall(1, 1.9) }).clear).toBe(true);
  });

  it('has room only where the whole cart has', () => {
    const desk = { x0: 0.5, x1: 1.5, z0: -0.5, z1: 0.5 };
    expect(cartFits({ x: 0, z: 0 }, Math.PI / 2, half, L, [desk])).toBe(true);
    expect(cartFits({ x: 0, z: 0 }, 0, half, L, [desk])).toBe(false);
    expect(cartFits({ x: 0, z: 0 }, Math.PI / 2, half, L, [desk], 0.3)).toBe(false);
    expect(cartFits({ x: -6.6, z: 0 }, 0, half, L, [])).toBe(false);
  });
});
