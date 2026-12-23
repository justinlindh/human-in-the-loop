import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Things left by the door, in each office with its floor full of plants but for the tiles round the door,
// on the studio engine in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { Box3 } = await at('node_modules/three/build/three.module.js');
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const out = [];
  for (const scenario of ['garage', 'floor', 'hq']) for (const prop of ['house_sign', 'pet_carrier', 'oat_milk']) {
    const S = createMockSim({ scenario }).state;
    const { stageLayout } = await at('src/render/layout.js');
    const L0 = stageLayout(S.officeStage), door = L0.door;
    S.office.placed = [];
    for (let y = 0; y < L0.D; y++) for (let x = 0; x < L0.W; x++) {
      if (Math.max(Math.abs(x - door.x), door.y - y) > 3 && !(x % 2)) S.office.placed.push({ id: 'plant_' + x + '_' + y, itemId: 'plant', level: 1, x, y, rot: 0 });
    }
    S.office.props = [{ id: 'left', prop, anchor: 'door', x: door.x, y: door.y, since: S.week, until: { weeks: 40 } }];
    const { R, clock } = await createRuntime({ state: S, quality: 'low' });
    for (let i = 0; i < 60; i++) { clock.tick(); R.sync(S); R.advance(1 / 30); }
    const L = R.office.current.L, obj = R.props.objectOf('left');
    obj.updateMatrixWorld(true);
    const b = new Box3().setFromObject(obj), d = L.doorWorld;
    out.push({ scenario, prop, inside: b.min.x > -L.W / 2 && b.max.x < L.W / 2 && b.min.z > -L.D / 2 && b.max.z < L.D / 2,
      fromDoor: Math.hypot(obj.position.x - d.x, obj.position.z - d.z), fromWall: L.D / 2 - b.max.z, inDoorway: b.min.x < d.x + 0.5 && b.max.x > d.x - 0.5 && b.max.z > L.D / 2 - 1 });
  }
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

let out;
beforeAll(() => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 170000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  out = JSON.parse(line.slice(7));
}, 180000);

describe('things left by the door', () => {
  it('stand the incubator sign outside the Garage', () => {
    expect(out.find((p) => p.scenario === 'garage' && p.prop === 'house_sign').inside).toBe(false);
  });
  it('stand beside the door against its wall, never in the open floor or across the doorway', () => {
    const indoors = out.filter((p) => !(p.scenario === 'garage' && p.prop === 'house_sign'));
    expect(indoors).toHaveLength(8);
    expect(indoors.filter((p) => !p.inside || p.fromDoor > 2.5 || p.fromWall > 0.15 || p.inDoorway)).toEqual([]);
  });
});
