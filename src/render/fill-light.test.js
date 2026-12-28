import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { THREE_FILL, plainFill } from './fill-light.js';
import { PLAIN_LIGHTS } from './light-skip.js';

describe('fill-light', () => {
  it('matches the indirect light of the installed three, and takes out one lookup', () => {
    const plain = plainFill(THREE_FILL);
    expect(plain).not.toBeNull();
    expect(plain).toContain('vec3 radiance = vec3( 0.0 );');
    // What is left of it is only for materials with retroreflection or clearcoat, which nothing here has.
    const rest = plain.replace(/#ifdef USE_(RETROREFLECTION|CLEARCOAT)[\s\S]*?#endif/g, '');
    expect(rest).not.toContain('getIndirectLightRadiance');
  });

  it('is in the shaders, under the early exits for the lamps', () => {
    expect(PLAIN_LIGHTS).toBe(plainFill(THREE_FILL));
    expect(THREE.ShaderChunk.lights_fragment_begin).toContain('vec3 radiance = vec3( 0.0 );');
  });

  it('leaves a chunk it does not recognize alone', () => {
    expect(plainFill('')).toBeNull();
    expect(plainFill(THREE_FILL + THREE_FILL)).toBeNull();
  });
});
