import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { HEART_BEATS as B, HEART_SHOT as SHOT, HEART_SPOTS as SPOTS } from './ambition-beats.js';
import { HEART_PLACES, pulseAt, starAt, whereAt } from './ambition-heart.js';
import { arrange, besides, layoutOf, regroup, spotAt } from './ambition-scene.js';
import { heartShot } from './swoop.js';
import { MOMENT_KINDS } from './spotlight-kinds.js';

const YAW = Math.PI / 4, AT = { x: 3, z: -2 }, WIDE_WINDOW = 16 / 9, PHONE = 390 / 844;
// Open floor all round the piece's own two by two.
const open = (p, r) => Math.abs(p.x - AT.x) > 1 + r || Math.abs(p.z - AT.z) > 1 + r;
const way = arrange(AT, YAW, open, { places: HEART_PLACES })[0];
const film = (more = {}) => heartShot({ at: AT, yaw: way.yaw, flip: way.flip, ...more });
const at = (side, deep) => spotAt(AT, way.yaw, way.flip, { side, deep });
const key = (keys, name) => keys.find((k) => k.t === SHOT[name]);
// Where a point of the layout stands in a picture: -1 to 1 from side to side and from the bottom to the top.
const seenFrom = (k, aspect = WIDE_WINDOW) => {
  const { pos, look, fov } = { ...k, ...k.view?.(aspect) }, cam = new THREE.PerspectiveCamera(fov, aspect, 0.05, 50);
  cam.position.set(...pos); cam.lookAt(...look); cam.updateMatrixWorld();
  return ({ side, deep }, y) => { const p = at(side, deep); return new THREE.Vector3(p.x, y, p.z).project(cam); };
};
const within = (p, x, y = x) => Math.abs(p.x) < x && Math.abs(p.y) < y;

describe("the heart's scene", () => {
  it('goes in order: two misses, the lift, the click, the lights, and only then the cheer', () => {
    const order = ['step', 'there', 'dip', 'hop', 'bump', 'dip2', 'hop2', 'near', 'sag', 'hold', 'up', 'click', 'rows', 'lit', 'beat', 'again', 'cheer', 'settled'].map((k) => B[k]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(MOMENT_KINDS.ambition.seconds).toBeGreaterThanOrEqual(B.settled);
  });

  it('leaves half a second between the click and the first light', () => {
    expect(B.rows - B.click).toBeGreaterThanOrEqual(0.5);
  });

  it('has the pixel under the gap in both jumps, nearer in the second, and in it from the lift to the click', () => {
    for (const reach of [0.7, 0.78, 0.86]) {
      const top = (a, b) => { let y = 0; for (let t = B[a]; t <= B[b]; t += 0.01) y = Math.max(y, reach + starAt(t, reach)); return y; };
      const first = top('hop', 'dip2'), second = top('hop2', 'hold');
      expect(second).toBeGreaterThan(first + 0.03);
      expect(second).toBeLessThan(SPOTS.gap.y - 0.05);
      for (const t of [B.up, B.click]) expect(reach + starAt(t, reach)).toBeCloseTo(SPOTS.gap.y, 5);
    }
  });

  it('has the star on the floor before, between and after', () => {
    for (const t of [0, B.there, B.dip2, B.sag, B.hold, B.cheer, B.settled + 60]) expect(starAt(t, 0.78)).toBeCloseTo(0, 5);
    for (let t = 0; t < B.settled; t += 0.01) expect(starAt(t, 0.78)).toBeGreaterThan(-0.02);
  });

  it('has them both back where they waited at the cheer, and never one in the other', () => {
    const home = way.layout;
    for (const t of [0, B.cheer, B.settled]) {
      const { star, helper } = whereAt(t, home);
      for (const [p, q] of [[star, home.star], [helper, home.prop]]) expect(Math.hypot(p.side - q.side, p.deep - q.deep)).toBeLessThan(0.02);
    }
    for (let t = 0; t < B.settled; t += 0.02) {
      const { star, helper } = whereAt(t, home);
      expect(Math.hypot(star.side - helper.side, star.deep - helper.deep)).toBeGreaterThan(0.3);
    }
  });

  it('beats twice, then goes on for as long as somebody looks', () => {
    const beats = (from, to) => { let n = 0; for (let t = from; t < to; t += 0.01) if (pulseAt(t) > 0 && !(pulseAt(t - 0.01) > 0)) n++; return n; };
    expect(beats(0, B.beat)).toBe(0);
    expect(beats(B.beat, B.cheer)).toBe(2);
    expect(beats(B.cheer + 30, B.cheer + 40)).toBeGreaterThan(5);
  });
});

describe('who watches the heart', () => {
  const BODY = 0.25;   // metres to either side of somebody's middle
  const watchers = (free) => regroup(AT, { ...way, keys: film().keys }, free, undefined, HEART_PLACES).map((p) => layoutOf(AT, way.yaw, way.flip, [p.x, 0, p.z]));

  it('keeps off the floor under the gap, where the two of them will be, even with no other floor free', () => {
    const only = (q) => watchers((p) => Math.hypot(p.x - at(q.side, q.deep).x, p.z - at(q.side, q.deep).z) < 0.4);
    expect(only({ side: -1.6, deep: 0.2 }).length).toBeGreaterThan(0);
    expect(only(SPOTS.star)).toEqual([]);
  });

  it('has all of everybody in the last picture, and nobody partly behind the heart', () => {
    const others = watchers(open);
    expect(others.length).toBeGreaterThanOrEqual(3);
    for (const k of film().keys.slice(-2)) {
      const see = seenFrom(k), heart = [-0.8, 0.8].map((side) => see({ side, deep: 0 }, 1).x), lens = new THREE.Vector3(...k.pos);
      for (const o of others) {
        const p = see(o, 0.8), { x, z } = at(o.side, o.deep);
        const half = BODY / (lens.distanceTo(new THREE.Vector3(x, 0.8, z)) * Math.tan((k.fov * Math.PI) / 360) * WIDE_WINDOW);
        expect(within(p, 0.95)).toBe(true);
        if (p.z > see({ side: 0, deep: 0 }, 0.8).z) expect(p.x + half < Math.min(...heart) || p.x - half > Math.max(...heart)).toBe(true);
      }
    }
  });

  it('has nobody right behind the heart seen from above either, unless there would be too few', () => {
    const from = { x: Math.sin(YAW), z: Math.cos(YAW) }, put = (back, side) => ({ x: AT.x - from.x * back + from.z * side, z: AT.z - from.z * back - from.x * side });
    const behind = put(1.9, 0.3), beside = [put(1.9, 1.6), put(0.4, -1.8)], before = put(-2, 0);
    const kept = (others) => besides(AT, { ...way, others }, YAW, HEART_PLACES);
    expect(kept([behind, ...beside, before])).toEqual([...beside, before]);
    expect(kept([behind])).toEqual([behind]);
  });
});

describe("the heart's close camera", () => {
  const { keys } = film(), gap = SPOTS.gap;

  it('is still through both jumps, back for the lift, and on the gap from before the click until the lights', () => {
    expect(SHOT.in).toBeLessThan(B.hop);
    expect(SHOT.hops).toBeGreaterThanOrEqual(B.near);
    expect(SHOT.hold).toBeLessThan(B.up);
    expect(SHOT.close).toBeLessThan(B.click);
    expect(SHOT.stay).toBeGreaterThan(B.click);
    expect(SHOT.stay).toBeLessThan(B.rows);
    expect(SHOT.settle).toBe(B.settled);
    keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(keys[i].t));
    for (const name of ['close', 'stay']) expect(within(seenFrom(key(keys, name))(gap, gap.y), 0.5)).toBe(true);
  });

  it('has the gap and the face of the star in every picture before that, on a phone as well', () => {
    for (const aspect of [WIDE_WINDOW, PHONE]) for (const name of ['in', 'hops', 'hold']) {
      const see = seenFrom(key(keys, name), aspect);
      expect(within(see(gap, gap.y), 0.95)).toBe(true);
      expect(within(see(SPOTS.star, 0.8), 0.95)).toBe(true);
    }
  });

  it('ends with the heart and the two of them above the room for the ending, on a phone as well', () => {
    for (const aspect of [WIDE_WINDOW, PHONE]) for (const k of keys.slice(-2)) {
      const see = seenFrom(k, aspect);
      for (const side of [-0.7, 0.7]) expect(within(see({ side, deep: 0 }, 1), 0.98)).toBe(true);
      for (const o of [way.layout.star, way.layout.prop]) {
        expect(within(see(o, 0.8), 0.95)).toBe(true);
        expect(see(o, 0.5).y).toBeGreaterThan(-1 / 3);
      }
    }
  });

  it('ends near enough for the heart to take a quarter of the width of a wide picture', () => {
    const see = seenFrom(keys.at(-1)), [a, b] = [-0.8, 0.8].map((side) => see({ side, deep: 0 }, 1).x);
    expect(Math.abs(b - a) / 2).toBeGreaterThan(0.24);
  });

  it('has the gifts right above the room for the ending in a tall window, and people beside the two of them', () => {
    const others = regroup(AT, { ...way, keys }, open, undefined, HEART_PLACES).map((p) => layoutOf(AT, way.yaw, way.flip, [p.x, 0, p.z]));
    for (const aspect of [PHONE, 360 / 640, 3 / 4]) for (const k of keys.slice(-2)) {
      const see = seenFrom(k, aspect), gifts = see({ side: 0.5, deep: 1 }, 0).y;
      expect(gifts).toBeGreaterThan(-1 / 3);
      expect(gifts).toBeLessThan(-0.2);
      expect(others.filter((o) => within(see(o, 0.8), 0.95)).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('takes another way round furniture, and gives up when nothing is clear', () => {
    const first = key(keys, 'in').pos, near = (p) => Math.hypot(p[0] - first[0], p[2] - first[2]) < 0.15 && Math.abs(p[1] - first[1]) < 0.3;
    const other = film({ ok: (p) => !near(p) });
    expect(near(key(other.keys, 'in').pos)).toBe(false);
    expect(film({ ok: () => false })).toBe(null);
    expect(film({ fly: () => false })).toBe(null);
  });
});
