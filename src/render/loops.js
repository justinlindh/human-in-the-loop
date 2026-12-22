import * as THREE from 'three';
import { PALETTE as P } from './palette.js';

// The yellow loop on the floor round everyone who is waiting on the player, or whom a previewed
// choice would cost (docs/design/ui/kit/KIT-RULES.md, rule 3). It lies in the scene, so furniture and
// people hide it. The line keeps its width in screen pixels at every zoom and turn, as drawn in the kit.

const ROOM = 32;              // loops the mesh has room for; asked for more, it is rebuilt with that much again
const RADIUS = 0.65;          // metres: clears a desk chair's feet
const MIN_RADIUS_PX = 9;      // far out, on a phone, it grows on the floor rather than vanish
const LINE_PX = 5, SMALL_LINE_PX = 4, SMALL_BELOW_PX = 1400;   // the kit's --size-loop, and where "small" starts
const EDGE_PX = 1.5;          // the dark hairline either side
const MAX_LINE = 0.25;        // of the radius: far out the line thins, so it never fills the loop
const FP_LINE = 0.1;          // the same in first person, where the far side is seen edge on
const FLOOR_Y = 0.03;         // over the mats and rugs
const BREATH_S = 2.4, BREATHS = 3, BREATH = 0.04;   // the kit's --move-loop

// How much larger the loop is drawn, `t` seconds after it appeared: it breathes, then rests.
export function breath(t) {
  if (t <= 0 || t >= BREATH_S * BREATHS) return 1;
  return 1 + BREATH * (0.5 - 0.5 * Math.cos((t / BREATH_S) * Math.PI * 2));
}

// The ids asked for, once each, keeping how long each one's loop has been up.
export function nextLoops(shown, ids) {
  return new Map((ids ?? []).map((id) => [id, shown.get(id) ?? 0]));
}

// three's ACES tone mapping: into its colour space, a curve on each channel, and back out.
const ACES_IN = [0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777];
const ACES_OUT = [1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602];
const aces = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
function unAces(y) {
  let lo = 0, hi = 50;
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (aces(m) < y) lo = m; else hi = m; }
  return lo;
}
// The scene colour that the tone mapping turns into `hex`, so the loop matches the interface's yellow.
export function beforeToneMapping(hex, exposure) {
  const c = new THREE.Color(hex), v = new THREE.Vector3(c.r, c.g, c.b);
  v.applyMatrix3(new THREE.Matrix3().set(...ACES_OUT).invert());
  v.set(unAces(v.x), unAces(v.y), unAces(v.z));
  return v.applyMatrix3(new THREE.Matrix3().set(...ACES_IN).invert()).multiplyScalar(0.6 / exposure);
}

const vertexShader = `
  uniform float uReach;
  varying vec2 vAt;
  varying float vRadius;
  void main() {
    vRadius = length(instanceMatrix[0].xyz);
    vAt = position.xz * uReach;
    vec3 at = instanceMatrix[3].xyz + vec3(vAt.x, 0.0, vAt.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
  }`;
const fragmentShader = `
  uniform vec3 uYellow, uDark;
  uniform float uLine, uEdge, uMaxLine;
  varying vec2 vAt;
  varying float vRadius;
  void main() {
    float r = length(vAt);
    float px = max(length(vec2(dFdx(r), dFdy(r))), 1e-5);   // metres of floor under one pixel, across the line
    float unit = min(px, uMaxLine / uLine);
    float off = abs(r - vRadius), half_ = 0.5 * uLine * unit;
    float cover = clamp((half_ + uEdge * unit - off) / px + 0.5, 0.0, 1.0);
    if (cover <= 0.0) discard;
    gl_FragColor = vec4(mix(uDark, uYellow, clamp((half_ - off) / px + 0.5, 0.0, 1.0)), cover);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createLoops({ parent, exposure }) {
  let shown = new Map();   // id -> seconds its loop has been up
  let mesh = null;
  const at = new THREE.Matrix4();
  const still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  function build() {
    const material = new THREE.ShaderMaterial({
      uniforms: { uYellow: { value: beforeToneMapping(P.turn, exposure) }, uDark: { value: beforeToneMapping(P.turn_line, exposure) }, uReach: { value: 1 }, uLine: { value: LINE_PX }, uEdge: { value: EDGE_PX }, uMaxLine: { value: 1 } },
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
    });
    mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material, Math.ceil(shown.size / ROOM) * ROOM);
    mesh.name = 'loops';
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.count = 0;
    parent.add(mesh);
  }
  function dispose() {
    mesh?.removeFromParent();
    mesh?.geometry.dispose();
    mesh?.material.dispose();
    mesh?.dispose();
    mesh = null;
  }

  return {
    set(ids) {
      shown = nextLoops(shown, ids);
      if (shown.size <= (mesh?.instanceMatrix.count ?? 0)) return;
      dispose();
      build();
    },
    // floorOf(id): where they stand, or null when they aren't there to see. wpp: metres of view per CSS
    // pixel, or 0 for a perspective camera. ratio: drawn pixels per CSS pixel. viewW: CSS pixels.
    update(dt, { floorOf, wpp, ratio, viewW }) {
      if (!mesh) return;
      const u = mesh.material.uniforms, radius = Math.max(RADIUS, MIN_RADIUS_PX * wpp);
      let n = 0;
      for (const [id, t] of shown) {
        const p = floorOf(id);
        if (!p) continue;
        shown.set(id, t + dt);
        at.makeScale(radius * (still?.matches ? 1 : breath(t)), 1, 1).setPosition(p.x, FLOOR_Y, p.z);
        mesh.setMatrixAt(n++, at);
      }
      mesh.count = n;
      mesh.visible = n > 0;
      if (!n) return;
      mesh.instanceMatrix.needsUpdate = true;
      u.uLine.value = (viewW < SMALL_BELOW_PX ? SMALL_LINE_PX : LINE_PX) * ratio;
      u.uEdge.value = EDGE_PX * ratio;
      u.uMaxLine.value = radius * (wpp ? MAX_LINE : FP_LINE);
      u.uReach.value = radius * (1 + BREATH + MAX_LINE);
    },
    get ids() { return [...shown.keys()]; },
    get drawn() { return mesh?.visible ? mesh.count : 0; },
    dispose,
  };
}
