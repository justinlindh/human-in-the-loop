import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Launches as the renderer plays them, on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const transform = (file, src) => (file.endsWith('/render/sync.js') ? src.replace('const recs = new Map();', 'const recs = globalThis.__recs = new Map();') : src);
  const { createGame } = await at('src/sim/index.js');
  const S = createGame({ seed: 7 });
  const { R, clock } = await createRuntime({ state: S, quality: 'medium', transform });
  const heard = [];
  window.addEventListener('hitl:launchScene', (e) => heard.push(e.detail));
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); note?.(i); } };
  // Play that only the limits see.
  const later = (seconds) => R.swoop.step(0, seconds);
  const cast = () => [...globalThis.__recs.values()].filter((r) => r.temp?.moment === 'launch');
  const launch = (id, version = 1, before = []) => {
    const p = S.products.find((q) => q.id === id);
    if (p) p.version = version;
    else S.products.push({ id, name: 'Yak ' + id, category: 'crm', version, quality: 60, users: 10, launchedWeek: S.week, scores: [], alive: true });
    heard.length = 0;
    R.handleEvents([...before, { type: 'launch', productId: id }], S);
    const spot = R.spotlight();
    return { spot: spot && { kind: spot.kind, holds: !!spot.holds, window: spot.window ?? null }, seconds: 0, press: null, cheer: null };
  };
  const watch = (out, seconds) => {
    run(seconds, (i) => {
      const now = (i + 1) / 30, button = R.scene.getObjectByName('launch_button');
      if (R.swoop.debug) out.seconds = now;
      if (button) { out.button = true; if (button.userData.cap.position.y < 0.02) out.press ??= now; }
      if (cast().some((r) => r.temp.stage.beat === 'cheer')) out.cheer ??= now;
    });
    out.heard = [...heard];
    out.left = { button: !!R.scene.getObjectByName('launch_button'), cast: cast().length, spot: R.spotlight()?.kind ?? null };
    return out;
  };
  run(4);
  const out = {};
  out.first = watch(launch('p1'), 8);
  later(120);
  out.soon = watch(launch('p2'), 1);
  later(300);
  out.update = watch(launch('p1', 2), 1);
  R.setSpeed(4);
  out.fast = watch(launch('p3'), 1);
  R.setSpeed(1);
  out.again = watch(launch('p5', 1, [{ type: 'launch', productId: 'p1' }]), 5);
  later(300);
  const cut = launch('p6');
  run(1);
  R.swoop.cancel();
  out.cut = watch(cut, 1);
  later(300);
  out.incident = watch(launch('p4', 1, [{ type: 'incident', kind: 'db_wipe', productId: 'p1', caught: false, severity: 1 }]), 1);
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('a launch filmed from close by', () => {
  let r;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
    r = JSON.parse(line.slice(7));
  }, 260000);

  const NOTHING = { button: false, cast: 0, spot: null };

  it('plays the first in full: the hand comes down on the button, then the arms go up', () => {
    const { first } = r;
    expect(first.heard).toEqual([{ active: true, productId: 'p1', first: true, press: 2, cheer: 2.4, seconds: 5.5 }, { active: false, productId: 'p1', first: true }]);
    expect(first.spot).toEqual({ kind: 'launch', holds: true, window: null });
    expect(first.press).toBeCloseTo(2, 1);
    expect(first.cheer).toBeCloseTo(2.4, 1);
    expect(first.seconds).toBeCloseTo(5.5, 0);
    expect(first.left).toEqual(NOTHING);
  });

  it('plays a later product in one short shot that keeps no other moment away, past a new version the same week', () => {
    const { again } = r;
    expect(again.heard).toEqual([{ active: true, productId: 'p5', first: false, press: 1.2, cheer: 1.42, seconds: 3 }, { active: false, productId: 'p5', first: false }]);
    expect(again.spot).toEqual({ kind: 'launch_again', holds: true, window: 0 });
    expect(again.press).toBeCloseTo(1.2, 1);
    expect(again.seconds).toBeCloseTo(3, 0);
    expect(again.left).toEqual(NOTHING);
  });

  it('leaves alone one that comes too soon, at top speed, with an incident, or as a new version', () => {
    for (const k of ['soon', 'fast', 'incident', 'update']) {
      expect(r[k].heard, k).toEqual([]);
      expect(r[k].spot, k).toBe(null);
      expect(r[k].button, k).toBeUndefined();
    }
  });

  it('clears everything away when a press ends it, and says once that it is over', () => {
    expect(r.cut.heard.map((e) => e.active)).toEqual([true, false]);
    expect(r.cut.left).toEqual(NOTHING);
  });
});
