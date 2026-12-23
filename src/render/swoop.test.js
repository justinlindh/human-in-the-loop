// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { createSwoop, askSwoop, curve, slopes, moveShot, smashShot, launchShot, againShot, MOVE, SMASH, LAUNCH, AGAIN, buttonAt } from './swoop.js';
import { createSwoops } from './swoops.js';
import { createMomentCamera } from './momentcam.js';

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

  it('gives up with no clear spot', () => {
    each((shot, d, yaw) => expect(shot({ ...d, yaw, ok: () => false })).toBe(null));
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
      expect(ended).toHaveBeenCalledWith('office_move', true);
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

describe('when one plays', () => {
  const PRINTER = { c: { x: 0, z: 0 }, bat: { x: 0.9, z: 0 }, hits: [1, 2] };
  let rig, busy, live, swoops, cam, dropNow, announced, inTheWay;
  const heard = (e) => announced.push(e.detail);
  const settings = (detail) => window.dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail }));
  beforeEach(() => {
    rig = fakeRig(); busy = false; live = []; announced = []; inTheWay = []; dropNow = vi.fn();
    cam = createMomentCamera(rig);
    const spotlights = {
      begin: (kind, cut) => { const key = `${kind}-${live.length + 1}`; live.push({ kind, key, cut }); return key; },
      end: (key) => { live = live.filter((s) => s.key !== key); },
    };
    const office = { current: { L: { W: 14, D: 10 }, columns: [] }, placed: new Map([['d', { desk: { seat: { x: 0, z: 0 } } }]]), dropNow, sightBlockers: () => ({ targets: inTheWay, drawn: () => true }) };
    swoops = createSwoops({
      rig, busy: () => busy, getOffice: () => office,
      getStaff: () => ({ spotlights, giveViewBack: cam.giveBack, launches: { finish() {} } }),
      getSurroundings: () => ({ exterior: () => FLOOR, holdTraffic() {} }),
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

  it('holds the clock for the whole office move, and lets go after it', () => {
    expect(move()).toEqual({ wait: MOVE.fall });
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
