import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// What stories hang on the back walls, on the studio engine in a process of its own: nothing may share
// a stretch of wall with a window, tall furniture, one of the era's pieces or another hung thing.
const ROOT = resolve(__dirname, '../..');
const PRINTS = ['giant_cheque', 'banner_company', 'old_sign', 'box_poster', 'invoice', 'picture_pingpong', 'printout', 'mug_typo'];
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const prop = (id, name, x, y) => ({ id, prop: name, x, y, anchor: 'wall', since: 100, until: { weeks: 4000 } });
  const out = { overlaps: [], hung: 0 };
  let S, R, step;
  const load = async (scenario) => {
    S = createMockSim({ scenario }).state;
    S.pendingDecision = null; S.chatPrompts = []; S.office.props = [];
    const r = await createRuntime({ state: S, quality: 'low' });
    R = r.R;
    step = (n) => { for (let i = 0; i < n; i++) { r.clock.tick(); R.sync(S); R.advance(1 / 30); } };
    step(10);
  };
  const decor = () => R.office.wallBusy.filter((b) => b.decor);
  const spanOf = (name) => R.props.current().find((p) => p.prop === name)?.obj.userData.span ?? null;
  const check = (label) => {
    const hung = R.office.hungSpans();
    out.hung += hung.length;
    const meet = (a, b) => a.wall === b.wall && a.a < b.b - 1e-6 && b.a < a.b - 1e-6;
    hung.forEach((s, i) => {
      for (const b of R.office.wallBusy) if (meet(s, b)) out.overlaps.push(label + (b.decor ? ': an era piece' : ': a window or furniture'));
      for (const b of hung.slice(i + 1)) if (meet(s, b)) out.overlaps.push(label + ': another prop');
    });
  };
  for (const scenario of ['garage', 'floor', 'hq']) {
    await load(scenario);
    for (const era of ['dotcom', 'classic', 'agents', 'plateau']) {
      S.era = { ...S.era, id: era };
      for (const name of ${JSON.stringify(PRINTS)}) {
        S.office.props = [prop(era + name, name, 3, 0)];
        step(10);
        check([scenario, era, name].join(' '));
      }
      S.office.props = [prop(era + 'a', 'invoice', 2, 0), prop(era + 'b', 'giant_cheque', 2, 0)];
      step(10);
      check([scenario, era, 'two at once'].join(' '));
    }
  }
  // The garage has no wall to spare in this era.
  await load('garage');
  S.era = { ...S.era, id: 'agents' };
  step(10);
  out.before = decor();
  S.office.props = [prop('cheque', 'giant_cheque', 3, 0)];
  step(12);
  out.during = decor();
  S.office.props = [];
  step(12);
  out.after = decor();
  // A bookshelf placed right where a print hangs.
  await load('hq');
  S.office.props = [prop('cheque', 'giant_cheque', 8, 0)];
  step(12);
  const first = spanOf('giant_cheque');
  const L = R.office.current.L;
  const tile = Math.floor((first.a + first.b) / 2 + (first.wall === 'z' ? L.W : L.D) / 2);
  S.office.placed = S.office.placed.concat({ id: 'shelf_new', itemId: 'library', level: 1, x: first.wall === 'z' ? tile : 0, y: first.wall === 'z' ? 0 : tile, rot: 0 });
  step(12);
  const second = spanOf('giant_cheque');
  out.moved = JSON.stringify(second) !== JSON.stringify(first);
  check('behind a new bookshelf');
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

describe('what stories hang on the back walls', () => {
  it('shares its stretch of wall with nothing else, in any office', () => {
    expect(out.hung).toBeGreaterThan(100);
    expect(out.overlaps).toEqual([]);
  });

  it("makes the era's pieces move over, and gives the wall back when it goes", () => {
    expect(out.during).not.toEqual(out.before);
    expect(out.after).toEqual(out.before);
  });

  it('finds a new spot when tall furniture is placed in front of it', () => {
    expect(out.moved).toBe(true);
  });
});
