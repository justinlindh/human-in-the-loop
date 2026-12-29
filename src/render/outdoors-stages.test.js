import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

let kit = null;
vi.mock('./models.js', () => ({ getTemplate: (name) => (name === 'out_kit' ? kit : null) }));
const { Soup } = await import('./outdoors-bake.js');
const { layOutdoors } = await import('./outdoors-stages.js');
const { turnsShowing, ALL_TURNS, TURNS } = await import('./outdoors-layout.js');

const SIZES = [[4.75, 3.75, 0], [7.75, 6.25, 7.5], [10.75, 8.25, 0]];   // hw, hd, up per stage
const CASES = { plain: {}, 'a sign and scooters': { sign: true, life: { scooters: true } }, 'a data centre': { sign: true, life: { scooters: true }, plot: true } };
function lay(stage, lite, { plot, life = null, sign = false }) {
  const [hw, hd, up] = SIZES[stage], L = { openings: [{ kind: 'garage', wall: 'x', at: 0, width: 2.6 }, { kind: 'window', wall: 'z', at: 1, width: 1.2 }] };
  return layOutdoors({ stage, L, hw, hd, up, gy: -0.3 - up, lite, life, sign, plot: plot ? { x0: hw - 4.9, x1: hw - 0.7, z0: -hd - 6.7, z1: -hd - 2.7 } : null });
}
const depth = (a, b) => Math.min(Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0));

describe('the world outside', () => {
  beforeAll(async () => {
    const file = readFileSync(resolve(__dirname, '../../public/models/out_kit.glb'));
    kit = (await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')).scene;
  });

  for (const stage of [0, 1, 2]) for (const [name, options] of Object.entries(CASES)) for (const lite of [false, true]) {
    it(`stage ${stage} with ${name}${lite ? ' on Low' : ''}: nothing stands in anything else or on a road`, () => {
      const l = lay(stage, lite, options), all = l.plot ? [...l.feet, { id: 'plot', ...l.plot }] : l.feet;
      const clashes = all.flatMap((a, i) => all.slice(i + 1).filter((b) => depth(a, b) > 0.02).map((b) => `${a.id} and ${b.id}`));
      expect(clashes).toEqual([]);
      const lanes = l.cars.map(({ z }) => ({ x0: l.ext.x0, x1: l.ext.x1, z0: z - 0.52, z1: z + 0.52 }));
      expect(l.feet.filter((f) => lanes.some((r) => depth(f, r) > 0.02)).map((f) => f.id)).toEqual([]);
    });
  }

  it('parks no two cars of the same paint near each other', () => {
    const mid = (f) => [(f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2];
    let seen = 0;
    for (const stage of [0, 1, 2]) for (const lite of [false, true]) {
      const parked = lay(stage, lite, {}).feet.filter((f) => f.id === 'parkedCar');
      seen += parked.length;
      const alike = parked.flatMap((a, i) => parked.slice(i + 1).filter((b) => a.paint === b.paint && Math.hypot(mid(a)[0] - mid(b)[0], mid(a)[1] - mid(b)[1]) < 6).map(() => a.paint));
      expect(alike).toEqual([]);
    }
    expect(seen).toBeGreaterThan(6);
  });

  it('is the same on every load', () => {
    const [a, b] = [lay(1, false, {}), lay(1, false, {})];
    expect(a.ground.n).toBe(b.ground.n);
    expect([...a.groups].map(([mask, s]) => [mask, s.n])).toEqual([...b.groups].map(([mask, s]) => [mask, s.n]));
  });

  it('leaves out the undersides of kit pieces only where nobody looks up at them', () => {
    const corners = (y, seenFrom) => { const s = new Soup(64, seenFrom); s.kit('parasol', 0, y, 0, { slots: { cloth: 'paper', cloth2: 'paper' } }); return s.n; };
    const whole = corners(0);
    expect(corners(0, 0.7)).toBeLessThan(whole);
    expect(corners(0, 9)).toBeLessThan(corners(0, 0.7));
    expect(corners(5, 0.7)).toBe(whole);
  });

  it('finishes the roof under the Office Floor without reaching into the office', () => {
    const SLAB = -0.35, [hw, hd] = SIZES[1];   // the underside of the office's floor (office.js SLAB)
    for (const lite of [false, true]) {
      const { ground } = lay(1, lite, {}), tops = [];
      for (let i = 0; i < ground.n * 3; i += 3) if (Math.abs(ground.pos[i]) < hw && Math.abs(ground.pos[i + 2]) < hd) tops.push(ground.pos[i + 1]);
      expect(Math.max(...tops)).toBeCloseTo(SLAB, 3);
      expect(new Set(tops.filter((y) => y > -0.65).map((y) => y.toFixed(3))).size).toBeGreaterThan(2);   // parapet, paving and lawn
    }
  });

  it('keeps everything on the board', () => {
    for (const stage of [0, 1, 2]) {
      const { ext, groups } = lay(stage, false, {});
      for (const soup of groups.values()) for (let i = 0; i < soup.n * 3; i += 3) {
        const x = soup.pos[i], z = soup.pos[i + 2];
        if (x < ext.x0 - 1 || x > ext.x1 + 1 || z < ext.z0 - 1 || z > ext.z1 + 1) throw new Error(`stage ${stage}: a vertex at ${x.toFixed(1)}, ${z.toFixed(1)} is past the edge`);
      }
    }
  });
});

describe('turnsShowing', () => {
  const at = (x, z, r = 0.5) => ({ x0: x - r, x1: x + r, z0: z - r, z1: z + r });
  it('hides a tall thing in the turns where it stands before the office, and shows it behind', () => {
    const [dx, dz] = TURNS[0];
    expect(turnsShowing(at(dx * 9, dz * 9), 6, 5, 4) & 1).toBe(0);
    expect(turnsShowing(at(-dx * 9, -dz * 9), 6, 5, 4) & 1).toBe(1);
  });
  it('shows a flat thing in every turn', () => {
    expect(turnsShowing(at(9, 9), -0.3, 5, 4)).toBe(ALL_TURNS);
  });
});
