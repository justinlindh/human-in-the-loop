import { it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// hitl:officeLanded and the way down, through a move with a swoop, one without, one whose swoop is
// skipped, and an expansion, on the studio engine.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createGame } = await at('src/sim/index.js');
  const S = createGame({ seed: 5 });
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const landed = [];
  let now = 0;
  window.addEventListener('hitl:officeLanded', () => landed.push(+now.toFixed(2)));
  let fall = [];   // every frame the new office is in sight above the ground: its height, and whether its crate is under it
  const look = () => { const { root } = R.office.current; if (root.visible && root.position.y > 0) fall.push([+root.position.y.toFixed(2), !!root.getObjectByName('crate_floor')]); };
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); now += 1 / 30; R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); look(); } };
  const crates = () => { let n = 0; R.scene.traverse((o) => { if (o.name === 'crate_floor') n++; }); return n; };
  const move = (go, before = () => {}, cutAt = null) => {
    landed.length = 0; now = 0; fall = [];
    go(); before();
    R.handleEvents([{ type: 'officeUpgrade', stage: S.officeStage }], S);
    R.sync(S);
    const swooping = !!R.swoop.active;
    if (cutAt) { run(cutAt); R.swoop.cancel(); }
    run(8);
    return { landed: [...landed], swooping, fall, left: crates() };
  };
  const out = {};
  run(5);
  out.start = landed.length;
  out.swoop = move(() => { S.officeStage = 1; if (S.office) S.office.stage = 1; });
  // The player is placing furniture: no swoop.
  out.plain = move(() => { S.officeStage = 2; if (S.office) S.office.stage = 2; }, () => R.setBuildMode({ select: true }));
  R.setBuildMode(null);
  out.expansion = move(() => { S.office.expansion = (S.office.expansion ?? 0) + 1; });
  // Skipped while the camera is still on its way.
  S.officeStage = 1; if (S.office) S.office.stage = 1; run(3);
  out.cut = move(() => { S.officeStage = 2; if (S.office) S.office.stage = 2; }, undefined, 1);
  console.log('RESULT ' + JSON.stringify(out));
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

it('says once, as it lands, that a new office is down', () => {
  expect(out.start).toBe(0);
  expect(out.swoop.swooping).toBe(true);
  expect(out.swoop.landed).toHaveLength(1);
  expect(out.swoop.landed[0]).toBeGreaterThan(2.5);
  expect(out.swoop.landed[0]).toBeLessThan(2.9);
  expect(out.plain.swooping).toBe(false);
  expect(out.plain.landed).toHaveLength(1);
  expect(out.plain.landed[0]).toBeLessThan(1);
  expect(out.expansion.landed).toEqual([0]);
  expect(out.cut.landed).toHaveLength(1);
});

it('comes down over a filming camera from out of the picture, on a crate that goes as it lands', () => {
  const { fall, left } = out.swoop;
  expect(fall[0][0]).toBeGreaterThan(18);
  fall.slice(1).forEach(([y], i) => expect(y).toBeLessThan(fall[i][0]));
  expect(fall.every(([, crate]) => crate)).toBe(true);
  expect(left).toBe(0);
});

it('drops from just over the old roof, without a crate, with no camera to see it from below', () => {
  for (const { fall, left } of [out.plain, out.cut]) {
    expect(fall[0][0]).toBeLessThan(7);
    expect(fall.some(([, crate]) => crate)).toBe(false);
    expect(left).toBe(0);
  }
});
