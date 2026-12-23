import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Where a desk's chair is on screen, on the studio engine: the whole renderer, in a process of its own.
// Each point it gives is sent back into the office as a ray, which has to come down on that chair.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const THREE = await at('node_modules/three/build/three.module.js');
  const { createGame } = await at('src/sim/index.js');
  const S = createGame({ seed: 7 });
  const { R, clock } = await createRuntime({ state: S, quality: 'low', width: 1280, height: 720 });
  const run = (n) => { for (let i = 0; i < n; i++) { clock.tick(); R.sync(S); R.advance(1 / 30); R.render(1 / 30, { draw: false }); } };
  const ray = new THREE.Raycaster(), out = { points: [] };
  run(5);
  const { desks } = R.office.current;
  for (let view = 0; view < 4; view++) {
    for (const zoom of [0.8, 2.4]) {
      R.focusAt(0, 0, zoom);
      run(40);
      for (const d of desks) {
        const p = R.screenRectOf({ kind: 'seat', id: d.id }), box = R.screenRectOf({ kind: 'item', id: d.id });
        ray.setFromCamera(new THREE.Vector2((p.left / innerWidth) * 2 - 1, 1 - (p.top / innerHeight) * 2), R.camera);
        d.obj.updateMatrixWorld(true);
        const hits = ray.intersectObject(d.obj, true).map((h) => h.point);
        const off = Math.min(9, ...hits.map((h) => Math.hypot(h.x - d.seat.x, h.z - d.seat.z, h.y - 0.42)));
        const inside = p.left > box.left && p.left < box.left + box.width && p.top > box.top && p.top < box.top + box.height;
        out.points.push({ step: R.yawStep, zoom, off, inside, size: [p.width, p.height] });
      }
    }
    R.rotateView(1);
    run(60);
  }
  out.desks = desks.length;
  out.none = [R.screenRectOf({ kind: 'seat', id: 'nothing' }), R.screenRectOf({ kind: 'seat', id: S.staff[0].id })];
  console.log('OUT' + JSON.stringify(out));
  process.exit(0);`;
}

let out;
beforeAll(() => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('OUT'));
  if (!line) throw new Error(r.stderr.slice(-1500));
  out = JSON.parse(line.slice(3));
}, 120000);

describe('where a desk chair is on screen', () => {
  it('is on the seat of that very chair, in all four views and at any zoom', () => {
    expect(out.desks).toBeGreaterThan(1);
    expect(new Set(out.points.map((p) => p.step)).size).toBe(4);
    for (const p of out.points) { expect(p.off).toBeLessThan(0.05); expect(p.inside).toBe(true); expect(p.size).toEqual([0, 0]); }
  });
  it('is null for anything that is not a placed desk', () => expect(out.none).toEqual([null, null]));
});
