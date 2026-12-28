import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { TRUST_BEATS as B, TRUST_SHOT as SHOT } from './ambition-beats.js';
import { TRUST_PLACES, beamAt, createLightScene, darkAt, sweepOf } from './ambition-light.js';
import { arrange, layoutOf, regroup, spotAt } from './ambition-scene.js';
import { createLighting } from './lighting.js';
import { trustShot } from './swoop.js';
import { MOMENT_KINDS } from './spotlight-kinds.js';

const YAW = Math.PI / 4, AT = { x: 3, z: -2 }, WIDE_WINDOW = 16 / 9, PHONE = 390 / 844;
// Open floor all round the piece's own two by two.
const open = (p, r) => Math.abs(p.x - AT.x) > 1 + r || Math.abs(p.z - AT.z) > 1 + r;
const way = arrange(AT, YAW, open, { places: TRUST_PLACES })[0];
const film = (more = {}) => trustShot({ at: AT, yaw: way.yaw, flip: way.flip, layout: way.layout, ...more });
const at = (side, deep) => spotAt(AT, way.yaw, way.flip, { side, deep });
const key = (keys, name) => keys.find((k) => k.t === SHOT[name]);
// Where a point of the layout stands in a picture: -1 to 1 from side to side and from the bottom to the top.
const seenFrom = (k, aspect = WIDE_WINDOW) => {
  const { pos, look, fov } = { ...k, ...k.view?.(aspect) }, cam = new THREE.PerspectiveCamera(fov, aspect, 0.05, 50);
  cam.position.set(...pos); cam.lookAt(...look); cam.updateMatrixWorld();
  return ({ side, deep }, y) => { const p = at(side, deep); return new THREE.Vector3(p.x, y, p.z).project(cam); };
};
const within = (p, x, y = x) => Math.abs(p.x) < x && Math.abs(p.y) < y;

describe("the lighthouse's scene", () => {
  it('goes in order: two claps, the beam past the note and back, the look round, the lights, and only then the cheer', () => {
    const order = ['clap', 'dark', 'lamp', 'look', 'sweep', 'pass', 'over', 'turn', 'back', 'gasp', 'round', 'lights', 'show', 'cheer', 'settled'].map((k) => B[k]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(MOMENT_KINDS.ambition.seconds).toBeGreaterThanOrEqual(B.settled);
  });

  it('takes about half of the light with each clap, so that both are seen to do it', () => {
    expect(darkAt(B.clap - 0.01)).toBe(0);
    const first = darkAt(B.dark - 0.01), both = darkAt(B.dark + 0.2);
    expect(both).toBeCloseTo(1, 5);
    for (const share of [first, both - first]) expect(share).toBeGreaterThan(0.35);
  });

  it('stays dark until the lights come on, and has them all on at the cheer', () => {
    for (let t = B.dark + 0.1; t <= B.lights; t += 0.05) expect(darkAt(t)).toBeCloseTo(1, 5);
    for (const t of [B.cheer, B.settled, B.settled + 60]) expect(darkAt(t)).toBe(0);
  });

  it('gives the room its light back when it ends, however early', () => {
    const setDim = vi.fn(), setBeam = vi.fn();
    createLightScene({ parent: new THREE.Group(), setDim, setBeam }).end();
    expect(setDim).toHaveBeenLastCalledWith(0);
    expect(setBeam).toHaveBeenLastCalledWith(null);
  });
});

describe("the lighthouse's beam and note, as they walk over", () => {
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  const run = { at: AT, parts: {} };
  let was;
  beforeEach(() => { was = globalThis.document; globalThis.document = { createElement: () => ({ getContext: () => ctx }) }; });
  afterEach(() => { globalThis.document = was; });
  const made = () => {
    const parent = new THREE.Group(), done = [], compile = vi.fn(() => new Promise((ok) => done.push(ok)));
    return { parent, compile, compiled: async () => { done.forEach((ok) => ok()); await new Promise((ok) => setTimeout(ok)); }, scene: createLightScene({ parent, compile }) };
  };
  const wait = (scene, s) => { for (let t = 0; t < s; t += 1 / 60) scene.waiting(run, 1 / 60); };

  it('are compiled first, and then drawn one after the other, too small to see', async () => {
    const { parent, compile, compiled, scene } = made();
    scene.prepare(run);
    expect(compile).toHaveBeenCalledTimes(2);
    const drawn = () => parent.children.filter((o) => o.visible).map((o) => o.name);
    wait(scene, 3);
    expect(drawn()).toEqual([]);
    await compiled();
    scene.waiting(run, 1 / 60);
    expect(drawn()).toEqual([]);
    wait(scene, 0.8);
    expect(drawn()).toEqual(['ambition_note']);
    wait(scene, 0.8);
    expect(drawn().sort()).toEqual(['ambition_beam', 'ambition_note']);
    for (const o of parent.children) { expect(o.scale.x).toBeLessThan(0.01); expect(o.frustumCulled).toBe(false); }
    expect(scene.note).toBe(null);
  });

  it('are gone when nobody gets there, also when the shaders are ready only then', async () => {
    const { parent, compiled, scene } = made();
    scene.prepare(run);
    scene.end();
    await compiled();
    wait(scene, 3);
    expect(parent.children).toEqual([]);
  });
});

describe("the lighthouse's beam", () => {
  const faces = [{ a: -1.4, r: 1.8 }, { a: -0.6, r: 1.5 }, { a: 0.3, r: 1.9 }], star = { a: 1.35, r: 1.33 }, note = { r: 1.33, y: 0.8 };
  const path = sweepOf(faces, star, note);
  const times = []; for (let t = B.sweep; t < B.back; t += 0.01) times.push(t);

  it('goes over every face on its way, one after the other, before it gets to the star', () => {
    const met = faces.map((f) => times.find((t) => t < B.pass && Math.abs(beamAt(path, t).a - f.a) < 0.04));
    expect(met.every(Boolean)).toBe(true);
    expect(met).toEqual([...met].sort((a, b) => a - b));
  });

  it('goes over the note, well past it, stops there, and comes back to stay', () => {
    const on = (t) => { const p = beamAt(path, t); return Math.abs(p.a - star.a) < 1e-6 && Math.abs(p.y - note.y) < 1e-6; };
    expect(on(B.pass)).toBe(true);
    expect(beamAt(path, B.over).a - star.a).toBeGreaterThan(0.5);
    expect(beamAt(path, B.turn).a).toBeCloseTo(beamAt(path, B.over).a, 6);
    for (const t of [B.back, B.gasp, B.round, B.lights + 5]) expect(on(t)).toBe(true);
  });

  it('never jumps', () => {
    for (const t of times) expect(Math.abs(beamAt(path, t + 0.01).a - beamAt(path, t).a)).toBeLessThan(0.12);
  });

  it('borrows the light over the picture on the wall, and gives it back as it was', () => {
    const scene = new THREE.Scene(), l = createLighting(scene), from = { x: 1, y: 2, z: 3 }, to = { x: 1, y: 1, z: 0 };
    const spots = () => { const out = []; scene.traverse((o) => { if (o.isSpotLight) out.push([o.intensity, o.angle, o.distance, ...o.position.toArray(), ...o.target.position.toArray()]); }); return out; };
    l.setPictureLight(from, to, 3);
    const before = spots();
    l.setBeam({ x: 0, y: 1.8, z: 0 }, { x: 2, y: 0.7, z: 0 }, 13, 0.24);
    expect(spots()).not.toEqual(before);
    expect(spots().length).toBe(before.length);
    l.setBeam(null);
    expect(spots()).toEqual(before);
  });
});

describe("the lighthouse's close camera", () => {
  const { keys } = film(), star = way.layout.star;

  it('is on the star for both claps, back for the beam, and on the note for a second before they look round', () => {
    expect(SHOT.in).toBeLessThan(B.clap);
    expect(SHOT.held).toBeGreaterThan(B.dark);
    expect(SHOT.round).toBeLessThan(B.pass);
    expect(SHOT.follow).toBeGreaterThan(B.over);
    expect(B.round - SHOT.close).toBeGreaterThanOrEqual(1);
    expect(SHOT.stay).toBeGreaterThanOrEqual(B.round);
    expect(SHOT.settle).toBe(B.settled);
    keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(keys[i].t));
  });

  it('has the head of the star in every picture, and big in the two on the note, on a phone as well', () => {
    for (const aspect of [WIDE_WINDOW, PHONE]) {
      for (const name of ['in', 'held', 'round', 'follow', 'proud', 'read']) expect(within(seenFrom(key(keys, name), aspect)(star, 0.72), 0.95)).toBe(true);
      for (const name of ['close', 'stay']) {
        const see = seenFrom(key(keys, name), aspect);
        expect(within(see(star, 0.72), 0.4)).toBe(true);
        expect(see(star, 0.85).y - see(star, 0.6).y).toBeGreaterThan(0.5);
      }
    }
  });

  it('sees the back of the head in the close shot, and the face with the held note', () => {
    const side = (name) => { const [x, , z] = key(keys, name).pos, p = at(star.side, star.deep); return layoutOf(AT, way.yaw, way.flip, [x, 0, z]).deep - layoutOf(AT, way.yaw, way.flip, [p.x, 0, p.z]).deep; };
    expect(side('close')).toBeGreaterThan(0);
    expect(side('proud')).toBeGreaterThan(1);
  });

  it('ends with the tower, the star and the others above the room for the ending, on a phone as well', () => {
    const others = regroup(AT, { ...way, keys }, open, undefined, TRUST_PLACES).map((p) => layoutOf(AT, way.yaw, way.flip, [p.x, 0, p.z]));
    expect(others.length).toBeGreaterThanOrEqual(TRUST_PLACES.least);
    for (const aspect of [WIDE_WINDOW, PHONE]) for (const k of keys.slice(-2)) {
      const see = seenFrom(k, aspect);
      expect(within(see({ side: 0, deep: 0 }, 1.8), 0.95)).toBe(true);
      expect(within(see(star, 0.8), 0.95)).toBe(true);
      expect(see(star, 0.5).y).toBeGreaterThan(-1 / 3);
      if (aspect === WIDE_WINDOW) for (const o of others) expect(within(see(o, 0.8), 0.98)).toBe(true);
    }
  });

  it('takes another way round furniture, and gives up when nothing is clear', () => {
    const first = key(keys, 'in').pos, near = (p) => Math.hypot(p[0] - first[0], p[2] - first[2]) < 0.15 && Math.abs(p[1] - first[1]) < 0.3;
    expect(near(key(film({ ok: (p) => !near(p) }).keys, 'in').pos)).toBe(false);
    expect(film({ ok: () => false })).toBe(null);
    expect(film({ fly: () => false })).toBe(null);
  });
});
