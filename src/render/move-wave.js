// A company moves in: while the camera comes in over the desks (swoop.js MOVE), the furniture it brought
// goes up in a wave, from the back of the room to the front, so the nearest lands as the camera arrives.
//
// It is only a look, over before the close-up is: the real pieces are in their places, out of sight, and
// stand-ins cut from the same models (assemble.js) play there. A part that several pieces have in common is
// drawn once for all of them. Everybody is at their desk from the start, so chairs and mats are there too,
// and nothing swings or drops far: a desk goes up between its person's hands and the next desk.
//
// createMoveWave({ getOffice, playing }) ->
//   begin(yaw, taken)  the office is on its way down and its furniture is placed. yaw: the view it is seen
//                 from; taken: the ids of the desks somebody has.
//   update(dt)    before the office's own update.
//   on            whether it plays.
//   playing()     asked each frame: whether the close-up still runs, on a setting that shows the wave.
//                 When it doesn't, the real furniture is there at once, however far the wave got.
import * as THREE from 'three';
import { KITS, LIVE, dress, hold, letGo, putPart, ready, stepAt } from './assemble.js';
import { kindOf } from './office.js';
import { MOVE } from './swoop.js';

const FIRST_S = 3.1, SPREAD_S = 0.75;  // when the first piece starts, and how much later the last one does
const RATE = 1.6;                      // how much faster than a bought one a piece goes up
const LOOK_S = MOVE.fall - 0.1;        // the office comes into view just after this: chairs have to be there
const BUDGET_MS = 2;                   // spent in a frame on cutting parts, until then
const drop = (step, y) => ({ at: step.at, s: step.s, from: [0, y, 0] });
const { desk: { steps: D }, bookshelf } = KITS;
// All of a desk comes straight down. top: from how high its top does, and what lies on it.
const deskSteps = (top) => ({ ...D, legs: drop(D.legs, 0.3), drawers: drop(D.drawers, 0.3), top: drop(D.top, top), screen: drop(D.screen, 0.35), keys: drop(D.keys, top), chair: null, mat: null });
const STEPS = {
  desk: deskSteps(0.35),
  taken: deskSteps(0.09),   // from under the chin of whoever sits there
  bookshelf: bookshelf.steps,
};
const lastOf = (steps) => Math.max(...Object.values(steps).map((s) => (s ? s.at + s.s : 0)));

export function createMoveWave({ getOffice, playing }) {
  let run = null;   // { office, t, pieces, todo, group, draws }

  function begin(yaw, taken) {
    finish();
    const office = getOffice(), front = (e) => e.target.x * Math.sin(yaw) + e.target.z * Math.cos(yaw), stepsOf = (e) => STEPS[taken.has(e.id) ? 'taken' : kindOf(e.itemId)];
    const pieces = [...office.placed.values()].filter((e) => e.target && stepsOf(e)).sort((a, b) => front(a) - front(b))
      .map((e, i, all) => ({ id: e.id, obj: e.obj, steps: stepsOf(e), at: FIRST_S + (SPREAD_S * i) / Math.max(1, all.length - 1), kit: null, materials: null, up: false }));
    if (!pieces.length || !playing()) return;
    run = { office: office.current, t: 0, pieces, group: null, draws: [], todo: pieces.map((p) => ready(() => office.unmerged(p.id), (kit, materials) => { hold(kit); Object.assign(p, { kit, materials }); })) };
    office.setWaiting(pieces.map((p) => p.id));
  }

  // One mesh for each geometry, material and way of drawing it, however many pieces have it.
  function draw() {
    const group = run.group = new THREE.Group(), same = new Map();
    group.name = 'move_wave';
    for (const p of run.pieces) {
      p.obj.updateMatrix();
      for (const [name, part] of Object.entries(p.kit.parts)) for (const m of part.meshes) {
        const material = p.materials[m.material], key = m.own ? `${p.id}|${m.own}` : [m.shared, material.uuid, m.castShadow, m.receiveShadow, m.renderOrder].join('|');
        if (!same.has(key)) same.set(key, { from: m, material, at: [] });
        same.get(key).at.push({ p, name, step: p.steps[name], foot: part.foot });
      }
    }
    for (const { from, material, at } of same.values()) {
      const own = from.own && at[0].p, mesh = dress(own ? new THREE.Mesh(from.geometry, material) : new THREE.InstancedMesh(from.geometry, material, at.length), from);
      mesh.name = `wave_${at[0].name}`;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;   // its box would have to follow every part
      mesh.userData.dynamic = true;
      group.add(mesh);
      run.draws.push({ mesh, own, name: from.own, matrix: from.matrix, at });
    }
    getOffice().floorGroup.add(group);
  }

  const part = new THREE.Object3D(), m4 = new THREE.Matrix4(), NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);
  // Where one part of one piece is now, in the room.
  function placeOf({ p, step, foot }) {
    if (p.gone) return NOWHERE;
    if (!step) return p.obj.matrix;
    const at = stepAt(step, (run.t - p.at) * RATE);
    if (!at) return NOWHERE;
    putPart(part, step, at, foot);
    part.updateMatrix();
    return m4.multiplyMatrices(p.obj.matrix, part.matrix);
  }
  function pose() {
    for (const { mesh, own, name, matrix, at } of run.draws) {
      if (own) {
        mesh.matrix.multiplyMatrices(placeOf(at[0]), matrix);
        mesh.visible = mesh.matrix.elements[0] !== 0 || mesh.matrix.elements[2] !== 0;
        mesh.material = LIVE[name](own.obj.userData).material;
        mesh.matrixWorldNeedsUpdate = true;
      } else {
        at.forEach((a, i) => mesh.setMatrixAt(i, placeOf(a)));
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  function finish() {
    if (!run) return;
    const { group, draws, pieces, office } = run;
    run = null;
    group?.removeFromParent();
    for (const { mesh } of draws) if (mesh.isInstancedMesh) mesh.dispose();
    for (const p of pieces) if (p.kit) letGo(p.kit);
    if (getOffice()?.current === office) getOffice().setWaiting([]);
  }

  function update(dt) {
    if (!run) return;
    const office = getOffice();
    run.t += dt;
    if (!playing() || office?.current !== run.office || run.t > MOVE.seconds + 1) { finish(); return; }
    if (!run.group) {
      const until = performance.now() + BUDGET_MS, now = run.t >= LOOK_S;
      while (run.todo.length && (now || performance.now() < until)) run.todo.unshift(...run.todo.shift()());
      if (run.todo.length) return;
      draw();
    }
    // The finished furniture is merged while the wave plays, and drawn, so uploaded, before it shows.
    if (!run.merging && run.t >= MOVE.land + 0.1) { run.merging = true; office.mergeWaiting(); }
    for (const p of run.pieces) {
      // Sold, or built anew by something else that needs it: that one is no longer the wave's.
      if (!p.gone && (office.placed.get(p.id)?.obj !== p.obj || p.obj.visible)) { p.gone = true; office.stand(p.id); }
      if (!p.up && (run.t - p.at) * RATE >= lastOf(p.steps)) { p.up = true; office.stand(p.id); }
    }
    pose();
  }

  return {
    begin, update,
    get on() { return !!run; },
    // Checks: how far it is, and which pieces stand.
    get debug() { return run && { t: +run.t.toFixed(3), up: run.pieces.filter((p) => p.up).length, of: run.pieces.length, draws: run.draws.length }; },
  };
}
