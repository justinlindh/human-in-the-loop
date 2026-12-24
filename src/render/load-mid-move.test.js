import { it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Another company loaded at each point of an office move, on the studio engine in a process of its
// own, against the same company loaded with no move running: every mesh drawn for the office, by its box.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const THREE = await import('three');
  const company = (scenario, seed) => createMockSim({ scenario, seed }).state;
  let S = company('garage', 7);
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  // A column turns see-through when someone stands behind it, so it would be drawn by where people are.
  R.office.fadeColumns = () => {};
  let landed = 0;
  window.addEventListener('hitl:officeLanded', () => landed++);
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); };
  const run = (seconds) => { for (let i = 0; i < Math.round(seconds * 30); i++) frame(); };
  const holder = () => R.scene.getObjectByName('officeHolder');
  const boxes = () => {
    const out = [], b = new THREE.Box3();
    holder().updateMatrixWorld(true);
    holder().traverseVisible((o) => {
      if (!o.isMesh || o.material.name.startsWith('glow_led')) return;   // the rack's lights blink by chance
      b.copy(o.geometry.boundingBox ?? (o.geometry.computeBoundingBox(), o.geometry.boundingBox)).applyMatrix4(o.matrixWorld);
      out.push([o.material.name, ...b.min.toArray(), ...b.max.toArray()].map((v) => (v.toFixed ? +v.toFixed(2) + 0 : v)).join(' '));
    });
    return out.sort();
  };
  const load = (scenario) => { S = company(scenario, 13); frame(); };
  const from = (stage, flight) => {
    S = company('garage', 7); run(3);
    S.officeStage = stage; if (S.office) { S.office.stage = stage; S.office.placed = []; }
    if (!flight) R.setBuildMode({ select: true });   // the office comes down at once
    R.handleEvents([{ type: 'officeUpgrade', stage }], S);
    frame();
    if (!flight) R.setBuildMode(null);
    return !!R.swoop.active;
  };
  const missing = (a, b) => { const left = [...b]; return a.filter((x) => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i < 0; }); };
  const out = [];
  for (const [scenario, stage] of [['floor', 1], ['hq', 2], ['floor', 2]]) {
    S = company('garage', 7); run(3);
    load(scenario); run(3);
    const want = boxes();
    // With a camera flight the new office waits out of sight for the camera first.
    for (const [wait, flight] of [[0.5, true], [0, false], [0.3, false], [0.6, false], [0.8, false]]) {
      const flying = from(stage, flight); run(wait);
      const dropping = R.office.dropping;
      landed = 0;
      load(scenario);
      const after = R.office.dropping;
      run(3);
      const got = boxes();
      out.push({ scenario, stage, wait, flight, flying, dropping, after, landed, meshes: want.length, offices: holder().children.length,
        extra: missing(got, want).slice(0, 4), gone: missing(want, got).slice(0, 4) });
    }
  }
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

let out;
beforeAll(() => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 200000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  out = JSON.parse(line.slice(7));
  if (process.env.SHOW) for (const o of out) console.log(JSON.stringify(o));
}, 210000);

it('ends a running office move for good when another company is loaded', () => {
  for (const o of out) {
    expect(o.dropping, JSON.stringify(o)).toBe(true);
    expect(o.flying, JSON.stringify(o)).toBe(o.flight);
    expect(o.meshes).toBeGreaterThan(20);
    expect(o, JSON.stringify(o)).toMatchObject({ after: false, landed: 0, offices: 1, extra: [], gone: [] });
  }
});
