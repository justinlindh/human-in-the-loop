import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Where people stand at a long outage in a garage with three desks side by side: the whole renderer on the
// studio engine, in a process of its own.
const ROOT = resolve(__dirname, '../..');
const DESKS = [[0, 0, 2], [2, 0, 2], [1, 3, 0], [2, 3, 0], [3, 3, 0], [5, 1, 2]];
const CREWS = [['s2', 's3', 's5'], ['s1', 's3', 's4'], ['s2', 's4', 's5']];
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const out = [];
  for (const responderIds of ${JSON.stringify(CREWS)}) {
    const S = createMockSim({ scenario: 'garage' }).state;
    S.office.placed = ${JSON.stringify(DESKS)}.map(([x, y, rot], i) => ({ id: 'd' + i, itemId: 'desk', level: 1, x, y, rot }));
    S.staff = [1, 2, 3, 4, 5, 6].map((n) => ({ ...structuredClone(S.staff[n % 2]), id: 's' + n, remote: false, mood: 'ok' }));
    S.outage = { productId: S.products[0]?.id ?? null, kind: 'ransomware', severity: 5, weeks: 4, unrecoverable: false, responderIds, etaWeeks: 3, cost: { cash: 0, brand: 0, customers: 0 }, cause: '' };
    const { R, clock } = await createRuntime({ state: S, quality: 'low' });
    R.perks.hold = true;
    const play = (frames) => { for (let i = 0; i < frames; i++) { clock.tick(); R.sync(S); R.advance(1 / 30); } };
    play(360);
    const all = S.staff.map((p) => R.walkOf(p.id));
    const standing = all.filter((w) => w.temp?.moment === 'respond' && !w.temp.keepPos && !w.path.length);
    const seated = all.filter((w) => w.goal?.seated && w.temp?.moment !== 'respond');
    let gap = 9;
    for (const s of standing) for (const { goal: g } of seated) for (let k = 0; k <= 0.75; k += 0.05)
      gap = Math.min(gap, Math.hypot(g.x - Math.sin(g.yaw) * k - s.at.x, g.z - Math.cos(g.yaw) * k - s.at.z));
    // The others are called to a standup: how long it takes until they are all there.
    R.handleEvents([{ type: 'standup', mode: 'daily', lines: S.staff.map((p) => ({ staffId: p.id, text: 'The next one ships today.' })) }], S);
    const called = S.staff.map((p) => p.id).filter((id) => R.walkOf(id).temp?.standup);
    let frames = 0;
    while (frames < 360 && called.some((id) => R.walkOf(id).path.length)) { play(3); frames += 3; }
    out.push({ named: responderIds.join(), standing: standing.length, seated: seated.length, gap, called: called.length, there: frames / 30 });
  }
  console.log('OUT' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('people standing at an outage', () => {
  let out;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('OUT'));
    if (!line) throw new Error(p.stderr.slice(-3000));
    out = JSON.parse(line.slice(3));
    if (process.env.SHOW) console.log(JSON.stringify(out, null, 1));
  }, 130000);

  it('gather round a desk while the others work on', () => {
    for (const o of out) expect([o.named, o.standing, o.seated]).toEqual([o.named, 2, 3]);
  });

  it('leave everyone else the way out of their chair', () => {
    for (const o of out) expect(o.gap, o.named).toBeGreaterThanOrEqual(0.45);
  });

  it('hold nobody up who is called to a standup', () => {
    for (const o of out) { expect(o.called, o.named).toBe(3); expect(o.there, o.named).toBeLessThan(7); }
  });
});
