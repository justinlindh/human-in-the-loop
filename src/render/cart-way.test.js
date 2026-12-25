import { describe, expect, it } from 'vitest';
import { cartFits, cartGap, cartReach, cartWay, offCart, planCartWay, searched } from './cart-way.js';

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
    const points = plan();
    expect(points[0]).toMatchObject(from);
    expect(points.at(-1)).toMatchObject({ ...to, yaw });
    for (let i = 1; i < points.length; i++) {
      expect(Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z)).toBeLessThan(0.11);
      expect(Math.abs(points[i].yaw - points[i - 1].yaw)).toBeLessThan(0.3);
    }
  });

  it('goes nearly straight over an open floor', () => {
    const points = plan(), long = points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i].x, p.z - points[i].z), 0);
    expect(long).toBeLessThan(1.06 * Math.hypot(from.x - to.x, from.z - to.z));
  });

  it.each([
    ['round a row of desks', [{ x0: -0.5, x1: 1.5, z0: -3, z1: 3 }]],
    ['lengthwise through a gap narrower than it is long', wall(1, 1.9)],
    ['round a pillar beside its place, turning', [{ x0: -2.2, x1: -1.2, z0: -1.4, z1: -0.4 }]],
    ['round two corners', [...wall(-5, -3.4, 1.5, 2), ...wall(3.4, 5, -1, -0.5)]],
  ])('goes %s with no corner in anything', (_, solid) => {
    for (const p of plan({ solid })) for (const r of solid) { expect(touches(p, r)).toBe(false); expect(cartGap(p, p.yaw, half, r)).toBeGreaterThan(0); }
  });

  it('comes in beside the door where a plant leaves no room there', () => {
    const plant = { x0: 5.5, x1: 6.5, z0: 2.8, z1: 3.8 }, points = plan({ solid: [plant] });
    for (const p of points) expect(cartGap(p, p.yaw, half, plant)).toBeGreaterThan(0);
    expect(Math.hypot(points[0].x - from.x, points[0].z - from.z)).toBeLessThan(0.5);
  });

  it('finds none where there is no way but through furniture, nor to a place it has no room in', () => {
    expect(plan({ solid: wall(1, 1.5) })).toBe(null);
    expect(plan({ solid: [{ x0: -3.5, x1: -2.5, z0: -1.5, z1: -0.5 }] })).toBe(null);
  });

  it('gives up after the steps it may take', () => {
    const before = searched.steps;
    expect(plan({ steps: 20 })).toBe(null);
    expect(searched.steps - before).toBe(20);
  });

  it.each([['a way', wall(1, 1.9)], ['none', wall(1, 1.5)]])('finds %s just the same a piece at a time', (_, solid) => {
    const slow = cartWay({ from, to, yaw, half, L, solid });
    let looks = 1;
    while (!slow.look(100)) { expect(slow.way).toBe(null); looks++; }
    expect(looks).toBeGreaterThan(3);
    expect(slow.way).toEqual(plan({ solid }));
  });

  it('keeps off people standing where it can, and goes past them where it must', () => {
    const who = { x: 1.5, z: 1.5 };
    for (const p of plan({ standing: [who] })) expect(offCart(who, p, p.yaw, half)).toBeGreaterThan(0.25);
    expect(plan({ standing: [{ x: 1.5, z: 1.45 }], solid: wall(1, 1.9) })).not.toBe(null);
  });

  it('has room only where the whole cart has', () => {
    const desk = { x0: 0.5, x1: 1.5, z0: -0.5, z1: 0.5 };
    expect(cartFits({ x: 0, z: 0 }, Math.PI / 2, half, L, [desk])).toBe(true);
    expect(cartFits({ x: 0, z: 0 }, 0, half, L, [desk])).toBe(false);
    expect(cartFits({ x: 0, z: 0 }, Math.PI / 2, half, L, [desk], 0.3)).toBe(false);
    expect(cartFits({ x: -6.6, z: 0 }, 0, half, L, [])).toBe(false);
  });
});

describe('everywhere a cart gets to', () => {
  const places = (solid) => { const out = []; for (let x = -6; x <= 5; x += 0.73) for (let z = -4; z <= 4; z += 0.61) if (cartFits({ x, z }, yaw, half, L, solid)) out.push({ x, z }); return out; };

  it.each([
    ['an open floor', []],
    ['a gap it fits through lengthwise', wall(1, 1.9)],
    ['a gap it does not fit through', wall(1, 1.5)],
    ['a room off a corridor with a corner', [...wall(-5, -3.4, 1.5, 2), ...wall(3.4, 5, -1, -0.5)]],
  ])('is what a way to each place says, on %s', (_, solid) => {
    const reach = cartReach({ from, yaw, half, L, solid }), all = places(solid);
    expect(reach.look()).toBe(true);
    expect(all.length).toBeGreaterThan(40);
    expect(all.filter((q) => reach.gets(q) !== !!plan({ to: q, solid }))).toEqual([]);
  });

  it('is the same when it is looked for a piece at a time', () => {
    const solid = wall(1, 1.9), once = cartReach({ from, yaw, half, L, solid }), slow = cartReach({ from, yaw, half, L, solid });
    once.look();
    let before = searched.steps, looks = 1;
    while (!slow.look(100)) { expect(searched.steps - before).toBe(100); before = searched.steps; looks++; }
    expect(looks).toBeGreaterThan(10);
    for (const q of places(solid)) expect(slow.gets(q)).toBe(once.gets(q));
  });

  it('is found by going over the floor once, however many places are asked about', () => {
    const before = searched.steps, solid = wall(1, 1.5), reach = cartReach({ from, yaw, half, L, solid });
    reach.look();
    const once = searched.steps - before;
    for (const q of places(solid)) reach.gets(q);
    expect(searched.steps - before).toBe(once);
    expect(once).toBeLessThan(2 * 8 * (L.W / 0.2 + 1) * (L.D / 0.2 + 1));
  });
});
