import { existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { PALETTE } from './palette.js';
import { carpetColor, matSheet, metreUV } from './surfaces.js';

const uvAt = (g, i) => [g.attributes.uv.getX(i), g.attributes.uv.getY(i)];
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('the drawn surfaces', () => {
  it('run on across the pieces of one wall', () => {
    // Two metre-wide pieces side by side: the right edge of one meets the left edge of the next.
    const piece = new THREE.BoxGeometry(1, 2, 0.2), a = metreUV(piece, 'brick', 0.5, 1, 0), b = metreUV(piece, 'brick', 1.5, 1, 0);
    const front = (g, x) => { const p = piece.attributes.position, n = piece.attributes.normal; for (let i = 0; i < p.count; i++) if (n.getZ(i) > 0.9 && Math.abs(p.getX(i) - x) < 1e-6 && p.getY(i) < 0) return uvAt(g, i); return null; };
    expect(front(a, 0.5)[0]).toBeCloseTo(front(b, -0.5)[0]);
    expect(front(a, 0.5)[1]).toBeCloseTo(0);
    expect(uvAt(piece, 0)).not.toEqual(uvAt(a, 0));          // the shared geometry is left alone
  });

  it('lie once over a mat, whatever its size', () => {
    const g = matSheet(0.92, 1.9), u = [], v = [];
    for (let i = 0; i < g.attributes.uv.count; i++) { const [x, y] = uvAt(g, i); u.push(x); v.push(y); }
    for (const [lo, hi] of [[Math.min(...u), Math.max(...u)], [Math.min(...v), Math.max(...v)]]) { expect(lo).toBeCloseTo(0, 2); expect(hi).toBeCloseTo(1, 2); }
    expect(matSheet(0.92, 1.9)).toBe(g);
  });

  it('give every era a carpet of its own', () => {
    const eras = ['preinternet', 'dotcom', 'web2', 'classic', 'chatgbt', 'agents', 'consolidation', 'plateau'];
    expect(new Set(eras.map(carpetColor)).size).toBe(eras.length);
    expect(carpetColor('dotcom-bust')).toBe(carpetColor('dotcom'));
    expect(carpetColor('no such era')).toBe(PALETTE.carpet_classic);
  });

  it('are all loaded, from files that exist, before the first office is built', async () => {
    const asked = [];
    vi.stubGlobal('Image', class { set src(v) { asked.push(v); } decode() { return Promise.resolve(); } });
    const fresh = await import('./surfaces.js');
    await fresh.loadSurfaces();
    expect(asked.length).toBeGreaterThan(8);
    for (const url of asked) expect(existsSync(`public/${url.replace(/^\//, '')}`)).toBe(true);
    expect(fresh.surfaceTexture('carpet').version).toBeGreaterThan(0);
  });
});
