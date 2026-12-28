import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createSurroundings } from './surroundings.js';
import { stageLayout } from './layout.js';

// The clouds and signs are painted on canvases, which come out blank here.
beforeAll(() => {
  const paint = new Proxy({}, { get: (t, k) => t[k] ?? (() => ({ addColorStop() {}, width: 1 })), set: (t, k, v) => { t[k] = v; return true; } });
  vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, getContext: () => paint }) });
});
afterAll(() => vi.unstubAllGlobals());

// Stands in for the GPU renderer, and records which target each submitted pass goes to.
function recorder() {
  const passes = [];
  let into = null;
  return { passes, autoClear: true, shadowMap: { autoUpdate: true }, getRenderTarget: () => into, setRenderTarget(t) { into = t; }, clear() {}, render() { passes.push(into); } };
}

function town(stage) {
  const renderer = recorder(), sun = new THREE.DirectionalLight(0xffffff, 3), hemi = new THREE.HemisphereLight();
  sun.position.set(4, 9, 5);
  // Given a renderer it could reach, so a pass submitted from an update would be counted.
  const out = createSurroundings({ parent: new THREE.Scene(), lighting: { sun, hemi }, renderer });
  out.setStage(stage, stageLayout(stage));
  return { out, renderer, sun };
}

describe('the outdoors', () => {
  it.each([0, 1, 2])('submits nothing while it is only updated (office %i)', (stage) => {
    const { out, renderer, sun } = town(stage);
    for (let i = 0; i < 40; i++) {
      sun.position.x -= 0.2;                       // the sun moves, the light goes, and the view turns
      out.setViewYaw(Math.PI / 4 + i * 0.1);
      out.update(1 / 30, { night: i / 40 });
    }
    expect(renderer.passes).toHaveLength(0);
  });

  it('draws the shadow and the windows\' picture with the next drawn frame, whole, and then rests', () => {
    const { out, renderer, sun } = town(1);
    out.update(1 / 30, { night: 0 });
    out.draw(renderer);
    expect(renderer.passes).toHaveLength(2);
    expect(renderer.passes[1].texture).toBe(out.windowView);
    out.update(1 / 30, { night: 0 });
    out.draw(renderer);
    expect(renderer.passes).toHaveLength(2);
    sun.position.x = -6;                           // after frames nobody drew, one drawn frame is enough
    for (let i = 0; i < 5; i++) out.update(1 / 30, { night: 0 });
    out.draw(renderer);
    out.update(1 / 30, { night: 0 });
    out.draw(renderer);
    expect(renderer.passes).toHaveLength(3);
    expect(renderer.getRenderTarget()).toBe(null);
  });

  // The boxes that cast a shadow: the widths and tops of the offices and what they stand on.
  function shadows(out, renderer) {
    let boxes = null;
    const draw = renderer.render;
    renderer.render = (scene) => { boxes ??= scene.children.filter((o) => o.visible && o.geometry?.type === 'BoxGeometry').map((o) => { o.geometry.computeBoundingBox(); const { min, max } = o.geometry.boundingBox; return [max.x - min.x, +max.y.toFixed(2)]; }); };
    out.update(1 / 30, { night: 0 });
    out.draw(renderer);
    renderer.render = draw;
    return boxes;
  }
  const wide = (stage) => stageLayout(stage).W;

  it.each([1, 2])('keeps the shadow of the old office until the new one is down (to office %i)', (stage) => {
    const { out, renderer } = town(stage);
    const home = shadows(out, renderer);
    expect(home).toEqual([[wide(stage) + 0.5, 2.3]]);
    out.setStage(stage, stageLayout(stage), stageLayout(stage - 1));
    const during = shadows(out, renderer);
    expect(during).toContainEqual([wide(stage - 1), 2.6]);
    expect(during.filter(([w]) => w > wide(stage - 1)).every(([, top]) => top < -0.35)).toBe(true);
    out.setQuality();
    out.setEra(null);
    out.landed();
    expect(shadows(out, renderer)).toEqual(home);
    out.landed();                                  // an expansion lands too, and changes nothing here
    expect(shadows(out, renderer)).toBe(null);
  });
});
