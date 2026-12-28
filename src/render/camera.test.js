import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCameraRig, panDir } from './camera.js';

describe('panDir', () => {
  it('pans with WASD the same way as the arrows', () => {
    expect(panDir(['w'])).toEqual(panDir(['arrowup']));
    expect(panDir(['a'])).toEqual(panDir(['arrowleft']));
    expect(panDir(['s'])).toEqual(panDir(['arrowdown']));
    expect(panDir(['d'])).toEqual(panDir(['arrowright']));
  });

  it('counts a letter and its arrow once, and opposite keys cancel', () => {
    expect(panDir(['w', 'arrowup'])).toEqual(panDir(['w']));
    expect(panDir(['a', 'arrowright'])).toEqual([0, 0]);
  });

  it('ignores Q, E and other keys', () => {
    expect(panDir(['q', 'e', 'x'])).toEqual([0, 0]);
  });
});

const canvas = { style: {}, addEventListener() {}, removeEventListener() {} };
const box = new THREE.Box3(new THREE.Vector3(-5, 0, -4), new THREE.Vector3(5, 3, 4));

describe('closeUp', () => {
  let rig;
  beforeEach(() => { vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {}); });
  afterEach(() => { rig.dispose(); vi.unstubAllGlobals(); });
  const at = { x: 1, y: 0.6, z: 1 };
  const open = (w, h, zoom) => { rig = createCameraRig(canvas); rig.setBounds(box); rig.resize(w, h); rig.setZoom(zoom); };
  const metrePx = () => 1 / rig.windowAt(rig.zoomGoal).wpp;

  it('takes the zoom asked for on a big window', () => {
    open(1920, 1080, 1);
    rig.closeUp(at, 1.9, 60);
    expect(rig.zoomGoal).toBeCloseTo(1.9);
    expect(rig.goal.x).toBe(1);
  });

  it('never goes further out than the player already is', () => {
    open(1920, 1080, 3);
    rig.closeUp(at, 1.9, 60);
    expect(rig.zoomGoal).toBeCloseTo(3);
  });

  it('comes closer on a phone, until a metre is as tall as asked', () => {
    open(390, 844, 1);
    rig.closeUp(at, 1.9, 60);
    expect(rig.zoomGoal).toBeGreaterThan(1.9);
    expect(metrePx()).toBeCloseTo(60);
  });

  it('is left by the player\'s own zoom without a jump', () => {
    const on = {}, wheel = (deltaY) => on.wheel({ deltaY, preventDefault() {} });
    rig = createCameraRig({ ...canvas, addEventListener: (name, f) => { on[name] = f; } });
    rig.setBounds(box); rig.resize(390, 844);
    rig.closeUp(at, 1.9, 200);
    const there = rig.zoomGoal;
    expect(there).toBeGreaterThan(rig.zoomMax);
    wheel(-100);
    expect(rig.zoomGoal).toBeCloseTo(there);
    wheel(20);
    expect(rig.zoomGoal).toBeLessThan(there);
    expect(rig.zoomGoal).toBeGreaterThan(there * 0.95);
    for (let i = 0; i < 20; i++) wheel(100);
    for (let i = 0; i < 40; i++) wheel(-100);
    expect(rig.zoomGoal).toBeCloseTo(rig.zoomMax);
  });

  it('shows whoever stands at the piece, but not somebody past the edge or under a panel', () => {
    open(1920, 1080, 1);
    rig.closeUp(at, 1.9, 60);
    expect(rig.shows({ x: 1, z: 1 })).toBe(true);
    expect(rig.shows({ x: 40, z: 1 })).toBe(false);
    expect(rig.shows({ x: 1, z: 40 })).toBe(false);
    const panel = { left: 700, right: 1200, top: 300, bottom: 800, width: 500, height: 500 };
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0 });
    vi.stubGlobal('document', { querySelectorAll: () => [{ getBoundingClientRect: () => panel }] });
    expect(rig.shows({ x: 1, z: 1 })).toBe(false);
    delete canvas.getBoundingClientRect;
  });

  it('goes past the player\'s closest zoom only for the size asked for', () => {
    open(390, 844, 1);
    rig.closeUp(at, 100, 0);
    expect(rig.zoomGoal).toBe(rig.zoomMax);
    rig.closeUp(at, 1.9, 200);
    expect(rig.zoomGoal).toBeGreaterThan(rig.zoomMax);
    expect(metrePx()).toBeCloseTo(200);
  });
});

describe('setInset', () => {
  const SIDES = ['left', 'right', 'top', 'bottom'];
  let rig;
  beforeEach(() => { vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {}); });
  afterEach(() => { rig.dispose(); vi.unstubAllGlobals(); });
  const open = (w, h) => { rig = createCameraRig(canvas); rig.setBounds(box); rig.resize(w, h); rig.update(0); };
  // The office's edges on screen, in CSS px.
  const onScreen = (w, h) => {
    rig.camera.updateMatrixWorld();
    const r = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }, v = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? 5 : -5, i & 2 ? 3 : 0, i & 4 ? 4 : -4).project(rig.camera);
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
      r.left = Math.min(r.left, x); r.right = Math.max(r.right, x); r.top = Math.min(r.top, y); r.bottom = Math.max(r.bottom, y);
    }
    return r;
  };

  it('frames the office beside a card on a desktop, and above one on a phone', () => {
    open(1440, 900);
    rig.setInset({ right: 620 }, { instant: true }); rig.update(0);
    let r = onScreen(1440, 900);
    expect(r.right).toBeLessThanOrEqual(1440 - 620);
    expect(r.left).toBeGreaterThanOrEqual(0);
    open(390, 844);
    rig.setInset({ bottom: 480 }, { instant: true }); rig.update(0);
    // The sharp band of the picture goes with it.
    expect(rig.focusLine).toBeGreaterThan(0.7);
    const hud = onScreen(390, 844);
    expect(hud.bottom).toBeLessThanOrEqual(844 - 480);
    expect(hud.top).toBeGreaterThanOrEqual(0);
    // Without the HUD's bands it fills the width a phone has.
    rig.setInset({ bottom: 480 }, { instant: true, hud: false }); rig.update(0);
    r = onScreen(390, 844);
    expect(r.right - r.left).toBeGreaterThan((hud.right - hud.left) * 1.3);
    expect(r.bottom).toBeLessThanOrEqual(844 - 480);
    expect(r.left).toBeGreaterThanOrEqual(0);
    expect(r.right).toBeLessThanOrEqual(390);
  });

  it('glides unless told to cut, and all 0 gives back the framing with no card', () => {
    open(1440, 900);
    const plain = onScreen(1440, 900);
    expect(rig.focusLine).toBe(0.5);
    rig.setInset({ right: 620 });
    rig.update(1 / 30);
    expect(onScreen(1440, 900).right).toBeLessThan(plain.right);
    expect(onScreen(1440, 900).right).toBeGreaterThan(1440 - 620);
    for (let i = 0; i < 150; i++) rig.update(1 / 30);
    expect(onScreen(1440, 900).right).toBeLessThanOrEqual(1440 - 620 + 0.5);
    rig.setInset({}, { instant: true }); rig.update(0);
    for (const k of SIDES) expect(onScreen(1440, 900)[k]).toBeCloseTo(plain[k], 3);
  });

  it('keeps the strips through a resize', () => {
    open(1440, 900);
    rig.setInset({ right: 620 }, { instant: true });
    rig.resize(1280, 720); rig.update(0);
    expect(onScreen(1280, 720).right).toBeLessThanOrEqual(1280 - 620);
  });
});
