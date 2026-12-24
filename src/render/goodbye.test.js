import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { BoxGeometry, Mesh, Object3D, Vector3 } from 'three';
import { along, createGoodbyes, goodbyeLine, LINES } from './goodbye.js';
import { setSwoopAsk } from './swoop.js';

const ROOT = resolve(__dirname, '../..');
// People leaving, as the renderer plays it, on the studio engine: the whole renderer, in a process of its own.
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  let S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const { setupGoodbye } = await at('src/render/checks.js');
  const frame = () => { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); };
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) frame(); };
  const anim = () => R.goodbyes.goer?.char.anim;
  run(6);
  const out = {};
  // The rules on who is filmed: each asks for somebody the scene could otherwise film.
  const ask = (e, years = 9, speed = 1) => {
    const who = S.staff.find((p) => !p.founder && R.isSeated(p.id));
    R.perks.hold = true;
    dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }));
    R.swoop.setGame('ask' + Math.random());
    R.swoop.step(0, 601);
    who.hiredWeek = S.week - years * 52;
    R.setSpeed(speed);
    const filmed = R.goodbyes.start(S, { type: 'resign', staffId: who.id, fired: false, reason: 'moved_on', ...e });
    if (filmed) R.goodbyes.forget();
    R.setSpeed(1);
    return filmed;
  };
  out.no = { fired: ask({ fired: true, reason: 'fired' }), exposed: ask({ reason: 'exposed' }), young: ask({}, 7.9), fast: ask({}, 9, 4) };

  const watch = () => {
    const names = Object.fromEntries(S.staff.map((p) => [p.id, p.name]));
    const id = setupGoodbye(R, S), spot = R.spotlight(), desk = R.goodbyes.debug?.desk;
    return { id, desk, name: names[id], spot: spot && { kind: spot.kind, holds: !!spot.holds }, caption: spot?.caption, beats: [], stoodAt: null, dark: null, seconds: 0 };
  };
  const follow = (g, seconds) => {
    for (let i = 0; i < seconds * 30 && R.goodbyes.active; i++) {
      frame();
      const d = R.goodbyes.debug;
      if (!d) break;
      const { beat } = R.goodbyes.goer.stage;
      if (g.beats.at(-1)?.beat !== beat) g.beats.push({ beat, anim: null, t: +d.t.toFixed(2) });
      g.beats.at(-1).anim = anim();
      if (d.dark) g.dark ??= +d.t.toFixed(2);
      g.seconds = d.t;
    }
    return g;
  };
  const after = (g) => {
    g.left = { active: R.goodbyes.active, spot: R.spotlight()?.kind ?? null, leavers: R.stats.leavers };
    for (let i = 0; i < 30 * 40 && R.stats.leavers; i++) frame();
    g.gone = R.stats.leavers === 0;
    return g;
  };
  // The state counts the first of them in the week they go, before the scene is asked for.
  (S.flags ??= {}).longestServedLeft = 9 * 52;
  out.full = after(follow(watch(), 8));
  run(5);
  const cut = follow(watch(), 1);
  R.swoop.cancel();
  frame();
  out.cut = after(cut);
  // With the camera swoops off, today's wave.
  run(5);
  dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: false } }));
  R.swoop.setGame('off');
  const last = S.staff.find((p) => !p.founder && R.isSeated(p.id));
  last.hiredWeek = S.week - 9 * 52;
  R.handleEvents([{ type: 'resign', staffId: last.id, name: last.name, fired: false, reason: 'moved_on' }], S);
  S.staff = S.staff.filter((p) => p !== last);
  run(0.5);
  out.off = { active: R.goodbyes.active, leavers: R.stats.leavers };
  // The game saved and loaded again, on a page that has filmed nobody.
  const load = (longest) => {
    S = JSON.parse(JSON.stringify(S));
    if (longest == null) delete S.flags.longestServedLeft; else S.flags.longestServedLeft = longest;
    run(8);
    return { filmed: ask({}), refused: R.goodbyes.refused };
  };
  // The state counts one week less than the scene does for somebody who left on the very week.
  out.loaded = { after: load(8 * 52 - 1), newer: load(8 * 52 - 2), older: load(null) };
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('the way out', () => {
  const path = [{ x: 1, z: 0 }, { x: 1, z: 3 }];
  it('stops a given distance along it, past the corners on the way', () => {
    expect(along({ x: 0, z: 0 }, path, 0.5)).toEqual([{ x: 0.5, z: 0 }]);
    expect(along({ x: 0, z: 0 }, path, 2)).toEqual([{ x: 1, z: 0 }, { x: 1, z: 1 }]);
  });
  it('has nowhere to stop past its end', () => {
    expect(along({ x: 0, z: 0 }, path, 4.1)).toBe(null);
  });
});

describe('what the caption says', () => {
  const line = (years, reason = 'moved_on', name = 'Raj Mishra', id = 's4') => goodbyeLine({ id, name, hiredWeek: 100 }, 100 + Math.round(years * 52), reason);
  // Every wording for one reason, over many leavers.
  const all = (reason) => new Set(Array.from({ length: 40 }, (_, i) => line(9, reason, 'Raj Mishra', `s${i}`)));
  it('names them and counts whole years in words', () => {
    expect(line(8)).toMatch(/Raj Mishra.*\beight\b/);
    expect(line(9.9)).toMatch(/\bnine\b/);
    expect(line(20)).toMatch(/\btwenty\b/);
    expect(line(21)).toMatch(/\btwenty-one\b/);
  });
  it('leaves nothing to fill in, whatever the name', () => {
    for (const reason of Object.keys(LINES)) for (const name of ['Raj Mishra', 'A$&B $1']) {
      expect(line(9, reason, name)).toContain(name);
      expect(line(9, reason, name)).not.toMatch(/[{}]|undefined/);
    }
  });
  it('says why they go, in every wording it has for that', () => {
    for (const reason of Object.keys(LINES)) expect(all(reason).size).toBe(LINES[reason].length);
    expect([...all('burnout')].every((s) => s.includes('burnt out'))).toBe(true);
    expect([...all('poached')].every((s) => /another (company|offer)/i.test(s))).toBe(true);
    expect([...all('something else')].sort()).toEqual([...all('moved_on')].sort());
  });
  it('says the same thing about the same person every time', () => {
    expect(line(9, 'poached')).toBe(line(9, 'poached'));
  });
});

// Made-up people in an empty office: a desk at 0, 0 and the door ten metres down the z axis.
describe('someone who cannot be filmed at once', () => {
  function leave({ x = 0, blocked = () => false, shot = () => ({ mark: 0, lens: { x: 0, z: -1.5 } }), camera = true } = {}) {
    const held = [], shows = [], recs = new Map();
    setSwoopAsk((kind, info) => (info.plan ? camera : shot(info)));
    const at = { id: 'd1', seat: { x: 0, z: 0, rotY: Math.PI }, screen: new Mesh(new BoxGeometry(0.4, 0.3, 0.05)) };
    const office = { current: { desks: [at], zones: { door: { x: 0, z: 10 } } }, nav: () => ({ isBlocked: blocked }), setDeskScreen() {} };
    const char = { seated: !x, head: new Object3D(), packBox() { held.push('box'); }, setHeld() {}, setEmote() {}, lookAt() {}, express() {}, setMoveSpeed() {}, setAnim() {} };
    const r = { id: 's1', seat: 'd1', staff: { id: 's1', name: 'Ada Ito', hiredWeek: 0 }, pos: new Vector3(x, 0, 0), yaw: 0, path: [], temp: null, char };
    recs.set('s1', r);
    const m = createGoodbyes({ office, recs, spotlights: { current: () => null, begin: () => shows.push([r.pos.x, r.pos.z]), end() {} },
      walkTo: (o, goal) => { o.goal = goal; o.path = [{ x: goal.x, z: goal.z }]; },
      stepWalker: (o, dt) => {
        const q = o.path[0], far = Math.hypot(q.x - o.pos.x, q.z - o.pos.z), k = Math.min(1, (o.speed * dt) / far);
        o.pos.x += (q.x - o.pos.x) * k; o.pos.z += (q.z - o.pos.z) * k;
        if (k === 1) o.path = [];
      } });
    m.meet({ flags: {} });
    const filmed = m.start({ week: 9 * 52, flags: {} }, { type: 'resign', staffId: 's1', fired: false, reason: 'moved_on' });
    const first = { filmed, waiting: m.waiting };
    let t = 0;
    for (; t < 20 && !m.active && m.waiting; t += 1 / 30) { m.drive(r, 1 / 30); m.update(1 / 30); }
    return { first, t, active: m.active, waiting: m.waiting, at: shows[0] ?? null, held, r };
  }
  afterAll(() => setSwoopAsk(null));

  it('is filmed on the way out, as soon as there is somewhere to stop', () => {
    const got = leave({ blocked: (x, z) => z < 3.2 });
    expect(got.first).toMatchObject({ filmed: false, waiting: { who: 's1', back: false } });
    expect(got.active).toBe(true);
    expect(got.at[1]).toBeGreaterThan(0.15);
    expect(got.at[1]).toBeLessThan(0.9);
    expect(got.t).toBeLessThan(1);
  });
  it('goes back to their desk for their things first when they are away from it', () => {
    const got = leave({ x: 6 });
    expect(got.first).toMatchObject({ filmed: false, waiting: { back: true } });
    expect(got.active).toBe(true);
    expect(Math.hypot(...got.at)).toBeLessThan(0.1);
    expect(got.t).toBeGreaterThan(6 / 1.6);
    expect(got.held[0]).toBe('box');
  });
  it('walks on out when no clear picture comes, and is tried no longer', () => {
    const got = leave({ shot: () => null });
    expect(got.active).toBe(false);
    expect(got.waiting).toBe(null);
    expect(got.r.exitPath).toBe(true);
    expect(got.r.path.at(-1)).toMatchObject({ x: 0, z: 10 });
    expect(got.held.length).toBeGreaterThan(0);
    expect(got.t).toBeLessThan(5.1);
  });
  it('is left to the ordinary wave from the far end of the office, or while the camera may not', () => {
    for (const got of [leave({ x: 20 }), leave({ x: 6, camera: false }), leave({ shot: () => null, camera: false })]) {
      expect(got).toMatchObject({ active: false, first: { filmed: false, waiting: null } });
      expect(got.r.path).toEqual([]);
    }
  });
});

describe('someone leaving after years at the company', () => {
  let r;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
    r = JSON.parse(line.slice(7));
  }, 260000);

  it('leaves alone anyone shown the door, anyone newer than eight years, and top speed', () => {
    expect(r.no).toEqual({ fired: false, exposed: false, young: false, fast: false });
  });

  it('has them stop, look back with their box, and walk on, and their screen go dark', () => {
    const { full } = r;
    expect(full.id).toBeTruthy();
    expect(full.spot).toEqual({ kind: 'goodbye', holds: true });
    expect(full.name).toBeTruthy();
    expect(full.caption).toContain(full.name);
    expect(full.beats.map((b) => [b.beat, b.anim])).toEqual([['walk', 'carry'], ['look', 'carryhold'], ['go', 'carry']]);
    expect(full.beats[1].t).toBeCloseTo(1.7, 0);
    expect(full.beats[2].t).toBeCloseTo(3, 0);
    expect(full.dark).toBeCloseTo(3.4, 0);
    expect(full.seconds).toBeCloseTo(6, 0);   // its last second is for what they left on their desk
    expect(full.left).toEqual({ active: false, spot: null, leavers: 1 });
    expect(full.gone).toBe(true);
  });

  it('sends them on to the door when a press ends it', () => {
    expect(r.cut.id).toBeTruthy();
    expect(r.cut.left).toEqual({ active: false, spot: null, leavers: 1 });
    expect(r.cut.gone).toBe(true);
  });

  it('plays the ordinary goodbye with camera swoops off', () => {
    expect(r.off).toEqual({ active: false, leavers: 1 });
  });

  it('films nobody in a loaded game that has had its goodbye, and still can in one that has not', () => {
    expect(r.loaded.after).toEqual({ filmed: false, refused: 'not the first' });
    expect(r.loaded.newer).toEqual({ filmed: true, refused: null });
    expect(r.loaded.older).toEqual({ filmed: true, refused: null });
  });
});
