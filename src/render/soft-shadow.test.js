import { describe, it, expect, afterEach } from 'vitest';
import * as THREE from 'three';
import { setSoftShadows, softShadowChunk } from './soft-shadow.js';
import { createLighting } from './lighting.js';

const chunk = () => THREE.ShaderChunk.shadowmap_pars_fragment;
const plain = chunk();
afterEach(() => setSoftShadows(false));

describe('soft shadows', () => {
  it('replaces only the 2D PCF filter of the three.js in use', () => {
    setSoftShadows(true);
    const soft = chunk();
    expect(soft).toContain('vogelDiskSample( i, 20, phi )');
    expect(soft).not.toContain('vogelDiskSample( 0, 5, phi )');
    // Everything from the end of that filter on is three's own.
    const rest = plain.slice(plain.indexOf(') * 0.2;') + ') * 0.2;'.length);
    expect(soft.endsWith(rest)).toBe(true);
    const count = (s, c) => s.split(c).length;
    expect(count(soft, '{')).toBe(count(soft, '}'));
  });

  it("gives Low three's own filter back, unchanged", () => {
    setSoftShadows(true);
    setSoftShadows(false);
    expect(chunk()).toBe(plain);
  });

  it('refuses a filter it does not know', () => {
    expect(() => softShadowChunk(plain.replace(') * 0.2;', ') / 5.0;'))).toThrow(/changed its PCF filter/);
  });

  it('changes how many lights are on with the quality, which is what compiles materials again', () => {
    const l = createLighting(new THREE.Scene());
    const on = () => l.interior.filter((x) => x.visible).length;
    l.setInteriorBudget(6);
    const high = on();
    l.setInteriorBudget(2);
    expect(on()).not.toBe(high);
  });
});
