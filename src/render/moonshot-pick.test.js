import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// What a press on the moonshot's curtain finds, on the studio engine in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const { B } = await at('src/sim/balance.js');
  const S = createMockSim({ scenario: 'hq' }).state;
  S.office.props = [{ id: 'cloth', prop: 'curtain', x: 21, y: 0, since: S.week, until: { flag: 'moonshotDone' } }];
  S.flags = { ...S.flags, moonshot: { name: 'Test', active: true, since: S.week, weekly: 1000, checkins: 0, outcome: null } };
  const { R, clock } = await createRuntime({ state: S, quality: 'low', width: 1280, height: 800 });
  const step = (n) => { for (let i = 0; i < n; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); } };
  step(90);
  const where = () => R.screenRectOf({ kind: 'moonshot', id: 'cloth' });
  const middle = () => { const r = where(); return R.pick(r.left + r.width / 2, r.top + r.height / 2); };
  const beside = () => { const r = where(); return R.pick(r.left + r.width / 2, r.top - 40); };
  const out = { views: [] };
  B.pace = { ...B.pace, enabled: true };
  for (let i = 0; i < 4; i++) { out.views.push(middle()); R.rotateView(1); step(90); }
  out.beside = beside().kind;
  // Somebody standing between the curtain and the camera.
  const obj = R.props.objectOf('cloth'), cloth = obj.position;
  let top = obj, proxy = null;
  while (top.parent) top = top.parent;
  top.traverse((o) => { if (!proxy && o.userData.staffId) proxy = o; });
  const stand = (d) => { proxy.parent.position.set(cloth.x + d, 0, cloth.z + d); proxy.parent.updateMatrixWorld(true); };
  out.who = proxy.userData.staffId;
  const them = () => { const r = R.screenRectOf({ kind: 'staff', id: out.who }); return R.pick(r.left + r.width / 2, r.top + r.height / 2); };
  stand(0.5);
  out.front = them();
  stand(-0.5);
  out.behind = them().kind;
  S.flags.moonshot.active = false;
  out.over = middle().kind;
  S.flags.moonshot.active = true;
  B.pace = { ...B.pace, enabled: false };
  out.off = middle().kind;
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

describe('a press on the moonshot curtain', () => {
  it('finds the running lab from every side', () => {
    expect(out.views).toEqual(Array(4).fill({ kind: 'moonshot', id: 'cloth' }));
    expect(out.beside).not.toBe('moonshot');
  });

  it('goes to whoever stands in front of it, and not to somebody behind it', () => {
    expect(out.front).toEqual({ kind: 'staff', id: out.who });
    expect(out.behind).toBe('moonshot');
  });

  it('finds nothing new once the lab is over, or while the calmer pace is off', () => {
    expect(out.over).not.toBe('moonshot');
    expect(out.off).not.toBe('moonshot');
  });
});
