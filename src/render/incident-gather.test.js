import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Who stands at an outage on an Office Floor with its desks in two rows, where a desk hides the legs of
// anybody behind it: the whole renderer on the studio engine, in a process of its own.
const ROOT = resolve(__dirname, '../..');
const DESKS = [[1, 1, 2], [1, 3, 0], [2, 1, 2], [2, 3, 0], [3, 1, 2], [3, 3, 0], [6, 1, 2], [6, 3, 0], [7, 1, 2], [7, 3, 0], [9, 1, 2], [10, 1, 2]];
const REST = [['plant', 3, 0, 0], ['plant', 8, 0, 0], ['water_cooler', 4, 0, 0], ['whiteboard', 6, 0, 0], ['bookshelf', 5, 2, 1], ['plant', 1, 5, 0], ['plant', 3, 5, 0], ['water_cooler', 3, 6, 0]];
// The frame the outage lands in: 0 is a game loaded in the middle of one.
const CASES = [
  { from: 30, named: ['s1', 's2', 's9'] }, { from: 30, named: ['s2', 's3', 's7'] }, { from: 30, named: ['s2', 's5', 's9'] },
  { from: 0, named: ['s1', 's2', 's3'] }, { from: 0, named: ['s1', 's3', 's6'] }, { from: 0, named: ['s2', 's3', 's9'] },
];
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const out = [];
  for (const { from, named } of ${JSON.stringify(CASES)}) {
    const S = createMockSim({ scenario: 'floor' }).state;
    S.office.placed = [...${JSON.stringify(DESKS)}.map((d) => ['desk', ...d]), ...${JSON.stringify(REST)}].map(([itemId, x, y, rot], i) => ({ id: 'd' + i, itemId, level: 1, x, y, rot }));
    S.staff = Array.from({ length: 12 }, (_, n) => ({ ...structuredClone(S.staff[n % 2]), id: 's' + (n + 1), deskId: 'd' + n, remote: false, mood: 'ok' }));
    const outage = { productId: S.products[0]?.id ?? null, kind: 'ransomware', severity: 4, weeks: 1, unrecoverable: false, responderIds: named, etaWeeks: 3, cost: { cash: 0, brand: 0, customers: 0 }, cause: '' };
    S.outage = null;
    const { R, clock } = await createRuntime({ state: S, quality: 'low' });
    R.perks.hold = true;
    // A frame that draws nothing still turns the camera to the office, and people stand where it sees them.
    for (let i = 0; i < from + 360; i++) { if (i === from) S.outage = outage; clock.tick(); R.sync(S); R.advance(1 / 30); R.scene.updateMatrixWorld(); R.render(0, { draw: false }); }
    const at = named.map((id) => R.walkOf(id)).filter((w) => w.temp?.moment === 'respond');
    out.push({ who: from + ':' + named.join(), at: at.length, standing: at.filter((w) => !w.temp.keepPos && !w.path.length).length });
  }
  console.log('OUT' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('people named to an outage on the Office Floor', () => {
  let out;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('OUT'));
    if (!line) throw new Error(p.stderr.slice(-3000));
    out = JSON.parse(line.slice(3));
    if (process.env.SHOW) console.log(JSON.stringify(out));
  }, 130000);

  it('are all at it', () => {
    for (const o of out) expect([o.who, o.at]).toEqual([o.who, 3]);
  });

  it('gather round one of their desks', () => {
    for (const o of out) expect(o.standing, o.who).toBeGreaterThanOrEqual(1);
  });
});
