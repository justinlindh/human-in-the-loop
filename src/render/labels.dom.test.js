// @vitest-environment happy-dom
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLabels } from './labels.js';
import { PALETTE as P } from './palette.js';

// The words over the office: what a player must be able to tell apart by colour alone.
describe('the words over the office', () => {
  let layer, labels, fontIn, font;
  beforeEach(() => {
    font = new Promise((r) => { fontIn = r; });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load: () => font } });
    layer = document.createElement('div'); document.body.append(layer);
    labels = createLabels({ add: (o) => layer.append(o.element), traverse() {} });
  });
  afterEach(() => { layer.remove(); delete document.fonts; });
  const at = () => new THREE.Object3D();
  const plate = (l) => getComputedStyle(l.inner).backgroundColor;

  it('puts bad news on a red plate and leaves everything else on paper', () => {
    expect(plate(labels.note('Running on empty', '', 'bad', at(), 5))).toBe(P.say_wrong);
    for (const l of [labels.note('Back!', '', 'info', at(), 5), labels.note('75% done', '', 'good', at(), 5), labels.say('Hello', at())]) expect(plate(l)).toBe(P.say_paper);
  });

  it('hangs a party banner in gold and company news in green', () => {
    expect(plate(labels.banner('Ledgerster launched', at()))).toBe(P.cheer_gold);
    expect(plate(labels.note('Trend: Cloud', '', 'info', at(), 5, { float: true }))).toBe(P.sign_green);
  });

  it('raises a launch sign that can be pressed, and leaves nothing to press on the label used after it', () => {
    let pressed = 0;
    const sign = (mood) => labels.sign({ title: 'Tidymind: 8.6', reason: 'Great fit for its category', mood, kind: 'new', follow: at(), seconds: 3, offsetY: 2, onPress: () => pressed++ });
    const [good, fair, poor] = ['good', 'fair', 'poor'].map(sign);
    expect([...good.inner.children].map((e) => e.textContent)).toEqual(['Tidymind: 8.6', 'Great fit for its category']);
    expect(new Set([good, fair, poor].map(({ el }) => el.className)).size).toBe(3);
    expect(getComputedStyle(good.inner).pointerEvents).toBe('auto');
    expect(good.inner.getAttribute('role')).toBe('button');
    good.inner.click();
    expect(pressed).toBe(1);
    const flat = labels.sign({ title: 'v3: 6.6', reason: 'Not enough polish', mood: 'fair', kind: 'update', follow: at(), seconds: 3, offsetY: 2, onPress: null });
    expect(getComputedStyle(flat.inner).pointerEvents).toBe('none');
    expect(flat.inner.getAttribute('role')).toBe(null);
    labels.update(5);
    const next = [1, 2, 3].map(() => labels.say('Hello', at()));
    for (const l of next) { l.inner.click(); expect(l.inner.getAttribute('role')).toBe(null); expect(getComputedStyle(l.inner).pointerEvents).not.toBe('auto'); }
    expect(pressed).toBe(1);
  });

  it('gives each stat its own colour, and a reused label the new one', () => {
    const tones = ['features', 'polish', 'reliability', 'novelty'], tone = (l) => getComputedStyle(l.el).getPropertyValue('--tone').trim();
    expect(tones.map((t) => tone(labels.stat(`+3 ${t}`, t, at())))).toEqual(tones.map((t) => P[`tone_${t}`]));
    labels.update(5);
    expect(labels.count).toBe(0);
    expect(tone(labels.stat('+1 Polish', 'polish', at()))).toBe(P.tone_polish);
  });

  it('slides a speech bubble off a screen shown large, and back once that is gone', () => {
    const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 20);
    camera.position.z = 10; camera.updateMatrixWorld();
    // A window of 1000 by 1000: 100 pixels to the metre, the screen from 300 to 500 across and 300 to 420 down.
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.2));
    screen.position.set(-1, 1.4, 0); screen.updateMatrixWorld();
    const l = labels.say('We should put that on the button.', at());
    l.w = 120; l.h = 40;
    l.obj.matrixWorld.setPosition(0.2, 1, 0);
    const settle = () => { for (let i = 0; i < 60; i++) { l.obj.matrixWorld.setPosition(0.2, 1, 0); labels.layout(1 / 30, camera, 1000, 1000, null); } return 520 - l.w / 2 + l.dx; };
    expect(settle()).toBeCloseTo(460, 0);
    const done = labels.keepOff(screen);
    expect(settle()).toBeGreaterThanOrEqual(500);
    // Its tail stays over the speaker, or as near as the corner allows.
    expect(l.inner.style.getPropertyValue('--tail')).toBe('-40px');
    done();
    expect(settle()).toBeCloseTo(460, 0);
    expect(l.inner.style.getPropertyValue('--tail')).toBe('0px');
  });

  it('measures again what was measured before the font came', async () => {
    const l = labels.say('Hello', at());
    l.w = 40;
    fontIn();
    await new Promise((r) => setTimeout(r));
    expect(l.w).toBe(null);
  });
});

// Banners and company news hang over a place, so they give way to whoever stands under them.
describe('a wide label over a crowd', () => {
  const W = 1280, H = 720, DT = 1 / 30;
  let scene, camera, labels;
  beforeEach(() => {
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load: () => new Promise(() => {}) } });
    scene = new THREE.Scene();
    camera = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 50);
    camera.position.set(0, 0, 20); camera.updateMatrixWorld();
    labels = createLabels(scene);
  });
  afterEach(() => { delete document.fonts; });
  // 80 px to the metre, the middle of the window at 0,0.
  const person = (x, y) => {
    const root = new THREE.Group(), head = new THREE.Mesh(new THREE.SphereGeometry(0.3));
    root.name = 'character'; head.userData.part = 'head';
    root.add(head); root.position.set(x, y, 0); scene.add(root);
    return root;
  };
  const sized = (l, w = 300, h = 50) => { for (const [k, v] of [['offsetWidth', w], ['offsetHeight', h]]) Object.defineProperty(l.el, k, { configurable: true, value: v }); return l; };
  const run = (n = 1) => { for (let i = 0; i < n; i++) { labels.update(DT); scene.updateMatrixWorld(true); labels.layout(DT, camera, W, H, null); } };
  const box = (l) => {
    const p = l.obj.position, x = W / 2 + p.x * 80 + l.dx, y = H / 2 - p.y * 80 + l.dy;
    return { left: x - l.w / 2, right: x + l.w / 2, top: y - l.h / 2, bottom: y + l.h / 2 };
  };
  const over = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const face = (p) => { const x = W / 2 + p.position.x * 80, y = H / 2 - p.position.y * 80; return { left: x - 24, right: x + 24, top: y - 24, bottom: y + 24 }; };
  const banner = () => sized(labels.banner('Tokenomicon launched', { x: 0, z: 0 }, 60, 0));
  const news = () => sized(labels.note('Trend: Cloud', '', 'info', { x: 0, z: 0 }, 60, { float: true, offsetY: 0 }));

  it('hangs where it is asked to when nobody is there', () => {
    person(5, 3);
    const l = banner();
    run(30);
    expect([l.dx, l.dy]).toEqual([0, 0]);
  });

  for (const [name, make] of [['banner', banner], ['company news', news]]) it(`shows ${name} beside a face from its first frame, with nobody talking`, () => {
    const p = person(0.5, 0), l = make();
    run();
    expect(over(box(l), face(p))).toBe(0);
    expect(Math.hypot(l.dx, l.dy)).toBeLessThan(120);
  });

  // A flat thing to read, `w` by `h` metres around the middle, under a banner that must stay off it.
  const reading = (w, h) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h));
    scene.add(m);
    return { l: sized(labels.banner('$1M a month!', { x: 0, z: 0 }, 60, 0, { off: m })), at: { left: W / 2 - w * 40, right: W / 2 + w * 40, top: H / 2 - h * 40, bottom: H / 2 + h * 40 } };
  };
  it('puts a banner beside what it must not cover', () => {
    const { l, at } = reading(4, 2);
    run(30);
    expect(over(box(l), at)).toBe(0);
    expect(Number(l.el.style.opacity)).toBe(1);
  });
  it('leaves the banner out, for good, where the window has no room beside it', () => {
    const { l } = reading(15, 8.5), m = scene.children.at(-1);
    run();
    expect(Number(l.el.style.opacity)).toBe(0);
    m.scale.setScalar(0.1);
    run(30);
    expect(Number(l.el.style.opacity)).toBe(0);
  });

  const sign = (offsetY = 0) => sized(labels.sign({ title: 'Tidymind: 8.6', reason: 'Great fit for its category', mood: 'good', kind: 'new', follow: { x: 0, z: 0 }, seconds: 60, offsetY, onPress: () => {} }));
  it('gives a launch sign the nearest place off the faces, before the news, and draws it over everything else', () => {
    const p = person(0.5, 0.2), n = news(), l = sign();
    run();
    expect(over(box(l), face(p))).toBe(0);
    expect(Math.hypot(l.dx, l.dy)).toBeLessThan(Math.hypot(n.dx, n.dy));
    const s = sized(labels.say('We did it!', p, 60), 120, 30);
    run(40);
    for (const o of [n, s]) { expect(over(box(l), box(o))).toBe(0); expect(Number(l.el.style.zIndex)).toBeGreaterThan(Number(o.el.style.zIndex)); }
  });

  it('brings a launch sign down into the window from a place off its top', () => {
    const l = sign(5);
    run(2);
    expect(box(l).top).toBeGreaterThanOrEqual(6);
  });

  it('is off a face as soon as the people of a loaded game are there', () => {
    const l = banner();
    run(2);
    expect([l.dx, l.dy]).toEqual([0, 0]);
    const p = person(0.5, 0);
    run();
    expect(over(box(l), face(p))).toBe(0);
  });

  it('moves when somebody walks under it, and then stays', () => {
    const p = person(-4, 0), l = banner();
    run(10);
    expect([l.dx, l.dy]).toEqual([0, 0]);
    p.position.x = 0;
    run(40);
    expect(over(box(l), face(p))).toBe(0);
    const { dx, dy } = l;
    p.position.x = -4;
    run(40);
    expect(l.dx).toBeCloseTo(dx, 1); expect(l.dy).toBeCloseTo(dy, 1);
  });

  it('keeps a banner, company news and a speech bubble apart', () => {
    const p = person(0, -1), a = banner(), b = news();
    run(30);
    const s = sized(labels.say('We did it!', p, 60), 120, 30);
    run(40);
    expect(over(box(a), box(b))).toBe(0);
    for (const l of [a, b]) { expect(over(box(l), box(s))).toBe(0); expect(over(box(l), face(p))).toBe(0); }
  });

  it('keeps off faces while the last words of somebody who has left are still up', () => {
    const gone = person(3, -3), p = person(0, 0);
    sized(labels.say('Bye!', gone, 60), 60, 30);
    scene.remove(gone);
    const l = banner();
    run(5);
    expect(over(box(l), face(p))).toBe(0);
  });

  // Somebody talking with a head right where the bubble would be, so it is lifted and has a line down to them.
  describe('the line down from a lifted bubble', () => {
    let overlay;
    beforeEach(() => { overlay = document.createElement('div'); });
    const step = (dt = DT) => { labels.update(dt); scene.updateMatrixWorld(true); labels.layout(DT, camera, W, H, overlay); };
    const lines = () => [...overlay.querySelectorAll('.hitl-leads i')].filter((i) => i.style.display !== 'none' && Number(i.style.opacity) > 0);
    const size = (l) => Number(/scale\(([\d.]+)/.exec(l.inner.style.transform)[1]);
    const lifted = (y = 0, seconds = 60) => { const p = person(0, y); person(0, y + 1.45); return sized(labels.say('We skipped it.', p, seconds), 120, 40); };
    const strength = () => Number(lines()[0]?.style.opacity ?? 0);

    it('stands under a bubble that shows', () => {
      const l = lifted();
      for (let i = 0; i < 20; i++) step();
      expect(lines()).toHaveLength(1);
      expect(strength()).toBe(1);
      expect(Math.abs(parseFloat(lines()[0].style.top) - box(l).bottom)).toBeLessThan(10);
    });

    it('waits with a bubble raised while the game is paused, and comes up with it after', () => {
      const l = lifted();
      for (let i = 0; i < 30; i++) step(0);
      expect(size(l)).toBe(0);
      expect(lines()).toHaveLength(0);
      for (let i = 0; i < 20; i++) step();
      expect(size(l)).toBe(1);
      expect(strength()).toBe(1);
    });

    it('is never stronger than its bubble, as that pops in and as it fades', () => {
      const l = lifted(0, 2);
      for (let i = 0; i < 59; i++) { step(); expect(strength()).toBeLessThanOrEqual(Math.min(size(l), Number(l.el.style.opacity)) + 0.01); }
      expect(strength()).toBeGreaterThan(0);
      for (let i = 0; i < 5; i++) step();
      expect(lines()).toHaveLength(0);
    });

    it('goes with a bubble that a panel hides', () => {
      const panel = document.createElement('div');
      panel.dataset.occludes = '';
      panel.getBoundingClientRect = () => ({ left: 0, right: W, top: 0, bottom: 260, width: W, height: 260 });
      document.body.append(panel);
      const l = lifted();
      for (let i = 0; i < 60; i++) step();
      panel.remove();
      expect(Number(l.el.style.opacity)).toBeLessThan(0.01);
      expect(lines()).toHaveLength(0);
    });

    it('goes with a bubble lifted off the top of the window', () => {
      for (let x = -4; x <= 4; x += 0.5) person(x, 4.25);
      const l = lifted(2.8);
      for (let i = 0; i < 20; i++) step();
      expect(box(l).bottom).toBeLessThan(0);
      expect(lines()).toHaveLength(0);
    });
  });

  // A bubble with heads in its way takes the nearest free place, up or aside, and its line still ends at its speaker.
  describe('a speech bubble with heads in its way', () => {
    let overlay;
    beforeEach(() => { overlay = document.createElement('div'); });
    const steps = (n) => { for (let i = 0; i < n; i++) { labels.update(DT); scene.updateMatrixWorld(true); labels.layout(DT, camera, W, H, overlay); } };
    const says = (p) => sized(labels.say('We skipped it.', p, 60), 120, 40);
    // Where the line ends, against where its bubble would stand with nothing in the way.
    const lineEnd = (l) => {
      const s = overlay.querySelector('.hitl-leads i').style, a = Number(/-?[\d.]+/.exec(s.transform)[0]), len = parseFloat(s.height), p = l.obj.position;
      return { x: parseFloat(s.left) - Math.sin(a) * len - (W / 2 + p.x * 80), y: parseFloat(s.top) + Math.cos(a) * len - (H / 2 - p.y * 80 + l.h / 2 + 9) };
    };
    const column = (x, from, n) => Array.from({ length: n }, (_, i) => person(x, from + i * 0.7));

    it('steps aside from a column of heads instead of climbing over it', () => {
      const heads = column(0, 1.2, 5), l = says(person(0, 0));
      steps(20);
      expect(Math.abs(l.dx)).toBeGreaterThan(20);
      expect(l.dy).toBeGreaterThan(-60);
      for (const p of heads) expect(over(box(l), face(p))).toBeLessThan(0.08 * 48 * 48);
      const end = lineEnd(l);
      expect(Math.abs(end.x)).toBeLessThan(1); expect(Math.abs(end.y)).toBeLessThan(1);
    });

    it('stays where it is while it is clear, and goes home soon after the way is free', () => {
      const heads = column(0, 1.2, 5), l = says(person(0, 0));
      steps(20);
      const { dx, dy } = l;
      steps(60);
      expect(l.dx).toBeCloseTo(dx, 1); expect(l.dy).toBeCloseTo(dy, 1);
      for (const p of heads) scene.remove(p);
      steps(60);
      expect(l.dx).toBeCloseTo(0, 0); expect(l.dy).toBeCloseTo(0, 0);
    });

    it('rises when that is nearer than going round', () => {
      for (const x of [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2]) person(x, 1.45);
      const l = says(person(0, 0));
      steps(20);
      expect(Math.abs(l.dx)).toBeLessThan(1);
      expect(l.dy).toBeLessThan(-10);
    });

    it('keeps its line on its speaker when a panel pushes it further aside than its tail reaches', () => {
      const panel = document.createElement('div');
      panel.dataset.occludes = '';
      panel.getBoundingClientRect = () => ({ left: 500, right: 684, top: 0, bottom: 270, width: 184, height: 270 });
      document.body.append(panel);
      const l = says(person(0.6, 0));
      steps(40);
      panel.remove();
      const end = lineEnd(l);
      expect(l.dx).toBeGreaterThan(40);
      expect(Math.abs(end.x)).toBeLessThan(1);
    });
  });

  it('covers as little as it can in a crowd with no gap, without hopping about', () => {
    for (let x = -8; x <= 8; x += 0.6) for (let y = -4.4; y <= 4.4; y += 0.6) person(x, y);
    const l = banner();
    run(30);
    const { dx, dy } = l;
    run(60);
    expect(Math.hypot(l.dx - dx, l.dy - dy)).toBeLessThan(1);
    expect(Math.hypot(dx, dy)).toBeLessThan(410);
  });
});
