import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// A company's office on the studio engine in a process of its own. A piece drawn on its own before it
// is merged holds its buffers on the graphics card beside the merged copy.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const company = (scenario, seed) => createMockSim({ scenario, seed }).state;
  const { R, clock } = await createRuntime({ state: company('hq', 7), quality: 'low' });
  // What the frame a company first appears in would draw merged.
  const firstFrame = (S) => {
    clock.tick(); R.sync(S); R.render(1 / 30, { draw: false });
    let merged = 0;
    R.scene.traverse((o) => { if (o.userData.drawnByBatch) merged++; });
    return merged;
  };
  console.log('RESULT ' + JSON.stringify({ floor: firstFrame(company('floor', 12)), hq: firstFrame(company('hq', 13)) }));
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

describe('a loaded office', () => {
  it('has its furniture merged by the first frame, so no piece is uploaded on its own', () => {
    expect(out.floor, JSON.stringify(out)).toBeGreaterThan(50);
    expect(out.hq, JSON.stringify(out)).toBeGreaterThan(50);
  });
});
