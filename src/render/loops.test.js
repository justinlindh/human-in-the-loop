import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { beforeToneMapping, breath, createLoops, nextLoops } from './loops.js';
import { PALETTE } from './palette.js';

const view = { floorOf: (id) => (id === 'away' ? null : { x: Number(id.slice(1)), z: 2 }), wpp: 0.015, ratio: 1, viewW: 1600 };

describe('the yellow loop', () => {
  it('is in the scene from the start, so its shader is ready, and draws nothing until somebody is asked for', () => {
    const parent = new THREE.Group(), loops = createLoops({ parent, exposure: 1 }), [mesh] = parent.children;
    const empty = () => { expect(mesh.visible).toBe(true); expect(mesh.count).toBe(0); expect(loops.drawn).toBe(0); };
    empty();
    loops.update(0.1, view);
    loops.set([]);
    loops.update(0.1, view);
    empty();
    loops.set(['s1']);
    expect(parent.children).toEqual([mesh]);
  });

  it('goes round everyone asked for who is there, and off again', () => {
    const parent = new THREE.Group(), loops = createLoops({ parent, exposure: 1 });
    loops.set(['s1', 'away', 's3', 's3']);
    loops.update(0.1, view);
    expect(loops.ids).toEqual(['s1', 'away', 's3']);
    expect(loops.drawn).toBe(2);
    loops.set(null);
    loops.update(0.1, view);
    expect(loops.drawn).toBe(0);
  });

  it('keeps a loop that stays from breathing again', () => {
    const next = nextLoops(new Map([['s1', 5], ['s2', 3]]), ['s1', 's9']);
    expect([...next]).toEqual([['s1', 5], ['s9', 0]]);
  });

  it('takes in the whole company when a choice touches everybody', () => {
    const parent = new THREE.Group(), loops = createLoops({ parent, exposure: 1 });
    for (const n of [3, 90, 5]) {
      loops.set(Array.from({ length: n }, (_, i) => `s${i}`));
      loops.update(0.1, view);
      expect(loops.drawn).toBe(n);
      expect(parent.children).toHaveLength(1);
    }
  });

  it('breathes 4% three times, then rests', () => {
    expect(breath(1.2)).toBeCloseTo(1.04);
    expect(breath(2.4)).toBeCloseTo(1);
    expect(breath(6)).toBeCloseTo(1.04);
    expect(breath(8.4)).toBe(1);
  });

  it("comes out of the tone mapping as the kit's colours, too dim to bloom", () => {
    // NeutralToneMapping, as in three's tonemapping_pars_fragment.
    const neutral = (rgb) => {
      const low = Math.min(...rgb), c = rgb.map((v) => v - (low < 0.08 ? low - 6.25 * low * low : 0.04));
      const peak = Math.max(...c);
      if (peak < 0.76) return c;
      const top = 1 - 0.24 ** 2 / (peak + 0.24 - 0.76), g = 1 - 1 / (0.15 * (peak - top) + 1);
      return c.map((v) => v * (top / peak) * (1 - g) + top * g);
    };
    for (const hex of [PALETTE.turn, PALETTE.turn_line]) {
      const c = beforeToneMapping(hex, 1.05);
      expect(0.2126 * c.x + 0.7152 * c.y + 0.0722 * c.z).toBeLessThan(1);
      const got = new THREE.Color(...neutral(c.toArray().map((v) => v * 1.05))).getHex(), want = new THREE.Color(hex).getHex();
      for (const shift of [16, 8, 0]) expect(Math.abs(((got >> shift) & 255) - ((want >> shift) & 255))).toBeLessThanOrEqual(8);
    }
  });
});
