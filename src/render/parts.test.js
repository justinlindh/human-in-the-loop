import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createPhysics } from './physics.js';
import { createParts, hingeEnds, LENS_CLEAR, pastLens } from './parts.js';

const DT = 1 / 60;
const V = (...a) => new THREE.Vector3(...a);
const at = (x, y, z, w, h, d) => new THREE.Box3(V(x - w / 2, y - h / 2, z - d / 2), V(x + w / 2, y + h / 2, z + d / 2));
const seeded = (seed = 7) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// A box with a lid hinged at the back, a side that hides a drum, a tray with paper on it, and a board on a lead.
const BOXES = {
  shell: at(0, 0.18, 0, 0.6, 0.36, 0.5), lid: at(0, 0.38, 0, 0.6, 0.04, 0.5), side: at(0.31, 0.18, 0, 0.02, 0.3, 0.46),
  drum: at(0.2, 0.18, 0, 0.1, 0.1, 0.4), tray: at(0, 0.08, 0.32, 0.4, 0.03, 0.14), paper: at(0, 0.11, 0.32, 0.3, 0.03, 0.12), board: at(-0.31, 0.2, 0, 0.02, 0.2, 0.2),
};
const SPEC = {
  shell: { fixed: true }, lid: { on: 'shell', hold: 0.6, hinge: 'back' }, side: { on: 'shell', hold: 0.8 }, drum: { on: 'shell', hold: 0.5, behind: 'side' },
  tray: { on: 'shell', hold: 0.7 }, paper: { on: 'tray', hold: 5 }, board: { on: 'shell', hold: 0.6, cable: 0.12 },
};
function model({ turn = 0, scale = 1, spec = SPEC } = {}) {
  const world = createPhysics(), root = new THREE.Group();
  root.position.set(1, 0, -2); root.rotation.y = turn; root.scale.setScalar(scale);
  root.updateMatrixWorld(true);
  const parts = createParts({ root, spec, boxes: BOXES, world, rnd: seeded() });
  const point = (x, y, z) => V(x, y, z).applyMatrix4(root.matrixWorld);
  const run = (s, each) => { for (let t = 0; t < s; t += DT) { world.update(DT); parts.update(); each?.(); } };
  const state = (n) => parts.parts.get(n).state;
  // The corners of a part where it is now, in the world.
  const corners = (n) => { const p = parts.parts.get(n), out = []; for (let i = 0; i < 8; i++) out.push(V(i & 1 ? p.box.max.x : p.box.min.x, i & 2 ? p.box.max.y : p.box.min.y, i & 4 ? p.box.max.z : p.box.min.z).applyMatrix4(p.matrix).applyMatrix4(root.matrixWorld)); return out; };
  return { world, root, parts, point, run, state, corners };
}
const DOWN = V(0, -1, 0);

describe('tethers', () => {
  it('hold a door by its edge while it swings, until it hangs still', () => {
    const w = createPhysics(), o = { position: V(0, 1, 0), quaternion: new THREE.Quaternion() };
    const b = w.add(o, { half: [0.2, 0.01, 0.2], mass: 0.5 });
    const ends = [V(-0.2, 0, -0.2), V(0.2, 0, -0.2)];
    ends.forEach((e) => w.tether(b, e, e.clone().add(o.position)));
    let gap = 0, lowest = 1;
    for (let t = 0; t < 12 && !b.asleep; t += DT) {
      w.update(DT);
      for (const e of ends) gap = Math.max(gap, e.clone().applyQuaternion(o.quaternion).add(o.position).distanceTo(V(e.x, 1, e.z)));
      lowest = Math.min(lowest, b.pos.y);
    }
    expect(gap).toBeLessThan(0.02);
    expect(b.asleep).toBe(true);
    expect(b.pos.y).toBeCloseTo(0.8, 1);
    expect(lowest).toBeGreaterThan(0.78);
  });

  it('let a thing on a cable fall as far as the cable and no further', () => {
    const w = createPhysics(), o = { position: V(0, 1, 0), quaternion: new THREE.Quaternion() };
    const b = w.add(o, { half: [0.05, 0.05, 0.05], mass: 0.3 });
    w.tether(b, V(0, 0, 0), V(0, 1, 0), 0.3);
    let lowest = 1;
    for (let t = 0; t < 8; t += DT) { w.update(DT); lowest = Math.min(lowest, b.pos.y); }
    expect(lowest).toBeGreaterThan(0.66);
    expect(b.pos.y).toBeCloseTo(0.7, 1);
    expect(b.asleep).toBe(true);
    w.untie(b); w.wake(b);
    for (let t = 0; t < 4; t += DT) w.update(DT);
    expect(b.pos.y).toBeCloseTo(0.05, 1);
  });

  it('turn a part on the edge of the side named, nearest what it is on', () => {
    const [a, b] = hingeEnds(BOXES.lid, 'back', V(0, 0.18, 0));
    expect([a, b].map((v) => v.toArray().map((x) => +x.toFixed(3)))).toEqual([[-0.3, 0.36, -0.25], [0.3, 0.36, -0.25]]);
  });
});

describe('a model that comes apart', () => {
  it('loosens what the blow lands near and leaves the rest', () => {
    const m = model();
    expect(m.parts.hit(m.point(0, 0.42, 0.1), DOWN, 0.75)).toEqual([{ name: 'lid', state: 'hung' }]);
    expect(['side', 'tray', 'board', 'drum'].map(m.state)).toEqual(['on', 'on', 'on', 'on']);
    expect(m.world.bodies).toHaveLength(1);
    expect(m.parts.hit(m.point(5, 0, 5), DOWN, 3)).toEqual([]);
  });

  it('hangs the lid by its hinge, off the box, and tears it off when it is hit again', () => {
    const m = model({ turn: 0.7, scale: 1.2 }), edge = hingeEnds(BOXES.lid, 'back', V(0, 0.18, 0)).map((e) => e.applyMatrix4(m.root.matrixWorld));
    m.parts.hit(m.point(0, 0.42, 0.1), DOWN, 0.75);
    let gap = 0;
    const p = m.parts.parts.get('lid');
    m.run(8, () => { for (const [i, x] of [[0, -0.3], [1, 0.3]]) gap = Math.max(gap, V(x, 0.36, -0.25).applyMatrix4(p.matrix).applyMatrix4(m.root.matrixWorld).distanceTo(edge[i])); });
    expect(gap).toBeLessThan(0.03);
    expect(p.body.asleep).toBe(true);
    expect(m.parts.hit(p.body.pos.clone(), DOWN, 1)).toContainEqual({ name: 'lid', state: 'loose' });
    expect(m.world.tethers).toHaveLength(0);
  });

  it('keeps what is behind a part safe until that part has let go', () => {
    const m = model(), side = m.point(0.33, 0.18, 0), LEFT = V(-1, 0, 0);
    expect(m.parts.hit(side, LEFT, 0.9).map((h) => h.name)).toEqual(['side']);
    expect(m.parts.hit(side, LEFT, 0.9).map((h) => h.name)).toContain('drum');
  });

  it('takes what sits on a part along with it', () => {
    const m = model();
    m.parts.hit(m.point(0, 0.08, 0.4), V(0, 0, -1), 0.9);
    expect(m.state('tray')).toBe('loose');
    expect(m.state('paper')).toBe('carried');
    m.run(3);
    expect(m.parts.parts.get('paper').matrix.equals(m.parts.parts.get('tray').matrix)).toBe(true);
  });

  it('comes to rest whatever way it stands, with nothing shot across the room or through the floor', () => {
    for (const turn of [0, 0.4, 1.9, 3.5]) {
      const m = model({ turn, scale: 1.2 });
      let fastest = 0;
      const watch = () => { for (const b of m.world.bodies) fastest = Math.max(fastest, b.v.length()); };
      for (const [x, y, z] of [[0, 0.42, 0.1], [0.33, 0.2, 0], [0.33, 0.2, 0.1], [0, 0.3, 0.2]]) { m.parts.hit(m.point(x, y, z), DOWN, 1.6); m.run(0.8, watch); }
      m.run(8, watch);
      const loose = [...m.parts.parts.values()].filter((p) => p.body);
      expect(loose.length).toBeGreaterThan(4);
      expect(loose.filter((p) => !p.body.asleep).map((p) => p.name)).toEqual([]);
      expect(fastest).toBeLessThan(8);
      for (const p of loose) for (const c of m.corners(p.name)) {
        expect(c.y).toBeGreaterThan(-0.03);
        expect(Math.hypot(c.x - 1, c.z + 2)).toBeLessThan(3.5);
      }
    }
  });

  it('sags as a whole when a foot gives way, with what hangs on it still hanging', () => {
    const m = model({ scale: 1.2 });
    m.parts.hit(m.point(0, 0.42, 0.1), DOWN, 0.75);
    m.parts.hit(m.point(-0.31, 0.2, 0), V(0, 0, 0), 0.7);
    m.run(1);
    m.parts.lean(1, 1, 0.15, 0.016);
    for (let t = 0; t < 6; t += DT) { m.world.update(DT); m.parts.update(DT); }
    const { shell, tray, lid } = Object.fromEntries(m.parts.parts);
    expect(tray.matrix.equals(shell.matrix)).toBe(true);
    const low = m.corners('shell').map((c) => c.y);
    expect(Math.max(...low.slice(0, 2).concat(low.slice(4, 6))) - Math.min(...low)).toBeGreaterThan(0.1);
    for (const x of [-0.3, 0.3]) expect(V(x, 0.36, -0.25).applyMatrix4(lid.matrix).distanceTo(V(x, 0.36, -0.25).applyMatrix4(shell.matrix))).toBeLessThan(0.03);
    expect(lid.body.asleep).toBe(true);
  });

  it('comes off or is left hanging where a blow says so, whatever it takes', () => {
    const m = model();
    expect(m.parts.hit(m.point(5, 0, 5), DOWN, 0.1, { off: ['side'], hang: ['lid', 'board'] }).map((h) => `${h.name} ${h.state}`).sort()).toEqual(['board hung', 'lid hung', 'side loose']);
  });

  it('throws a part as fast as its rule says, however hard the blow', () => {
    for (const power of [0.7, 3]) {
      const m = model({ spec: { ...SPEC, lid: { on: 'shell', hold: 0.6, toss: [0, 1.4, -1.5] } } });
      m.parts.hit(m.point(0, 0.42, 0.1), DOWN, power);
      const { v } = m.parts.parts.get('lid').body;
      expect([v.x, v.y, v.z].map((x) => +x.toFixed(3))).toEqual([0, 1.4, -1.5]);
    }
  });

  it('hangs a part from where it catches, by the far edge of its top, clear of the box it came out of', () => {
    const m = model(), hooks = [[0.32, 0.35, 0.1], [0.32, 0.35, -0.1]];
    m.parts.hit(m.point(5, 0, 5), DOWN, 0.1, { off: ['side'], hang: ['board'], hooks: { board: hooks } });
    m.run(6);
    const p = m.parts.parts.get('board'), top = [-0.1, 0.1].map((z) => V(-0.32, 0.3, z).applyMatrix4(p.matrix));
    expect(p.state).toBe('hung');
    expect(p.body.asleep).toBe(true);
    for (const [i, c] of top.entries()) expect(c.distanceTo(V(...hooks[i])) < 0.17 || c.distanceTo(V(...hooks[1 - i])) < 0.17).toBe(true);
    expect(m.parts.where(p).y).toBeLessThan(0.32);
    expect(m.parts.where(p).x - m.root.position.x).toBeGreaterThan(0.25);
  });

  it('sends what would hit a camera close by past it, and leaves the rest alone', () => {
    const lens = [2, 0.2, 0], from = V(0, 0, 0), angle = (v) => Math.abs(Math.atan2(v.z, v.x));
    expect(angle(pastLens(V(2, 1, 0.1), from, lens))).toBeCloseTo(LENS_CLEAR, 5);
    expect(pastLens(V(2, 1, -0.1), from, lens).z).toBeLessThan(0);
    expect(pastLens(V(-1, 2, 0.5), from, lens).toArray()).toEqual([-1, 2, 0.5]);
  });

  it('plays the same way from the same blows, and leaves the physics as it found it', () => {
    const play = () => { const m = model(); m.parts.hit(m.point(0.2, 0.4, 0.1), DOWN, 2); m.run(4); return m; };
    const [a, b] = [play(), play()], places = (m) => [...m.parts.parts.values()].map((p) => p.matrix.toArray());
    expect(places(a)).toEqual(places(b));
    a.parts.dispose();
    expect(a.world.bodies).toHaveLength(0);
    expect(a.world.tethers).toHaveLength(0);
  });

  it('refuses a list that names something the model has not got', () => {
    expect(() => model({ spec: { ...SPEC, fan: { on: 'shell', hold: 1 } } })).toThrow(/fan/);
    expect(() => model({ spec: { ...SPEC, lid: { on: 'roof', hold: 1 } } })).toThrow(/roof/);
  });
});
