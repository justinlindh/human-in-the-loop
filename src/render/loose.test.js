import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { columnBoxes, createLoose } from './loose.js';
import { createPhysics } from './physics.js';
import { createFx } from './fx.js';
import { reset } from './rand.js';

const DT = 1 / 60;
const box = (w, h, d, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d)); m.position.set(x, y + h / 2, z); return m; };

// A desk on legs, and an office with one of them two metres right of the middle.
function desk() {
  const g = new THREE.Group();
  g.add(box(1.2, 0.04, 0.6, 0, 0.56, 0), ...[[-0.55, -0.25], [0.55, -0.25], [-0.55, 0.25], [0.55, 0.25]].map(([x, z]) => box(0.05, 0.56, 0.05, x, 0, z)));
  return g;
}
function room({ low = false } = {}) {
  const parent = new THREE.Group(), obj = desk();
  obj.position.set(2, 0, 0);
  const office = { navVersion: 1, current: { L: { W: 10, D: 8 } }, placed: new Map([['p1', { id: 'p1', itemId: 'desk', level: 1, rot: 0, obj }]]) };
  const set = { low };
  return { office, set, parent, loose: createLoose({ parent, getOffice: () => office, low: () => set.low }) };
}
const run = (loose, s) => { for (let t = 0; t < s; t += DT) loose.update(DT); };
beforeEach(reset);
afterEach(() => vi.unstubAllGlobals());

describe('loose things', () => {
  it('stand furniture in as boxes at the height of its top', () => {
    const boxes = columnBoxes(desk());
    expect(Math.max(...boxes.map((b) => b.max.y))).toBeCloseTo(0.6, 2);
    const area = boxes.filter((b) => Math.abs(b.max.y - 0.6) < 0.02).reduce((sum, b) => sum + (b.max.x - b.min.x) * (b.max.z - b.min.z), 0);
    expect(area).toBeCloseTo(1.2 * 0.6, 1);
  });

  it('come to rest on the desk they are dropped on, even one drawn in a batch, and on the floor beside it', () => {
    const { loose, office } = room();
    office.placed.get('p1').obj.children.forEach((m) => { m.visible = false; });
    loose.toss('mug', [2, 1, 0]);
    loose.toss('mug', [-2, 1, 0]);
    run(loose, 5);
    const low = loose.live.map((p) => Math.min(...p.body.corners.map((c) => c.clone().applyQuaternion(p.body.q).add(p.body.pos).y)));
    expect(low[0]).toBeCloseTo(0.6, 1);
    expect(low[1]).toBeCloseTo(0, 1);
    expect(loose.live.every((p) => p.body.asleep)).toBe(true);
  });

  it('find the furniture already measured, one kind a frame, and as it stands at rest', () => {
    const { loose, office } = room(), root = new THREE.Group(), other = desk();
    other.position.set(-2, 0, 1);
    office.placed.set('p2', { id: 'p2', itemId: 'table', level: 1, rot: 0, obj: other });
    root.add(office.placed.get('p1').obj, other);
    root.position.y = 4;                          // on its way down
    Object.assign(office.current, { root, dropFrom: 5 });
    let reads = 0;
    other.children[0].geometry.attributes.position = new Proxy(other.children[0].geometry.attributes.position, { get: (t, k) => { reads++; const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } });
    loose.update(DT);
    const first = reads;
    loose.update(DT);
    expect(first).toBe(0);
    expect(reads).toBeGreaterThan(0);
    expect(root.position.y).toBe(4);
    const after = reads;
    office.current.landed = true;
    expect(loose.ready()).toBe(true);
    expect(reads).toBe(after);
    expect(Math.max(...loose.solid.map((b) => b.max.y))).toBeCloseTo(0.6, 2);
  });

  it('are not thrown at a camera close by', () => {
    const { loose } = room();
    loose.burst([0, 1, 0], { kinds: ['shard'], n: 30, power: 3, lens: [0, 0.2, 1.4] });
    expect(loose.live.length).toBe(30);
    for (const { body } of loose.live) expect(Math.abs(Math.atan2(body.v.x, body.v.z))).toBeGreaterThan(1);
  });

  it('lie about for a while, then go, and leave nothing drawn', () => {
    const { loose } = room();
    loose.burst([0, 1, 0], { kinds: ['shard', 'chunk', 'sheet'], n: 12 });
    run(loose, 20);
    expect(loose.live.length).toBeGreaterThan(9);
    run(loose, 15);
    expect(loose.live).toHaveLength(0);
    expect(loose.group.children.some((m) => m.visible)).toBe(false);
  });

  it('are off on Low, and go when the office or the quality changes', () => {
    const { loose, set, office } = room({ low: true });
    expect(loose.toss('mug', [0, 1, 0])).toBe(null);
    expect(loose.group.children).toHaveLength(0);
    set.low = false;
    expect(loose.toss('mug', [0, 1, 0])).toBe(loose.live[0]);
    set.low = true;
    loose.update(DT);
    expect(loose.live).toHaveLength(0);
    set.low = false;
    loose.toss('mug', [0, 1, 0]);
    office.current = { L: { W: 14, D: 10 } };
    loose.update(DT);
    expect(loose.live).toHaveLength(0);
  });

  it('stay where they are put until they are shoved off the desk', () => {
    const { loose } = room(), mug = loose.toss('mug', [2, 0.67, 0.2], { spin: [0, 0, 0], turn: [0, 0, 0] });
    run(loose, 1.6);
    expect(mug.body.asleep).toBe(true);
    expect(mug.object.position.y).toBeCloseTo(0.6 + 0.065, 1);
    expect(loose.shove(mug, [0, 1.1, 1.9], [6, 0, 0])).toBe(true);
    run(loose, 4);
    expect(mug.object.position.z).toBeGreaterThan(0.5);
    expect(mug.object.position.y).toBeLessThan(0.1);
    run(loose, 30);
    expect(loose.shove(mug, [0, 1, 0], [0, 0, 0])).toBe(false);
  });

  it('jump off the desks once, when a new office lands', () => {
    const { loose, office } = room();
    office.current.dropFrom = 5;
    loose.update(DT);
    expect(loose.live).toHaveLength(0);
    expect(loose.toss('mug', [0, 1, 0])).toBe(null);
    office.current.landed = true;
    loose.update(DT);
    const n = loose.live.length;
    expect(n).toBeGreaterThan(3);
    expect(loose.live.every((p) => p.body.v.y > 1)).toBe(true);
    loose.update(DT);
    expect(loose.live).toHaveLength(n);
  });

  it('fall to the ground when they go over the open edge, and lie on the slab short of it', () => {
    const { loose } = room();
    const over = [loose.toss('chunk', [0, 1, 3.5], { vel: [0, 1, 4] }), loose.toss('sheet', [4.5, 1, 0], { vel: [6, 1, 0] })], short = loose.toss('mug', [0, 0.2, 4.1], { spin: [0, 0, 0], turn: [0, 0, 0] });
    run(loose, 8);
    for (const p of over) {
      expect(p.object.position.y).toBeLessThan(-0.15);
      expect(p.object.position.y).toBeGreaterThan(-0.35);
      expect(p.body.asleep).toBe(true);
    }
    expect(short.object.position.y).toBeCloseTo(0.05, 1);
  });

  it('draw one unseen piece ahead of time, for a single frame', () => {
    const { loose } = room(), drawn = () => loose.group.children.some((m) => m.visible);
    const frames = Array.from({ length: 8 }, () => { loose.update(DT); return drawn(); });
    expect(frames.filter(Boolean)).toHaveLength(1);
    expect(loose.live).toHaveLength(0);
  });

  it('leave the first confetti drawn once ahead of time, at no size, and then out of sight until it is thrown', () => {
    vi.stubGlobal('document', { createElement: () => ({ style: {} }) });
    const { loose, parent } = room(), fx = createFx({ scene: parent, loose }), papers = () => fx.group.children.filter((c) => c.isInstancedMesh);
    const [paper] = papers();
    expect(paper.visible).toBe(true);
    expect(paper.instanceMatrix.array.every((v) => v === 0)).toBe(true);
    paper.onAfterRender();
    expect(paper.visible).toBe(false);
    fx.confetti(2, 1.2, 0);
    paper.onAfterRender();
    expect(papers()).toHaveLength(1);
    expect(paper.visible).toBe(true);
  });

  it('let confetti fall on when the desk it lies on goes', () => {
    vi.stubGlobal('document', { createElement: () => ({ style: {} }) });
    const { loose, office, parent } = room(), fx = createFx({ scene: parent, loose });
    fx.confetti(2, 1.2, 0, { spread: 0.1, power: 0.2 });
    const heights = () => { const m = fx.group.children.find((c) => c.isInstancedMesh), at = new THREE.Matrix4(); return Array.from({ length: m.count }, (_, i) => { m.getMatrixAt(i, at); return at.elements[13]; }); };
    for (let t = 0; t < 6; t += DT) fx.update(DT);
    expect(heights().filter((y) => y > 0.5).length).toBeGreaterThan(20);
    office.placed.clear();
    office.navVersion++;
    for (let t = 0; t < 4; t += DT) fx.update(DT);
    expect(Math.max(...heights())).toBeLessThan(0.05);
  });

  it('never number more than their kind allows', () => {
    const { loose } = room();
    loose.burst([0, 1, 0], { kinds: ['mug'], n: 40 });
    expect(loose.live).toHaveLength(16);
  });
});

describe('the rigid bodies', () => {
  it('settle on top of what they fell on, whatever their shape and spin', () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const half of [[0.006, 0.006, 0.06], [0.04, 0.045, 0.04], [0.08, 0.003, 0.11], [0.12, 0.1, 0.12]]) for (let i = 0; i < 12; i++) {
      const w = createPhysics(), o = { position: new THREE.Vector3((rnd() - 0.5) * 1.2, 0.9 + rnd() * 0.6, (rnd() - 0.5) * 0.6), quaternion: new THREE.Quaternion(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize() };
      w.setFixed([{ min: new THREE.Vector3(-0.7, 0, -0.35), max: new THREE.Vector3(0.7, 0.6, 0.35) }]);
      const b = w.add(o, { half, vel: [(rnd() - 0.5) * 3, rnd() * 2, (rnd() - 0.5) * 3], spin: [(rnd() - 0.5) * 16, (rnd() - 0.5) * 16, (rnd() - 0.5) * 16] });
      for (let t = 0; t < 8 && !b.asleep; t += DT) w.update(DT);
      const low = Math.min(...b.corners.map((c) => c.clone().applyQuaternion(b.q).add(b.pos).y));
      expect(b.asleep).toBe(true);
      expect(Math.min(Math.abs(low), Math.abs(low - 0.6))).toBeLessThan(0.012);
    }
  });
});
