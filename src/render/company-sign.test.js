import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { contrast, fitText, lettersOn, signOf, signPlaces } from './company-sign.js';
import { LOGO_COLORS } from '../ui/v2content.js';

describe('the texts on the sign', () => {
  it('takes any name, color and motto, and always has a name and a color', () => {
    expect(signOf({ name: '  Hal \n Labs ', color: '#3fb6b0', motto: ' Ship  it. ' })).toEqual({ name: 'Hal Labs', color: '#3fb6b0', motto: 'Ship it.' });
    expect(signOf({ name: '', color: 'red', motto: null })).toEqual({ name: 'Loopworks', color: '#ffb020', motto: '' });
    expect(signOf({ name: 'x'.repeat(99), motto: 'y'.repeat(99) }).name.length).toBeLessThan(30);
  });

  // Against what is around the letters: the color, or their own dark edge.
  it('reads on every color a company can have', () => {
    for (const c of LOGO_COLORS) {
      const { fill, edge } = lettersOn(c);
      expect(contrast(fill, edge ?? c), c).toBeGreaterThan(edge ? 4 : 2.6);
    }
    expect(LOGO_COLORS.filter((c) => lettersOn(c).edge)).toEqual(['#4f8cff', '#9b6bff', '#e5484d']);
  });

  it('breaks a long text over two lines and keeps a short one on one, inside its space', () => {
    const wide = (t) => t.length * 0.55;
    expect(fitText(wide, 'Hal Labs', 400, 60).lines).toEqual(['Hal Labs']);
    const long = fitText(wide, 'Quarterly Goals Collective', 400, 120);
    expect(long.lines.length).toBe(2);
    for (const line of long.lines) expect(wide(line) * long.px).toBeLessThanOrEqual(400.001);
    expect(long.lines.length * long.px).toBeLessThanOrEqual(120);
    expect(fitText(wide, 'Hal', 4000, 4000, 66).px).toBe(66);
  });
});

describe('where the signs go', () => {
  const L = { W: 12, D: 10 };
  it('takes the middle of two walls that face each other', () => {
    expect(signPlaces(L, [], 2.8)).toEqual([{ wall: 'x', at: 0, scale: 1 }, { wall: 'px', at: 0, scale: 1 }]);
  });
  it('goes beside what is there, and smaller where there is no more room', () => {
    const [left] = signPlaces(L, [{ wall: 'x', a: -1, b: 1 }], 2.8);
    expect(Math.abs(left.at)).toBeGreaterThan(2.4);
    const [small] = signPlaces(L, [{ wall: 'x', a: -5, b: 2.2 }], 2.8);
    expect(small.scale).toBeLessThan(1);
    expect(small.at - 1.4 * small.scale).toBeGreaterThan(2.2);
  });
  it('turns to the other pair when one of its walls is full, and is left out when all are', () => {
    const full = (wall) => ({ wall, a: -9, b: 9 });
    expect(signPlaces(L, [full('px')], 2.8).map((p) => p.wall)).toEqual(['z', 'pz']);
    expect(signPlaces(L, [full('px'), full('z')], 2.8).map((p) => p.wall)).toEqual(['x', 'pz']);
    expect(signPlaces(L, ['x', 'px', 'z', 'pz'].map(full), 2.8)).toEqual([]);
  });
});

// In the three offices, on the studio engine in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const out = { offices: {} };
  for (const scenario of ['garage', 'floor', 'hq']) {
    const S = createMockSim({ scenario }).state;
    S.pendingDecision = null; S.chatPrompts = []; S.office.props = [];
    S.companyName = 'Hal Labs'; S.founding = { ...S.founding, logoColor: '#3fb6b0', tagline: 'Ship it.' };
    const { R, clock } = await createRuntime({ state: S, quality: 'low' });
    const step = (n, s = S) => { for (let i = 0; i < n; i++) { clock.tick(); R.sync(s); R.advance(1 / 30); } };
    step(10);
    const o = out.offices[scenario] = { shown: R.companySign.shown, views: [], overlaps: 0 };
    const high = () => { const b = R.companySign.signs[0].userData.front.geometry.parameters; return b.height; };
    const meet = (a, b) => a.wall === b.wall && a.a < b.b - 1e-6 && b.a < a.b - 1e-6;
    for (const s of R.companySign.signs) for (const b of R.office.wallsTaken().concat(R.office.hungSpans())) if (meet(s.userData.span, b)) o.overlaps++;
    for (let v = 0; v < 4; v++) { o.views.push(R.companySign.signs.filter((s) => s.visible).length); R.rotateView(1); step(40); }
    const first = R.companySign.signs[0];
    step(20);
    o.still = R.companySign.signs[0] === first;
    o.tall = high();
    R.setCompanySign({ name: 'Trying', color: '#e5484d', motto: '' });
    step(5);
    o.preview = R.companySign.shown;
    o.low = high();
    const next = { ...S };
    step(5, next);
    o.after = R.companySign.shown;
    if (scenario !== 'floor') continue;
    // The sign from before the new logo, with every color its canvases were painted in.
    const used = new Set(), make = document.createElement;
    document.createElement = (tag) => {
      const el = make.call(document, tag);
      if (tag !== 'canvas') return el;
      const get = el.getContext.bind(el);
      el.getContext = (...a) => new Proxy(get(...a), { set(t, k, v) { if (k === 'fillStyle') used.add(v); t[k] = v; return true; } });
      return el;
    };
    next.office = { ...next.office, props: [{ id: 'old', prop: 'old_sign', x: 3, y: 0, anchor: 'wall', since: 0, until: { weeks: 4000 } }] };
    step(10, next);
    document.createElement = make;
    out.old = [...used];
  }
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('the signs in the offices', () => {
  let out;
  beforeAll(() => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
    out = JSON.parse(line.slice(7));
  }, 130000);
  const each = (check) => { for (const [name, o] of Object.entries(out.offices)) check(o, name); };

  it('shows one in every view, over nothing else on the wall', () => {
    expect(Object.keys(out.offices)).toEqual(['garage', 'floor', 'hq']);
    each((o, name) => {
      expect(o.shown, name).toEqual({ name: 'Hal Labs', color: '#3fb6b0', motto: 'Ship it.' });
      expect(o.views, name).toEqual([1, 1, 1, 1]);
      expect(o.overlaps, name).toBe(0);
      expect(o.still, name).toBe(true);
    });
  });

  it('is lower without a motto', () => each((o, name) => expect(o.low, name).toBeLessThan(o.tall * 0.8)));

  it('shows what is being chosen until another state comes', () => {
    each((o, name) => {
      expect(o.preview, name).toEqual({ name: 'Trying', color: '#e5484d', motto: '' });
      expect(o.after, name).toEqual(o.shown);
    });
  });

  it("paints the old sign in the company's color too", () => expect(out.old).toContain('#3fb6b0'));
});
