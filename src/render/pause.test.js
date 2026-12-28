import { describe, it, expect, beforeAll } from 'vitest';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

// A paused game stands still, inside and outside the office, in every office. On the studio engine: the whole
// renderer, in a process of its own per office.
const ROOT = resolve(__dirname, '../..');
function play(mock) {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: '${mock}', quality: 'high', width: 1280, height: 720 });
  const { OUT } = await at('src/render/outdoors-bake.js'), { setupEnding } = await at('src/render/checks.js');
  const S = made ?? state, out = {};
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); };
  S.pendingDecision = null;
  // One prop that smokes, one that burns and one with a lamp that flashes.
  S.office.props = ['smoke_puff', 'rack_hot', 'printer_jammed'].map((prop, i) => ({ id: 'p' + i, prop, x: 1 + i, y: 1, since: S.week, until: { weeks: 9 } }));

  const world = R.scene.children.find((o) => o.name === 'surroundings');
  // Where everything outside is, what of it shows, and the clock its water and cloud shadows run on.
  const outside = () => {
    const now = new Map([['clock', [OUT.uTime.value]]]);
    R.scene.updateMatrixWorld(true);
    world.traverse((o) => { now.set(o.uuid, [...o.matrixWorld.elements, +o.visible, ...(o.isInstancedMesh ? [o.count, ...o.instanceMatrix.array.subarray(0, o.count * 16)] : [])]); });
    return now;
  };
  // And what props in the office do by themselves: puffs that rise and lamps that flash. People still breathe.
  const inside = () => {
    const now = new Map();
    R.scene.traverse((o) => { if (o.isSprite || o.material?.emissiveIntensity !== undefined) { let q = o; while (q && q !== world) q = q.parent; if (!q) now.set(o.uuid, [...(o.isSprite ? o.matrixWorld.elements : []), o.material.opacity, o.material.emissiveIntensity ?? 0]); } });
    return now;
  };
  const differ = (a, b) => [...b].filter(([k, v]) => { const w = a.get(k); return !w || w.length !== v.length || v.some((x, i) => x !== w[i]); }).length + [...a.keys()].filter((k) => !b.has(k)).length;
  // How many things changed at all in some frame of the next n.
  const changes = (n, look) => { let most = 0, was = look(); for (let i = 0; i < n; i++) { frame(); const now = look(); most = Math.max(most, differ(was, now)); was = now; } return most; };

  for (let i = 0; i < 30 * 12; i++) frame();
  out.playing = changes(30, outside);
  const stops = {
    speed: [() => R.setSpeed(0), () => R.setSpeed(1)],
    menu: [() => { R.setMenuOpen(true); R.setPaused(true); }, () => { R.setMenuOpen(false); R.setPaused(false); }],
    card: [() => { S.pendingDecision = { eventId: 'pause_check', choices: [] }; R.setPaused(true); }, () => { S.pendingDecision = null; R.setPaused(false); }],
  };
  out.stopped = {}; out.jump = {};
  for (const [how, [stop, go]] of Object.entries(stops)) {
    stop(); frame();
    const before = outside(), paused = OUT.uTime.value;
    out.stopped[how] = changes(75, outside);
    go(); frame();
    // It goes on from where it was: as far as one frame takes it.
    out.jump[how] = { clock: +(OUT.uTime.value - paused).toFixed(3), away: Math.max(0, ...[...outside()].map(([k, v]) => { const w = before.get(k); return w && v.length >= 16 ? Math.hypot(v[12] - w[12], v[14] - w[14]) : 0; })) };
    for (let i = 0; i < 20; i++) frame();
  }

  // The title screen, with a paused company behind it: main.js stops the renderer and says that nobody is playing.
  R.setSpeed(0); R.setPaused(true); R.setPlaying(false); frame();
  out.title = changes(30, outside); out.titleInside = changes(30, inside);
  R.setPlaying(true); frame();
  out.playingAgain = changes(30, outside);
  R.setSpeed(1); R.setPaused(false); for (let i = 0; i < 5; i++) frame();

  out.props = changes(30, inside);
  R.setSpeed(0); for (let i = 0; i < 40; i++) frame();
  out.propsStopped = changes(75, inside);
  // The camera still turns, and the light still follows the hour.
  const clouds = outside(), night = OUT.uNight.value;
  R.rotateView(1); for (let i = 0; i < 40; i++) frame();
  out.turned = differ(clouds, outside());
  R.setTimeOfDay(night > 0.5 ? 0.5 : 0); for (let i = 0; i < 5; i++) frame();
  out.light = Math.abs(OUT.uNight.value - night);
  // An ending plays on in a stopped game, and so does the world outside it.
  setupEnding(R, S);
  for (let i = 0; i < 300 && R.swoop?.kind !== 'ending'; i++) frame();
  out.ending = R.swoop?.kind === 'ending' ? changes(10, outside) : null;
  console.log(JSON.stringify(out));
  process.exit(0);
`;
}
const run = (mock) => new Promise((done, fail) => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', play(mock)], { cwd: ROOT, timeout: 170000 });
  let said = '', wrong = '';
  child.stdout.on('data', (d) => { said += d; });
  child.stderr.on('data', (d) => { wrong += d; });
  child.on('close', () => {
    const line = said.split('\n').find((l) => l.startsWith('{'));
    if (line) done(JSON.parse(line)); else fail(new Error(wrong.slice(-2000) || said.slice(-2000)));
  });
});

describe('a paused game', () => {
  const OFFICES = ['garage', 'floor', 'hq'], got = {};
  beforeAll(async () => { await Promise.all(OFFICES.map(async (mock) => { got[mock] = await run(mock); })); }, 180000);

  describe.each(OFFICES)('in the %s', (mock) => {
    it('stops everything outside, whichever way it is paused', () => {
      expect(got[mock].playing).toBeGreaterThan(3);
      expect(got[mock].stopped).toEqual({ speed: 0, menu: 0, card: 0 });
    });

    it('goes on outside from the same place', () => {
      for (const { clock, away } of Object.values(got[mock].jump)) {
        expect(clock).toBeCloseTo(1 / 30, 2);
        expect(away).toBeGreaterThan(0);
        expect(away).toBeLessThan(0.3);
      }
    });

    it('stops the smoke, the fire and the lamps inside', () => {
      expect(got[mock].props).toBeGreaterThan(3);
      expect(got[mock].propsStopped).toBe(0);
    });

    it('keeps the world outside going behind the title, and only that', () => {
      expect(got[mock].title).toBeGreaterThan(3);
      expect(got[mock].titleInside).toBe(0);
      expect(got[mock].playingAgain).toBe(0);
    });

    it('still turns the view and changes the light', () => {
      expect(got[mock].turned).toBeGreaterThan(0);
      expect(got[mock].light).toBeGreaterThan(0.3);
    });
  });

  it('keeps the world outside going behind an ending', () => {
    for (const mock of OFFICES) if (got[mock].ending !== null) expect(got[mock].ending).toBeGreaterThan(0);
    expect(OFFICES.some((mock) => got[mock].ending !== null)).toBe(true);
  });
});
