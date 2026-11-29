import { describe, it, expect, vi } from 'vitest';
import { buildCeiling, STRIP_MIN } from './office.js';
import { stageLayout, tileCenter } from './layout.js';

// The ceiling comes back unmerged, so strip bodies and hangers can be found by their geometry.
vi.mock('./prims.js', async (importOriginal) => ({ ...(await importOriginal()), mergeStatic: (g) => g }));

// A narrow tall item swept along a strip row in 10 cm steps cuts the strip into pieces. Every piece is
// at least STRIP_MIN long, and every hanger that reaches strip height sits over a piece.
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
        for (const [s, e] of bodies) expect(e - s, `piece ${s}..${e} with the item at ${x}`).toBeGreaterThanOrEqual(STRIP_MIN - 1e-9);
        for (const hx of cords) expect(bodies.some(([s, e]) => hx >= s && hx <= e), `hanger at ${hx} with the item at ${x}`).toBe(true);
      }
      expect(pieces).toBeGreaterThan(0);
      expect(hangers).toBeGreaterThan(0);
    });
  }
});
