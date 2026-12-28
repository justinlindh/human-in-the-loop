import * as THREE from 'three';

// three lets hemisphere and ambient lights reflect in standard materials, as if they were a room all
// round. The fill lights here only stand in for soft light, and the reflections come from a map of
// their own (reflections.js), so this takes that part out. Surfaces keep the colors they were picked
// with, and every lit pixel is spared the work.
const CHUNK = 'lights_fragment_begin';

// The chunk with the fill's reflection gone, or null when three's code no longer has the shape this
// edit expects.
export function plainFill(src) {
  const lookup = /(vec3 radiance = )getIndirectLightRadiance\([^;]*\);/g;
  return src.match(lookup)?.length === 1 ? src.replace(lookup, '$1vec3( 0.0 );') : null;
}

export const THREE_FILL = THREE.ShaderChunk[CHUNK];
const plain = plainFill(THREE_FILL);
if (plain) THREE.ShaderChunk[CHUNK] = plain;
else console.warn('fill-light: three.js changed its indirect light, so the fill lights reflect');
