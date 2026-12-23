import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { createLedBatch } from './led-batch.js';

const light = (material, x) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  m.position.x = x;
  return m;
};
const drawn = (group) => group.children.filter((c) => c.visible);
// The box round what a mesh of the batch draws: its points are shared with the other colours.
const box = ({ geometry: g }) => {
  const out = new THREE.Box3(), v = new THREE.Vector3();
  for (let i = 0; i < g.drawRange.count; i++) out.expandByPoint(v.fromBufferAttribute(g.attributes.position, g.index.getX(i)));
  return out;
};
const camera = new THREE.PerspectiveCamera();

describe('createLedBatch', () => {
  it('draws one mesh per material and leaves the lights themselves undrawn', () => {
    const scene = new THREE.Scene();
    const batch = createLedBatch(scene);
    const green = new THREE.MeshBasicMaterial(), amber = new THREE.MeshBasicMaterial();
    const lights = [light(green, 0), light(green, 4), light(amber, 8)];
    scene.add(...lights);
    batch.sync(lights);
    expect(drawn(batch.group).map((c) => c.material)).toEqual([green, amber]);
    const b = box(drawn(batch.group)[0]);
    expect([b.min.x, b.max.x]).toEqual([-0.5, 4.5]);
    for (const l of lights) expect(l.layers.test(camera.layers)).toBe(false);
  });

  it('follows a light that changes colour, moves or is hidden', () => {
    const scene = new THREE.Scene();
    const batch = createLedBatch(scene);
    const green = new THREE.MeshBasicMaterial(), amber = new THREE.MeshBasicMaterial();
    const rack = new THREE.Group();
    const lights = [light(green, 0), light(green, 4)];
    rack.add(...lights);
    scene.add(rack);
    batch.sync(lights);
    const first = drawn(batch.group)[0].geometry;
    const points = first.attributes.position;
    batch.sync(lights);
    expect(drawn(batch.group)[0].geometry).toBe(first);

    // A change of colour rewrites what each mesh draws and leaves the points alone.
    lights[1].material = amber;
    batch.sync(lights);
    expect(drawn(batch.group).map((c) => box(c).min.x)).toEqual([-0.5, 3.5]);
    for (const c of drawn(batch.group)) expect(c.geometry.attributes.position).toBe(points);

    rack.position.x = 10;
    batch.sync(lights);
    expect(drawn(batch.group).map((c) => box(c).min.x)).toEqual([9.5, 13.5]);

    rack.visible = false;
    batch.sync(lights);
    expect(drawn(batch.group)).toEqual([]);
  });
});

// The whole renderer, on the studio engine in a process of its own: a rack moved and then sold with
// the game paused.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const S = createMockSim({ scenario: 'hq', seed: 7 }).state;
  const { R, clock } = await createRuntime({ state: S, quality: 'low' });
  // render() and not advance(): only the whole frame update knows the game is paused.
  const run = () => { for (let i = 0; i < 30; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); } R.scene.updateMatrixWorld(true); };
  // Where the batch draws, and where the lights it draws for stand.
  const look = () => {
    const drawn = new Set(), own = new Set();
    const key = (x, z) => x.toFixed(1) + ',' + z.toFixed(1);
    for (const mesh of R.scene.getObjectByName('led_batch').children) {
      const g = mesh.geometry, p = g.attributes.position;
      for (let i = 0; i < g.drawRange.count; i++) { const n = g.index.getX(i); drawn.add(key(p.getX(n), p.getZ(n))); }
    }
    R.scene.traverse((o) => {
      if (!o.isMesh || !o.layers.isEnabled(31)) return;
      const p = o.geometry.attributes.position, v = o.position.clone();
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); own.add(key(v.x, v.z)); }
    });
    return { drawn: [...drawn].sort().join(';'), own: [...own].sort().join(';'), count: own.size };
  };
  run();
  const out = { start: look() };
  R.setPaused(true);
  const rack = S.office.placed.find((p) => p.itemId.startsWith('server_rack'));
  rack.x += 2;
  run();
  out.moved = look();
  S.office.placed.splice(S.office.placed.indexOf(rack), 1);
  run();
  out.sold = look();
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('the status lights while the game is paused', () => {
  let out;
  beforeAll(() => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
    out = JSON.parse(line.slice(7));
  }, 130000);

  it('follow a rack that is moved, and leave with one that is sold', () => {
    expect(out.moved.own).not.toBe(out.start.own);
    expect(out.sold.count).toBeLessThan(out.moved.count);
    for (const step of ['start', 'moved', 'sold']) expect(out[step].drawn, step).toBe(out[step].own);
  });
});
