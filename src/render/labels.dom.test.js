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

  it('gives each stat its own colour, and a reused label the new one', () => {
    const tones = ['features', 'polish', 'reliability', 'novelty'], tone = (l) => getComputedStyle(l.el).getPropertyValue('--tone').trim();
    expect(tones.map((t) => tone(labels.stat(`+3 ${t}`, t, at())))).toEqual(tones.map((t) => P[`tone_${t}`]));
    labels.update(5);
    expect(labels.count).toBe(0);
    expect(tone(labels.stat('+1 Polish', 'polish', at()))).toBe(P.tone_polish);
  });

  it('measures again what was measured before the font came', async () => {
    const l = labels.say('Hello', at());
    l.w = 40;
    fontIn();
    await new Promise((r) => setTimeout(r));
    expect(l.w).toBe(null);
  });
});
