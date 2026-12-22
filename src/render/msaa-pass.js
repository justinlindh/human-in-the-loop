import * as THREE from 'three';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';

// Draws the scene into a multisampled target of its own and copies the result on, so only the scene
// pays for the samples and every pass after it works on ordinary targets.
export class MsaaRenderPass extends RenderPass {
  constructor(scene, camera, samples = 4) {
    super(scene, camera);
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples });
    this.target.texture.name = 'scene-msaa';
    this.copy = new THREE.ShaderMaterial({ ...CopyShader, uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms), depthTest: false, depthWrite: false });
    this.copy.uniforms.tDiffuse.value = this.target.texture;
    this.quad = new FullScreenQuad(this.copy);
  }

  setSize(w, h) { this.target.setSize(w, h); }

  render(renderer, writeBuffer, readBuffer, dt, mask) {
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
