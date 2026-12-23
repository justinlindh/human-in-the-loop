import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The printer smashed in the second office, played to the end on the studio engine in a process of its
// own, with Low or reduced motion going on, or off, just after each blow.
const ROOT = resolve(__dirname, '../..');
const KINDS = ['Low', 'less motion'], BLOWS = [1, 2, 3, 4];
const CASES = KINDS.flatMap((kind) => ['on', 'off'].flatMap((to) => BLOWS.map((blow) => ({ kind, to, blow }))));
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  globalThis.CustomEvent ??= class extends Event { constructor(t, i = {}) { super(t); this.detail = i.detail; } };
  let less = false;
  Object.defineProperty(globalThis, 'matchMedia', { get: () => (q) => ({ get matches() { return less && /reduced-motion/.test(q); }, addEventListener() {}, removeEventListener() {} }), set() {} });
  const out = [];
  for (const { kind, to, blow } of ${JSON.stringify(CASES)}) {
    less = false;
    const { R, S, clock } = await createRuntime({ mock: 'floor', quality: 'high' });
    const turn = (on) => { if (kind === 'Low') R.setQuality(on ? 'low' : 'high'); else less = on; };
    const step = (n) => { for (let i = 0; i < n; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); } };
    R.moments.full = true;
    step(90);
    const id = S.staff[0].id;
    S.pendingDecision = { eventId: 'printer_jam', subjectId: id, stage: { prop: 'printer_jammed', anchor: 'kitchen', x: 1, y: 1 } };
    step(30);
    S.pendingDecision = null;
    (S.office.props ??= []).push({ id: 'wreck_prop', prop: 'printer_wrecked', x: 1, y: 1, since: S.week, until: { weeks: 2 } });
    R.handleEvents([{ type: 'decisionResolved', eventId: 'printer_jam', choice: 0, subjectId: id }], S);
    let hits = 0, since = 0, turned = false, ended = false, error = null, obj = null;
    try {
      for (let i = 0; i < 1500 && !ended; i++) {
        step(1);
        const pm = R.moments.printerState;
        if (!pm) { ended = !!obj; continue; }
        // The other way round, it is on from the walk out back.
        if (!obj && to === 'off') turn(true);
        obj = pm.obj;
        since = pm.hit === hits ? since + 1 : 0;
        hits = pm.hit;
        if (!turned && hits === blow && since >= 6) { turned = true; turn(to === 'on'); }
      }
      step(60);
    } catch (e) { error = String(e); }
    const shows = (o) => { for (let p = o; p; p = p.parent) { if (!p.visible) return false; if (p === R.scene) return true; } return false; };
    const item = R.props.current().find((p) => p.prop === 'printer_wrecked')?.obj.children[0];
    out.push({ kind, to, blow, error, hits, turned, ended, standing: !!obj && obj.parent !== item && shows(obj),
      wrecks: (item?.children ?? []).filter((o) => o !== item.userData.bat && shows(o)).map((o) => (o === item.userData.remains ? 'stored' : 'pieces')) });
  }
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

let out;
beforeAll(() => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 170000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  out = JSON.parse(line.slice(7));
}, 180000);

describe('the printer smash plays to its end and leaves one wreck', () => {
  it.each(CASES)('with $kind going $to after blow $blow', ({ kind, to, blow }) => {
    expect(out.find((c) => c.kind === kind && c.to === to && c.blow === blow))
      .toEqual({ kind, to, blow, error: null, hits: 4, turned: true, ended: true, standing: false, wrecks: ['stored'] });
  });
});
