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
  const shown = (w, h, panels, more = {}, midway = null) => {
    rig = createCameraRig(canvas);
    rig.setBounds(new THREE.Box3(new THREE.Vector3(-6, 0, -5), new THREE.Vector3(6, 3, 5)));
    rig.resize(w, h);
    rig.panels = () => panels;
    const cam = createMomentCamera(rig), was = rig.goal, play = (s) => { for (let i = 0; i < s * 60; i++) { cam.update(1 / 60); rig.update(1 / 60); } };
    play(0.1);
    cam.hold('m', { ...AT, ...more }, { zoom: 2.6 });
    play(5);
    if (midway) { midway(); play(5); }
    rig.camera.updateMatrixWorld();
    const across = rig.camera.right - rig.camera.left;
    const v = new THREE.Vector3(AT.x, 0.6, AT.z).project(rig.camera);
    const out = { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, across };
    // The boxes an upright shot keeps clear, as they show.
    const px = w / across;
    out.boxes = (more.upright?.see ?? []).map((b) => ({ left: out.x + (b.dx - b.w / 2) * px, right: out.x + (b.dx + b.w / 2) * px, top: out.y - (b.dy + b.h / 2) * px, bottom: out.y - (b.dy - b.h / 2) * px }));
    cam.release('m');
    play(6);
    return { ...out, back: rig.goal.distanceTo(was) };
  };
  const over = (b, w, h, panels) => b.left < 0 || b.right > w || b.top < 0 || b.bottom > h || panels.some((p) => b.left < p.right && b.right > p.left && b.top < p.bottom && b.bottom > p.top);
  // The first user test's: a large screen above and to the left of the people it hangs over.
  const SCREEN = { dx: -1, dy: 1.1, w: 2.14, h: 1.39 };
  const TEST = { ...AT, y: 0.6, across: 5, see: [{ dx: 0, dy: 0, w: 5, h: 3.6 }, SCREEN] };

  it.each([
    ['a tall phone', 390, 844, [{ left: 0, right: 390, top: 0, bottom: 230 }, { left: 0, right: 390, top: 720, bottom: 844 }]],
    ['a short phone', 375, 667, [{ left: 0, right: 375, top: 0, bottom: 230 }, { left: 0, right: 375, top: 560, bottom: 667 }]],
    ['the smallest phone', 320, 568, [{ left: 0, right: 320, top: 0, bottom: 240 }, { left: 0, right: 320, top: 470, bottom: 568 }]],
    ['an upright tablet', 768, 1024, [{ left: 0, right: 768, top: 0, bottom: 90 }, { left: 0, right: 260, top: 90, bottom: 620 }, { left: 0, right: 768, top: 900, bottom: 1024 }]],
  ])('keeps all of the subject\'s screen clear of the bars on %s, and readable', (_, w, h, panels) => {
    const { boxes, back } = shown(w, h, panels, { upright: TEST });
    expect(over(boxes[1], w, h, panels)).toBe(false);
    expect(boxes[1].right - boxes[1].left).toBeGreaterThan(85);
    expect(back).toBeLessThan(0.02);
  });

  it('shows the people as well where there is room, and gives up on them before the screen', () => {
    const bars = [{ left: 0, right: 390, top: 0, bottom: 230 }, { left: 0, right: 390, top: 720, bottom: 844 }];
    const roomy = shown(390, 844, bars, { upright: TEST });
    expect(over(roomy.boxes[0], 391, 844, bars)).toBe(false);
    expect(roomy.across).toBeCloseTo(5, 1);
    const tight = [{ left: 0, right: 390, top: 0, bottom: 330 }, { left: 0, right: 390, top: 500, bottom: 844 }];
    const little = shown(390, 844, tight, { upright: TEST });
    expect(over(little.boxes[0], 390, 844, tight)).toBe(true);
    expect(over(little.boxes[1], 390, 844, tight)).toBe(false);
  });

  it('comes in as close as a moment asks for in an upright window, and leaves a wide one as it was', () => {
    const upright = { ...AT, y: 0.6, across: 4, see: [{ dx: 0, dy: 0, w: 4, h: 3 }] };
    expect(shown(390, 844, []).across).toBeGreaterThan(5);
    const phone = shown(390, 844, [], { upright });
    expect(phone.across).toBeCloseTo(4, 1);
    expect(phone.back).toBeLessThan(0.02);
    const { boxes: _, ...wide } = shown(1280, 720, [], { upright }), { boxes: __, ...plain } = shown(1280, 720, []);
    expect(wide).toEqual(plain);
  });

  it('frames a wide window with its own shot, whichever way the window was before', () => {
    const upright = { ...AT, y: 0.6, across: 4, see: [{ dx: 0, dy: 0, w: 4, h: 3 }] };
    const wide = { ...AT, y: 0.6, across: 6, see: [{ dx: 0, dy: 0, w: 2, h: 1.5 }] };
    const desktop = shown(1280, 720, [], { upright, wide });
    expect(shown(1280, 720, []).across).toBeGreaterThan(7);
    expect(desktop.across).toBeCloseTo(6, 1);
    expect(desktop.back).toBeLessThan(0.02);
    expect(shown(390, 844, [], { upright, wide }).across).toBeCloseTo(4, 1);
    const turned = shown(390, 844, [], { upright, wide }, () => rig.resize(844, 390));
    expect(turned.across).toBeCloseTo(6, 1);
    expect(turned.back).toBeLessThan(0.02);
  });

  // Films an upright shot, changes something at every point of the look at the panels (so whichever
  // frame it falls on is covered), and carries on until the player has the view back.
  const changed = (change) => {
    for (let after = 60; after < 90; after++) {
      rig?.dispose();
      rig = createCameraRig(canvas);
      rig.setBounds(new THREE.Box3(new THREE.Vector3(-6, 0, -5), new THREE.Vector3(6, 3, 5)));
      rig.resize(390, 844);
      rig.panels = () => [bar];
      const cam = createMomentCamera(rig), was = rig.goal, wasZoom = rig.zoomGoal, play = (n) => { for (let i = 0; i < n; i++) { cam.update(1 / 60); rig.update(1 / 60); } };
      const at = { ...AT, upright: TEST };
      play(6);
      cam.hold('m', () => at, { zoom: 2.6 });
      play(after);
      expect(rig.zoomGoal).toBeGreaterThan(wasZoom);
      change(at);
      play(120);
      cam.release('m');
      play(360);
      expect(rig.goal.distanceTo(was)).toBeLessThan(0.02);
      expect(rig.zoomGoal).toBeCloseTo(wasZoom, 3);
    }
  };
  it('carries on when a moment stops asking for an upright shot before it lets go', () => changed((at) => { delete at.upright; }));
  it('carries on when the phone is turned on its side in the middle of an upright shot, and back', () => {
    changed(() => rig.resize(844, 390));
    changed(() => { rig.resize(844, 390); rig.resize(390, 844); });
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
