import { describe, it, expect, vi } from 'vitest';
import { buildCeiling } from './office.js';
import { stageLayout, tileCenter } from './layout.js';

// The ceiling comes back unmerged, so strip bodies and hangers can be found by their geometry.
vi.mock('./prims.js', async (importOriginal) => ({ ...(await importOriginal()), mergeStatic: (g) => g }));

// A narrow tall item swept along a strip row in 10 cm steps cuts the strip into pieces. No piece is a
// stub shorter than STUB, and every hanger that reaches strip height sits over a piece.
const STUB = 0.3;
describe('first-person strip lights', () => {
  for (const [stage, era, row, drop] of [[1, 'chatgbt', 1, 0.25], [2, 'chatgbt', 3, 0.25], [1, 'agents', 1, 0.2], [2, 'agents', 4, 0.2]]) {
    it(`stage ${stage} ${era}: no stubs, and every hanger holds a piece`, () => {
      const L = stageLayout(stage);
      const columns = L.blocked.map(([bx, by]) => tileCenter(L, bx, by));
      const z = -L.D / 2 + row + 0.5, hangerFoot = L.wallH - drop + 0.02;
      let pieces = 0, hangers = 0;
      for (let x = -L.W / 2 + 0.05; x < L.W / 2; x += 0.1) {
        const furniture = [{ x0: x - 0.1, x1: x + 0.1, z0: z - 0.2, z1: z + 0.2, top: L.wallH - 0.3 }];
        const bodies = [], cords = [];
        buildCeiling(L, false, era, { columns, furniture }).traverse((o) => {
          const p = o.geometry?.parameters;
          if (!o.isMesh || !p || Math.abs(o.position.z - z) > 1e-6) return;
          if (p.height === 0.04 && p.depth === 0.09) bodies.push([o.position.x - o.scale.x / 2, o.position.x + o.scale.x / 2]);
          if (p.radiusTop === 0.007 && Math.abs(o.position.y - o.scale.y / 2 - hangerFoot) < 1e-6) cords.push(o.position.x);
        });
        pieces += bodies.length;
        hangers += cords.length;
        for (const [s, e] of bodies) expect(e - s, `piece ${s}..${e} with the item at ${x}`).toBeGreaterThanOrEqual(STUB);
        for (const hx of cords) expect(bodies.some(([s, e]) => hx >= s && hx <= e), `hanger at ${hx} with the item at ${x}`).toBe(true);
      }
      expect(pieces).toBeGreaterThan(0);
      expect(hangers).toBeGreaterThan(0);
    });
  }

  // The lit lens's lowest face below its housing's, on Low and otherwise, for the agents era's first row.
  const lensBelow = (low) => {
    const L = stageLayout(2), z = -L.D / 2 + 1.5, found = { body: null, lens: null };
    buildCeiling(L, low, 'agents').traverse((o) => {
      const p = o.geometry?.parameters;
      if (!o.isMesh || !p || p.width !== 1 || Math.abs(o.position.z - z) > 1e-6) return;
      const bottom = o.position.y - p.height / 2;
      if (p.height === 0.04) found.body = bottom;
      else if (o.material.emissiveIntensity > 0.6) found.lens = { bottom, depth: p.depth };
    });
    return { below: found.body - found.lens.bottom, depth: found.lens.depth };
  };
  it('Low hangs the lens deeper, as deep as the housing; other settings keep the tucked lens', () => {
    const low = lensBelow(true), high = lensBelow(false);
    expect(low.below).toBeGreaterThanOrEqual(0.02);
    expect(low.depth).toBeCloseTo(0.09, 6);
    expect(high.below).toBeCloseTo(0.006, 6);
    expect(high.depth).toBeCloseTo(0.06, 6);
  });
});
