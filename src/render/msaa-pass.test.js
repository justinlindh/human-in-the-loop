import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { MsaaRenderPass, msaaBytes, samplesFor } from './msaa-pass.js';

const HD = 1920 * 1080, QHD = 2560 * 1440, UHD = 3840 * 2160;

describe('samples for the scene pass', () => {
  it('steps down as the drawing buffer grows', () => {
    expect([HD, QHD, UHD].map((p) => samplesFor('high', p))).toEqual([4, 2, 0]);
    expect([HD, QHD, UHD].map((p) => samplesFor('medium', p))).toEqual([0, 0, 0]);
    expect([HD, QHD, UHD].map((p) => samplesFor('low', p))).toEqual([0, 0, 0]);
  });

  it('stays inside its memory at any size', () => {
    for (let p = 1e5; p < 4e7; p *= 1.03) for (const q of ['high', 'medium', 'low']) expect(msaaBytes(p, samplesFor(q, p))).toBeLessThanOrEqual(150e6);
  });

  it('frees the target whenever the count changes', () => {
    const pass = new MsaaRenderPass(new THREE.Scene(), new THREE.OrthographicCamera(), 'high');
    let freed = 0;
    pass.setSize(1920, 1080);
    expect(pass.samples).toBe(4);
    pass.target.addEventListener('dispose', () => { freed++; });
    pass.setQuality('high');
    expect(freed).toBe(0);
    pass.setQuality('low');
    expect([pass.samples, freed]).toEqual([0, 1]);
    pass.setSize(2560, 1440);
    pass.setQuality('high');
    expect(pass.samples).toBe(2);
  });

  it('hands the next pass its own picture while it has samples, and the usual one otherwise', () => {
    const pass = new MsaaRenderPass(new THREE.Scene(), new THREE.OrthographicCamera(), 'high'), read = [];
    const next = { render(renderer, write, from, dt) { read.push([this === next, from, dt]); } };
    pass.setSize(1920, 1080);
    pass.feed(next);
    next.render(null, 'write', 'read', 0.1);
    pass.setQuality('medium');
    next.render(null, 'write', 'read', 0.1);
    expect(read).toEqual([[true, pass.target, 0.1], [true, 'read', 0.1]]);
  });
});
