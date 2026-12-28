import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCameraRig } from './camera.js';
import { createGoTo } from './go-to.js';

const box = new THREE.Box3(new THREE.Vector3(-8, 0, -7), new THREE.Vector3(8, 3, 7));
const WINDOWS = [['a desktop', 1280, 720], ['an upright phone', 390, 844], ['a phone on its side', 844, 390]];

describe('going to a person', () => {
  let rig, goTo, on, panels, where;
  beforeEach(() => {
    panels = []; on = {}; where = { x: 2, z: 1 };
    vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
    vi.stubGlobal('document', { querySelectorAll: (which) => panels.filter((p) => !p.label || !which.includes(':not(.hud-label)')).map((p) => ({ getBoundingClientRect: () => ({ ...p, width: p.right - p.left, height: p.bottom - p.top }) })) });
  });
  afterEach(() => { rig.dispose(); vi.unstubAllGlobals(); });

  const open = (w, h, zoom) => {
    const canvas = { style: {}, addEventListener: (name, f) => { on[name] = f; }, removeEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
    rig = createCameraRig(canvas); rig.setBounds(box); rig.resize(w, h); rig.setZoom(zoom); rig.update(0);
    goTo = createGoTo(rig, (id) => (id === 7 ? where : null));
  };
  const run = (seconds) => { for (let t = 0; t < seconds; t += 1 / 30) { rig.update(1 / 30); goTo.step(1 / 30); } };
  // Where a height above them shows, in CSS px.
  const shown = (w, h, y = 0.6) => {
    rig.camera.updateMatrixWorld();
    const v = new THREE.Vector3(where.x, y, where.z).project(rig.camera);
    return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h };
  };
  const metrePx = () => 1 / rig.windowAt(rig.zoom).wpp;

  for (const [name, w, h] of WINDOWS) {
    it(`shows them large enough on ${name}, and never further off than before`, () => {
      open(w, h, 1); goTo.go(7); run(2);
      expect(metrePx()).toBeGreaterThan(51);
      const near = rig.zoomGoal * 1.2;
      rig.setZoom(near); goTo.go(7); run(2);
      expect(rig.zoom).toBeGreaterThan(Math.min(near, rig.zoomMax) - 0.01);
      expect(metrePx()).toBeGreaterThan(51);
    });
  }

  it('puts them above the panel that opens over the bottom of a phone', () => {
    open(390, 844, 1); goTo.go(7);
    panels = [{ left: 0, right: 390, top: 0, bottom: 60 }, { left: 0, right: 390, top: 320, bottom: 844 }];
    run(3);
    const feet = shown(390, 844, 0), head = shown(390, 844, 1.1);
    expect(feet.y).toBeLessThan(320);
    expect(head.y).toBeGreaterThan(60);
    expect(feet.x).toBeGreaterThan(40);
    expect(feet.x).toBeLessThan(350);
  });

  it('waits for a chat that covers the whole phone, then puts them above their panel', () => {
    open(390, 844, 1); goTo.go(7);
    panels = [{ left: 0, right: 390, top: 0, bottom: 844 }];
    run(30);
    panels = [{ left: 0, right: 390, top: 0, bottom: 60 }, { left: 0, right: 390, top: 320, bottom: 844 }];
    run(3);
    expect(shown(390, 844, 0).y).toBeLessThan(320);
    expect(shown(390, 844, 1.1).y).toBeGreaterThan(60);
  });

  it('keeps them whole inside a phone on its side, whatever little is free', () => {
    open(844, 390, 1); goTo.go(7);
    panels = [{ left: 0, right: 844, top: 30, bottom: 390 }];
    run(3);
    expect(shown(844, 390, 1.1).y).toBeGreaterThan(0);
    expect(shown(844, 390, 0).y).toBeLessThan(390);
  });

  it('takes no notice of the labels over the desks', () => {
    open(844, 390, 1); goTo.go(7);
    panels = [{ left: 300, right: 540, top: 120, bottom: 260, label: true }];
    run(3);
    const { home } = rig.windowAt(rig.zoom), at = shown(844, 390);
    expect(at.x).toBeCloseTo(home.x, 0);
    expect(at.y).toBeCloseTo(home.y, 0);
  });

  it('leaves the view alone where no panel is in the way', () => {
    open(1280, 720, 1); goTo.go(7);
    panels = [{ left: 900, right: 1280, top: 80, bottom: 700 }];
    run(3);
    const { home } = rig.windowAt(rig.zoom), at = shown(1280, 720);
    expect(at.x).toBeCloseTo(home.x, 0);
    expect(at.y).toBeCloseTo(home.y, 0);
  });

  it('lets go once the player moves the camera', () => {
    open(390, 844, 1); goTo.go(7); run(0.2);
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 50);
    on.wheel({ deltaY: 100, preventDefault() {} });
    const goal = rig.goal;
    panels = [{ left: 0, right: 390, top: 320, bottom: 844 }];
    run(1);
    expect(rig.goal).toEqual(goal);
    vi.restoreAllMocks();
  });

  it('leaves the camera to whatever it is asked to show next', () => {
    open(390, 844, 1); goTo.go(7);
    panels = [{ left: 0, right: 390, top: 0, bottom: 844 }];
    run(1);
    goTo.stop(); rig.closeUp({ x: -3, y: 0.6, z: -2 }, 1.9, 60);
    const goal = rig.goal;
    panels = [];
    run(2);
    expect(rig.goal).toEqual(goal);
  });

  it('does nothing for somebody who is not in the office', () => {
    open(1280, 720, 1);
    const goal = rig.goal, zoom = rig.zoomGoal;
    goTo.go(99); run(1);
    expect(rig.goal).toEqual(goal);
    expect(rig.zoomGoal).toBe(zoom);
  });
});
