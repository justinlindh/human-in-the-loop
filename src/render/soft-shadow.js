import * as THREE from 'three';

// Soft shadows without speckle. three's PCF filter takes 5 samples turned by per-pixel noise, which
// leaves grain across a wide penumbra, and its flat disk makes a sloped or grazing surface shadow
// itself. This filter takes more samples and tilts the depth test along the receiving surface.
const CHUNK = 'shadowmap_pars_fragment';
const PLAIN = THREE.ShaderChunk[CHUNK];
const SAMPLES = 20;
const MAX_TILT = 0.004; // the most the test depth may move along the surface, in shadow map depth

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
  // The slope comes from screen derivatives, so it is worked out before the frustum branch.
  return `${src.slice(0, at)}
			vec3 sdx = dFdx( shadowCoord.xyz ), sdy = dFdy( shadowCoord.xyz );
			float det = sdx.x * sdy.y - sdx.y * sdy.x;
			vec2 slope = abs( det ) < 1e-12 ? vec2( 0.0 )
				: vec2( sdy.y * sdx.z - sdx.y * sdy.z, sdx.x * sdy.z - sdy.x * sdx.z ) / det;
${src.slice(at, from)}vec2 radius = shadowRadius / shadowMapSize;
				float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				float sum = 0.0;
				for ( int i = 0; i < ${SAMPLES}; i ++ ) {
					vec2 o = vogelDiskSample( i, ${SAMPLES}, phi ) * radius;
					float tilt = clamp( dot( o, slope ), - ${MAX_TILT}, ${MAX_TILT} );
					sum += texture( shadowMap, vec3( shadowCoord.xy + o, shadowCoord.z + tilt ) );
				}
				shadow = sum / float( ${SAMPLES} );${src.slice(to + TO.length)}`;
}

const SOFT = softShadowChunk(PLAIN);

// Picks the filter for materials compiled from here on. Low keeps three's own, so its shaders cost
// nothing extra. A quality switch changes the number of lights, which compiles every lit material
// again and picks up the change.
export function setSoftShadows(on) {
  THREE.ShaderChunk[CHUNK] = on ? SOFT : PLAIN;
}
