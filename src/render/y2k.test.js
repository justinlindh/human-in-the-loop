import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { rowSpots } from './y2k.js';
import { Y2K } from './swoop.js';
import { MOMENT_KINDS } from './spotlight-kinds.js';
import { B } from '../sim/balance.js';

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
  const frame = (state = S) => { clock.tick(); R.sync(state); R.render(1 / 30, { draw: false }); };
  const run = (seconds, state) => { for (let i = 0; i < seconds * 30; i++) frame(state); };
  // What the clock on the wall was made to say: null while it is its model's own 23:59.
  const says = () => R.scene.getObjectByName('y2k_dial')?.userData.says ?? null;
  const told = [];
  addEventListener('hitl:swoop', (e) => told.push(e.detail.active));
  const ended = [];
  addEventListener('hitl:moment', (e) => { if (e.detail.phase === 'end') ended.push(e.detail.key); });
  let n = 0;
  // One rollover in a game of its own. turned: the view is turned beforehand so that it cuts away the clock's
  // wall. turnAt: the seconds after which it is turned so. skip: the seconds after which the player ends it.
  // away: the player leaves the window two seconds into the shot. press: the seconds into the shot at which
  // the player presses once, anywhere.
  const scene = ({ turned = false, swoops = true, quality = 'medium', skip = null, turnAt = null, away = false, press = null } = {}) => {
    R.setQuality(quality);
    if (turned) { R.rotateView(-1); run(2); }
    R.swoop.setGame('y2k' + n++);
    setupY2kClock(R, S);
    if (!swoops) dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops } }));
    const g = { row: false, on: null, frames: 0, down: [], rise: [], night: 0, wall: null, wallAtClock: null, jump: 0, gone: 0, lasts: 0 };
    const faces = new Set();   // those worn by anybody who is down
    let hour = R.moments.hour(0.5);
    for (let i = 1; i <= 30 * 28; i++) {
      frame();
      if (skip && i === skip * 30) R.endSpotlight();
      if (i === (turnAt ?? 0) * 30) R.rotateView(-1);
      if (press && !g.press && g.frames === Math.round(press * 30)) {
        const heard = ended.length;
        dispatchEvent(Object.assign(new Event('pointerdown', { cancelable: true }), { pointerId: 1 }));
        frame();
        g.press = { scene: !!R.moments.y2k, spot: R.spotlight()?.kind ?? null, filming: R.swoop.active, staged: R.moments.active.length, ended: ended.slice(heard) };
      }
      if (away && !g.away && g.frames === 60) {
        const before = R.swoop.debug, heard = told.length;
        R.setSpeed(0); run(10);
        dispatchEvent(Object.assign(new Event('keydown'), { key: 'x', code: 'KeyX' }));
        run(5);
        g.away = { before, after: R.swoop.debug, told: told.slice(heard), at: R.moments.y2k.t };
        R.setSpeed(1);
      }
      // How far the light moves in a frame, in days; one midnight is as good as the other.
      const h = R.moments.hour(0.5), by = Math.abs(h - hour);
      g.jump = Math.max(g.jump, Math.min(by, 1 - by)); hour = h;
      // Frames in which they stand in a row before midnight, at a wall that nobody sees.
      if (R.moments.y2k?.row && R.moments.y2k.t > 6 && R.moments.y2k.t < 10 && !R.office.clock?.up && !R.swoop.active) g.gone++;
      const t = +(i / 30).toFixed(2), d = R.moments.y2k, team = R.moments.active.filter(([, k]) => k === 'y2k').map(([id]) => id);
      g.wall ??= !!R.office.clock?.up;
      g.row ||= !!d?.row;
      if (d) g.night = Math.max(g.night, +R.moments.hour(0.5).toFixed(2));
      if (R.swoop.debug?.kind === 'y2k') {
        g.on ??= t;
        g.frames++;
        if (g.frames === Math.round(${Y2K.midnight} * 30)) g.wallAtClock = R.office.clock.up;
      }
      // When all of them are down, and when some still are.
      const downNow = team.filter((id) => R.walkOf(id)?.temp?.anim === 'cower'), low = downNow.length;
      for (const id of downNow) faces.add(R.face(id).name);
      if (d) g.lasts = d.t;
      if (low && low === team.length) g.down.push(t);
      if (low) g.rise.push(t);
    }
    g.down = [g.down[0] ?? null, g.down.at(-1) ?? null, g.rise.at(-1) ?? null];
    delete g.rise;
    g.faces = [...faces].sort();
    g.day = R.moments.hour(0.5);
    g.left = R.moments.active.length;
    g.wallAfter = !!R.office.clock?.up;
    g.says = says();
    if (turned || turnAt) R.rotateView(1);
    run(5);
    return g;
  };
  run(6);
  const out = { full: scene(), turned: scene({ turned: true }), off: scene({ swoops: false }), offTurned: scene({ swoops: false, turned: true }), low: scene({ quality: 'low' }), cut: scene({ skip: 7 }),
    late: scene({ turnAt: 3 }), offLate: scene({ swoops: false, turnAt: 3 }), away: scene({ away: true }), early: scene({ skip: 1 }),
    pressed: [1, ${Y2K.midnight - 1}, ${Y2K.midnight + 3}].map((press) => scene({ press })) };
  // The same company loaded again a week later, and another that hasn't got there yet.
  const later = structuredClone(S), before = structuredClone(S);
  later.flags.y2k.stage = 'after'; delete before.flags.y2k; before.seed = 99;
  run(1, later); out.loaded = says();
  run(1, before); out.other = says();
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
  it('leaves room behind each of them for their legs when they kneel', () => {
    // Something stands from 2.05 m out from the wall.
    const { spots } = rowSpots(clock, 8, (q) => q.z - clock.z < 2.05);
    expect(spots.length).toBeGreaterThanOrEqual(3);
    for (const q of spots) expect(q.z - Math.cos(q.yaw) * 0.3 - clock.z).toBeLessThan(2.05);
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
  it('have everybody down as the clock turns, long enough to see from both sides, and up again before the camera leaves', () => {
    for (const g of [r.full, r.turned]) {
      const [from, first, last] = g.down;
      expect(from).toBeLessThan(g.on + Y2K.midnight);
      expect(first - from).toBeGreaterThan(3);
      expect(first).toBeGreaterThan(g.on + Y2K.front);
      expect(last).toBeGreaterThan(first + 0.5);   // one of them looks up before the others
      expect(last).toBeLessThan(g.on + Y2K.leave - 1);
    }
  });
  it('scare them for as long as they are down', () => {
    for (const g of [r.full, r.turned]) expect(g.faces).toEqual(['panicked', 'worried']);
  });
  it('take longer only where they duck at the clock', () => {
    for (const g of [r.full, r.turned, r.off]) expect(g.lasts).toBeCloseTo(MOMENT_KINDS.y2k_rollover.seconds, 0);
    for (const g of [r.low, r.offTurned, r.offLate]) {
      expect(g.lasts).toBeCloseTo(B.y2k.gatherSeconds + B.y2k.countdownSeconds + B.y2k.anticlimaxSeconds + B.y2k.invoiceSeconds, 0);
      expect(g.down).toEqual([null, null, null]);
    }
    expect(MOMENT_KINDS.y2k_rollover.seconds).toBeCloseTo(B.y2k.gatherSeconds + B.y2k.countdownSeconds + Y2K.seconds - Y2K.midnight + B.y2k.invoiceSeconds, 5);
  });
  it('are at night, and it is day again after them', () => {
    for (const g of [r.full, r.turned, r.off, r.offTurned, r.low, r.cut, r.late, r.offLate, r.away]) {
      expect(g.night).toBe(1);
      expect(g.day).toBeCloseTo(0.5, 5);
      expect(g.left).toBe(0);
    }
  });
  it('take the light there and back without a jump, also when they are cut before it is night', () => {
    expect(r.early.night).toBeLessThan(0.9);
    expect(r.early.day).toBeCloseTo(0.5, 5);
    for (const g of [r.full, r.cut, r.early]) expect(g.jump).toBeLessThan(0.02);
  });
  it('are filmed when the player turns the view while they line up', () => {
    expect(r.late.wall).toBe(true);
    expect(r.late.frames / 30).toBeCloseTo(Y2K.seconds, 0);
    expect(r.late.wallAtClock).toBe(true);
  });
  it('are not spent in front of a wall that is cut away when no camera comes', () => {
    expect([r.offLate.row, r.offLate.frames]).toEqual([true, 0]);
    expect(r.offLate.gone).toBeLessThan(3);
  });
  it('wait for the player who leaves the window, camera and all, with the interface back meanwhile', () => {
    const { before, after, told, at } = r.away.away;
    expect(after).toEqual(before);
    expect(at).toBeLessThan(10);
    expect(told).toEqual([false]);
    expect(r.away.frames / 30).toBeCloseTo(Y2K.seconds, 0);
    expect(r.away.wallAtClock).toBe(true);
    expect(r.away.down[2]).toBeLessThan(r.away.on + Y2K.leave);
  });
  it('leave the clock at 00:00, in a loaded game too, and only there', () => {
    for (const g of [r.full, r.low, r.offTurned, r.offLate, r.early]) expect(g.says).toBe('00:00');
    expect([r.loaded, r.other]).toEqual(['00:00', null]);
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
  it('are over at one press in the shot, scene and all, whenever it comes', () => {
    for (const g of r.pressed) {
      expect(g.press).toEqual({ scene: false, spot: null, filming: false, staged: 0, ended: ['y2k_rollover'] });
      expect(g.says).toBe('00:00');
      expect(g.day).toBeCloseTo(0.5, 5);
    }
  });
});
