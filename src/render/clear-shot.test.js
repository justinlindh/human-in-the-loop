import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCameraRig } from './camera.js';
import { clearShot } from './clear-shot.js';
import { createMomentCamera } from './momentcam.js';

const PHONE = { w: 390, h: 844, home: { x: 190, y: 426 }, size: { w: 190, h: 140 } };
const card = { left: 8, right: 382, top: 230, bottom: 410 }, bar = { left: 8, right: 382, top: 780, bottom: 836 };

describe('clearShot', () => {
  it('stays home when nothing is in the way there', () => {
    expect(clearShot({ ...PHONE, panels: [bar] })).toEqual(PHONE.home);
  });

  it('goes just clear of a card, and no further', () => {
    const c = clearShot({ ...PHONE, panels: [card, bar] });
    expect(c.x).toBe(PHONE.home.x);
    expect(c.y - PHONE.size.h / 2).toBeGreaterThanOrEqual(card.bottom);
    expect(c.y - PHONE.size.h / 2).toBeLessThan(card.bottom + 40);
  });

  it('stays where it is once the card has gone, and moves when another covers it', () => {
    const now = clearShot({ ...PHONE, panels: [card, bar] });
    expect(clearShot({ ...PHONE, panels: [bar], now })).toBe(now);
    expect(clearShot({ ...PHONE, panels: [{ ...card, bottom: 560 }, bar], now }).y).toBeGreaterThan(now.y);
  });

  it('takes the biggest gap when none has room, and home when there is none', () => {
    const c = clearShot({ w: 844, h: 390, home: { x: 420, y: 195 }, size: { w: 400, h: 300 }, panels: [{ left: 0, right: 844, top: 0, bottom: 150 }, { left: 500, right: 844, top: 0, bottom: 390 }] });
    expect(c.x).toBe(280);
    expect(c.y).toBe(280);
    expect(clearShot({ ...PHONE, panels: [{ left: 0, right: 390, top: 0, bottom: 844 }] })).toEqual(PHONE.home);
  });
});

describe('the moment camera behind a panel', () => {
  const canvas = { style: {}, addEventListener() {}, removeEventListener() {} };
  const AT = { x: -4, z: -3 };
  let rig, clock;
  beforeEach(() => { vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {}); clock = vi.spyOn(performance, 'now').mockReturnValue(1e6); });
  afterEach(() => { rig.dispose(); vi.unstubAllGlobals(); clock.mockRestore(); });
  // Where the moment shows on screen, in CSS px, after its glide.
  const shown = (w, h, panels, more = {}) => {
    rig = createCameraRig(canvas);
    rig.setBounds(new THREE.Box3(new THREE.Vector3(-6, 0, -5), new THREE.Vector3(6, 3, 5)));
    rig.resize(w, h);
    rig.panels = () => panels;
    const cam = createMomentCamera(rig), was = rig.goal, play = (s) => { for (let i = 0; i < s * 60; i++) { cam.update(1 / 60); rig.update(1 / 60); } };
    play(0.1);
    cam.hold('m', { ...AT, ...more }, { zoom: 2.6 });
    play(5);
    rig.camera.updateMatrixWorld();
    const across = rig.camera.right - rig.camera.left;
    const v = new THREE.Vector3(AT.x, 0.6, AT.z).project(rig.camera);
    cam.release('m');
    play(6);
    return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, across, back: rig.goal.distanceTo(was) };
  };

  it('comes in as close as a moment asks for in an upright window, and leaves a wide one as it was', () => {
    const upright = { ...AT, across: 4 };
    expect(shown(390, 844, []).across).toBeGreaterThan(5);
    const phone = shown(390, 844, [], { upright });
    expect(phone.across).toBeCloseTo(4, 1);
    expect(phone.back).toBeLessThan(0.02);
    expect(shown(1280, 720, [], { upright })).toEqual(shown(1280, 720, []));
  });

  it('shows it below a card on a phone, beside one on a desktop, and goes back all the way', () => {
    const plain = shown(390, 844, []);
    const phone = shown(390, 844, [card, bar]);
    expect(phone.y).toBeGreaterThan(card.bottom + 40);
    expect(phone.y).toBeLessThan(bar.top - 40);
    expect(phone.x).toBeCloseTo(plain.x, 0);
    expect(phone.back).toBeLessThan(0.02);
    const wide = shown(1440, 900, [{ left: 700, right: 1440, top: 0, bottom: 900 }]);
    expect(wide.x).toBeLessThan(500);
    expect(wide.back).toBeLessThan(0.02);
  });
});
