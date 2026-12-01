import { describe, expect, it } from 'vitest';
import { niceScale } from './charts.js';
import { fmtMoney, fmtNum } from './dom.js';

const labels = (v, fmt) => {
  const { max, ticks } = niceScale(v);
  return Array.from({ length: ticks + 1 }, (_, i) => fmt((max * i) / ticks));
};

describe('Chart axis scale', () => {
  it('labels an all-zero series, charted as 1, with 0 and 1', () => {
    expect(labels(1, fmtMoney)).toEqual(['$0', '$1']);
    expect(labels(1, fmtNum)).toEqual(['0', '1']);
  });

  it('never repeats a label, and covers the largest value with at most four ticks', () => {
    const small = Array.from({ length: 200 }, (_, i) => i);
    for (const v of [...small, 999, 1000, 2400, 12000, 99000, 250000, 1e6, 7.3e8]) {
      const { max, ticks } = niceScale(v);
      expect(max).toBeGreaterThanOrEqual(v);
      expect(ticks).toBeLessThanOrEqual(4);
      for (const fmt of [fmtMoney, fmtNum, (x) => String(Math.round(x))]) expect(new Set(labels(v, fmt)).size).toBe(ticks + 1);
    }
  });

  it('keeps whole steps for small series', () => {
    expect(labels(3, fmtNum)).toEqual(['0', '1', '2', '3']);
    expect(labels(10, fmtNum)).toEqual(['0', '5', '10']);
  });
});
