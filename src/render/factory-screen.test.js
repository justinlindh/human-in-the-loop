import { describe, it, expect } from 'vitest';
import { drawFactory, factoryBuilt, factoryRate, factoryKey, GROW_S, START, STALL_S } from './factory-screen.js';
import { PALETTE as P } from './palette.js';

// A 2D context that records fills and text, enough to see what a frame paints.
function recorder() {
  const fills = [], texts = [];
  let style = null;
  const ctx = {
    set fillStyle(v) { style = v; }, get fillStyle() { return style; },
    strokeStyle: null, lineWidth: 1, font: '', textBaseline: '',
    fillRect: (x, y, w, h) => fills.push({ x, y, w, h, c: style }),
    fillText: (t, x, y) => texts.push({ t, x, y, c: style }),
    measureText: (t) => ({ width: t.length * 7 }),
    strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, fill() {},
  };
  return { ctx, fills, texts };
}
const paint = (e, opts) => { const r = recorder(); drawFactory(r.ctx, 256, 160, 0, e, opts); return r; };

describe('Throughput screen', () => {
  it('opens on a small line and places one piece per step', () => {
    expect(factoryBuilt(0, 0)).toBe(START);
    expect(factoryBuilt(0, GROW_S + 0.01)).toBe(START + 1);
    expect(factoryBuilt(0, 5 * GROW_S + 0.01)).toBe(START + 5);
  });

  it('a stalled player builds nothing, and the line jams and drains the count', () => {
    expect(factoryBuilt(0, 30, { stall: true })).toBe(START);
    expect(factoryRate(0, 1, { stall: true })).toBeGreaterThan(0);
    expect(factoryRate(0, STALL_S + 3, { stall: true })).toBe(0);
    // The jammed belt blinks red.
    const reds = [STALL_S + 0.1, STALL_S + 0.6].map((e) => paint(e, { stall: true }).fills.filter((f) => f.c === P.alarm_red).length);
    expect(Math.max(...reds)).toBeGreaterThan(0);
    expect(Math.min(...reds)).toBe(0);
    expect(paint(1, { stall: true }).fills.some((f) => f.c === P.alarm_red)).toBe(false);
  });

  it('shows its title and a per-minute count that climbs as it grows', () => {
    const { texts } = paint(1);
    expect(texts.map((t) => t.t)).toContain('THROUGHPUT');
    const rates = [0, 6, 12, 20, 30].map((e) => factoryRate(0, e));
    for (let i = 1; i < rates.length; i++) expect(rates[i]).toBeGreaterThan(rates[i - 1]);
    expect(texts.some((t) => t.t === `${factoryRate(0, 1)}/min`)).toBe(true);
  });

  it('loops on a screen with no session, seeds out of step', () => {
    const seen = new Set();
    for (let k = 0; k < 60; k++) seen.add(factoryBuilt(0, k * GROW_S + 0.01, { loop: true }));
    expect(Math.min(...seen)).toBe(START);
    expect(seen.size).toBeGreaterThan(5);
    expect(new Set([0, 1, 2, 3].map((s) => factoryBuilt(s, 3, { loop: true }))).size).toBeGreaterThan(1);
  });

  it('on Low, only redraws when the picture changes, and leaves out the moving dots', () => {
    expect(factoryKey(0, 0.3)).toBe(factoryKey(0, 1.7));
    expect(factoryKey(0, 0.3)).not.toBe(factoryKey(0, GROW_S + 0.3));
    expect(paint(8, { low: true }).fills.length).toBeLessThan(paint(8).fills.length);
  });

  it('draws inside the canvas', () => {
    for (const f of paint(40).fills) {
      expect(f.x).toBeGreaterThanOrEqual(-8);
      expect(f.x + f.w).toBeLessThanOrEqual(256 + 8);
      expect(f.y + f.h).toBeLessThanOrEqual(160);
    }
  });
});
