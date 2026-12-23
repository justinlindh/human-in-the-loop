import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PLAIN_LIGHTS, checkLightSkip, skipDarkLights } from './light-skip.js';

// The loop bodies as three's unroller cuts them.
const loops = (src) => [...src.matchAll(/#pragma unroll_loop_start\s+for \( int i = 0; i < (\w+); i \+\+ \) \{([\s\S]+?)\}\s+#pragma unroll_loop_end/g)]
  .map(([, count, body]) => ({ count, body }));
const count = (s, c) => s.split(c).length - 1;

describe('light-skip', () => {
  it('matches the light loops of the installed three', () => {
    expect(skipDarkLights(PLAIN_LIGHTS)).not.toBeNull();
    expect(THREE.ShaderChunk.lights_fragment_begin).toBe(skipDarkLights(PLAIN_LIGHTS));
  });

  it('guards the point and spot loops, inside each body, and no other', () => {
    for (const { count: n, body } of loops(THREE.ShaderChunk.lights_fragment_begin)) {
      const guarded = n === 'NUM_POINT_LIGHTS' || n === 'NUM_SPOT_LIGHTS';
      expect(body.includes('.color != vec3( 0.0 )'), n).toBe(guarded);
      expect(body.includes('if ( directLight.visible ) RE_Direct'), n).toBe(guarded);
      expect(count(body, '{'), n).toBe(count(body, '}'));
    }
  });

  it('changes nothing else', () => {
    const back = THREE.ShaderChunk.lights_fragment_begin
      .replace(/\n\n\t\tif \( (point|spot)Light\.color != vec3\( 0\.0 \) \) \{\n/g, '')
      .replace(/if \( directLight\.visible \) (RE_Direct[^;]*;)\n\n\t\t\}/g, '$1');
    expect(back).toBe(PLAIN_LIGHTS);
  });

  it('keeps the early exits only when the driver compiles them', () => {
    const chunk = skipDarkLights(PLAIN_LIGHTS);
    const fake = (compiles) => ({
      debug: { onShaderError: null, checkShaderErrors: false },
      info: { reset() {} },
      getRenderTarget: () => null,
      setRenderTarget() {},
      render() { if (!compiles) this.debug.onShaderError(); },
    });
    const bad = fake(false);
    expect(checkLightSkip(bad, chunk)).toBe(false);
    expect(THREE.ShaderChunk.lights_fragment_begin).toBe(PLAIN_LIGHTS);
    expect(bad.debug).toEqual({ onShaderError: null, checkShaderErrors: false });
    expect(checkLightSkip({ ...fake(true), render() { throw new Error('lost context'); } }, chunk)).toBe(false);
    expect(checkLightSkip({ info: { reset() {} } }, chunk)).toBe(false);
    expect(checkLightSkip(fake(true), chunk)).toBe(true);
    expect(THREE.ShaderChunk.lights_fragment_begin).toBe(chunk);
  });

  it('leaves a chunk it does not recognize alone', () => {
    expect(skipDarkLights(PLAIN_LIGHTS.replace('spotLight = spotLights[ i ];', 'spotLight = spotLights[ j ];'))).toBeNull();
    expect(skipDarkLights(PLAIN_LIGHTS.replace(/RE_Direct\(/g, 'RE_Other('))).toBeNull();
    expect(skipDarkLights('')).toBeNull();
  });
});
