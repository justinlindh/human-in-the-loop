import { describe, it, expect } from 'vitest';
import { sizeCanvas } from './canvas-size.js';

// The part of three's WebGLRenderer that sizes things: the canvas rounds down, the drawing area to the nearest pixel.
function fakeRenderer() {
  let ratio = 1;
  const area = { width: 0, height: 0 };
  const r = {
    domElement: { width: 0, height: 0 }, area,
    setPixelRatio(v) { ratio = v; },
    setSize(w, h) {
      r.domElement.width = Math.floor(w * ratio);
      r.domElement.height = Math.floor(h * ratio);
      r.setViewport(0, 0, w, h);
    },
    setViewport(x, y, w, h) { area.width = Math.round(w * ratio); area.height = Math.round(h * ratio); },
  };
  return r;
}

describe('sizeCanvas', () => {
  it('draws on exactly the canvas pixels at every size and scale', () => {
    const r = fakeRenderer();
    r.setPixelRatio(1.1);
    r.setSize(1277, 719);
    expect(r.area).not.toEqual(r.domElement);   // what three does alone
    const off = [];
    for (const ratio of [0.375, 0.5, 0.75, 1, 1.1, 1.25, 1.3333333, 1.5, 1.75, 2]) {
      for (let w = 320; w < 2600; w += 7) {
        const h = Math.round(w * 0.5628);
        sizeCanvas(r, w, h, ratio);
        if (r.area.width !== r.domElement.width || r.area.height !== r.domElement.height) off.push([w, h, ratio]);
      }
    }
    expect(off).toEqual([]);
  });
});
