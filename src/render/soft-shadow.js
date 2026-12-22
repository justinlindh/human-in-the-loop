import * as THREE from 'three';

// Soft shadows without speckle. three's PCF filter takes 5 samples turned by per-pixel noise, which
// leaves grain across a wide penumbra, and its flat disk makes a sloped or grazing surface shadow
// itself. This filter takes more samples and tilts the depth test along the receiving surface. A few
// probes come first: where they all agree the pixel is fully lit or fully shaded and it stops there,
// so only the shadow's edge pays for the rest.
const CHUNK = 'shadowmap_pars_fragment';
const PLAIN = THREE.ShaderChunk[CHUNK];
const MAX_TILT = 0.004; // the most the test depth may move along the surface, in shadow map depth

// The sun's shadow radius, in shadow map texels, by quality. The filter reads the sample count from
// it: a narrower edge is as smooth with fewer, and a quality switch needs no new shaders.
export const SHADOW_RADIUS = { high: 6, medium: 4, low: 6 };
const WIDE = 5;         // over this radius an edge takes every sample, under it the first NARROW
const PROBES = 5, NARROW = 9;

// Rings of samples in a unit disk, in the order they are taken: how many, how far out, and the first
// one's turn. The probes are the outer ones, so nothing they agree on hides an edge.
const RINGS = [[5, 0.85, 0], [4, 0.4, 0.06], [5, 0.97, 0.1], [5, 0.64, 0.1], [1, 0, 0]];
const TAPS = RINGS.flatMap(([n, r, at]) => Array.from({ length: n }, (_, i) => { const a = (at + i / n) * Math.PI * 2; return [r * Math.cos(a), r * Math.sin(a)]; }));

const FN = 'float getShadow( sampler2DShadow';
const DIVIDE = 'shadowCoord.xyz /= shadowCoord.w;';
const FROM = 'vec2 texelSize';
const TO = ') * 0.2;';

// The chunk with its 2D PCF filter replaced. Throws when three's filter no longer has the shape
// this edit expects.
export function softShadowChunk(src) {
  const fn = src.indexOf(FN);
  const divide = src.indexOf(DIVIDE, fn), from = src.indexOf(FROM, divide), to = src.indexOf(TO, from);
  if (fn < 0 || divide < 0 || from < 0 || to < 0) throw new Error('soft-shadow: three.js changed its PCF filter');
  const at = divide + DIVIDE.length;
  const list = TAPS.map((t) => `vec2( ${t.map((v) => v.toFixed(4)).join(', ')} )`).join(', ');
  // The slope comes from screen derivatives, so it is worked out before the frustum branch.
  return `${src.slice(0, fn)}const vec2 SOFT_TAPS[ ${TAPS.length} ] = vec2[ ${TAPS.length} ]( ${list} );
		float softTap( sampler2DShadow shadowMap, vec3 at, mat2 turn, vec2 slope, int i ) {
			vec2 o = turn * SOFT_TAPS[ i ];
			return texture( shadowMap, at + vec3( o, clamp( dot( o, slope ), - ${MAX_TILT}, ${MAX_TILT} ) ) );
		}
		${src.slice(fn, at)}
			vec3 sdx = dFdx( shadowCoord.xyz ), sdy = dFdy( shadowCoord.xyz );
			float det = sdx.x * sdy.y - sdx.y * sdy.x;
			vec2 slope = abs( det ) < 1e-12 ? vec2( 0.0 )
				: vec2( sdy.y * sdx.z - sdx.y * sdy.z, sdx.x * sdy.z - sdy.x * sdx.z ) / det;
${src.slice(at, from)}float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				vec2 cs = vec2( cos( phi ), sin( phi ) ) * shadowRadius / shadowMapSize.x;
				mat2 turn = mat2( cs.x, cs.y, - cs.y, cs.x );
				float sum = 0.0;
				for ( int i = 0; i < ${PROBES}; i ++ ) sum += softTap( shadowMap, shadowCoord.xyz, turn, slope, i );
				shadow = sum / ${PROBES.toFixed(1)};
				if ( shadow > 0.001 && shadow < 0.999 ) {
					int most = shadowRadius > ${WIDE.toFixed(1)} ? ${TAPS.length} : ${NARROW};
					for ( int i = ${PROBES}; i < most; i ++ ) sum += softTap( shadowMap, shadowCoord.xyz, turn, slope, i );
					shadow = sum / float( most );
				}${src.slice(to + TO.length)}`;
}

const SOFT = softShadowChunk(PLAIN);

// Picks the filter for materials compiled from here on. Low keeps three's own, so its shaders cost
// nothing extra. Switching to or from Low changes the number of lights, which compiles every lit
// material again and picks up the change.
export function setSoftShadows(on) {
  THREE.ShaderChunk[CHUNK] = on ? SOFT : PLAIN;
}
