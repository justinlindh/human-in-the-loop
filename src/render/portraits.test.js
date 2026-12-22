import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// A stand-in renderer: records the visible characters in the scene at each draw, and its warm-up
// compile never finishes, as on a first frame.
const draws = vi.hoisted(() => []);
vi.mock('three', async (importOriginal) => {
  const T = await importOriginal();
  class FakeRenderer {
    constructor() { this.debug = {}; this.domElement = {}; }
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    getContext() { return {}; }
    compileAsync() { return new Promise(() => {}); }
    render(scene) { draws.push(scene.children.filter((o) => !o.isLight && o.visible)); }
  }
  return { ...T, WebGLRenderer: FakeRenderer };
});

const models = vi.hoisted(() => new Map());
vi.mock('./models.js', () => ({ getTemplate: (name) => models.get(name), loadModels: async () => {} }));

const { createPortraits, portraitCamera, fitAcross, reachAcross, IDEA_YAW } = await import('./portraits.js');
const { createCharacter } = await import('./character.js');
const { ADVISORS, advisorPerson } = await import('./advisors.js');

beforeAll(async () => {
  for (const name of ['chibi', 'chibi_rig']) {
    const b = readFileSync(new URL(`../../public/models/${name}.glb`, import.meta.url));
    const gltf = await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
    gltf.scene.userData.clips = gltf.animations;
    models.set(name, gltf.scene);
  }
});
afterEach(() => { vi.unstubAllGlobals(); draws.length = 0; });

function stubDocument() {
  const ctx = new Proxy({}, { get: (_, k) => k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {} });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx, width: 0, height: 0, style: {} }) });
}

it('a caricature drawn before the warm-up finishes shows only its own character', () => {
  stubDocument();
  const portraits = createPortraits({ ready: () => true });
  const out = portraits.caricature({ id: 's1', role: 'designer', appearance: {} }, 128);
  expect(out).not.toBeNull();
  expect(draws).toHaveLength(1);
  expect(draws[0]).toHaveLength(1);
  // The caricature's big-head body, not the warm-up probe's plain one.
  expect(draws[0][0].scale.y).toBeCloseTo(0.82);
});

it('keeps every advisor\'s hair and raised hand inside the frame', () => {
  stubDocument();
  const camera = portraitCamera();
  for (const key of Object.keys(ADVISORS)) {
    const p = advisorPerson(key, { idea: true });
    const c = createCharacter(p.appearance, p.roleColor, { role: p.role, seed: p.id });
    c.setAnim('wave');
    c.root.rotation.y = IDEA_YAW;
    c.update(p.poseT);
    fitAcross(c, camera);
    const [lo, hi] = reachAcross(c, camera);
    expect([key, lo > -0.99, hi < 0.99]).toEqual([key, true, true]);
    expect([key, c.root.scale.x > 0.8]).toEqual([key, true]);
    c.dispose();
  }
});

it('looks level out of someone\'s eyes, whatever the raised chin', () => {
  stubDocument();
  const c = createCharacter({}, '#4f8cff', { role: 'engineer', seed: 'x' });
  for (let i = 0; i < 40; i++) c.update(1 / 30);
  const p = c.probe();
  expect(Math.asin(p.forward.y)).toBeGreaterThan(0.08);
  expect(Math.abs(Math.asin(p.sight.y))).toBeLessThan(0.02);
  c.dispose();
});
