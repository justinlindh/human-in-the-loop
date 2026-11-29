import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildCeiling } from './office.js';
import { stageLayout, tileCenter } from './layout.js';

const ERAS = ['preinternet', 'dotcom', 'dotcom-bust', 'web2', 'classic', 'chatgbt', 'agents', 'consolidation', 'plateau'];
const CLEAR = 0.1;

// Points along every triangle edge of the built ceiling, every 5 cm, in world space, so a long bar
// passing through something is caught between its corners.
function vertices(ceiling) {
  ceiling.updateMatrixWorld(true);
  const out = [], a = new THREE.Vector3(), b = new THREE.Vector3();
  ceiling.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position, idx = o.geometry.index;
    const at = (i) => (idx ? idx.getX(i) : i);
    const n = idx ? idx.count : p.count;
    for (let t = 0; t < n; t += 3) {
      for (let e = 0; e < 3; e++) {
        a.fromBufferAttribute(p, at(t + e)).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(p, at(t + (e + 1) % 3)).applyMatrix4(o.matrixWorld);
        const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 0.05));
        for (let s = 0; s < steps; s++) out.push(a.clone().lerp(b, s / steps));
      }
    }
  });
  return out;
}
const inside = (p, b, e = 0.002) => p.x > b.x0 + e && p.x < b.x1 - e && p.z > b.z0 + e && p.z < b.z1 - e;
const box = (x, z, half, top) => ({ x0: x - half, x1: x + half, z0: z - half, z1: z + half, top });

describe('first-person ceilings', () => {
  for (const stage of [0, 1, 2]) {
    const L = stageLayout(stage);
    const columns = stage === 0 ? [] : L.blocked.map(([bx, by]) => tileCenter(L, bx, by));
    const tile = (i, k) => [-L.W / 2 + i + 0.5, -L.D / 2 + k + 0.5];
    // Under a pendant (tile 1, 1), across a strip row (row 3), across a duct line (z = row 6's edge),
    // and one reaching nearly to the ceiling.
    const furniture = [
      box(...tile(1, 1), 0.4, L.wallH - 0.5),
      box(...tile(4, 3), 0.45, L.wallH - 0.4),
      box(tile(7, 6)[0], -L.D / 2 + 6, 0.3, L.wallH - 0.45),
      box(...tile(2, 4), 0.3, L.wallH - 0.03),
    ];
    for (const era of ERAS) {
      for (const low of [false, true]) {
        it(`stage ${stage} ${era}${low ? ' (Low)' : ''}: nothing hangs through a column or into furniture`, () => {
          const pts = vertices(buildCeiling(L, low, era, { garage: stage === 0, columns, furniture }));
          expect(pts.length).toBeGreaterThan(0);
          for (const c of columns) {
            const col = box(c.x, c.z, 0.19, Infinity);
            const hit = pts.find((p) => inside(p, col) && p.y < L.wallH - 0.002);
            expect(hit, `vertex ${hit?.toArray()} inside column at ${c.x},${c.z}`).toBeUndefined();
          }
          for (const f of furniture) {
            // Nothing goes below furniture's top, and fixtures hung below the ceiling keep CLEAR above it.
            const hit = pts.find((p) => inside(p, f) && (p.y < f.top - 1e-4 || (p.y < L.wallH - 0.17 && p.y < f.top + CLEAR - 1e-4)));
            expect(hit, `vertex ${hit?.toArray()} over furniture topped at ${f.top}`).toBeUndefined();
          }
        });
      }
    }
  }

  it('the garage gets rafters, and the office floor does not', () => {
    const garage = buildCeiling(stageLayout(0), false, 'classic', { garage: true });
    const floor = buildCeiling(stageLayout(1), false, 'classic');
    const lowest = (c) => vertices(c).reduce((m, p) => Math.min(m, p.y), Infinity);
    expect(lowest(garage)).toBeLessThan(stageLayout(0).wallH - 0.15);
    expect(lowest(floor)).toBeGreaterThan(stageLayout(1).wallH - 0.05);
  });

  it('keeps cords on Low', () => {
    const L = stageLayout(1);
    const mats = (c) => { const s = new Set(); c.traverse((o) => { if (o.isMesh) s.add(o.material.name || o.material.uuid); }); return s.size; };
    const pts = vertices(buildCeiling(L, true, 'dotcom'));
    // The pendant cord runs from the ceiling plane down to the shade.
    expect(pts.some((p) => Math.abs(p.y - (L.wallH - 0.45 + 0.07)) < 1e-3)).toBe(true);
    expect(mats(buildCeiling(L, true, 'dotcom'))).toBeGreaterThan(2);
  });
});
