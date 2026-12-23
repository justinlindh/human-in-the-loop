import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Company after company loaded into one renderer, on the studio engine in a process of its own. A
// geometry that was in the scene, is in it no longer and was never disposed still holds its buffers
// on the graphics card. Caches shared between companies fill on the first round and then stay put.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const company = (scenario, seed) => createMockSim({ scenario, seed }).state;
  const { R, clock } = await createRuntime({ state: company('garage', 11), quality: 'medium' });
  const seen = new Set(), disposed = new WeakSet(), inScene = new Set();
  const look = () => {
    inScene.clear();
    R.scene.traverse((o) => {
      const g = o.geometry;
      if (!g) return;
      inScene.add(g);
      if (!seen.has(g)) { seen.add(g); g.addEventListener('dispose', () => disposed.add(g)); }
    });
  };
  // Long enough for furniture to be merged into its batch.
  const show = (S) => { for (let i = 0; i < 30; i++) { clock.tick(); R.sync(S); R.advance(1 / 30); if (i % 5 === 4) look(); } };
  const rounds = [];
  for (let round = 0; round < 3; round++) {
    show(company('garage', 11));
    show(company('floor', 12));
    const S = company('garage', 13);
    show(S);
    // A desk replaced within one company.
    const desk = S.office.placed.find((p) => /desk/.test(p.itemId));
    desk.level = desk.level === 1 ? 2 : 1;
    show(S);
    show(company('garage', 11));
    look();
    rounds.push([...seen].filter((g) => !inScene.has(g) && !disposed.has(g)).length);
  }
  console.log('RESULT ' + JSON.stringify({ rounds, seen: seen.size }));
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

describe('graphics memory across loaded companies', () => {
  it('leaves no geometry behind with each round of companies', () => {
    expect(out.seen).toBeGreaterThan(100);
    expect(out.rounds[2] - out.rounds[1], JSON.stringify(out)).toBeLessThanOrEqual(5);
  });
});
