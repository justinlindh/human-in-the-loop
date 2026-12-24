import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { batchMeshes, spreadMerge } from './prims.js';

const wood = new THREE.MeshStandardMaterial(), steel = new THREE.MeshStandardMaterial();
function room() {
  const root = new THREE.Group(), meshes = [];
  root.position.set(3, 1, -2);
  [[wood, new THREE.BoxGeometry(1, 1, 1)], [steel, new THREE.SphereGeometry(0.5, 8, 6)], [wood, new THREE.PlaneGeometry(2, 1).toNonIndexed()]].forEach(([material, geometry], i) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(i, i / 2, -i); m.rotation.set(0.3 * i, i, 0); m.scale.set(1, 1 + i, 1);
    root.add(m); meshes.push(m);
  });
  return { root, meshes };
}

describe('a merge spread over frames', () => {
  it('draws nothing until it is whole and asked to, and then what the merge in one go does', () => {
    const { root, meshes } = room(), merge = spreadMerge(meshes, root), once = batchMeshes(meshes, root);
    let steps = 1;
    while (!merge.step(20)) { steps++; expect(merge.group.children.every((m) => m.geometry.drawRange.count === 0)).toBe(true); }
    expect(steps).toBeGreaterThan(5);
    expect(merge.step(20)).toBe(true);
    expect(merge.group.children.every((m) => m.geometry.drawRange.count === 0)).toBe(true);
    merge.show();
    expect(merge.group.children).toHaveLength(2);
    merge.group.children.forEach((m, i) => {
      const other = once.children[i];
      expect(m.material).toBe(other.material);
      expect(m.geometry.drawRange.count).toBe(Infinity);
      for (const k of ['position', 'normal', 'uv']) expect([...m.geometry.attributes[k].array]).toEqual([...other.geometry.attributes[k].array]);
    });
  });

  it('puts every point where the piece itself has it', () => {
    const { root, meshes } = room(), [box, ball, sheet] = meshes, children = [...batchMeshes(meshes, root).children];
    const at = (m, i) => new THREE.Vector3().fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.matrixWorld);
    root.add(...children);
    root.updateMatrixWorld(true);
    const [woods, steels] = children, first = box.geometry.index.count;
    expect(woods.geometry.attributes.position.count).toBe(first + sheet.geometry.attributes.position.count);
    expect(at(woods, 7).distanceTo(at(box, box.geometry.index.getX(7)))).toBeLessThan(1e-5);
    expect(at(woods, first + 4).distanceTo(at(sheet, 4))).toBeLessThan(1e-5);
    expect(at(steels, 30).distanceTo(at(ball, ball.geometry.index.getX(30)))).toBeLessThan(1e-5);
    expect(new THREE.Box3().setFromObject(woods).containsPoint(at(sheet, 2))).toBe(true);
  });
});

// An HQ where a desk is moved, on the studio engine.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const S = createMockSim({ scenario: 'hq', seed: 7 }).state;
  const { R, clock } = await createRuntime({ state: S, quality: 'low' });
  // How many points the office shows, piece by piece or merged, and how many are merged but not on show yet.
  const look = () => {
    let drawn = 0, merged = 0, ready = 0;
    R.office.current.root.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry, n = (g.index ?? g.attributes.position).count;
      if (o.parent.name === 'batch') { if (g.drawRange.count === 0) ready += n; else merged += n; }
      if (o.visible) drawn += Math.min(n, g.drawRange.count);
    });
    return { drawn, merged, ready };
  };
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 60, { draw: false }); return look(); };
  const until = (done) => { const seen = []; for (let i = 0; i < 400; i++) { seen.push(frame()); if (done(seen.at(-1))) break; } return seen; };
  const whole = (l) => l.merged > 1e5, begun = (l) => l.ready > 0;
  for (let i = 0; i < 60; i++) frame();
  const before = look(), desk = S.office.placed.find((p) => p.itemId === 'plant') ?? S.office.placed[0];
  desk.x += 1;
  const out = { before, moved: frame(), again: null, late: null };
  out.again = until(whole);
  // Moved again with half of it merged.
  desk.x -= 1; until(begun);
  desk.x += 1; out.stirred = frame();
  out.late = until(whole).at(-1);
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('furniture after a change', () => {
  let out;
  beforeAll(() => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26 });
    const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
    out = JSON.parse(line.slice(7));
  }, 130000);

  it('is merged again over many frames, all of it on show once in every one of them', () => {
    expect(out.before.merged).toBeGreaterThan(1e5);
    expect(out.moved.merged).toBe(0);
    expect(out.again.filter((l) => l.ready).length).toBeGreaterThan(10);
    for (const l of out.again) expect(l.drawn).toBe(out.before.drawn);
    expect(out.again.at(-1)).toEqual(out.before);
  });

  it('starts over when something moves meanwhile', () => {
    expect(out.stirred).toEqual({ drawn: out.before.drawn, merged: 0, ready: 0 });
    expect(out.late).toEqual(out.before);
  });
});
