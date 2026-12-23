import * as THREE from 'three';

// three runs every point and spot light's shading on every lit pixel, including a lamp that is off
// and a pixel outside a lamp's reach. Both add nothing, so the light loops here leave early. The
// light count stays what it was, so no program is rebuilt when lamps turn on or off.
const CHUNK = 'lights_fragment_begin';
const PLAIN = THREE.ShaderChunk[CHUNK];
const KINDS = ['point', 'spot'];

// The chunk with the early exits in, or null when three's light loops no longer have the shape this
// edit expects.
export function skipDarkLights(src) {
  let out = src;
  for (const kind of KINDS) {
    const name = `${kind[0].toUpperCase()}${kind.slice(1)}`;
    // One loop's body: from the light being read to the loop's end, never crossing into another.
    const body = new RegExp(`(${kind}Light = ${kind}Lights\\[ i \\];)((?:(?!#pragma unroll_loop)[\\s\\S])*?get${name}LightInfo\\( ${kind}Light,(?:(?!#pragma unroll_loop)[\\s\\S])*?)(RE_Direct\\( directLight,[^;]*;)(\\s*\\}\\s*#pragma unroll_loop_end)`, 'g');
    let found = 0;
    out = out.replace(body, (_, read, mid, shade, end) => {
      found++;
      return `${read}\n\n\t\tif ( ${kind}Light.color != vec3( 0.0 ) ) {\n${mid}if ( directLight.visible ) ${shade}\n\n\t\t}${end}`;
    });
    if (found !== 1) return null;
  }
  return out;
}

// Every material compiled after this module loads gets the early exits. Without a match three's own
// chunk stays, which draws the same picture at its own cost.
const patched = skipDarkLights(PLAIN);
if (patched) THREE.ShaderChunk[CHUNK] = patched;
else console.warn('light-skip: three.js changed its light loops, so unlit lamps cost full price');

export const PLAIN_LIGHTS = PLAIN;
