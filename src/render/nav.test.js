import { describe, expect, it } from 'vitest';
import { createNav, pathLength } from './layout.js';

// A closed ring of furniture with an empty pocket inside it, like a sitter boxed in by desks.
const L = { W: 10, D: 10 };
const ring = [
  { x0: -1.4, x1: 1.4, z0: -1.4, z1: -0.6 },
  { x0: -1.4, x1: 1.4, z0: 0.6, z1: 1.4 },
  { x0: -1.4, x1: -0.6, z0: -0.6, z1: 0.6 },
  { x0: 0.6, x1: 1.4, z0: -0.6, z1: 0.6 },
];

// Whether any sampled point strictly inside a leg lies in a blocked cell.
function crosses(nav, a, b) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
  for (let i = 1; i < n; i++) if (nav.isBlocked(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return true;
  return false;
}

describe('pathLength', () => {
  it('measures the way round two desks between neighbours, not the gap', () => {
    // Two desks side by side with their chairs behind; the walkers are 2 m apart across them.
    const nav = createNav(L, [{ x0: -1.5, x1: 1.5, z0: -0.6, z1: 0.6 }]);
    const a = { x: 0, z: -1 }, b = { x: 0, z: 1 };
    expect(pathLength(a, nav.path(a, b))).toBeGreaterThan(4);
    const open = createNav(L, []);
    expect(pathLength(a, open.path(a, b))).toBeCloseTo(2, 1);
    expect(pathLength(a, [])).toBe(0);
  });
});

describe('nav.path', () => {
  it('leaves furniture by the region that reaches the goal instead of a straight line through it', () => {
    const nav = createNav(L, ring);
    // Inside the ring's right wall, nearer the pocket than the open floor.
    const from = { x: 0.75, z: 0 }, to = { x: 4, z: 4 };
    const pts = nav.path(from, to);
    expect(pts.length).toBeGreaterThan(2);
    // Past the first step out of the wall, no leg crosses furniture.
    for (let i = 2; i < pts.length; i++) expect(crosses(nav, pts[i - 1], pts[i])).toBe(false);
    expect(pts.at(-1)).toEqual(to);
  });

  it('stops at the nearest reachable point when the goal is sealed inside furniture', () => {
    const nav = createNav(L, ring);
    const pts = nav.path({ x: 4, z: 4 }, { x: 0, z: 0 });
    for (let i = 1; i < pts.length; i++) expect(crosses(nav, pts[i - 1], pts[i])).toBe(false);
    const end = pts.at(-1);
    expect(nav.isBlocked(end.x, end.z)).toBe(false);
    expect(Math.hypot(end.x, end.z)).toBeGreaterThan(1.4);
  });

  it('still walks the plain way when nothing is in between', () => {
    const nav = createNav(L, []);
    const pts = nav.path({ x: -3, z: 0 }, { x: 3, z: 0 });
    expect(pts[0]).toEqual({ x: -3, z: 0 });
    expect(pts.at(-1)).toEqual({ x: 3, z: 0 });
  });

  it('walks a corridor off the grid centre down its middle', () => {
    // A row of furniture leaving a 0.8 m corridor along the back wall (z -5 to -4.2); the only free
    // cells there are centred 0.275 m from the furniture.
    const nav = createNav(L, [{ x0: -3, x1: 3, z0: -4.2, z1: 0 }]);
    const pts = nav.path({ x: -4, z: -2 }, { x: 4, z: -2 });
    const along = pts.filter((p) => p.z < -4.2);
    expect(along.length).toBeGreaterThanOrEqual(2);
    for (const p of along) expect(p.z).toBeLessThan(-4.5);
  });

  it('keeps a head clear of a chair beside a straight walk that starts and ends off the cell centres', () => {
    // A desk and its chair; the walk passes just in front of the chair on one row of cells, from a
    // point below that row's centres to one above them, so a single leg slants toward the chair.
    const nav = createNav({ W: 15, D: 12 }, [{ x0: 1.7, x1: 2.3, z0: -4.6, z1: -4.03 }, { x0: 1.25, x1: 2.75, z0: -4, z1: -3.3 }]);
    const from = { x: -0.82, z: -4.88 }, to = { x: 3.05, z: -4.65 };
    const pts = nav.path(from, to);
    expect(pts[0]).toEqual(from);
    expect(pts.at(-1)).toEqual(to);
    // Past the first and last step, the head (0.22 m) keeps clear of the chair.
    for (let i = 1; i < pts.length; i++) expect(nav.roomAlong(pts[i - 1], pts[i], i === 1 ? 0.35 : 0, i === pts.length - 1 ? 0.35 : 0)).toBeGreaterThan(0.24);
    // No point lies beyond the goal along the walk.
    for (const p of pts) expect(p.x).toBeLessThanOrEqual(to.x + 1e-9);
  });

  it('never steps past a goal tucked between a chair and a box to come back to it', () => {
    // Three desk sets in a row with two boxes on the floor behind them; the goal sits in the gap
    // behind the last chair, off its cell row.
    const desks = [-6, -5, -4].flatMap((x) => [{ x0: x - 0.75, x1: x + 0.75, z0: -4, z1: -3.3 }, { x0: x - 0.3, x1: x + 0.3, z0: -4.6, z1: -4.03 }]);
    const boxes = [{ x0: -3.419, x1: -2.482, z0: -5.369, z1: -4.631 }, { x0: -5.307, x1: -3.966, z0: -5.449, z1: -5.037 }];
    const nav = createNav({ W: 15, D: 12 }, [...desks, ...boxes]);
    const to = { x: -3.87, z: -4.9 };
    const pts = nav.path({ x: -7.04, z: -4.54 }, to);
    expect(pts.at(-1)).toEqual(to);
    for (const p of pts) expect(p.x).toBeLessThanOrEqual(to.x + 1e-9);
  });

  it('walks the middle of the gap between a robot and a bar, not along the robot\'s back', () => {
    // A robot with its back 0.85 m from an espresso bar's stools, water coolers beside them, a desk
    // in front. The cells along the robot's back are nearer it than a head's room.
    const nav = createNav({ W: 33, D: 16 }, [
      { x0: -2.132, x1: -0.868, z0: -7.94, z1: -7.59 }, { x0: -0.407, x1: 1.407, z0: -7.94, z1: -6.79 },
      { x0: -2.132, x1: -0.868, z0: -5.94, z1: -5.59 }, { x0: 0.25, x1: 2.75, z0: -4.7, z1: -4 },
      { x0: -0.333, x1: 0.333, z0: -5.94, z1: -5 }]);
    const pts = nav.path({ x: -0.64, z: -5.38 }, { x: 0.95, z: -5.69 }, 0.35, { soft: true });
    // Past the first and last step, the head keeps its room from the robot.
    for (let i = 1; i < pts.length; i++) expect(nav.roomAlong(pts[i - 1], pts[i], i === 1 ? 0.35 : 0, i === pts.length - 1 ? 0.35 : 0)).toBeGreaterThan(0.24);
  });
});

describe('room', () => {
  const nav = createNav(L, ring);
  const straight = (x, z) => Math.min(0.45, x + 5, 5 - x, z + 5, 5 - z, ...ring.map((r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1))));

  it('is the distance to the nearest furniture or wall anywhere on the floor', () => {
    for (let x = -4.99; x < 5; x += 0.07) for (let z = -4.99; z < 5; z += 0.07) expect(nav.room(x, z)).toBeCloseTo(straight(x, z), 9);
  });

  it('stops measuring a leg only once it has less room than enough', () => {
    const a = { x: -4, z: -1.8 }, legs = [{ x: 4, z: -1.8 }, { x: 4, z: 1 }, { x: 0, z: 4 }, { x: -4, z: 3 }];
    for (const b of legs) for (const enough of [0.1, 0.3, 0.45]) {
      const all = nav.roomAlong(a, b), cut = nav.roomAlong(a, b, 0, 0, enough);
      if (all < enough) expect(cut).toBeLessThan(enough);
      else expect(cut).toBe(all);
    }
  });
});
