import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { ROCKET_BEATS as B, ROCKET_SHOT as SHOT } from './ambition-beats.js';
import { heightAt, screenAt, RISE, ROCKET_PLACES } from './ambition-rocket.js';
import { arrange as arrangeFor, layoutOf, overhead, regroup, spotAt } from './ambition-scene.js';
import { rocketShot } from './swoop.js';
import { MOMENT_KINDS } from './spotlight-kinds.js';

const YAW = Math.PI / 4, AT = { x: 3, z: -2 };
// Open floor all round the piece's own two by two.
const open = (p, r) => Math.abs(p.x - AT.x) > 1 + r || Math.abs(p.z - AT.z) > 1 + r;
const arrange = (at, yaw, free) => arrangeFor(at, yaw, free, { places: ROCKET_PLACES });

describe('the overhead picture of a closing scene', () => {
  const PITCH = Math.atan(1 / Math.SQRT2), boxes = (high) => { const o = overhead(-1, high); return [...o.wide.see, ...o.upright.see]; };
  it('is the same for whatever is no higher than it shows anyway', () => {
    expect(boxes(2.3)).toEqual(boxes());
    expect(boxes().map(({ dy, h }) => [dy, h])).toEqual([[0, 2.8], [0, 2.4], [0, 2.8], [0, 2.4]]);
  });
  it('reaches the top of something higher, from the same floor', () => {
    boxes(3.3).forEach((b, i) => {
      const was = boxes()[i], { y } = overhead(-1, 3.3).upright;
      expect(b.dy + b.h / 2).toBeCloseTo((3.3 - y) * Math.cos(PITCH), 5);
      expect(b.dy - b.h / 2).toBeCloseTo(was.dy - was.h / 2, 5);
      expect([b.dx, b.w]).toEqual([was.dx, was.w]);
    });
  });
});

describe("the rocket's scene", () => {
  it('goes in order: the press, the count, up, the plug, down, and only then the cheer', () => {
    const times = Object.values(B);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(MOMENT_KINDS.ambition.seconds).toBeGreaterThanOrEqual(B.settled);
  });

  it('rises as far as its cable lets it, tugs there, and comes down again', () => {
    expect(heightAt(B.lift)).toBe(0);
    expect(heightAt(B.tight)).toBeCloseTo(RISE, 5);
    for (let t = 0; t < B.settled; t += 0.01) {
      expect(heightAt(t)).toBeGreaterThanOrEqual(0);
      expect(heightAt(t)).toBeLessThanOrEqual(RISE);
      if (t > B.tight && t < B.out) expect(heightAt(t)).toBeGreaterThan(RISE * 0.8);
    }
    expect(heightAt(B.cheer)).toBe(0);
  });

  it("has the count on the agent's screen, then how high it got, which stays there", () => {
    const mid = (a, b) => screenAt((B[a] + B[b]) / 2);
    expect([mid('me', 'press'), mid('press', 'three'), mid('three', 'two'), mid('two', 'one'), mid('one', 'fire'), mid('fire', 'lift')]).toEqual(['OK?', 'OK!', '3', '2', '1', 'GO!']);
    for (const t of [B.tight, B.out, B.land, B.cheer, B.settled, B.settled + 60]) expect(screenAt(t)).toBe('30 cm');
  });
});

describe('who stands where round the piece', () => {
  it('finds room for the two at the button and at least two more, clear of the piece and of each other', () => {
    const [way] = arrange(AT, YAW, open);
    const people = [way.star, way.prop, ...way.others];
    expect(way.others.length).toBeGreaterThanOrEqual(2);
    people.forEach((p, i) => {
      expect(open(p, 0.2)).toBe(true);
      for (const q of people.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(0.5);
    });
  });

  it('goes to the other side where a wall or a desk has the first one, and gives up when all are taken', () => {
    const [first] = arrange(AT, YAW, open);
    const [other] = arrange(AT, YAW, (p, r) => open(p, r) && Math.hypot(p.x - first.star.x, p.z - first.star.z) > 0.4);
    expect(Math.hypot(other.star.x - first.star.x, other.star.z - first.star.z)).toBeGreaterThan(0.4);
    expect(arrange(AT, YAW, () => false)).toEqual([]);
  });

  it('takes a star alone, with nothing beside them', () => {
    const [way] = arrangeFor(AT, YAW, open, { places: { star: { side: 0, deep: 1.3 }, look: { side: 0, deep: -1 } } });
    expect([way.prop, way.layout.back, way.layout.button]).toEqual([undefined, undefined, undefined]);
    expect(Math.hypot(way.look.x - AT.x, way.look.z - AT.z)).toBeLessThan(Math.hypot(way.star.x - AT.x, way.star.z - AT.z));
    expect(way.others.length).toBeGreaterThanOrEqual(2);
  });

  it('has as many others as the scene asks for, or none at all', () => {
    const star = { side: 0, deep: 1.3 }, look = { side: 0, deep: -1 }, ways = (more, free = open) => arrangeFor(AT, YAW, free, { places: { star, look, ...more } });
    for (const most of [0, 1, 3]) expect(ways({ least: 0, most })[0].others.length).toBe(most);
    // Room for the star alone.
    const [{ star: s }] = ways({}), alone = (p, r) => open(p, r) && Math.hypot(p.x - s.x, p.z - s.z) < 0.1;
    expect(ways({}, alone)).toEqual([]);
    expect(ways({ least: 0 }, alone)[0].others).toEqual([]);
  });

  it('puts the others where the close camera sees them past the star, wherever it stands and drifts to', () => {
    const [way] = arrange(AT, YAW, open);
    for (const flip of [1, -1]) for (const [from, to] of [[0, 0.9], [0.9, 1.8], [-0.5, -1.4]]) {
      const keys = [from, to].map((side) => { const p = spotAt(AT, way.yaw, flip, { side, deep: 5.2 }); return { pos: [p.x, 1.5, p.z] }; });
      const back = layoutOf(AT, way.yaw, flip, keys[1].pos);
      expect([back.side, back.deep]).toEqual([expect.closeTo(to, 6), expect.closeTo(5.2, 6)]);
      const others = regroup(AT, { ...way, flip, keys }, open), star = spotAt(AT, way.yaw, flip, way.layout.star);
      expect(others.length).toBeGreaterThanOrEqual(2);
      for (const { pos: [x, , z] } of keys) for (const o of others) {
        const far = Math.hypot(o.x - x, o.z - z), near = Math.hypot(star.x - x, star.z - z);
        const off = Math.abs((o.x - x) * (star.z - z) - (o.z - z) * (star.x - x)) / Math.max(far, near);
        expect(off).toBeGreaterThan(0.3);
      }
    }
  });
});

describe("the rocket's close camera", () => {
  const way = arrange(AT, YAW, open)[0], strip = { x: AT.x + 0.84, z: AT.z + 0.66 };
  const film = (more = {}) => rocketShot({ at: AT, strip, yaw: way.yaw, flip: way.flip, layout: way.layout, ...more });
  // Where a point stands in a picture: -1 to 1 from side to side and from the bottom to the top.
  const seenFrom = (k, aspect = 16 / 9) => {
    const cam = new THREE.PerspectiveCamera(k.fov, aspect, 0.05, 50);
    cam.position.set(...k.pos); cam.lookAt(...k.look); cam.updateMatrixWorld();
    return (x, y, z) => new THREE.Vector3(x, y, z).project(cam);
  };
  const key = (keys, name) => keys.find((k) => k.t === SHOT[name]);
  const { keys } = film();

  it('is on the button for the press, on the cable when it pulls tight, and wide for the cheer', () => {
    expect(SHOT.near).toBeLessThan(B.press);
    expect(SHOT.press).toBeGreaterThan(B.press);
    expect(SHOT.low).toBeLessThan(B.fire);
    expect(SHOT.cable).toBeLessThan(B.out);
    expect(SHOT.land).toBeGreaterThanOrEqual(B.land);
    expect(SHOT.wide).toBeLessThan(B.settled);
    expect(SHOT.settle).toBe(B.settled);
    keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(keys[i].t));
    const button = spotAt(AT, way.yaw, way.flip, way.layout.button);
    for (const name of ['near', 'press']) {
      const p = seenFrom(key(keys, name))(button.x, 0.66, button.z);
      expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(0.5);
    }
  });

  it('keeps everybody in the last picture, in its upper two thirds, where the ending leaves room', () => {
    const at = seenFrom(key(keys, 'settle'));
    for (const p of [way.star, way.prop, ...way.others.slice(0, 2)]) {
      expect(Math.abs(at(p.x, 0.8, p.z).x)).toBeLessThan(0.95);
      expect(at(p.x, 0.5, p.z).y).toBeGreaterThan(-1 / 3);
    }
    expect(at(AT.x, 2.3, AT.z).y).toBeLessThan(1);
  });

  it("has the star and the whole of the agent's screen in the last picture on a phone", () => {
    for (const k of keys.slice(-2)) {
      const at = seenFrom({ ...k, ...k.view(390 / 844) }, 390 / 844), { star, back } = way.layout;
      for (const [side, deep] of [[star.side, star.deep], [back.side - 0.24, back.deep], [back.side + 0.24, back.deep], [0, 0]]) {
        const p = spotAt(AT, way.yaw, way.flip, { side, deep });
        expect(Math.abs(at(p.x, 0.85, p.z).x)).toBeLessThan(0.85);
      }
    }
    expect(keys.at(-1).view(16 / 9)).toBe(null);
  });

  it("keeps the star's head out of the middle of the low pictures", () => {
    for (const name of ['low', 'cable', 'land']) {
      const k = key(keys, name), p = seenFrom(k)(way.star.x, k.pos[1], way.star.z);
      if (p.z < 1) expect(Math.abs(p.x)).toBeGreaterThan(0.6);
    }
  });

  it('tests a stretch once, takes another way round furniture, and gives up when nothing is clear', () => {
    const asked = [];
    film({ fly: (k, from, to) => { asked.push(JSON.stringify([k, from, to])); return false; } });
    expect(new Set(asked).size).toBe(asked.length);
    const foot = key(keys, 'low').pos, near = (p) => Math.hypot(p[0] - foot[0], p[2] - foot[2]) < 0.15 && p[1] < 0.5;
    expect(near(key(film({ ok: (p) => !near(p) }).keys, 'low').pos)).toBe(false);
    expect(film({ ok: () => false })).toBe(null);
    expect(film({ fly: () => false })).toBe(null);
  });
});
