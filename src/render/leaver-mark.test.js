import { it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The mark over somebody's head as they wave goodbye, for each reason to leave, on the studio engine.
const ROOT = resolve(__dirname, '../..');
const WANT = { fired: 'storm', burnout: 'tired', moved_on: 'heart', poached: 'heart', retired: 'heart', exposed: 'heart' };
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const { EMOTES, emoteMaterial } = await at('src/render/emotes.js');
  const S = createMockSim({ scenario: 'floor' }).state;
  S.pendingDecision = null;
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const step = (n) => { for (let i = 0; i < n; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); } };
  step(60);
  const out = {};
  for (const reason of ${JSON.stringify(Object.keys(WANT))}) {
    const p = S.staff.find((s) => !s.founder && R.walkOf(s.id) && !R.walkOf(s.id).hidden);
    R.handleEvents([{ type: 'resign', staffId: p.id, name: p.name, fired: reason === 'fired', reason }], S);
    S.staff = S.staff.filter((s) => s.id !== p.id);
    step(10);
    out[reason] = [];
    R.scene.traverse((o) => {
      if (o.userData.staffId !== p.id) return;
      // The id is on the click target, a child of the character's root.
      o.parent.traverse((q) => { if (q.isSprite && q.visible) for (const kind of EMOTES) if (q.material === emoteMaterial(kind)) out[reason].push(kind); });
    });
  }
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

it('gives everybody who leaves the mark for their reason', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  expect(line, r.stderr.slice(-2000)).toBeTruthy();
  expect(JSON.parse(line.slice(7))).toEqual(Object.fromEntries(Object.entries(WANT).map(([reason, kind]) => [reason, [kind]])));
}, 150_000);
