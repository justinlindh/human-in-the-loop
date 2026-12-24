import { it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The crew of a Network Operations Center that is upgraded twice and then moved, on the studio engine.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const S = createMockSim({ scenario: 'hq' }).state, item = { id: 'n', itemId: 'noc', level: 1, x: 10, y: 12, rot: 0 };
  S.office.placed = S.office.placed.filter((p) => p.itemId !== 'noc').concat(item);
  const crew = S.staff.filter((s) => s.assignment?.type === 'security').map((s) => s.id);
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); } };
  // Metres from the first of the crew to the nearest seat.
  const off = () => {
    let p = null;
    R.scene.traverse((o) => { if (o.userData.staffId === crew[0]) p = o.getWorldPosition(o.position.clone()); });
    return p && Math.min(...R.office.current.dyn.noc.seats.map((s) => Math.hypot(s.x - p.x, s.z - p.z)));
  };
  const out = { crew: crew.length };
  run(14); out.bought = off();
  item.level = 2; run(10); out.level2 = off();
  item.level = 3; run(10); out.level3 = off();
  item.x = 5; run(14); out.moved = off();
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

it('keeps the crew in its seats when a Network Operations Center is upgraded or moved', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  expect(line, r.stderr.slice(-2000)).toBeTruthy();
  const out = JSON.parse(line.slice(7));
  expect(out.crew).toBeGreaterThan(0);
  for (const when of ['bought', 'level2', 'level3', 'moved']) {
    expect(out[when], when).not.toBeNull();
    expect(out[when], `${when}: metres from a seat`).toBeLessThan(0.15);
  }
}, 150_000);
