import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Where the camera is while an outage plays, on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
// player: what they do three seconds into the scene ('skip', 'steer' or nothing). Returns the zoom before
// it, during the work, four seconds after what they did, and in the middle of the cheer.
function play(player) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  S.pendingDecision = null; S.chatPrompts = []; S.outage = null;
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const run = (seconds, until = () => false) => { for (let i = 0; i < seconds * 30 && !until(); i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); } };
  const zoom = () => +R.view().zoom.toFixed(2);
  run(2);
  const out = { before: zoom() };
  const productId = S.products[0].id;
  S.outage = { productId, kind: 'db_wipe', severity: 3, weeks: 0, unrecoverable: false, responderIds: S.staff.slice(0, 3).map((p) => p.id), etaWeeks: 1, cost: { cash: 0, brand: 0, customers: 0 }, cause: '' };
  R.sync(S);
  R.handleEvents([{ type: 'incident', kind: 'db_wipe', productId, caught: false, severity: 3 }], S);
  run(3);
  out.during = zoom();
  if (${JSON.stringify(player)} === 'skip') R.endSpotlight();
  if (${JSON.stringify(player)} === 'steer') { R.rotateView(1); R.focusAt(0, 0, 1); }
  run(4);
  out.after = zoom();
  run(30, () => !R.spotlight());
  S.outage = null;
  run(2.5);
  out.cheer = zoom();
  run(8);
  out.end = zoom();
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
  `], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  return JSON.parse(line.slice(7));
}

describe('the camera on an outage', () => {
  it('stays for the scene, comes back for the cheer and then gives the view back', () => {
    const o = play(null);
    for (const z of [o.during, o.after, o.cheer]) expect(z).toBeGreaterThan(o.before * 1.5);
    expect(o.end).toBeCloseTo(o.before, 1);
  }, 130000);

  it('gives the view back at once when the player skips, and keeps off the cheer', () => {
    const o = play('skip');
    expect(o.during).toBeGreaterThan(o.before * 1.5);
    for (const z of [o.after, o.cheer, o.end]) expect(z).toBeCloseTo(o.before, 1);
  }, 130000);

  it('leaves a player who has moved it alone for the rest of the incident', () => {
    const o = play('steer');
    expect(o.during).toBeGreaterThan(o.before * 1.5);
    // They turned the view and zoomed all the way out.
    for (const z of [o.after, o.cheer, o.end]) expect(z).toBeCloseTo(1, 1);
  }, 130000);
});
