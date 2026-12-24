import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The cat on a desk, on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const S = made ?? state, out = {};
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); };
  const pens = () => R.loose.live.filter((p) => p.kind === 'pen').length;
  S.pets = [{ id: 'cat', species: 'cat', name: 'Cat', look: 0 }];
  for (let i = 0; i < 60; i++) frame();
  // Sends the cat to a desk and waits until its paw is up. -> whether it got there
  const paw = () => {
    if (!R.pets.force('cat', 'knock')) return false;
    for (let i = 0; i < 30 * 60; i++) { frame(); const p = R.pets.peek('cat'); if (p.plan === 'knock' && p.pose === 'swipe' && p.y > 0.3) return true; }
    return false;
  };

  out.paw = paw();
  const before = pens();
  for (let i = 0; i < 30 * 3; i++) frame();
  out.knocked = pens() - before;

  // A scene starts while its paw is up, and is over two seconds later.
  out.again = paw();
  const start = pens(), key = R.spotlights.begin('million', null, 60, null, () => true);
  out.filmed = R.spotlight()?.kind ?? null;
  for (let i = 0; i < 30 * 2; i++) frame();
  out.during = pens() - start;
  R.spotlights.end(key);
  for (let i = 0; i < 30 * 2; i++) frame();
  out.after = pens() - start;
  console.log(JSON.stringify(out));
  process.exit(0);
`;
}

describe('the cat on a desk', () => {
  let out;
  beforeAll(() => {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 170000 });
    const line = run.stdout.split('\n').find((l) => l.startsWith('{'));
    if (!line) throw new Error(run.stderr.slice(-2000) || run.stdout.slice(-2000));
    out = JSON.parse(line);
  }, 180000);

  it('knocks a pen off', () => {
    expect(out.paw).toBe(true);
    expect(out.knocked).toBe(1);
  });

  it('waits with it while a scene has the camera', () => {
    expect(out.again).toBe(true);
    expect(out.filmed).toBe('million');
    expect(out.during).toBe(0);
    expect(out.after).toBe(1);
  });
});
