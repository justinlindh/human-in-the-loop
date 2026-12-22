import { it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// hitl:officeLanded through a move with a swoop, one without, and an expansion, on the studio engine.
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
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); now += 1 / 30; R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); } };
  const move = (go, before = () => {}) => {
    landed.length = 0; now = 0;
    go(); before();
    R.handleEvents([{ type: 'officeUpgrade', stage: S.officeStage }], S);
    R.sync(S);
    const swooping = !!R.swoop.active;
    run(8);
    return { landed: [...landed], swooping };
  };
  const out = {};
  run(5);
  out.start = landed.length;
  out.swoop = move(() => { S.officeStage = 1; if (S.office) S.office.stage = 1; });
  // The player is placing furniture: no swoop.
  out.plain = move(() => { S.officeStage = 2; if (S.office) S.office.stage = 2; }, () => R.setBuildMode({ select: true }));
  R.setBuildMode(null);
  out.expansion = move(() => { S.office.expansion = (S.office.expansion ?? 0) + 1; });
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

it('says once, as it lands, that a new office is down', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  const out = JSON.parse(line.slice(7));
  expect(out.start).toBe(0);
  expect(out.swoop.swooping).toBe(true);
  expect(out.swoop.landed).toHaveLength(1);
  expect(out.swoop.landed[0]).toBeGreaterThan(2.5);
  expect(out.swoop.landed[0]).toBeLessThan(2.9);
  expect(out.plain.swooping).toBe(false);
  expect(out.plain.landed).toHaveLength(1);
  expect(out.plain.landed[0]).toBeLessThan(1);
  expect(out.expansion.landed).toEqual([0]);
}, 130000);
