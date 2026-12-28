import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The printer smash with whoever swings still on the way there when the others stop waiting, on the
// studio engine in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S, clock } = await createRuntime({ mock: 'floor', quality: 'medium' });
  const step = (n) => { for (let i = 0; i < n; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); } };
  R.moments.full = true;
  step(90);
  const id = S.staff[0].id;
  S.pendingDecision = { eventId: 'printer_jam', subjectId: id, stage: { prop: 'printer_jammed', anchor: 'kitchen', x: 1, y: 1 } };
  step(30);
  S.pendingDecision = null;
  (S.office.props ??= []).push({ id: 'wreck_prop', prop: 'printer_wrecked', x: 1, y: 1, since: S.week, until: { weeks: 2 } });
  R.handleEvents([{ type: 'decisionResolved', eventId: 'printer_jam', choice: 0, subjectId: id }], S);
  let late = false, off = 0, swings = 0;
  for (let i = 0; i < 1800; i++) {
    const pm = R.moments.printerState, bat = pm?.people[2];
    if (pm?.phase === 'gather' && bat) { late = true; bat.path = [{ x: bat.pos.x + 3, z: bat.pos.z }, { x: bat.pos.x, z: bat.pos.z }]; }
    if (pm?.phase === 'smash' && bat) { swings++; off = Math.max(off, Math.hypot(bat.pos.x - pm.swingSpot.x, bat.pos.z - pm.swingSpot.z)); }
    step(1);
  }
  console.log('RESULT ' + JSON.stringify({ late, swings, off }));
  process.exit(0);
`;
}

describe('the printer smash with somebody late', () => {
  it('has them stand still at the printer to swing, and not walk on', () => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 110000 });
    const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
    const { late, swings, off } = JSON.parse(line.slice(7));
    expect(late).toBe(true);
    expect(swings).toBeGreaterThan(30);
    expect(off).toBeLessThan(0.05);
  }, 120000);
});
