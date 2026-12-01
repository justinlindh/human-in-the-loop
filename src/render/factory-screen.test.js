import { describe, it, expect } from 'vitest';
import { drawFactory, factoryStep, GROW_S } from './factory-screen.js';

// A 2D context that records fills, enough to see what a frame paints.
function recorder() {
  const fills = [];
  let style = null;
  const ctx = {
    set fillStyle(v) { style = v; }, get fillStyle() { return style; },
    strokeStyle: null, lineWidth: 1, font: '',
    fillRect: (x, y, w, h) => fills.push({ x, y, w, h, c: style }),
    strokeRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {}, fill() {},
  };
  return { ctx, fills };
}

describe('factory screen', () => {
  it('builds one piece per step, holds the finished layout, then starts over', () => {
    const steps = [];
    for (let k = 0; k < 40; k++) steps.push(factoryStep(0, k * GROW_S + 0.01));
    const max = Math.max(...steps);
    expect(Math.min(...steps)).toBe(1);
    // Each step is one more than the last, or a restart at 1.
    for (let i = 1; i < steps.length; i++) expect([steps[i] === steps[i - 1] + 1 || steps[i] === 1]).toEqual([true]);
    expect(steps.filter((s) => s === max).length).toBeGreaterThanOrEqual(2);
  });

  it('puts seeds out of step, so neighbouring players show different layouts', () => {
    const at = (s) => factoryStep(s, 3);
    expect(new Set([0, 1, 2, 3].map(at)).size).toBeGreaterThan(1);
  });

  it('draws more of the factory as it grows, inside the canvas', () => {
    const painted = (t) => { const { ctx, fills } = recorder(); drawFactory(ctx, 256, 160, 0, t); return fills; };
    const early = painted(0.01), late = painted(12 * GROW_S + 0.01);
    expect(late.length).toBeGreaterThan(early.length);
    for (const f of late) {
      expect(f.x).toBeGreaterThanOrEqual(-8);
      expect(f.x + f.w).toBeLessThanOrEqual(256 + 8);
      expect(f.y + f.h).toBeLessThanOrEqual(160);
    }
  });
});
