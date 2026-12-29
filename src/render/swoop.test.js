// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { createSwoop, askSwoop, route, curve, slopes, stretches, moveShot, smashShot, launchShot, againShot, goodbyeShot, alarmShot, y2kShot, endShot, MOVE, SMASH, LAUNCH, AGAIN, GOODBYE, RESTS_S, ALARM, Y2K, ENDING, buttonAt, lensHalf, offLine } from './swoop.js';
import { createSwoops } from './swoops.js';
import { createCameraRig } from './camera.js';
import { createMomentCamera } from './momentcam.js';
import { showMarks } from './emotes.js';

vi.mock('./emotes.js', async (importOriginal) => ({ ...(await importOriginal()), showMarks: vi.fn() }));

const VIEWS = [0, 1, 2, 3].map((k) => Math.PI / 4 + (k * Math.PI) / 2);
const FLOOR = { hw: 7.2, hd: 5.2, gy: -4, street: { z0: 9.7, width: 4 }, focus: { x: 1, z: -1 } };
const HQ = { hw: 10.2, hd: 7.2, gy: -0.2, street: { z0: 16.7, width: 3.6 }, focus: { x: -2, z: 1 } };

function fakeRig() {
  const camera = new THREE.OrthographicCamera(-10, 10, 6, -6, 0.1, 200);
  camera.position.set(20, 22, 20);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const rig = {
    camera, yaw: Math.PI / 4, lastInput: -1e9, dragging: false, target: new THREE.Vector3(1, 0.6, 2), zoom: 1.2, officeScale: 1, zoomMax: 6,
    get goal() { return rig.target.clone(); }, get zoomGoal() { return rig.zoom; },
    focus(p, z) { rig.target.set(p.x, p.y ?? 0, p.z); if (z) rig.zoom = z; }, jump(p, z) { rig.focus(p, z); },
  };
  return rig;
}
const press = (type, init = {}) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, init);
  document.body.dispatchEvent(e);
  return e;
};

describe('the camera path', () => {
  it('passes through every value and never beyond the two either side', () => {
    const t = [0, 0.7, 1.4, 3], v = [0, 5, 5, 1], m = slopes(t, v);
    t.forEach((s, i) => expect(curve(t, v, m, s)).toBeCloseTo(v[i], 9));
    for (let s = 0; s <= 3; s += 0.02) { const y = curve(t, v, m, s); expect(y).toBeGreaterThanOrEqual(-1e-9); expect(y).toBeLessThanOrEqual(5 + 1e-9); }
  });

  it('starts and ends drawing what the overhead view draws', () => {
    const rig = fakeRig(), s = createSwoop({ rig });
    const { dir, right } = { dir: new THREE.Vector3(), right: new THREE.Vector3(1, 0, -1).normalize() };
    s.play('office_move', moveShot({ ...FLOOR, yaw: rig.yaw }));
    for (const dt of [1e-5, MOVE.seconds - 2e-5]) {
      s.step(dt);
      for (const p of [new THREE.Vector3(), right.clone().multiplyScalar(8), new THREE.Vector3(-3, 1, 4)]) {
        const a = p.clone().project(rig.camera), b = p.clone().project(s.camera);
        // Within 1.5% of a full HD frame's half width, at its edge.
        expect(Math.hypot((a.x - b.x) * 960, (a.y - b.y) * 540)).toBeLessThan(15);
        expect(b.z).toBeGreaterThan(-1);
        expect(b.z).toBeLessThan(1);
      }
      expect(s.camera.getWorldDirection(dir).dot(rig.camera.getWorldDirection(new THREE.Vector3()))).toBeGreaterThan(0.9999);
    }
    s.cancel();
  });
});

// A flight's test that something stands in the way of: true for a stretch that never comes within `r` of
// p below `top`, as swoops.js tests it against the office.
const flying = (yaw = Math.PI / 4) => {
  const rig = fakeRig();
  rig.camera.position.set(28 * Math.sin(yaw), 22, 28 * Math.cos(yaw)); rig.camera.lookAt(0, 0, 0); rig.camera.updateMatrixWorld();
  const s = createSwoop({ rig });
  return { s, past: (p, r, top) => (keys, from = 0, to = keys.at(-1).t) => {
    const n = Math.ceil((to - from) * 600);
    return s.along(keys, Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n)).every(({ pos }) => pos[1] > top || Math.hypot(pos[0] - p[0], pos[2] - p[2]) > r);
  } };
};

describe('a way in and out', () => {
  const O = { t: 0, overhead: true }, key = (t, x = 0) => ({ t, pos: [x, 1, 0], look: [0, 1, 2], fov: 40 }), home = { t: 4, overhead: true };
  const body = [key(1), key(3)], ins = [[O], [O, key(0.5, 5)]], outs = [[home], [key(3.5, 6), home]];
  const has = (keys, x) => keys.some((k) => k.pos?.[0] === x);

  it('is the first of each that is clear, each tested over its own stretch', () => {
    const asked = [];
    const all = route({ body, ins, outs, fly: (keys, from, to) => { asked.push([from, to]); return true; } });
    expect(all).toEqual([O, ...body, home]);
    expect(asked).toEqual([[0, 1], [3, 4], [1, 3]]);
    expect(route({ body, ins, outs, fly: (keys, from) => from !== 0 || has(keys, 5) })).toEqual([O, key(0.5, 5), ...body, home]);
    expect(route({ body, ins, outs, fly: (keys, from) => from !== 3 || has(keys, 6) })).toEqual([O, ...body, key(3.5, 6), home]);
  });

  it('is none when no way in, no way out or the middle itself is not clear', () => {
    for (const stretch of [0, 1, 3]) expect(route({ body, ins, outs, fly: (keys, from) => from !== stretch })).toBe(null);
  });
});

describe('a cut', () => {
  // Along the floor on one side for two seconds, then a cut to a slow drift 8 m away.
  const near = (t, x) => ({ t, pos: [x, 1, 0], look: [x, 1, 4], fov: 40 }), far = (t, z, more) => ({ t, pos: [8, 2, z], look: [0, 1, z], fov: 30, ...more });
  const keys = [near(0, 0), near(1.5, 1), far(2, 0, { cut: true }), far(4, 0.4)];
  const s = createSwoop({ rig: fakeRig() });

  it('stands at the last key before it, and is at the next one from its first moment', () => {
    const at = s.along(keys, [1.5, 1.8, 1.9999, 2, 4]).map((k) => k.pos.map((v) => +v.toFixed(3)));
    expect(at).toEqual([[1, 1, 0], [1, 1, 0], [1, 1, 0], [8, 2, 0], [8, 2, 0.4]]);
    const [only] = s.along([near(0, 0), far(1, 0, { cut: true })], [3]);
    expect(only.pos.map((v) => +v.toFixed(3))).toEqual([8, 2, 0]);
  });

  it('is no flight: what stands between its two sides is not on the way', () => {
    const parts = stretches(keys, 0, 4);
    expect(parts).toEqual([[0, expect.closeTo(2, 3)], [2, 4]]);
    for (const [from, to] of parts) for (let t = from; t <= to; t += 0.01) {
      const [{ pos: [x] }] = s.along(keys, [t]);
      expect(x < 1.01 || x > 7.99).toBe(true);
    }
    expect(stretches(keys, 2, 4)).toEqual([[2, 4]]);
    expect(stretches(keys, 0, 1)).toEqual([[0, 1]]);
  });

  it('counts for nothing in how fast the camera flies, nor for a pillar it jumps past', () => {
    const c = createSwoop({ rig: fakeRig() });
    c.play('ending', keys);
    while (c.step(1 / 60)) if (Math.abs(c.t - 2) < 0.3) expect([c.pace, c.passing(4, 0, 2.8)]).toEqual([0, 0]);
  });
});

describe('how fast the camera flies', () => {
  it('is nothing before and after a shot and while it stands by somebody, and full on its way there and back', () => {
    const rig = fakeRig(), s = createSwoop({ rig });
    expect(s.pace).toBe(0);
    s.play('first_alarm', alarmShot({ stars: [{ seat: { x: 2, z: 1 }, screen: { x: 2, y: 0.95, z: 1.75 }, head: 1.02 }], yaw: rig.yaw }).keys);
    const at = {};
    for (let i = 0; s.step(1 / 60); i++) at[Math.round(s.t * 60)] = s.pace;
    const during = (from, to) => Object.entries(at).filter(([k]) => k / 60 > from && k / 60 < to).map(([, v]) => v);
    expect(Math.min(...during(0.1, ALARM.in - 0.2))).toBe(1);
    expect(Math.max(...during(ALARM.in + 0.1, ALARM.dread - 0.1))).toBeLessThan(0.05);
    expect(Math.max(...during(ALARM.close + 0.1, ALARM.leave - 0.05))).toBeLessThan(0.05);
    expect(Math.min(...during(ALARM.leave + 0.4, ALARM.seconds - 0.05))).toBe(1);
    expect(s.pace).toBe(0);
  });
});

describe('a pillar by the camera on its way', () => {
  // From 6 m left of the middle to 6 m right of it in two seconds, there two more, 1.6 m up.
  const from = (x, t) => ({ t, pos: [x, 1.6, 0], look: [x, 1.6, 8], fov: 40 });
  const most = (x, z, h, keys = [from(-6, 0), from(6, 2), from(6.02, 4)]) => {
    const s = createSwoop({ rig: fakeRig() }), out = [];
    s.play('ending', keys);
    while (s.step(1 / 60)) out.push([s.t, s.passing(x, z, h)]);
    return out;
  };

  it('clears away as the camera flies through where it stands, and only then', () => {
    const at = most(0, 0, 2.8), gone = at.filter(([, k]) => k > 0.99).map(([t]) => t);
    expect(gone.some((t) => Math.abs(t - 1) < 0.03)).toBe(true);
    for (const [t, k] of at) if (Math.abs(t - 1) > 0.5) expect(k).toBe(0);
  });

  it('stays as it is when the camera flies clear of it, or over it', () => {
    expect(Math.max(...most(0, 1.3, 2.8).map(([, k]) => k))).toBe(0);
    expect(Math.max(...most(0, 0, 0.3).map(([, k]) => k))).toBe(0);
  });

  it('is there again once the camera stands beside it', () => {
    for (const [t, k] of most(6.5, 0.3, 2.8)) if (t > 2.6 && t < 3.9) expect(k).toBe(0);
  });
});

describe('the office move', () => {
  it('comes in on the side the overhead view has open, from all four views', () => {
    for (const at of [FLOOR, HQ]) for (const yaw of VIEWS) {
      const keys = moveShot({ ...at, yaw });
      const side = Math.sign(Math.cos(yaw));
      expect(keys[0].overhead && keys.at(-1).overhead).toBe(true);
      expect(keys.at(-1).t).toBe(MOVE.seconds);
      const shots = keys.filter((k) => !k.overhead);
      expect(shots[0].pos[0] * Math.sin(yaw)).toBeGreaterThan(0);
      for (const k of shots) expect(k.pos[2] * side).toBeGreaterThan(k === shots.at(-1) ? -at.hd : at.hd * 0.9);
    }
  });

  it('goes round something tall by the desks, or over it when it stands on every side', () => {
    const end = (sees) => moveShot({ ...FLOOR, sees }).at(-2).pos, plain = end(() => true);
    const plant = [(plain[0] + FLOOR.focus.x) / 2, (plain[2] + FLOOR.focus.z) / 2];
    const round = end((p) => Math.hypot(p[0] - plant[0], p[2] - plant[1]) > 0.75);
    expect(round[1]).toBe(plain[1]);
    expect(round[0]).not.toBeCloseTo(plain[0], 1);
    expect(end(() => false)[1]).toBeGreaterThan(2);
  });

  it('comes in through the front when the desks stand by a side wall', () => {
    for (const x of [-8, 8]) for (const yaw of VIEWS) {
      const keys = moveShot({ ...HQ, yaw, focus: { x, z: 1 } });
      expect(Math.abs(keys.at(-3).pos[0])).toBeLessThan(HQ.hw + 1.5);
    }
  });

  it('stops further back, or comes in on another line, rather than behind somebody\'s head', () => {
    const plain = moveShot(FLOOR).at(-2).pos, away = (heads) => (p) => Math.min(...heads.map((q) => Math.hypot(q[0] - p[0], 1 - p[1], q[2] - p[2])));
    // Somebody in the way of where it would stop, a metre before the lens.
    const [x, , z] = plain, k = 1 / Math.hypot(FLOOR.focus.x - x, FLOOR.focus.z - z), sitter = [x + (FLOOR.focus.x - x) * k, 1, z + (FLOOR.focus.z - z) * k];
    const nearest = away([sitter]), end = moveShot({ ...FLOOR, nearest }).at(-2).pos;
    expect(nearest(plain)).toBeLessThan(1.2);
    expect(nearest(end)).toBeGreaterThanOrEqual(2.1);
    // With people on every side it still comes, as near as it has to be.
    expect(moveShot({ ...FLOOR, nearest: () => 0.5 }).at(-2).pos).toEqual(plain);
  });

  it('looks up at the office on its way down, from the street', () => {
    for (const at of [FLOOR, HQ]) {
      const key = moveShot(at).find((k) => k.t > MOVE.fall + 0.2 && k.t < MOVE.land);
      expect(key.look[1]).toBeGreaterThan(key.pos[1] + 3);
    }
  });

  it('gives up when nothing leads in', () => {
    expect(moveShot({ ...FLOOR, ok: () => false })).toBe(null);
  });
});

describe('the printer', () => {
  const at = { c: { x: 0, z: 0 }, bat: { x: 0.9, z: 0 }, yaw: Math.PI / 4 };
  it('stays low beside it through the last blow, and gives up with no clear spot', () => {
    const keys = smashShot(at);
    for (const k of keys.filter((q) => !q.overhead)) { expect(k.pos[1]).toBeLessThan(0.3); expect(Math.hypot(k.pos[0], k.pos[2])).toBeGreaterThan(1.1); }
    expect(keys.at(-1).t).toBe(SMASH.seconds);
    expect(smashShot({ ...at, ok: () => false })).toBe(null);
  });
});

describe('the printer from every side', () => {
  it('never films over the shoulder of whoever has the bat', () => {
    for (let i = 0; i < 16; i++) {
      const w = (i / 16) * 2 * Math.PI, bat = { x: Math.sin(w) * 0.9, z: Math.cos(w) * 0.9 };
      for (const k of smashShot({ c: { x: 0, z: 0 }, bat, yaw: Math.PI / 4 }).filter((q) => !q.overhead)) {
        expect((k.pos[0] * bat.x + k.pos[2] * bat.z) / (Math.hypot(k.pos[0], k.pos[2]) * 0.9)).toBeLessThan(0.35);
      }
    }
  });
});

describe('the printer in a narrow window', () => {
  const PHONES = [390 / 844, 360 / 740], c = { x: 0, z: 0 };
  const bats = Array.from({ length: 16 }, (_, i) => (i / 16) * 2 * Math.PI).map((w) => ({ x: Math.sin(w) * 0.9, z: Math.cos(w) * 0.9 }));
  const close = (keys) => keys.filter((k) => k.t === SMASH.in || k.t === SMASH.in + SMASH.hold);
  // How far out to the sides something `r` wide each way round p reaches (1 is the picture's edge), for
  // the window's own lens.
  const out = (k, aspect, p, r) => {
    const cam = new THREE.PerspectiveCamera((Math.atan(lensHalf(k.fov, aspect)) * 360) / Math.PI, aspect, 0.05, 50);
    cam.position.set(...k.pos); cam.lookAt(...k.look); cam.updateMatrixWorld();
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    return Math.max(...[-r, r].map((d) => Math.abs(new THREE.Vector3(p.x, 0.45, p.z).addScaledVector(side, d).project(cam).x)));
  };

  it('has the printer and whoever swings in the picture on an upright phone', () => {
    for (const aspect of PHONES) for (const bat of bats) for (const yaw of VIEWS) for (const k of close(smashShot({ c, bat, yaw, aspect }))) {
      expect(out(k, aspect, c, 0.55)).toBeLessThan(1);
      expect(out(k, aspect, bat, 0.45)).toBeLessThan(1);
    }
  });

  it('keeps the shot as it is in every window that is wide enough', () => {
    for (const aspect of [1.3, 4 / 3, 844 / 390]) for (const bat of bats) expect(smashShot({ c, bat, yaw: Math.PI / 4, aspect, watchers: [{ x: 1.2, z: 1.2 }] })).toEqual(smashShot({ c, bat, yaw: Math.PI / 4 }));
  });

  it('films from a side where nobody who watches stands in front of them', () => {
    const bat = { x: 0.9, z: 0 }, args = { c, bat, yaw: Math.PI / 4, aspect: PHONES[0] };
    const at = close(smashShot(args))[0].pos, w = { x: at[0] / 2, z: at[2] / 2 };
    const near = (keys) => Math.min(...close(keys).map((k) => offLine(w, { x: k.pos[0], z: k.pos[2] }, c)));
    expect(near(smashShot(args))).toBeLessThan(0.1);
    expect(near(smashShot({ ...args, watchers: [w] }))).toBeGreaterThan(0.5);
  });

  it('sees the face of whoever swings, also when those who watch stand on the side it would come to', () => {
    // 0 looks straight into their face, 90 from their side.
    const off = (p, bat) => THREE.MathUtils.radToDeg(new THREE.Vector2(p[0] - bat.x, p[2] - bat.z).angleTo(new THREE.Vector2(-bat.x, -bat.z)));
    for (const aspect of PHONES) for (const bat of bats) for (const yaw of VIEWS) {
      const free = close(smashShot({ c, bat, yaw, aspect })), w = { x: free[0].pos[0] / 2, z: free[0].pos[2] / 2 };
      for (const k of [...free, ...close(smashShot({ c, bat, yaw, aspect, watchers: [w] }))]) {
        expect(off(k.pos, bat)).toBeGreaterThan(35);
        expect(off(k.pos, bat)).toBeLessThan(90);
      }
    }
  });

  it('stands nearer when there is no room further back', () => {
    const keys = smashShot({ c, bat: bats[0], yaw: Math.PI / 4, aspect: PHONES[0], ok: (p) => Math.hypot(p[0], p[2]) < 1.8 });
    for (const k of close(keys)) expect(Math.hypot(k.pos[0], k.pos[2])).toBeLessThan(1.8);
  });
});

describe('the launches', () => {
  const DESKS = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([x, z]) => ({ seat: { x: 2, z: 1 }, screen: { x: 2 + x * 0.75, y: 0.95, z: 1 + z * 0.75 }, head: 1.02 }));
  const each = (f) => { for (const shot of [launchShot, againShot]) for (const d of DESKS) for (const yaw of VIEWS) f(shot, d, yaw); };
  const back = (d, p) => (p[0] - d.seat.x) * (d.screen.x - d.seat.x) + (p[2] - d.seat.z) * (d.screen.z - d.seat.z) < 0;

  it('films the press from behind the shoulder and the cheer from the screen side, whichever way the desk faces', () => {
    each((shot, d, yaw) => {
      const { keys, side } = shot({ ...d, yaw }), press = shot === launchShot ? LAUNCH.press + LAUNCH.live : AGAIN.press + AGAIN.live;
      expect(Math.abs(side)).toBe(1);
      expect(keys[0].overhead && keys.at(-1).overhead).toBe(true);
      expect(keys.at(-1).t).toBe(shot === launchShot ? LAUNCH.seconds : AGAIN.seconds);
      keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(keys[i].t));
      expect(back(d, keys.find((k) => k.t === press).pos)).toBe(true);
      expect(back(d, keys.at(-2).pos)).toBe(false);
    });
  });

  it('keeps the button and the top of the screen in the picture for the press, however tall the screen', () => {
    for (const y of [0.75, 0.85, 0.95, 1.05, 1.15]) for (const ahead of [0.6, 0.75, 0.9]) for (const [shot, T] of [[launchShot, LAUNCH], [againShot, AGAIN]]) {
      const { keys, side } = shot({ seat: { x: 0, z: 0 }, screen: { x: 0, y, z: ahead }, head: 1.02, yaw: Math.PI / 4 });
      for (const k of keys.filter((q) => q.t === T.in || q.t === T.press + T.live)) {
        const cam = new THREE.PerspectiveCamera(k.fov, 16 / 9, 0.05, 50);
        cam.position.set(...k.pos); cam.lookAt(...k.look); cam.updateMatrixWorld();
        for (const p of [buttonAt({ x: 0, z: 0 }, 0, side), [0, y + 0.17, ahead]]) {
          const v = new THREE.Vector3(...p).project(cam);
          expect(Math.max(Math.abs(v.x), Math.abs(v.y))).toBeLessThan(0.86);
        }
      }
    }
  });

  it('goes to the far side over the top of everyone when the near one is blocked', () => {
    for (const d of DESKS) for (const yaw of VIEWS) {
      const near = againShot({ ...d, yaw }).side;
      const at = againShot({ ...d, yaw }).keys.find((k) => k.pos).pos;
      const mid = [d.seat.x, d.seat.z], sideOf = (p) => (p[0] - mid[0]) * (at[0] - mid[0]) + (p[2] - mid[1]) * (at[2] - mid[1]);
      const { side, keys } = againShot({ ...d, yaw, ok: (p) => Math.hypot(p[0] - at[0], p[2] - at[2]) > 1.2 || sideOf(p) < 0 });
      expect(side).toBe(-near);
      expect(keys[1].pos[1]).toBeGreaterThan(3);
      expect(keys.at(-2).pos[1]).toBeGreaterThan(3);
    }
  });

  it('leaves another way when something stands in the straight one', () => {
    each((shot, d, yaw) => {
      const { s, past } = flying(yaw), usual = shot({ ...d, yaw }), end = usual.keys.at(-1).t, { t: last, pos: from } = usual.keys.filter((k) => k.pos?.[1] < 2).at(-1);
      // Half a metre along the way out.
      const p = s.along(usual.keys, Array.from({ length: 600 }, (_, i) => last + ((end - last) * i) / 600)).find((f) => Math.hypot(...f.pos.map((v, j) => v - from[j])) > 0.5).pos, fly = past(p, 0.1, p[1] + 0.1);
      expect(fly(usual.keys, last, end)).toBe(false);
      const other = shot({ ...d, yaw, fly });
      expect(other).toBeTruthy();
      expect(fly(other.keys)).toBe(true);
      expect(other.keys.at(-1).t).toBe(end);
      other.keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(other.keys[i].t));
    });
  });

  it('gives up with no clear spot, or with no clear way to one', () => {
    each((shot, d, yaw) => expect(shot({ ...d, yaw, ok: () => false })).toBe(null));
    each((shot, d, yaw) => expect(shot({ ...d, yaw, fly: () => false })).toBe(null));
  });
});

describe('the goodbye', () => {
  const HEAD = 1.24, SEAT = { x: 2, z: 1 };
  // Every way a desk faces, with whoever leaves stopping one, two or three metres off in eight directions.
  const each = (f) => {
    for (const [x, z] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) for (const yaw of VIEWS) for (let i = 0; i < 8; i++) {
      const w = (i * Math.PI) / 4, marks = [1.4, 2, 3].map((d) => ({ x: SEAT.x + Math.sin(w) * d, z: SEAT.z + Math.cos(w) * d }));
      f({ seat: SEAT, screen: { x: SEAT.x + x * 0.75, y: 0.95, z: SEAT.z + z * 0.75 }, marks, head: HEAD, yaw });
    }
  };
  const seenFrom = (k) => {
    const cam = new THREE.PerspectiveCamera(k.fov, 16 / 9, 0.05, 50);
    cam.position.set(...k.pos); cam.lookAt(...k.look); cam.updateMatrixWorld();
    return (...p) => { const v = new THREE.Vector3(...p).project(cam); return Math.max(Math.abs(v.x), Math.abs(v.y)); };
  };

  it('looks across the empty chair at them, from in front of their face', () => {
    each((d) => {
      const { mark, keys } = goodbyeShot(d), m = d.marks[mark];
      expect(keys[0].overhead && keys.at(-1).overhead).toBe(true);
      expect(keys.at(-1).t).toBe(GOODBYE.seconds);
      keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(keys[i].t));
      for (const k of keys.filter((q) => q.t === GOODBYE.in || q.t === GOODBYE.go)) {
        const at = seenFrom(k);
        expect(at(m.x, HEAD, m.z)).toBeLessThan(0.8);
        expect(at(SEAT.x, 0.8, SEAT.z)).toBeLessThan(1);
        // They look back at the desk: the camera is within 45 degrees of that.
        const toCam = Math.atan2(k.pos[0] - m.x, k.pos[2] - m.z), toDesk = Math.atan2(SEAT.x - m.x, SEAT.z - m.z);
        expect(Math.cos(toCam - toDesk)).toBeGreaterThan(Math.SQRT1_2);
      }
      expect(seenFrom(keys.find((k) => k.t === GOODBYE.leave))(SEAT.x, 0.7, SEAT.z)).toBeLessThan(0.7);
    });
  });

  it('has them stop somewhere else when the first place cannot be seen, and gives up when none can', () => {
    each((d) => {
      const first = goodbyeShot(d).mark, m = d.marks[first];
      const other = goodbyeShot({ ...d, ok: (p, q) => Math.hypot(q[0] - m.x, q[2] - m.z) > 0.3 });
      expect(other.mark).not.toBe(first);
      expect(goodbyeShot({ ...d, ok: () => false })).toBe(null);
    });
  });

  it('stands away from their way out, so that they do not walk past the lens', () => {
    each((d) => {
      const at = goodbyeShot(d).lens;
      const shot = goodbyeShot({ ...d, marks: d.marks.map((m) => ({ ...m, pass: [at] })) });
      if (shot) expect(Math.hypot(shot.lens.x - at.x, shot.lens.z - at.z)).toBeGreaterThanOrEqual(1.35);
    });
  });

  it('ends close on what they left on the desk, a little longer, and on the chair when that cannot be seen', () => {
    each((d) => {
      const thing = [d.screen.x, 0.7, d.screen.z];
      const { keys, rests } = goodbyeShot({ ...d, thing }), last = keys.find((k) => k.t === GOODBYE.leave + RESTS_S);
      expect(rests).toBe(RESTS_S);
      expect(keys.at(-1).t).toBe(GOODBYE.seconds + RESTS_S);
      expect(seenFrom(last)(...thing)).toBeLessThan(0.2);
      expect(Math.hypot(last.pos[0] - thing[0], last.pos[1] - thing[1], last.pos[2] - thing[2])).toBeLessThan(1.4);
      const without = goodbyeShot({ ...d, thing, ok: (p, q) => q !== thing });
      expect(without.rests).toBe(0);
      expect(without.keys).toEqual(goodbyeShot(d).keys);
    });
  });

  it('moves over when a sign stands right beside the lens, and still ends on what they left', () => {
    const v = (p) => new THREE.Vector3(...p), line = new THREE.Line3();
    each((d) => {
      const thing = [d.screen.x, 0.7, d.screen.z], end = (s) => s.keys.find((k) => k.t === GOODBYE.leave + RESTS_S)?.pos;
      const from = v(end(goodbyeShot({ ...d, thing }))), way = v(thing).sub(from).normalize();
      // Clear of the line to its middle, but filling a side of the picture.
      const sign = from.clone().addScaledVector(way, 0.4).addScaledVector(new THREE.Vector3(way.z, 0, -way.x).normalize(), 0.17);
      const free = (p, q) => line.set(v(p), v(q)).closestPointToPoint(sign, true, new THREE.Vector3()).distanceTo(sign) > 0.1;
      expect(free(from.toArray(), thing)).toBe(true);
      const shot = goodbyeShot({ ...d, thing, ok: free });
      expect(shot.rests).toBe(RESTS_S);
      const at = v(end(shot)), to = v(thing).sub(at), side = sign.clone().sub(at), ahead = side.dot(to.normalize());
      if (ahead > 0 && ahead < 0.6) expect(Math.sqrt(side.lengthSq() - ahead * ahead)).toBeGreaterThan(0.2);
    });
  });

  it('goes round to the other side of what they left when it only shows from there', () => {
    each((d) => {
      const thing = [d.screen.x, 0.7, d.screen.z], end = (s) => s.keys.find((k) => k.t === GOODBYE.leave + RESTS_S)?.pos;
      const round = (p) => Math.atan2(p[0] - thing[0], p[2] - thing[2]), first = round(end(goodbyeShot({ ...d, thing })));
      const apart = (p) => Math.abs(Math.atan2(Math.sin(round(p) - first), Math.cos(round(p) - first)));
      const shot = goodbyeShot({ ...d, thing, ok: (p, q) => q !== thing || apart(p) > 1 });
      expect(shot.rests).toBe(RESTS_S);
      expect(apart(end(shot))).toBeGreaterThan(1);
    });
  });

  it('comes in over the top when the straight way is blocked, and stays out when that is too', () => {
    each((d) => {
      const over = (keys) => keys.some((k) => k.pos?.[1] > 3);
      expect(over(goodbyeShot({ ...d, fly: over }).keys)).toBe(true);
      expect(goodbyeShot({ ...d, fly: () => false })).toBe(null);
    });
  });

  it('wants both sides of the face clear, not only the middle of it', () => {
    each((d) => {
      const middles = (q) => d.marks.some((m) => Math.hypot(q[0] - m.x, q[2] - m.z) < 0.01) || q[1] < 1;
      expect(goodbyeShot({ ...d, ok: (p, q) => middles(q) })).toBe(null);
    });
  });
});

describe('the first of the worst incidents', () => {
  const HEAD = 1.02;
  const each = (f) => {
    for (const [x, z] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) for (const yaw of VIEWS) {
      const star = (sx) => ({ seat: { x: sx, z: 1 }, screen: { x: sx + x * 0.75, y: 0.95, z: 1 + z * 0.75 }, head: HEAD });
      f({ stars: [star(2), star(-3)], yaw }, { x, z });
    }
  };
  const inShot = (k, p) => {
    const cam = new THREE.PerspectiveCamera(k.fov, 16 / 9, 0.05, 50);
    cam.position.set(...k.pos); cam.lookAt(...k.look); cam.updateMatrixWorld();
    const v = new THREE.Vector3(...p).project(cam);
    return Math.max(Math.abs(v.x), Math.abs(v.y));
  };

  it('has the lit side of their screen and their face in the picture as it turns, then only their face', () => {
    each((d, to) => {
      const { who, keys } = alarmShot(d), { seat, screen } = d.stars[who];
      expect(who).toBe(0);
      expect(keys[0].overhead && keys.at(-1).overhead).toBe(true);
      expect(keys.at(-1).t).toBe(ALARM.seconds);
      keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(keys[i].t));
      const key = (t) => keys.find((k) => k.t === t);
      for (const t of [ALARM.in, ALARM.dread]) {
        expect(inShot(key(t), [seat.x, HEAD, seat.z])).toBeLessThan(0.8);
        expect(inShot(key(t), [screen.x, screen.y, screen.z])).toBeLessThan(0.8);
      }
      expect(inShot(key(ALARM.close), [seat.x, HEAD, seat.z])).toBeLessThan(0.3);
      // Between them and the screen: in front of the face, and on the side of the screen that is lit.
      for (const t of [ALARM.in, ALARM.dread, ALARM.close, ALARM.leave]) {
        const { pos } = key(t), ahead = (pos[0] - seat.x) * to.x + (pos[2] - seat.z) * to.z;
        expect(ahead).toBeGreaterThan(0);
        expect(ahead).toBeLessThan(0.75);
      }
    });
  });

  it('leaves over the top of the desks, not through a screen', () => {
    const TOP = 1.4, LEAVING = Array.from({ length: 85 }, (_, i) => ALARM.leave + i / 60);
    each((d) => {
      const rig = fakeRig(), { who, side, keys } = alarmShot(d), { seat, screen } = d.stars[who];
      rig.yaw = d.yaw;
      rig.camera.position.set(28 * Math.sin(d.yaw), 22, 28 * Math.cos(d.yaw)); rig.camera.lookAt(0, 0, 0); rig.camera.updateMatrixWorld();
      const path = createSwoop({ rig }).along(keys, LEAVING).map((k) => k.pos);
      const desk = { x: (seat.x + screen.x) / 2, z: (seat.z + screen.z) / 2 }, away = (p) => Math.hypot(p[0] - desk.x, p[2] - desk.z);
      for (const p of path) if (p[1] < TOP) expect(away(p), `side ${side}`).toBeLessThan(away(path[0]) + 0.35);
    });
  });

  it('comes less close, with their face as big, where something stands on the way in to it', () => {
    each((d) => {
      const key = (keys, t) => keys.find((k) => k.t === t), usual = alarmShot(d).keys, near = key(usual, ALARM.close), held = key(usual, ALARM.dread);
      const { who, keys } = alarmShot({ ...d, fly: flying(d.yaw).past(near.pos, 0.12, 1.3) }), close = key(keys, ALARM.close);
      expect(who).toBe(0);
      expect(key(keys, ALARM.dread).pos).toEqual(held.pos);
      const size = (k) => 1 / (Math.tan((k.fov * Math.PI) / 360) * Math.hypot(...k.pos.map((v, i) => v - k.look[i])));
      expect(Math.hypot(...close.pos.map((v, i) => v - near.pos[i]))).toBeGreaterThan(0.12);
      expect(size(close)).toBeCloseTo(size(near), 5);
      expect(close.look).toEqual(near.look);
    });
  });

  it('films somebody else when the first cannot be seen, and nobody when none can', () => {
    each((d) => {
      expect(alarmShot({ ...d, ok: (p, q, i) => i === 1 }).who).toBe(1);
      expect(alarmShot({ ...d, ok: () => false })).toBe(null);
    });
  });
});

describe('the last seconds of 1999', () => {
  const HEAD = 1.02, clock = { x: 0, y: 1.6, z: -4 }, row = { a: 0.9, half: 0.9, out: 1.9 }, line = clock.z + row.out;
  // Desks along the wall hide whoever is down from a lens in front of them.
  const desks = (p, q) => p[2] > line || q[1] > 0.6;
  const shot = (yaw, ok) => y2kShot({ clock, rotY: 0, row, head: HEAD, yaw, ok });
  const at = (keys, t) => keys.find((k) => k.t === t);

  it('are watched from in front while they come up', () => {
    for (const yaw of VIEWS) expect(at(shot(yaw).keys, Y2K.front).pos[2]).toBeLessThan(line);
  });
  it('are filmed from behind to the end where desks leave no room in front', () => {
    for (const yaw of VIEWS) {
      const { keys } = shot(yaw, desks);
      keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(keys[i].t));
      expect(keys.at(-1)).toEqual({ t: Y2K.seconds, overhead: true });
      for (const k of keys) if (k.t >= Y2K.clock && k.pos) expect(k.pos[2]).toBeGreaterThan(line + 1);
      expect(at(keys, Y2K.leave).look).toEqual(at(keys, Y2K.clock).look);
    }
  });
  it('are not filmed where the camera has no room behind them', () => {
    for (const yaw of VIEWS) expect(shot(yaw, (p) => p[2] < line)).toBe(null);
  });
});

describe('the end of the run', () => {
  const DESKS = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([x, z]) => ({ seat: { x: 2, z: 1 }, screen: { x: 2 + x * 0.75, y: 0.95, z: 1 + z * 0.75 }, head: 1.02 }));
  const SIZES = [{ W: 9, D: 7 }, { W: 14, D: 10 }, { W: 20, D: 14 }];

  it('goes in at the founder, then up and out on the open side, further back for a bigger office', () => {
    for (const desk of DESKS) for (const yaw of VIEWS) {
      const far = SIZES.map((size) => {
        const { keys } = endShot({ ...size, yaw, desks: [desk] }), at = (t) => keys.find((k) => k.t === t);
        expect(keys[0].overhead).toBe(true);
        keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(keys[i].t));
        expect(Math.hypot(at(ENDING.in).pos[0] - 2, at(ENDING.in).pos[2] - 1)).toBeLessThan(2);
        expect(at(ENDING.rise).pos[1]).toBeGreaterThan(4);
        const [x, y, z] = at(ENDING.wide).pos;
        expect(Math.sign(x)).toBe(Math.sign(Math.sin(yaw)));
        expect(Math.sign(z)).toBe(Math.sign(Math.cos(yaw)));
        return Math.hypot(x, y, z);
      });
      expect(far[1]).toBeGreaterThan(far[0]);
      expect(far[2]).toBeGreaterThan(far[1]);
    }
  });

  it("keeps the founder's face and the ring over a legend's head in the picture", () => {
    for (const desk of DESKS) for (const yaw of VIEWS) {
      for (const k of endShot({ ...SIZES[2], yaw, desks: [desk] }).keys.filter((q) => q.t === ENDING.in || q.t === ENDING.leave)) {
        const cam = new THREE.PerspectiveCamera(k.fov, 16 / 9, 0.05, 50);
        cam.position.set(...k.pos); cam.lookAt(...k.look); cam.updateMatrixWorld();
        // From the chin to the top of the ring.
        for (const up of [0, 0.56]) {
          const v = new THREE.Vector3(2, desk.head + up, 1).project(cam);
          expect(Math.max(Math.abs(v.x), Math.abs(v.y))).toBeLessThan(0.95);
        }
      }
    }
  });

  it('pulls back from the overhead view when there is no founder to film, or no clear spot by them', () => {
    for (const o of [{ desks: [] }, { desks: [DESKS[0]], ok: () => false }]) {
      const { keys, who } = endShot({ ...SIZES[1], yaw: VIEWS[0], ...o });
      expect(who).toBe(-1);
      expect(keys.map((k) => k.t)).toEqual([0, ENDING.wide, ENDING.seconds]);
    }
  });

  it('comes down from above them when only the side by the walls is clear', () => {
    for (const desk of DESKS) for (const yaw of VIEWS) {
      const o = { ...SIZES[1], yaw, desks: [desk] }, usual = endShot(o), first = usual.keys.find((k) => k.t === ENDING.in).pos;
      // Colleagues crowd the side it would pick.
      const crowd = (p) => Math.hypot(p[0] - first[0], p[2] - first[2]) > 1.3;
      const { who, keys } = endShot({ ...o, ok: crowd }), [, over, near] = keys;
      expect(who).toBe(0);
      expect(near.t).toBe(ENDING.in);
      expect(over.pos[1]).toBeGreaterThan(3);
      expect(Math.hypot(over.pos[0] - desk.seat.x, over.pos[2] - desk.seat.z)).toBeLessThan(0.8);
      expect(usual.keys[1].t).toBe(ENDING.in);
    }
  });

  it('goes up over the desk where the straight way out is blocked, and takes longer over it', () => {
    const next = (keys) => keys[keys.findIndex((k) => k.t === ENDING.leave) + 1];
    for (const desk of DESKS) for (const yaw of VIEWS) {
      const o = { ...SIZES[1], yaw, desks: [desk] }, high = (k) => k.pos[1] > 5;
      expect(next(endShot(o).keys).t).toBe(ENDING.rise);
      const { who, keys } = endShot({ ...o, fly: (all, from, to) => to <= ENDING.leave || !high(next(all)) });
      expect(who).toBe(0);
      expect(next(keys).pos[1]).toBeGreaterThan(3);
      expect(next(keys).t - ENDING.leave).toBeGreaterThan(0.4);
      expect(keys.find((k) => k.t > ENDING.leave && high(k)).t).toBeGreaterThan(ENDING.rise + 0.2);
      expect(keys.find((k) => k.t === ENDING.wide)).toBeTruthy();
    }
  });

  it('goes to the other founder before a neighbour\'s bright screen, and to a bright spot before none', () => {
    const o = { ...SIZES[1], yaw: VIEWS[0], desks: [DESKS[0], DESKS[1]] };
    expect(endShot(o).who).toBe(0);
    expect(endShot({ ...o, plain: (p, q, i) => i === 1 }).who).toBe(1);
    expect(endShot({ ...o, plain: () => false }).who).toBe(0);
    expect(endShot({ ...o, ok: (p, q, i) => i === 1 }).who).toBe(1);
  });
});

describe('a shot that stays', () => {
  const stay = () => {
    const ended = vi.fn(), settled = vi.fn(), s = createSwoop({ rig: fakeRig(), onEnd: ended, onSettle: settled });
    s.play('ending', endShot({ W: 14, D: 10, yaw: Math.PI / 4, desks: [] }).keys, { settle: ENDING.wide });
    return { s, ended, settled };
  };

  it('settles once, then holds its last view until it is sent home', () => {
    const { s, ended, settled } = stay();
    s.step(ENDING.wide + 0.01);
    expect(settled.mock.calls).toEqual([['ending', false]]);
    s.step(60);
    const held = s.camera.position.clone();
    expect(s.step(60)).toBe(true);
    expect(s.camera.position.distanceTo(held)).toBeLessThan(1e-6);
    expect(ended).not.toHaveBeenCalled();
    expect(s.home(ENDING.home)).toBe(true);
    s.step(1e-4);
    expect(s.camera.position.distanceTo(held)).toBeLessThan(0.05);
    expect(s.home(ENDING.home)).toBe(true);
    s.step(ENDING.home);
    expect(s.active).toBe(false);
    expect(ended.mock.calls).toEqual([['ending', false]]);
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('goes straight to the wide view on a press, and leaves the next press alone', () => {
    const { s, settled } = stay(), under = vi.fn();
    document.body.addEventListener('keydown', under);
    s.step(1);
    press('keydown', { code: 'Space' });
    expect(settled.mock.calls).toEqual([['ending', true]]);
    expect(under).not.toHaveBeenCalled();
    expect(s.active).toBe(true);
    expect(s.t).toBe(ENDING.wide);
    press('keyup', { code: 'Space' });
    press('keydown', { code: 'Enter' });
    expect(under).toHaveBeenCalledTimes(1);
    document.body.removeEventListener('keydown', under);
    s.cancel();
  });
});

describe('ending it by a press', () => {
  afterEach(() => vi.useRealTimers());
  it.each(['pointerdown', 'keydown', 'wheel'])('%s ends it at any point, and reaches nothing else', (type) => {
    for (const at of [0.01, 0.8, 2.4, 4.9]) {
      const ended = vi.fn(), under = vi.fn(), s = createSwoop({ rig: fakeRig(), onEnd: ended });
      document.body.addEventListener(type, under);
      s.play('office_move', moveShot(FLOOR));
      s.step(at);
      press(type);
      expect(s.active).toBe(false);
      expect(ended).toHaveBeenCalledWith('office_move', 'press');
      expect(under).not.toHaveBeenCalled();
      // The next press is the player's again (a scroll has its own test below).
      if (type !== 'wheel') { press('pointerdown'); press(type); expect(under).toHaveBeenCalled(); }
      document.body.removeEventListener(type, under);
    }
  });

  it('swallows the click that press makes, and lets the next one through', () => {
    vi.useFakeTimers();
    const click = vi.fn(), s = createSwoop({ rig: fakeRig() });
    document.body.addEventListener('click', click);
    s.play('office_move', moveShot(FLOOR));
    for (const n of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) press(n);
    expect(click).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    press('click');
    expect(click).toHaveBeenCalledTimes(1);
    document.body.removeEventListener('click', click);
  });

  it('swallows the whole scroll that ends it, and the next scroll zooms as ever', () => {
    vi.useFakeTimers();
    const wheel = vi.fn(), s = createSwoop({ rig: fakeRig() });
    document.body.addEventListener('wheel', wheel);
    s.play('office_move', moveShot(FLOOR));
    for (let i = 0; i < 40; i++) { press('wheel'); vi.advanceTimersByTime(16); }
    vi.advanceTimersByTime(200);
    press('wheel');
    expect(wheel).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    press('wheel');
    expect(wheel).toHaveBeenCalledTimes(1);
    document.body.removeEventListener('wheel', wheel);
  });

  it('swallows a held key until it is lifted, and no other key', () => {
    const down = vi.fn(), up = vi.fn(), s = createSwoop({ rig: fakeRig() });
    document.body.addEventListener('keydown', down);
    document.body.addEventListener('keyup', up);
    s.play('office_move', moveShot(FLOOR));
    press('keydown', { code: 'KeyW' });
    for (let i = 0; i < 5; i++) press('keydown', { code: 'KeyW', repeat: true });
    expect(down).not.toHaveBeenCalled();
    press('keydown', { code: 'KeyE' });
    expect(down).toHaveBeenCalledTimes(1);
    press('keyup', { code: 'KeyW' });
    expect(up).not.toHaveBeenCalled();
    press('keydown', { code: 'KeyW' });
    expect(down).toHaveBeenCalledTimes(2);
    document.body.removeEventListener('keydown', down);
    document.body.removeEventListener('keyup', up);
  });

  it("leaves the browser's own shortcuts alone", () => {
    const s = createSwoop({ rig: fakeRig() });
    s.play('office_move', moveShot(FLOOR));
    expect(press('keydown', { ctrlKey: true, key: 'r' }).defaultPrevented).toBe(false);
    expect(s.active).toBe(false);
  });
});

describe('waiting in the middle of a shot', () => {
  let rig, canvas, s;
  const on = (el, type, init) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), init));
  const drag = (x) => { on(canvas, 'pointerdown', { pointerId: 1, clientX: 0, clientY: 0 }); on(canvas, 'pointermove', { pointerId: 1, clientX: x, clientY: 40 }); };
  const lift = () => on(canvas, 'pointerup', { pointerId: 1 });
  const view = () => { for (let i = 0; i < 60; i++) rig.update(1 / 30); return [...rig.target.toArray(), rig.zoom, rig.yaw]; };
  const tries = {
    drag: () => { drag(200); lift(); },
    wheel: () => on(canvas, 'wheel', { deltaY: -300 }),
    turn: () => on(document.body, 'keydown', { key: 'e' }),
    'turn button': () => rig.rotate(1),
    'pan key': () => { on(document.body, 'keydown', { key: 'd' }); view(); on(document.body, 'keyup', { key: 'd' }); },
  };
  beforeEach(() => {
    canvas = document.body.appendChild(document.createElement('canvas'));
    rig = createCameraRig(canvas);
    rig.setBounds(new THREE.Box3(new THREE.Vector3(-7, 0, -5), new THREE.Vector3(7, 3, 5)));
    rig.resize(1440, 900);
    s = createSwoop({ rig });
    s.play('y2k', moveShot(FLOOR));
    s.step(1);
  });
  afterEach(() => { s.cancel(); rig.dispose(); canvas.remove(); });

  it.each(Object.keys(tries))("a %s moves nothing until the player has the view back", (name) => {
    s.hold(true);
    const before = view();
    tries[name]();
    expect(view()).toEqual(before);
    expect(s.active).toBe(true);
    s.cancel();
    tries[name]();
    expect(view()).not.toEqual(before);
  });

  it('drops a drag that began while it waited, once it goes on', () => {
    s.hold(true);
    const before = view();
    drag(100);
    s.hold(false);
    on(canvas, 'pointermove', { pointerId: 1, clientX: 300, clientY: 90 });
    expect(rig.dragging).toBe(false);
    expect(view()).toEqual(before);
  });
});

describe('when one plays', () => {
  const PRINTER = { c: { x: 0, z: 0 }, bat: { x: 0.9, z: 0 }, hits: [1, 2] };
  let rig, busy, live, swoops, cam, dropNow, announced, faceCamera, founder, walk, reach, inTheWay, lid;   // lid: a pillar, as far as the camera knows
  const heard = (e) => announced.push(e.detail);
  const settings = (detail) => window.dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail }));
  beforeEach(() => {
    rig = fakeRig(); busy = false; live = []; announced = []; inTheWay = []; lid = null; dropNow = vi.fn();
    cam = createMomentCamera(rig);
    const spotlights = {
      begin: (kind, cut) => { const key = `${kind}-${live.length + 1}`; live.push({ kind, key, cut }); return key; },
      end: (key) => { live = live.filter((s) => s.key !== key); },
    };
    faceCamera = vi.fn(); reach = vi.fn();
    showMarks.mockClear();
    founder = { seated: true, root: new THREE.Group(), head: new THREE.Group() };
    founder.head.position.set(0, 1.02, 0);
    walk = { path: [], temp: null, at: { x: 0, z: 0 } };
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.05));
    screen.position.set(0, 0.95, 0.75);
    const office = { current: { L: { W: 14, D: 10 }, columns: [], desks: [{ seat: { x: 0, z: 0 }, screen }] }, placed: new Map([['d', { desk: { seat: { x: 0, z: 0 } } }]]), dropNow, sightBlockers: ({ pillars = true }) => ({ targets: pillars && lid ? [...inTheWay, lid] : inTheWay, drawn: () => true }) };
    swoops = createSwoops({
      rig, busy: () => busy, getOffice: () => office,
      getStaff: () => ({ spotlights, giveViewBack: cam.giveBack, endSpotlight: () => cam.release('p-1'), faceCamera, charOf: () => founder, walkOf: () => walk, launches: { finish() {} } }),
      getSurroundings: () => ({ exterior: () => FLOOR, holdTraffic() {}, reach }),
    });
    swoops.setGame(1);
    settings({ momentCamera: true });
    window.addEventListener('hitl:swoop', heard);
  });
  afterEach(() => { swoops.dispose(); window.removeEventListener('hitl:swoop', heard); });
  const move = () => { const m = swoops.beforeMove(); if (m) swoops.move(); return m; };
  const smash = () => askSwoop('printer_jam', PRINTER);
  const launch = () => askSwoop('launch', { seat: { x: 0, z: 0 }, screen: { x: 0, y: 0.8, z: 0.6 }, head: 1.02, facing: 0, heads: [] });

  it('films a smash and a launch past a sprite in the way, and neither through a wall', () => {
    const over = new THREE.Group();
    for (let x = -2; x <= 2; x += 0.5) for (let z = -2; z <= 2; z += 0.5) { const s = new THREE.Sprite(new THREE.SpriteMaterial()); s.position.set(x, 0.6, z); over.add(s); }
    over.updateMatrixWorld(true);
    for (const shot of [smash, launch]) {
      inTheWay = [over];
      swoops.setGame(shot === smash ? 2 : 3);
      expect(shot()).toBeTruthy();
      swoops.cancel();
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3, 1.2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      wall.updateMatrixWorld(true);
      inTheWay = [wall];
      swoops.setGame(shot === smash ? 4 : 5);
      expect(shot()).toBeFalsy();
    }
  });

  it('goes round something in its way, else through a pillar, else through the thing rather than not at all', () => {
    const post = (x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshBasicMaterial()); m.position.set(x, y, z); m.updateMatrixWorld(true); return m; };
    const flown = (things) => {
      inTheWay = things; swoops.setGame(Math.random());
      expect(launch()).toBeTruthy();
      const path = [], { way } = swoops.debug;
      while (swoops.step(1 / 60)) path.push(swoops.camera.position.toArray());
      return { way, path };
    };
    const usual = flown([]);
    expect(usual.way).toBe('clear');
    // A shelf's top where it leaves, at the height it has there.
    const p = usual.path.slice(-55).find(([, y]) => y > 1.35), shelf = post(p[0], p[1], p[2], 0.15, 0.2), box = new THREE.Box3().setFromObject(shelf);
    const inside = (path) => path.some((q) => box.containsPoint(new THREE.Vector3(...q)));
    expect(inside(usual.path)).toBe(true);
    const round = flown([shelf]);
    expect(round.way).toBe('clear');
    expect(inside(round.path)).toBe(false);
    // A lid over all of it: no way in or out misses that.
    lid = post(0, 2.6, 0, 12, 0.1);
    expect(flown([]).way).toBe('pillars');
    expect(flown([lid]).way).toBe('through');
  });

  const over = (won) => swoops.ending({ staff: [{ id: 'a', founder: true }], gameOver: { won, reason: 'ipo' } });

  it('leaves the end of a run alone for a player who turned camera swoops off', () => {
    settings({ swoops: false });
    expect(over(true)).toBe(false);
    expect(announced).toEqual([]);
  });

  describe('what the end of a run tells the score screen and the sound', () => {
    let told;
    const hear = (e) => told.push(e.detail);
    beforeEach(() => { told = []; window.addEventListener('hitl:ending', hear); });
    afterEach(() => window.removeEventListener('hitl:ending', hear));
    const phases = () => told.map((d) => d.phase);

    it('announces each beat once, on time, and the end when the score is put away', () => {
      over(true);
      expect(told).toEqual([{ phase: 'start', won: true, reason: 'ipo', face: ENDING.in, leave: ENDING.leave, wide: ENDING.wide }]);
      const at = {};
      for (let i = 1; i <= 360; i++) { const n = told.length; swoops.step(1 / 60); for (const p of phases().slice(n)) at[p] = i / 60; }
      expect(phases()).toEqual(['start', 'face', 'leave', 'wide']);
      for (const [p, t] of [['face', ENDING.in], ['leave', ENDING.leave], ['wide', ENDING.wide]]) expect(Math.abs(at[p] - t)).toBeLessThan(0.02);
      expect(told.at(-1).skipped).toBe(false);
      for (let i = 0; i < 120; i++) { swoops.endingOver(); swoops.step(1 / 60); }
      expect(phases()).toEqual(['start', 'face', 'leave', 'wide', 'end']);
      expect(swoops.active).toBe(false);
    });

    it('opens the score at once on a press, or if another company is loaded over it', () => {
      over(false);
      swoops.step(0.5);
      press('pointerdown');
      swoops.step(1 / 60);
      expect(told.slice(1)).toEqual([{ phase: 'wide', skipped: true }]);
      told = [];
      over(false);
      told = [];
      swoops.cancel();
      expect(told).toEqual([{ phase: 'wide', skipped: true }, { phase: 'end' }]);
    });

    it('has no beats beside anyone when everybody is walking', () => {
      founder.seated = false; walk.path = [{ x: 3, z: 3 }];
      over(true);
      swoops.step(ENDING.wide);
      expect(told).toEqual([{ phase: 'start', won: true, reason: 'ipo', face: null, leave: null, wide: ENDING.wide }, { phase: 'wide', skipped: false }]);
    });
  });

  it('plays the end of the run over whatever the player is doing, but not with swoops off', () => {
    busy = true;
    rig.lastInput = performance.now();
    expect(over(true)).toBe(true);
    expect(swoops.step(1 / 60)).toBe(true);
    swoops.cancel();
    settings({ momentCamera: true, swoops: false });
    expect(over(true)).toBe(false);
  });

  it('has the founder look up at it, glad or worried by how the run went', () => {
    for (const [won, name] of [[true, 'beaming'], [false, 'worried']]) {
      over(won);
      expect(faceCamera).toHaveBeenLastCalledWith('a', expect.any(THREE.Vector3), name, ENDING.rise, [ENDING.in, ENDING.leave]);
    }
    walk.path = [{ x: 3, z: 3 }];
    faceCamera.mockClear();
    expect(over(true)).toBe(true);
    expect(faceCamera).not.toHaveBeenCalled();
  });

  it('films somebody on their feet when nobody is at a desk, from behind them, unless a moment has them', () => {
    founder.seated = false;
    walk.temp = { moment: 'respond' };
    over(false);
    const [id, from] = faceCamera.mock.lastCall;
    expect(id).toBe('a');
    // They face +z, toward what they are fixing.
    expect(from.z).toBeLessThan(0);
    for (const temp of [{ moment: 'hammer' }, { perk: 'coffee' }]) {
      walk.temp = temp;
      faceCamera.mockClear();
      over(false);
      expect(faceCamera).not.toHaveBeenCalled();
    }
  });

  it('has more ground out while the end of a run is up, and only then', () => {
    expect(smash()).toBeTruthy();
    swoops.cancel();
    expect(reach).not.toHaveBeenCalled();
    over(true);
    swoops.step(ENDING.wide + 1);
    expect(reach).toHaveBeenLastCalledWith(1);
    swoops.cancel();
    expect(reach).toHaveBeenLastCalledWith(null);
  });

  // The player's own view can show the board's edges, so the ground never comes or goes at once in it.
  it('brings that ground in while the camera is at a desk, and lets it fade on the way back to the player', () => {
    const shown = (seconds) => Array.from({ length: Math.round(seconds * 60) }, () => { swoops.step(1 / 60); return reach.mock.lastCall[0]; });
    over(true);
    expect(reach.mock.calls).toEqual([[0]]);
    expect(Math.max(...shown(ENDING.in - 0.05))).toBe(0);
    shown(ENDING.leave - ENDING.in + 0.05);
    expect(reach).toHaveBeenLastCalledWith(1);
    shown(ENDING.wide);
    swoops.endingOver();
    const back = shown(ENDING.home - 0.05);
    expect(back[0]).toBeGreaterThan(0.95);
    expect(back.at(-1)).toBeLessThan(0.1);
    for (let i = 1; i < back.length; i++) expect(back[i - 1] - back[i]).toBeLessThan(0.05);
  });

  it('brings that ground in slowly when there is nobody to film', () => {
    walk.path = [{ x: 3, z: 3 }];
    over(true);
    swoops.step(ENDING.in / 2);
    expect(reach.mock.lastCall[0]).toBeCloseTo(0.5);
  });

  it('hides the marks over heads while the camera is low, and shows them again after', () => {
    const last = () => showMarks.mock.lastCall[0];
    over(true);
    swoops.step(ENDING.in);
    expect(last()).toBe(0);
    swoops.step(ENDING.wide - ENDING.in);
    expect(last()).toBe(1);
    over(true);
    swoops.step(ENDING.in);
    press('pointerdown');
    swoops.step(1 / 60);
    expect(last()).toBe(1);
  });

  it('holds the clock for the whole office move, and lets go after it', () => {
    expect(move()).toEqual({ wait: MOVE.fall, back: false });
    let frames = 0;
    while (swoops.step(1 / 60)) { frames++; expect(swoops.spotlight(live[0])).toMatchObject({ kind: 'office_move', holds: true }); }
    expect(frames).toBeGreaterThan(295);
    expect(live).toEqual([]);
    expect(announced).toEqual([{ active: true, kind: 'office_move' }, { active: false, kind: 'office_move' }]);
  });

  it('marks a moment as holding only while the swoop films it', () => {
    const s = { kind: 'printer_jam', key: 'p-1' };
    expect(swoops.spotlight(s)).toBe(s);
    expect(smash()).toEqual({ lens: [expect.any(Number), expect.any(Number), expect.any(Number)] });
    expect(swoops.spotlight(s).holds).toBe(true);
    swoops.cancel();
    expect(swoops.spotlight(s)).toBe(s);
    expect(swoops.spotlight(null)).toBe(null);
  });

  it('never starts over something the player is doing, and ends when they begin', () => {
    busy = true;
    expect(move()).toBe(null);
    expect(smash()).toBe(null);
    busy = false;
    rig.dragging = true;
    expect(move()).toBe(null);
    rig.dragging = false;
    rig.lastInput = performance.now() - 1000;
    expect(move()).toBe(null);
    rig.lastInput = -1e9;
    expect(move()).not.toBe(null);
    swoops.step(1 / 60);
    busy = true;
    expect(swoops.step(1 / 60)).toBe(false);
    expect(live).toEqual([]);
    expect(dropNow).toHaveBeenCalled();
  });

  it('follows the setting, and is off by default for less motion or no moment camera', () => {
    settings({ momentCamera: true, swoops: false });
    expect(move()).toBe(null);
    settings({ momentCamera: false });
    expect(move()).toBe(null);
    settings({ momentCamera: false, swoops: true });
    expect(move()).not.toBe(null);
  });

  it('counts as seen only once it has run a second', () => {
    for (const seconds of [0.5, 1.2]) {
      expect(smash()).toEqual({ lens: [expect.any(Number), expect.any(Number), expect.any(Number)] });
      swoops.step(seconds);
      swoops.cancel();
    }
    expect(smash()).toBe(null);
  });

  it("puts the player's own view back at once when they press during the printer", () => {
    const before = { at: rig.target.clone(), zoom: rig.zoom };
    cam.hold('p-1', { x: 5, z: -3 }, { zoom: 2.4 });
    for (let i = 0; i < 240; i++) cam.update(1 / 60);
    expect(rig.zoom).toBeGreaterThan(2);
    expect(smash()).toEqual({ lens: [expect.any(Number), expect.any(Number), expect.any(Number)] });
    swoops.step(1);
    press('pointerdown');
    expect(rig.target.distanceTo(before.at)).toBeLessThan(1e-6);
    expect(rig.zoom).toBe(before.zoom);
    for (let i = 0; i < 60; i++) cam.update(1 / 60);
    expect(rig.zoom).toBe(before.zoom);
  });

  it('never sinks through the floor, pulling back from the printer', () => {
    smash();
    while (swoops.step(1 / 60)) expect(swoops.camera.position.y).toBeGreaterThan(0.11);
  });

  it("goes back to the moment's own zoom when it plays to the end", () => {
    cam.hold('p-1', { x: 5, z: -3 }, { zoom: 2.4 });
    for (let i = 0; i < 240; i++) cam.update(1 / 60);
    smash();
    while (swoops.step(1 / 60)) cam.update(1 / 60);
    expect(rig.zoom).toBeGreaterThan(2);
  });
});
