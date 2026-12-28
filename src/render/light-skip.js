import * as THREE from 'three';
import './fill-light.js';   // edits the same chunk, and has to have done so before it is read here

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

// A driver that cannot compile the patched loops would leave every lit surface black, so the renderer
// draws a throwaway scene with them first and takes three's own chunk back if a program fails. It has
// to run before any other material compiles: three's program cache does not look at chunk source, so
// a failed program would be handed out again. Returns whether the early exits are in use.
export function checkLightSkip(renderer, chunk = patched) {
  // A renderer without `debug` is a stand-in that compiles nothing.
  if (!chunk || !renderer.debug) return false;
  THREE.ShaderChunk[CHUNK] = chunk;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 3;
  const geometry = new THREE.PlaneGeometry();
  const materials = [new THREE.MeshStandardMaterial(), new THREE.MeshLambertMaterial()];
  materials.forEach((m, i) => {
    const mesh = new THREE.Mesh(geometry, m);
    mesh.position.x = i - 0.5;
    mesh.receiveShadow = mesh.castShadow = true;
    scene.add(mesh);
  });
  const point = new THREE.PointLight();
  const spot = new THREE.SpotLight();
  spot.castShadow = true;
  spot.position.z = point.position.z = 2;
  scene.add(point, spot);
  const target = new THREE.WebGLRenderTarget(4, 4);
  const { onShaderError, checkShaderErrors } = renderer.debug;
  const before = renderer.getRenderTarget();
  let ok = true;
  renderer.debug.checkShaderErrors = true;
  renderer.debug.onShaderError = () => { ok = false; };
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  } catch {
    ok = false;
  } finally {
    renderer.setRenderTarget(before);
    Object.assign(renderer.debug, { onShaderError, checkShaderErrors });
    // Disposing the materials drops their programs from the cache.
    for (const it of [geometry, target, spot, point, ...materials]) it.dispose();
    renderer.info.reset();
  }
  if (!ok) {
    THREE.ShaderChunk[CHUNK] = PLAIN;
    console.warn('light-skip: this driver cannot compile the early exits, so unlit lamps cost full price');
  }
  return ok;
}
