// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { createCameraRig } from './camera.js';
import { createMomentCamera } from './momentcam.js';
import { askSwoop, createSwoop } from './swoop.js';
import { createSwoops } from './swoops.js';
import { PUSH, bestShot, cutWay, soloKeys } from './training-spot.js';

const places = (n) => Array.from({ length: n }, (_, i) => ({ i }));
const free = { shot: () => ({ still: () => 0, passing: () => 0 }), at: [PUSH.from, PUSH.to], clear: () => true, wayIn: () => true, tries: 80 };
const beats = { hush: 0.9, stats: [2, 2.4, 2.8], close: 5, end: 6 }, h = Math.SQRT1_2;
const keys = soloKeys({ x: 1, z: 2, d: [h, h], rt: [h, -h] }, beats, 0.5);
const cuts = (list) => list.filter((k) => k.cut);

describe('the close camera\'s way to people who are back, and overhead again', () => {
  it('goes to the first place it can fly to', () => {
    expect(bestShot([places(5)], { ...free, flies: (q) => q.i > 2 }).i).toBe(3);
    expect(bestShot([places(3), places(9)], { ...free, flies: (q) => q.i > 6 }).i).toBe(7);
  });

  it('still has the best place when it can fly to none, without trying them all', () => {
    let asked = 0;
    expect(bestShot([places(60)], { ...free, flies: () => { asked++; return false; } }).i).toBe(0);
    expect(asked).toBeLessThan(20);
  });

  it('flies when the way is clear, or when nobody can say', () => {
    expect(cutWay(keys, () => true)).toEqual(keys);
    expect(cutWay(keys, null)).toEqual(keys);
  });

  it('cuts only where the way is shut', () => {
    const end = beats.end, into = (k, from) => from > 0, out = (k, from) => from === 0;
    expect(cuts(cutWay(keys, into)).map((k) => k.t < keys[1].t)).toEqual([true]);
    expect(cuts(cutWay(keys, out)).map((k) => k.t > beats.close && k.t < end)).toEqual([true]);
    const both = cutWay(keys, () => false);
    expect(cuts(both)).toHaveLength(2);
    // It is with them by the time it would have arrived, and the scene takes as long.
    expect(both.find((k) => k.cut).pos).toEqual(keys[1].pos);
    expect(both.at(-1)).toEqual(keys.at(-1));
    for (let i = 1; i < both.length; i++) expect(both[i].t).toBeGreaterThan(both[i - 1].t);
  });
});

const rigs = [];
function openRig(w = 1440, high = 900) {
  const rig = createCameraRig(document.createElement('canvas'));
  rig.setBounds(new THREE.Box3(new THREE.Vector3(-8, 0, -6), new THREE.Vector3(8, 3, 6)));
  rig.resize(w, high);
  rig.panels = () => [];
  for (let i = 0; i < 120; i++) rig.update(1 / 60);
  rig.camera.updateMatrixWorld();
  rigs.push(rig);
  return rig;
}
afterEach(() => { for (const r of rigs.splice(0)) r.dispose(); vi.restoreAllMocks(); });

describe('what may stand along that way', () => {
  // A board `wide` metres across and `high` metres high, `aside` metres to the side of where the camera is at `t` seconds, facing it.
  function flight(board) {
    const rig = openRig(), targets = [];
    if (board) {
      const [a, b] = createSwoop({ rig }).along(keys, [board.t, board.t + 0.01]).map((k) => new THREE.Vector3(...k.pos));
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(board.wide ?? 1.6, board.high ?? 2, 0.05)), on = b.sub(a).setY(0).normalize();
      mesh.position.copy(a).addScaledVector(on, 0.05).add(new THREE.Vector3(-on.z, 0, on.x).multiplyScalar(board.aside ?? 0));
      mesh.lookAt(mesh.position.clone().sub(on));
      mesh.updateMatrixWorld();
      targets.push(mesh);
    }
    const swoops = createSwoops({ rig, getOffice: () => ({ sightBlockers: () => ({ targets, drawn: () => true }) }), getStaff: () => null, getSurroundings: () => null });
    const flies = askSwoop('flight'), got = [flies(keys, 0, keys[1].t), flies(keys, keys.at(-2).t)];
    swoops.dispose();
    return got;
  }

  it('is clear in an empty room, and with a board well to the side', () => {
    expect(flight(null)).toEqual([true, true]);
    expect(flight({ t: 0.9, aside: 4 })).toEqual([true, true]);
  });
  it('is shut by a board the camera would fly through', () => expect(flight({ t: 0.9 })[0]).toBe(false));
  it('is shut by the smallest thing right in its way', () => expect(flight({ t: 0.725, wide: 0.04, high: 0.04 })[0]).toBe(false));
  it('is shut by a board it would only just miss, with the picture half full of it', () => expect(flight({ t: 0.9, aside: 0.95 })[0]).toBe(false));
});

describe('the overhead view it starts from', () => {
  const middle = (rig) => { const c = rig.camera, dir = c.getWorldDirection(new THREE.Vector3()); return { mid: c.position.clone().addScaledVector(dir, 60), half: c.top }; };
  it.each([['a desktop', 1440, 900, 0], ['a phone', 390, 844, 0], ['a view turned once', 1440, 900, 1]])('is known before the camera has moved there, on %s', (_, w, high, turns) => {
    let now = 1e6;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const rig = openRig(w, high), cam = createMomentCamera(rig), at = { x: -3, z: 2 };
    for (let i = 0; i < turns; i++) rig.rotate(1);
    if (turns) expect(cam.rests(at, { zoom: 2.4 })).toBe(null);
    now += 1e5;
    for (let i = 0; i < 120; i++) rig.update(1 / 60);
    rig.camera.updateMatrixWorld();
    const before = middle(rig), says = cam.rests(at, { zoom: 2.4 });
    const start = (first) => new THREE.Vector3(...createSwoop({ rig }).along([first, ...keys.slice(1)], [0])[0].pos);
    const planned = start({ ...keys[0], rest: says });
    cam.hold('training', at, { zoom: 2.4 });
    for (let i = 0; i < 400; i++) { cam.update(1 / 60); rig.update(1 / 60); }
    rig.camera.updateMatrixWorld();
    const is = middle(rig);
    expect(is.mid.distanceTo(before.mid)).toBeGreaterThan(1);
    expect(says.mid.distanceTo(is.mid)).toBeLessThan(0.02);
    expect(says.half).toBeCloseTo(is.half, 2);
    // And a shot planned from it starts there.
    expect(planned.distanceTo(start(keys[0]))).toBeLessThan(0.5);
  });
});
