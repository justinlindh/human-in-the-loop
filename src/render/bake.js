import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRAIL_GLSL } from './trail.js';

// Character part baking: the rigid parts under one animated pivot become a single mesh drawn with
// one material. Each vertex carries its source material's colour, roughness, metalness, and
// whether the mood tint applies to it, so the result shades the same as the separate parts.

const LUMA = 'vec3(0.2126, 0.7152, 0.0722)';

// The least light a person is seen by, set after dark (lighting.js). The lamps hang where they hang,
// so from the far side of the office they light only backs. This follows the view instead: it lifts
// whatever the lamps leave dark, and fades out wherever they already reach. It falls on people alone,
// so the room keeps its night. The small constant keeps black hair from swallowing it.
const least = { value: new THREE.Color(0, 0, 0) };
export function setLeastLight(color) { least.value.copy(color); }
// Draws with it off, for scenes that bring their own lights (portraits, the interview feed).
const NONE = new THREE.Color(0, 0, 0);
export function withoutLeastLight(draw) {
  const was = least.value;
  least.value = NONE;
  try { draw(); } finally { least.value = was; }
}
const LEAST_GLSL = `
  vec3 dim = uLeast * (diffuseColor.rgb + 0.025) * (0.6 + 0.4 * max(dot(normal, vec3(-0.4, 0.5, 0.77)), 0.0));
  outgoingLight = sqrt(outgoingLight * outgoingLight + dim * dim);
`;

// One material per character (it holds that character's tint); every one shares a shader program.
// least: false for a thing rather than a person, which keeps to the light of the room.
export function bakedMaterial({ least: lit = true } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0 });
  m.userData.tint = { value: 0 };
  // How far loose hair and scarf ends lag, in the head's and the torso's space (trail.js).
  m.userData.trail = [{ value: new THREE.Vector4(0, 0, 0, 0) }, { value: new THREE.Vector4(0, 0, 0, 0) }];
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTint = m.userData.tint;
    sh.uniforms.uLeast = lit ? least : { value: NONE };
    sh.vertexShader = trailing(sh, m).vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSurf;\nvarying vec3 vSurf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = aSurf;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurf;\nuniform float uTint;\nuniform vec3 uLeast;')
      .replace('#include <opaque_fragment>', `${LEAST_GLSL}\n#include <opaque_fragment>`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, ${LUMA})) * 0.92, uTint * vSurf.z);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSurf.y;');
  };
  m.customProgramCacheKey = () => 'hitl-baked-character';
  return m;
}

// Adds the lag of a baked material's loose ends to a vertex shader.
function trailing(sh, material) {
  [sh.uniforms.uTrailHead, sh.uniforms.uTrailBody] = material.userData.trail;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\nattribute vec2 aTrail;\nuniform vec4 uTrailHead, uTrailBody;\n${TRAIL_GLSL}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = trailedScarf(trailedHair(transformed, uTrailHead, aTrail.x), uTrailBody, aTrail.y);');
  return sh;
}

// The normals-only stand-in for a baked material in the shading pass, which draws every mesh with a
// material of its own: loose ends have to be where the picture has them.
export function bakedNormals(material) {
  if (material.userData.normals) return material.userData.normals;
  const m = new THREE.MeshNormalMaterial({ blending: THREE.NoBlending });
  m.allowOverride = false;
  m.onBeforeCompile = (sh) => { trailing(sh, material); };
  m.customProgramCacheKey = () => 'hitl-baked-normals';
  material.addEventListener('dispose', () => m.dispose());
  return (material.userData.normals = m);
}

// Merges the meshes under `nodes` into one mesh in `into`'s space. `tintable(material)` says which
// source materials follow the mood tint. A node's `userData.trail` is the rule for its loose ends
// (trail.js). The source meshes are detached. Returns the new mesh.
export function bakeParts(nodes, into, material, tintable) {
  into.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(into.matrixWorld).invert();
  const geos = [];
  let cast = false;
  let noAO = true;
  const sources = [];
  for (const n of nodes) {
    n.updateMatrixWorld(true);
    n.traverse((o) => { if (o.isMesh && o.visible !== false) sources.push([o, n.userData.trail]); });
  }
  for (const [o, rule] of sources) {
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    const surf = new Float32Array(n * 3);
    const c = mat.color ?? new THREE.Color(1, 1, 1);
    const t = tintable(mat) ? 1 : 0;
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      surf[i * 3] = mat.roughness ?? 0.8; surf[i * 3 + 1] = mat.metalness ?? 0; surf[i * 3 + 2] = t;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 3));
    const trail = new Float32Array(n * 2), at = g.attributes.position;
    if (rule) for (let i = 0; i < n; i++) trail[i * 2 + rule.channel] = rule.weight(at.getX(i), at.getY(i), at.getZ(i));
    g.setAttribute('aTrail', new THREE.BufferAttribute(trail, 2));
    geos.push(g);
    cast ||= o.castShadow;
    noAO &&= !!o.userData.noAO;
  }
  for (const n of nodes) n.removeFromParent();
  if (!geos.length) return null;
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  mesh.userData.cast = cast;
  if (noAO) mesh.userData.noAO = true;
  mesh.name = 'baked';
  into.add(mesh);
  return mesh;
}
