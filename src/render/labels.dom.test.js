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
    labels = createLabels({ add: (o) => layer.append(o.element) });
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
