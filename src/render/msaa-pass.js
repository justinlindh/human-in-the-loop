import * as THREE from 'three';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';

// The most samples each quality may use, and the most graphics memory they may take. A dense or very
// large display drops to fewer samples, then to none: its pixels are small enough to hide the steps.
const MOST = { high: 4, medium: 2, low: 0 };
const BUDGET = 150e6;
const COLOR = 8, DEPTH = 4; // bytes a pixel: half-float RGBA, 24-bit depth

// What the target takes: colour and depth for every sample, and the plain copy they resolve into,
// which three also gives a depth buffer.
export const msaaBytes = (pixels, samples) => (samples ? pixels * (COLOR + DEPTH) * (samples + 1) : 0);

export function samplesFor(quality, pixels) {
  return [4, 2].find((s) => s <= (MOST[quality] ?? 0) && msaaBytes(pixels, s) <= BUDGET) ?? 0;
}

// Draws the scene into a multisampled target of its own and copies the result on, so only the scene
// pays for the samples and every pass after it works on ordinary targets. With no samples it is an
// ordinary render pass and holds no memory.
export class MsaaRenderPass extends RenderPass {
  constructor(scene, camera, quality) {
    super(scene, camera);
    this.quality = quality;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, resolveDepthBuffer: false });
    this.target.texture.name = 'scene-msaa';
    this.copy = new THREE.ShaderMaterial({ ...CopyShader, uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms), depthTest: false, depthWrite: false });
    this.copy.uniforms.tDiffuse.value = this.target.texture;
    this.quad = new FullScreenQuad(this.copy);
  }

  get samples() { return this.target.samples; }

  // Takes drawing buffer pixels, as the composer gives them.
  setSize(w, h) {
    this.target.setSize(w, h);
    this.#fit();
  }

  setQuality(quality) {
    this.quality = quality;
    this.#fit();
  }

  #fit() {
    const n = samplesFor(this.quality, this.target.width * this.target.height);
    if (n === this.target.samples) return;
    // three allocates the target again, with the new count, the next time it is drawn into.
    this.target.dispose();
    this.target.samples = n;
  }

  render(renderer, writeBuffer, readBuffer, dt, mask) {
    if (!this.samples) { super.render(renderer, writeBuffer, readBuffer, dt, mask); return; }
    super.render(renderer, writeBuffer, this.target, dt, mask);
    renderer.setRenderTarget(readBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.target.dispose();
    this.copy.dispose();
    this.quad.dispose();
  }
}
