import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { TREE_BEATS as B, TREE_POPS as POPS, TREE_SHOT as SHOT } from './ambition-beats.js';
import { HEADS, foldNeck, sagAt, turnsFor } from './ambition-tree.js';
import { sidesOf, treeShot } from './swoop.js';

describe("the treehouse's times", () => {
  it('fills the house faster and faster, and is still before the founder comes out on top', () => {
    expect(Object.values(B)).toEqual(Object.values(B).toSorted((a, b) => a - b));
    const gaps = POPS.slice(1).map((t, i) => t - POPS[i]);
    expect(gaps).toEqual(gaps.toSorted((a, b) => b - a));
    expect(POPS.at(-1)).toBeLessThan(B.creak);
    expect(B.top - B.hush).toBeGreaterThan(0.6);
  });
  it('has the camera at the windows before they fill, and cuts as the house creaks', () => {
    expect(SHOT.in).toBeLessThan(POPS[0]);
    expect(SHOT.cut).toBe(B.creak);
    expect(SHOT.wide).toBeLessThan(B.settled);
    expect(SHOT.settle).toBe(B.settled);
  });
  it('sags once they are all in, stays down through the hush, and never lifts off', () => {
    const turns = turnsFor(HEADS);
    expect(Math.abs(sagAt(1, turns))).toBeLessThan(0.001);
    for (let t = B.hush; t < B.top; t += 0.02) expect(sagAt(t, turns)).toBeGreaterThan(0.05);
    for (let t = 0; t < B.settled + 5; t += 0.02) { expect(sagAt(t, turns)).toBeLessThan(0.16); expect(sagAt(t, turns)).toBeGreaterThan(-0.05); }
  });
});

describe('whose turn it is', () => {
  it('gives everybody one place to stay when there are enough of them', () => {
    const turns = turnsFor(HEADS);
    expect(turns.map((q) => q.who)).toEqual(POPS.map((_, i) => i));
    expect(turns.every((q) => q.until === Infinity)).toBe(true);
  });
  it.each([1, 2, 3, 5])('has %i of them turn up in one place after another, never in two at once', (n) => {
    const turns = turnsFor(n);
    expect(turns.length).toBeGreaterThan(n);
    for (let who = 0; who < n; who++) {
      const own = turns.filter((q) => q.who === who);
      own.forEach((q, i) => {
        expect(q.until - q.t).toBeGreaterThanOrEqual(0.28);
        if (own[i + 1]) expect(own[i + 1].t).toBeGreaterThan(q.until + 0.15);
      });
      expect(own.at(-1).until).toBe(Infinity);
    }
  });
  it('manages without anybody', () => { expect(turnsFor(0)).toEqual([]); });
});

describe('a head without its neck', () => {
  it('has a round chin, and keeps what is further out', () => {
    // A neck from -3 to 2 cm, the chin it widens into, and a braid beside it.
    const ring = (y, r, n = 12) => Array.from({ length: n }, (_, i) => [Math.cos((i * 2 * Math.PI) / n) * r, y, Math.sin((i * 2 * Math.PI) / n) * r]);
    const points = [...ring(-0.03, 0.06), ...ring(0.01, 0.07), ...ring(0.04, 0.13), ...ring(0.1, 0.2), [0.2, -0.1, 0]].flat();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(points.map(() => 0), 3));
    foldNeck(g);
    const at = (i) => new THREE.Vector3().fromBufferAttribute(g.attributes.position, i);
    for (let i = 0; i < 36; i++) { expect(at(i).y).toBeGreaterThan(0.02); expect(at(i).y).toBeLessThan(0.046); }
    expect(Math.hypot(at(0).x, at(0).z)).toBeLessThan(0.001);
    expect(at(40).y).toBeCloseTo(0.1, 6);
    expect(at(48).toArray()).toEqual([expect.closeTo(0.2, 6), expect.closeTo(-0.1, 6), 0]);
  });
});

describe("the treehouse's close camera", () => {
  const at = { x: 3, z: -2, yaw: 0 }, star = { side: 0.95, deep: 1.35 };
  const see = (k, aspect = 16 / 9) => {
    const cam = new THREE.PerspectiveCamera(k.fov, aspect, 0.05, 50);
    cam.position.set(...k.pos); cam.lookAt(...k.look); cam.updateMatrixWorld();
    return (x, y, z) => new THREE.Vector3(at.x + x, y, at.z + z).project(cam);
  };
  const views = [0, 0.3, Math.PI / 4, 1.2, 2.5, -2].flatMap((yaw) => [0, Math.PI / 2].map((house) => [yaw, house]));

  it.each(views)('from %d, with the house turned by %d, sees two sides of it, and all of it at the end', (yaw, house) => {
    const { keys } = treeShot({ at: { ...at, yaw: house }, yaw, layout: { star } }), { a, b, view } = sidesOf(yaw, house);
    expect(Math.cos(a - view)).toBeGreaterThan(0.7);
    expect(Math.cos(b - view)).toBeGreaterThan(0.45);
    expect(Math.cos(view - yaw)).toBeGreaterThan(0.8);
    const last = see(keys.find((k) => k.t === SHOT.settle));
    // Everything that has to be seen is above the ending and under the game's bar: from the heads under the deck
    // to the founder on top.
    for (const [x, y, z] of [[0, 3.4, 0], [0, 1.05, 0], [0.8, 1.6, 0], [-0.8, 1.6, 0]]) {
      const p = last(x, y, z);
      expect(Math.abs(p.x)).toBeLessThan(0.6);
      expect(p.y).toBeLessThan(0.74);
      expect(p.y).toBeGreaterThan(-1 / 3);
    }
    // On a phone held upright too, from side to side.
    const phone = see(keys.find((k) => k.t === SHOT.settle), 9 / 19.5);
    for (const x of [-0.75, 0.75]) expect(Math.abs(phone(x * Math.cos(view), 1.6, -x * Math.sin(view)).x)).toBeLessThan(1);
  });
  it('cuts once, and looks for another way when something is in it', () => {
    const { keys, tidy } = treeShot({ at, yaw: 0.7, layout: { star } });
    expect(keys.filter((k) => k.cut).map((k) => k.t)).toEqual([SHOT.cut]);
    expect(tidy).toBeGreaterThan(0);
    keys.slice(1).forEach((k, i) => expect(k.t).toBeGreaterThan(keys[i].t));
    const near = (p) => Math.hypot(p[0] - keys[1].pos[0], p[2] - keys[1].pos[2]) < 0.2;
    expect(treeShot({ at, yaw: 0.7, layout: { star }, ok: (p) => !near(p) })).not.toBe(null);
    expect(treeShot({ at, yaw: 0.7, layout: { star }, ok: () => false })).toBe(null);
  });
});

// Real people's heads in the real model, on the studio engine.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const THREE = await import('three'), S = made ?? state;
  const { createTreeScene } = await at('src/render/ambition-tree.js'), { createCharacter } = await at('src/render/character.js'), { ROLE_COLORS } = await at('src/render/palette.js');
  const { loadModels, getModel } = await at('src/render/models.js');
  await loadModels(['ambition_tree']);
  const rec = (staff) => ({ staff, id: staff.id, temp: {}, char: { express() {} } }), out = { runs: [] }, v = new THREE.Vector3();
  // The points of a head as it is drawn, and how deep two of them are in each other along the line between them.
  const points = (root) => { const p = []; root.updateMatrixWorld(true); root.traverse((o) => { if (o.userData.part !== 'head') return; const a = o.geometry.attributes.position; for (let i = 0; i < a.count; i += 3) p.push(o.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(o.matrixWorld)); }); return p; };
  const mid = (p) => new THREE.Box3().setFromPoints(p).getCenter(new THREE.Vector3());
  const deep = (p, q) => { const d = mid(q).sub(mid(p)).normalize(); return Math.max(...p.map((x) => x.dot(d))) - Math.min(...q.map((x) => x.dot(d))); };
  for (const [first, yaw, house] of [[1, 0.78, 0], [8, 2.2, 0], [14, -1.9, Math.PI / 2], [3, 0.1, 0]]) {
    const model = getModel('ambition_tree'), parts = {};
    model.traverse((o) => { if (o.name) parts[o.name] = o; });
    const scene = createTreeScene({ parent: R.scene, copy: (r) => createCharacter(r.staff.appearance, ROLE_COLORS[r.staff.role], { role: r.staff.role, seed: r.id }) });
    const run = { t: 0, at: { x: 0, z: 0, yaw: house }, parts, yaw, flip: 1, star: rec(S.staff[0]), watchers: [], extras: S.staff.slice(first, first + 9).map(rec), done: {}, filmed: true, away: new Set(), say() {}, beat() {}, cheer() {}, openUp() {}, burst() {}, point: () => ({ x: 0, z: 0 }), hide(r) { run.away.add(r); } };
    scene.start(run);
    const to = (t) => { while (run.t < t) { run.t += 1 / 30; scene.step(run, 1 / 30); } };
    const one = { yaw, early: 0, touch: 0, who: null, wood: 0 };
    to(1.2); one.early = scene.heads.length + run.away.size;
    for (const t of [4.3, 5.6, 6.4, 7.5]) {
      to(t);
      const heads = scene.heads.map((h) => ({ who: h.who, p: points(h.root) }));
      one[t] = heads.filter((h) => Number.isFinite(h.p[0].x)).length;
      const top = heads.find((h) => h.who === 'top');
      if (top) one.top = +(Math.min(...top.p.map((x) => x.y)) - Math.max(...heads.filter((h) => h !== top).map((h) => mid(h.p).y))).toFixed(2);
      heads.forEach((a, i) => heads.slice(i + 1).forEach((b) => { const d = deep(a.p, b.p); if (d > one.touch) { one.touch = +d.toFixed(3); one.who = [a.who, b.who, t]; } }));
      // A wall is 5 cm thick from 0.44 m out, with an opening 0.52 m wide between 1.395 and 1.945 m up.
      for (const { who, p } of heads.slice(0, 4)) for (const x of p) {
        for (const k of [0, 1, 2, 3]) {
          const a = house + (k * Math.PI) / 2, far = x.x * Math.sin(a) + x.z * Math.cos(a), along = Math.abs(x.x * Math.cos(a) - x.z * Math.sin(a));
          if (far < 0.44 || far > 0.49 || along > 0.49 || x.y < 1.25 || x.y > 2) continue;
          const in_ = Math.max(along - 0.26, 1.395 - x.y);
          if (in_ > one.wood) { one.wood = in_; one.in = [who, t, +far.toFixed(3), +along.toFixed(3), +x.y.toFixed(3)]; }
        }
      }
    }
    one.hidden = run.away.size;
    out.runs.push(one);
    scene.end(run);
    one.left = (() => { let n = 0; R.scene.traverse((o) => { if (o.name === 'ambition_heads') n++; }); return n; })();
    // Pressed away at the very start, the last picture stands complete all the same.
    Object.assign(run, { t: 0.1, done: {} });
    scene.start(run); scene.settle(run);
    one.skipped = scene.heads.length;
    scene.end(run); scene.dispose();
  }
  console.log('OUT' + JSON.stringify(out));
  process.exit(0);`;
}

describe('the heads in the house', () => {
  let runs;
  beforeAll(() => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 170000, maxBuffer: 1 << 24 });
    const line = r.stdout.split('\n').find((l) => l.startsWith('OUT'));
    if (!line) throw new Error((r.stderr || r.stdout).slice(-2000));
    ({ runs } = JSON.parse(line.slice(3)));
  }, 180000);

  it('are nine, and the founder on top in the end', () => {
    for (const q of runs) expect(q).toMatchObject({ early: 0, 4.3: 9, 5.6: 9, 6.4: 10, 7.5: 10, skipped: 10, hidden: 10, left: 0 });
    for (const q of runs) expect(q.top, 'the founder is above everybody').toBeGreaterThan(0.1);
  });
  it('are not in each other, hair and all, nor in the wood of a window', () => {
    for (const q of runs) {
      expect(q.touch, JSON.stringify(q)).toBeLessThan(0.04);
      expect(q.wood, JSON.stringify(q)).toBeLessThan(0.02);
    }
  });
});
