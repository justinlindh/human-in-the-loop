import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { createFridges, fridgeModel, signStage, swingsWide, FRIDGE_S } from './fridge.js';
import { hidesSomeone } from './see-through.js';

const PARTS = ['fridge_door', 'fridge_handle', 'fridge_lunch', 'fridge_iou'];
function placed(id, { x = 0, z = 0, w = 1, h = 1, rotY = 0, itemId = 'fridge' } = {}) {
  const obj = new THREE.Group();
  for (const name of PARTS) { const o = new THREE.Object3D(); o.name = name; obj.add(o); }
  obj.userData.fit = new THREE.Matrix4();
  return { id, itemId, obj, target: { x, z, w, h, rotY } };
}
const officeOf = (...items) => ({ placed: new Map(items.map((e) => [e.id, e])), current: { L: { W: 12, D: 12 }, columns: [] } });

describe('the fridge', () => {
  let heard, lit, oldWindow;
  beforeEach(() => {
    heard = []; lit = [];
    oldWindow = globalThis.window;
    const w = new EventTarget();
    w.addEventListener('hitl:fridge', (e) => heard.push(e.detail.open));
    globalThis.window = w;
  });
  afterEach(() => { if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow; });

  const visitor = () => ({ id: 'a', pos: new THREE.Vector3(), char: { setAnim() {}, express() {}, setHeld(o) { this.held = o; } } });
  // Somebody at the fridge for `seconds`, stopped short if the visit is over.
  function visit(fridges, e, seconds, tp = { goal: {} }, r = visitor()) {
    let on = true;
    for (let t = 0; t < seconds && on; t += 1 / 30) { on = fridges.tick(r, 1 / 30, tp, e); fridges.update(1 / 30); }
    return { on, r, tp };
  }
  const settle = (fridges, seconds = 2) => { for (let t = 0; t < seconds; t += 1 / 30) fridges.update(1 / 30); };
  const make = (...items) => { const office = officeOf(...items); return { office, fridges: createFridges({ office, lamp: (p) => lit.push(!!p) }) }; };

  it('has a look for each stretch of the years', () => {
    expect(['preinternet', 'dotcom', 'web2', 'agents', 'plateau'].map(fridgeModel)).toEqual(['fridge_old', 'fridge_old', 'fridge_white', 'fridge_smart', 'fridge_smart']);
  });

  it('opens once and shuts once in a visit, and gives the lamp back', () => {
    const e = placed('f'), { fridges } = make(e);
    const v = visit(fridges, e, 5);
    expect([v.on, heard, lit.at(-1)]).toEqual([true, [true], true]);
    expect(visit(fridges, e, FRIDGE_S.visit, v.tp, v.r).on).toBe(false);
    settle(fridges);
    expect([heard, lit.at(-1), fridges.debug[0].ajar]).toEqual([[true, false], false, 0]);
  });

  it('shuts when whoever had it open goes off', () => {
    const e = placed('f'), { fridges } = make(e);
    visit(fridges, e, 4);
    fridges.release(() => false);
    settle(fridges);
    expect([heard, lit.at(-1), fridges.debug[0].ajar]).toEqual([[true, false], false, 0]);
  });

  it('is told shut, and dark, when it is sold while open', () => {
    const e = placed('f'), { office, fridges } = make(e);
    visit(fridges, e, 4);
    office.placed.delete('f');
    settle(fridges);
    expect([heard, lit.at(-1)]).toEqual([[true, false], false]);
  });

  it('shows the lunch, or the note in its place, and nothing at all once see-through', () => {
    const e = placed('f'), { fridges } = make(e);
    const seen = () => ['fridge_lunch', 'fridge_iou'].map((n) => e.obj.getObjectByName(n).visible);
    visit(fridges, e, 4);
    expect(seen()).toEqual([true, false]);
    fridges.release(() => false);
    settle(fridges);
    visit(fridges, e, 4, { goal: {}, gone: true });
    expect(seen()).toEqual([false, true]);
    e.panel = { whole: false };
    fridges.update(1 / 30);
    expect(seen()).toEqual([false, false]);
  });

  it('counts its open door as something that can hide whoever is looking in, from one of the four sides', () => {
    const e = placed('f'), { fridges } = make(e);
    e.obj.getObjectByName('fridge_door').add(new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.1, 0.05).translate(0, 0.65, 0.28)));
    e.panel = { whole: true };
    const { r } = visit(fridges, e, 4);
    const from = (x, z) => {
      const c = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 200);
      c.position.set(x * 20, 16, z * 20);
      c.lookAt(0, 0, 0);
      c.updateMatrixWorld(true);
      return c;
    };
    const { leaf } = e.panel;
    expect([[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, z]) => hidesSomeone(leaf.box, leaf, from(x, z), [r.pos]))).toEqual([false, false, true, false]);
    fridges.release(() => false);
    settle(fridges);
    expect(e.panel.leaf).toBe(null);
  });

  it('swings wide with room beside it, and straight out beside furniture, a wall or a pillar', () => {
    const e = placed('f'), office = officeOf(e);
    expect(swingsWide(office, e)).toBe(true);
    office.placed.set('p', placed('p', { x: 1, itemId: 'plant' }));      // beside the handle
    expect(swingsWide(office, e)).toBe(true);
    office.placed.set('q', placed('q', { x: -1, z: 1, itemId: 'plant' }));
    expect(swingsWide(office, e)).toBe(false);
    office.placed.delete('q');
    office.current.columns = [{ x: -1.2, z: 0.2 }];
    expect(swingsWide(office, e)).toBe(false);
    office.current.columns = [];
    e.target.x = -5.5;
    expect(swingsWide(office, e)).toBe(false);
  });

  it('keeps the swing it started with while the door is open', () => {
    const e = placed('f'), { office, fridges } = make(e);
    visit(fridges, e, 3);
    office.placed.set('p', placed('p', { x: -1, itemId: 'plant' }));
    visit(fridges, e, 1);
    expect(fridges.debug[0].wide).toBe(true);
  });
});

describe('the sign on it', () => {
  const at = (step) => signStage({ flags: { talk: { jokes: { joke_fridge_sign: { step } } } } });
  it('follows the joke, from a bare door to the tape left behind', () => {
    expect([0, 1, 2, 3, 4].map(at)).toEqual([-1, 0, 1, 2, 3]);
  });
  it('is the first one in a game without the joke', () => {
    expect([signStage(null), signStage({ flags: {} })]).toEqual([0, 0]);
  });
});
