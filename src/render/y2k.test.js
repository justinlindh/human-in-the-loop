import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { rowSpots } from './y2k.js';
import { Y2K } from './swoop.js';

const ROOT = resolve(__dirname, '../..');
// The last seconds of 1999 as the renderer plays them, on the studio engine: the whole renderer, in a
// process of its own.
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const { setupY2kClock } = await at('src/render/checks.js');
  const S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); };
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) frame(); };
  let n = 0;
  // One rollover in a game of its own. skip: the seconds after which the player ends it.
  const scene = ({ turned = 0, swoops = true, quality = 'medium', skip = null } = {}) => {
    R.setQuality(quality);
    if (turned) { R.rotateView(turned); run(2); }
    R.swoop.setGame('y2k' + n++);
    setupY2kClock(R, S);
    if (!swoops) dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops } }));
    const g = { row: false, on: null, frames: 0, flinch: [], night: 0, wall: null, wallAtClock: null };
    for (let i = 1; i <= 30 * 24; i++) {
      frame();
      if (skip && i === skip * 30) R.endSpotlight();
      const t = +(i / 30).toFixed(2), d = R.moments.y2k, team = R.moments.active.filter(([, k]) => k === 'y2k').map(([id]) => id);
      g.wall ??= !!R.office.clock?.up;
      g.row ||= !!d?.row;
      if (d) g.night = Math.max(g.night, +R.moments.hour(0.5).toFixed(2));
      if (R.swoop.debug?.kind === 'y2k') {
        g.on ??= t;
        g.frames++;
        if (g.frames === Math.round(${Y2K.midnight} * 30)) g.wallAtClock = R.office.clock.up;
      }
      if (team.length && team.every((id) => R.walkOf(id)?.temp?.anim === 'flinch')) g.flinch.push(t);
    }
    g.flinch = [g.flinch[0] ?? null, g.flinch.at(-1) ?? null];
    g.day = R.moments.hour(0.5);
    g.left = R.moments.active.length;
    g.wallAfter = !!R.office.clock?.up;
    if (turned) R.rotateView(-turned);
    run(5);
    return g;
  };
  run(6);
  const out = { full: scene(), turned: scene({ turned: 2 }), off: scene({ swoops: false }), offTurned: scene({ swoops: false, turned: 2 }), low: scene({ quality: 'low' }), cut: scene({ skip: 7 }) };
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('where the team lines up', () => {
  const clock = { x: 0, z: -4, rotY: 0 };
  it('is in front of the clock, facing it, with a second row behind the gaps of the first', () => {
    const { front, spots, row } = rowSpots(clock, 8, () => true);
    expect([front, spots.length]).toEqual([6, 8]);
    for (const q of spots.slice(0, front)) expect(q.z).toBeCloseTo(clock.z + row.out, 5);
    for (const q of spots.slice(front)) expect(q.z).toBeGreaterThan(clock.z + row.out + 0.5);
    for (const q of spots) {
      const dx = clock.x - q.x, dz = clock.z - q.z;
      expect((Math.sin(q.yaw) * dx + Math.cos(q.yaw) * dz) / Math.hypot(dx, dz)).toBeCloseTo(1, 5);
    }
  });
  it('is nowhere without room for three', () => {
    expect(rowSpots(clock, 8, (q) => Math.abs(q.x) < 0.5)).toBe(null);
    expect(rowSpots(clock, 2, () => true)).toBe(null);
  });
});

describe('the last seconds of 1999', () => {
  let r;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
    r = JSON.parse(line.slice(7));
  }, 260000);

  it('are filmed at the clock, from a view that cuts its wall away too', () => {
    expect([r.full.wall, r.turned.wall]).toEqual([true, false]);
    for (const g of [r.full, r.turned]) {
      expect(g.row).toBe(true);
      expect(g.frames / 30).toBeCloseTo(Y2K.seconds, 0);
      expect(g.wallAtClock).toBe(true);
    }
    expect(r.turned.wallAfter).toBe(false);
  });
  it('have everybody down as the clock turns, and up again before the camera leaves', () => {
    for (const g of [r.full, r.turned]) {
      const midnight = g.on + Y2K.midnight;
      expect(g.flinch[0]).toBeLessThan(midnight);
      expect(g.flinch[1]).toBeGreaterThan(midnight);
      expect(g.flinch[1]).toBeLessThan(g.on + Y2K.leave);
    }
  });
  it('are at night, and it is day again after them', () => {
    for (const g of Object.values(r)) {
      expect(g.night).toBe(1);
      expect(g.day).toBeCloseTo(0.5, 5);
      expect(g.left).toBe(0);
    }
  });
  it('are at the clock without the close camera, but not at a wall that is cut away, nor on Low', () => {
    expect([r.off.row, r.off.frames]).toEqual([true, 0]);
    expect([r.offTurned.row, r.offTurned.frames]).toEqual([false, 0]);
    expect([r.low.row, r.low.frames]).toEqual([false, 0]);
  });
  it('end at a press', () => {
    expect(r.cut.on).not.toBe(null);
    expect(r.cut.frames).toBeLessThan(2.5 * 30);
    expect(r.cut.wallAfter).toBe(true);
  });
});
