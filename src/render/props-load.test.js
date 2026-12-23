import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// An office loaded with props already on its floor, on the studio engine in a process of its own: they
// all go up in the renderer's first pass.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { Box3 } = await at('node_modules/three/build/three.module.js');
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const office = async (props) => {
    const S = createMockSim({ scenario: 'floor' }).state;
    S.office.props = props;
    const { R, clock } = await createRuntime({ state: S, quality: 'low' });
    for (let i = 0; i < 60; i++) { clock.tick(); R.sync(S); R.advance(1 / 30); }
    const L = R.office.current.L;
    return R.props.current().filter((p) => p.obj.userData.rect).map((p) => {
      p.obj.updateMatrixWorld(true);
      const b = new Box3().setFromObject(p.obj);
      return { prop: p.prop, x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, tile: [Math.floor(p.obj.position.x + L.W / 2), Math.floor(p.obj.position.z + L.D / 2)] };
    });
  };
  const alone = await office([]);
  const [x, y] = alone.find((p) => p.prop === 'printer').tile;
  const loaded = await office(['swag_box', 'moving_boxes', 'mug_bucket'].map((prop, i) => ({ id: 'p' + i, prop, x, y, since: 100, until: { weeks: 40 } })));
  console.log('RESULT ' + JSON.stringify({ alone, loaded }));
  process.exit(0);
`;
}

let out;
beforeAll(() => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  out = JSON.parse(line.slice(7));
}, 130000);

describe('an office loaded with props on its floor', () => {
  it('stands each of them, and the kitchen printer, on floor of its own', () => {
    expect(out.loaded.map((p) => p.prop).sort()).toEqual(['moving_boxes', 'mug_bucket', 'printer', 'swag_box']);
    const inside = [];
    out.loaded.forEach((a, i) => out.loaded.slice(i + 1).forEach((b) => {
      if (a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0) inside.push(`${a.prop} in ${b.prop}`);
    }));
    expect(inside).toEqual([]);
  });
});
