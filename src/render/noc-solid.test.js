import { it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// A Network Operations Center's wall of screens blocks the walk grid, on the studio engine.
const ROOT = resolve(__dirname, '../..');
function look() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createGame } = await at('src/sim/index.js');
  const S = createGame({ seed: 5 });
  S.officeStage = 1; if (S.office) S.office.stage = 1;
  S.office.placed = [2, 3].map((level, i) => ({ id: 'noc' + level, itemId: 'noc', level, x: 2 + i * 5, y: 4, rot: 0 }));
  const { R } = await createRuntime({ state: S, quality: 'medium' });
  R.sync(S);
  const nav = R.office.nav(), L = R.office.current.L, out = {};
  for (const id of ['noc2', 'noc3']) {
    const e = R.office.placed.get(id);
    const wall = e.hung[0].geometry;
    wall.computeBoundingBox();
    const b = wall.boundingBox, t = e.target;
    const holes = [];
    for (let x = b.min.x + 0.2; x <= b.max.x - 0.2; x += 0.1) {
      const i = Math.floor((t.x + x + L.W / 2) / nav.cell), k = Math.floor((t.z + (b.min.z + b.max.z) / 2 + L.D / 2) / nav.cell);
      if (!nav.blocked[i + k * nav.nx]) holes.push(+x.toFixed(1));
    }
    out[id] = { wide: +(b.max.x - b.min.x).toFixed(2), holes };
  }
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

it('keeps walkers out of the screens at the back of a Network Operations Center', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', look()], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  expect(line, r.stderr.slice(-2000)).toBeTruthy();
  const out = JSON.parse(line.slice(7));
  for (const id of ['noc2', 'noc3']) {
    expect(out[id].wide, id).toBeGreaterThan(1.5);
    expect(out[id].holes, `${id}: open floor inside the screens at x`).toEqual([]);
  }
}, 150_000);
