// What the closing scenes of an ambition move: the piece in the office with the parts that come alive, and an
// agent that holds out a button.
//
// createRocket(parts) -> { root, ship, cable(t), lights(k), flame(k), dispose }   for 'growth'
//   parts    the opened piece's, by name (office.js stagePiece); they are thrown away after the scene
//   root     what they are all in: stands on y = 0 and faces +z
//   ship     what lifts off; the pad, its tower and the power strip stay
//   cable    draws the cable from the strip to the ship wherever that is, `out` seconds after its plug came
//            out (0 or less: still in)
//   lights   1: on, 0: dark
//   flame    0..1, how much fire comes out
// createButtonAgent({ body, trim }, { low }) -> { root, button, say(text), press(k), reach(k), dispose }
//   a station that holds out a button: body and trim are an agent's own shapes (agents.js), button
//   where a hand has to land (a point in root's space), press 0..1 how far the button is down, reach
//   0..1 how far its arm is out.
// createHeart(parts) -> { root, heart, pixel, gap, filled, row(k, bright, light), dispose }   for 'craft'
//   root     the whole piece; heart: what turns and beats in it
//   pixel    a copy of the last one, by its middle, for somebody to carry
//   gap      where that belongs, a point in heart's space
//   filled   whether it is there: set it, and one of the two is hidden
//   row      line k, 0 (the lowest) to 4: bright 0 dull to 1 its own colour; light 0 dark, 1 lit, more for a flash

import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { mat, glow } from './materials.js';
import { mesh, roundedBox, roundedCylinder } from './prims.js';

const { min, max, sqrt, PI } = Math;

// A flat display with big type on it, that is only drawn again when the words change.
function display(w, h, { px = 256, size = 0.62, ink = P.screen_amber } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = px; canvas.height = Math.round((px * h) / w);
  const map = new THREE.CanvasTexture(canvas), c = canvas.getContext('2d');
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map }));
  let shown = null;
  const write = (text) => {
    if (text === shown) return;
    shown = text;
    const { width: W, height: H } = canvas;
    c.fillStyle = P.screen_bg; c.fillRect(0, 0, W, H);
    c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
    let s = H * size;
    do c.font = `700 ${s}px Fredoka, sans-serif`; while (c.measureText(text).width > W * 0.88 && (s -= 4) > 12);
    c.fillText(text, W / 2, H * 0.53);
    map.needsUpdate = true;
  };
  return { plane, write, dispose() { plane.geometry.dispose(); plane.material.dispose(); map.dispose(); } };
}

// Its cable is this long, so it is tight once the rocket is 30 cm up.
const CABLE = { long: 1.02, r: 0.014, bits: 16, thick: 6 };
const FLING = { s: 0.55, up: 0.42, to: [0.5, 0.02, 0.62] };   // where the plug lands, and how it gets there

export function createRocket(parts) {
  const { rocket: ship, cable_strip: { position: strip }, cable_rocket: { position: socket }, stage1_cable: fixed } = parts;
  const root = ship.parent, nozzle = parts.nozzle.position.y, own = [];

  // Lights of its own, so the office's don't go out with them; and under a name that keeps them out of the
  // office's blinking (office.js leds).
  const lamps = [];
  for (const name of ['stage1_leds', 'stage2_leds', 'stage3_window']) parts[name].traverse((o) => {
    if (!o.isMesh) return;
    const shared = o.material, m = shared.clone();
    o.name = 'ship_light';
    o.material = m; own.push(m); lamps.push({ m, shared });
  });
  const lights = (k) => { for (const { m, shared } of lamps) m.emissiveIntensity = shared.emissiveIntensity * k; };

  const cones = [[0.15, 'flame_glow', 2.2], [0.085, 'paper', 2.4]].map(([r, name, power], i) => {
    const g = new THREE.ConeGeometry(r, 1, 18, 1, true).rotateX(PI).translate(0, -0.5, 0), m = mesh(g, glow(name, power), 0, nozzle + 0.02, 0, { cast: false, receive: false });
    own.push(g);
    m.visible = false;
    m.userData.long = i ? 0.7 : 1;
    ship.add(m);
    return m;
  });
  // Down to the pad and no further.
  const flame = (k) => { for (const c of cones) { c.visible = k > 0.01; c.scale.set(0.75 + 0.25 * k, max(0.01, k * c.userData.long * (0.05 + ship.position.y)), 0.75 + 0.25 * k); } };

  const wire = new THREE.Mesh(new THREE.BufferGeometry(), mat('ink')), plug = new THREE.Group(), line = Array.from({ length: CABLE.bits + 1 }, () => new THREE.Vector3());
  const curve = new THREE.CatmullRomCurve3(line), a = new THREE.Vector3(), b = new THREE.Vector3();
  wire.castShadow = true;
  plug.add(mesh(roundedBox(0.05, 0.05, 0.06, 0.014), mat('plastic_white')), mesh(roundedBox(0.03, 0.008, 0.03, 0.002), mat('metal_soft'), 0, 0, 0.04));
  root.add(wire, plug);
  fixed.visible = false;
  function cable(out) {
    const k = min(1, max(0, out / FLING.s));
    a.copy(strip).lerp(b.set(...FLING.to), k);
    a.y = max(0.02, a.y + FLING.up * 4 * k * (1 - k));
    ship.updateMatrix();
    b.copy(socket).applyMatrix4(ship.matrix);
    // It hangs through by whatever it is longer than the way, and what lies on the floor lies there in a bow.
    const way = a.distanceTo(b), slack = max(0, CABLE.long - way), sag = sqrt(0.375 * way * slack);
    line.forEach((p, i) => {
      const u = i / CABLE.bits, hang = 4 * u * (1 - u) * sag;
      p.copy(a).lerp(b, u);
      const under = max(0, 0.016 - (p.y - hang));
      p.y = max(0.016, p.y - hang);
      p.x += under * 0.7; p.z += under * 0.7;
    });
    curve.updateArcLengths();
    wire.geometry.dispose();
    wire.geometry = new THREE.TubeGeometry(curve, CABLE.bits * 2, CABLE.r, CABLE.thick);
    plug.position.copy(a);
    plug.rotation.set(k ? k * 7 : -PI / 2, k * 2.2, 0);
  }
  cable(0);
  return { root, ship, cable, lights, flame, dispose() { wire.geometry.dispose(); for (const o of own) o.dispose(); } };
}

export const REACH = 0.5;            // metres from the agent's middle to the button it holds out
// The tray, as low as a standing hand comes down; and where an agent's face is (agents.js).
const TRAY = { y: 0.355 }, FACE = { y: 0.84 + 0.0155, z: -0.03 + 0.0985, w: 0.45, h: 0.29, tilt: -0.16 };
const CAP = { r: 0.062, h: 0.05, dip: 0.024 };

export function createButtonAgent({ body, trim }, { low = false } = {}) {
  const root = new THREE.Group(), white = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const tint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, color: new THREE.Color(P.case_teal) });
  root.name = 'ambition_agent';
  // One instance each, as the stations are drawn (agents.js): their shader is there already. Not on Low, where
  // the stations cast no shadow, so that an instance's shadow would need shaders of its own.
  const shell = [[body, white], [trim, tint]].map(([shape, material]) => {
    if (low) return mesh(shape, material);
    const m = new THREE.InstancedMesh(shape, material, 1);
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    m.castShadow = m.receiveShadow = true;
    return m;
  });
  root.add(...shell);
  const face = display(FACE.w, FACE.h, { size: 0.6, ink: P.screen_cyan });
  face.plane.rotation.x = FACE.tilt;
  face.plane.position.set(0, FACE.y, FACE.z);
  const tray = new THREE.Group(), rod = mesh(roundedBox(0.05, 0.035, 1, 0.012), mat('metal_soft'), 0, TRAY.y - 0.03, 0);
  const cap = mesh(roundedCylinder(CAP.r - 0.004, CAP.r, CAP.h, 0.016, 24), mat('alarm_red'));
  tray.add(mesh(roundedCylinder(0.112, 0.118, 0.03, 0.012, 28), mat('plastic_white'), 0, TRAY.y - 0.015, 0), mesh(roundedCylinder(0.088, 0.1, 0.04, 0.012, 24), mat('plastic_charcoal'), 0, TRAY.y, 0), cap);
  root.add(face.plane, rod, tray);
  const press = (k) => cap.position.set(0, TRAY.y + 0.028 - CAP.dip * k, 0);
  // Out of its post, as far as it goes.
  const reach = (k) => { tray.position.z = 0.16 + (REACH - 0.16) * k; rod.scale.z = tray.position.z; rod.position.z = tray.position.z / 2; };
  press(0); reach(0);
  return {
    root, say: face.write, press, reach,
    button: new THREE.Vector3(0, TRAY.y + 0.028 + CAP.h, REACH),
    dispose() { face.dispose(); for (const m of shell) m.dispose?.(); white.dispose(); tint.dispose(); body.dispose(); trim.dispose(); },
  };
}

const DULL = 0.5, SHINE = 0.34;     // a pixel's own colour before it is lit, and how much of it glows once it is
// What a colour glows with: the nearer it is to white, the less, or it would burn out next to the others.
const glowOf = (c) => c.clone().multiplyScalar(1 - 0.85 * Math.min(c.r, c.g, c.b));
export function createHeart(parts) {
  const { heart, stage3_last_pixel: last } = parts, root = heart.parent, lines = [];
  const add = (o, k) => o.traverse((m) => {
    if (!m.isMesh) return;
    const shared = m.material, own = shared.clone();
    own.emissive = glowOf(shared.color);
    m.material = own;
    (lines[k] ??= []).push({ own, shared });
  });
  const row = (k, bright, light) => { for (const { own, shared } of lines[k]) { own.color.copy(shared.color).multiplyScalar(DULL + (1 - DULL) * bright); own.emissiveIntensity = SHINE * light; } };
  // The copy is taken from the shared colours, so it is bright from the start.
  heart.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(last), gap = heart.worldToLocal(box.getCenter(new THREE.Vector3())), pixel = new THREE.Group(), copy = last.clone();
  copy.position.sub(gap);
  pixel.add(copy);
  const bright = [];
  copy.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.emissive = m.material.color.clone(); m.material.emissiveIntensity = SHINE; bright.push(m.material); } });
  for (let k = 0; k < 5; k++) add(parts[`stage3_row${k + 1}`], k);
  add(last, 3);
  return {
    root, heart, pixel, gap, row,
    set filled(on) { last.visible = on; pixel.visible = !on; },
    get filled() { return last.visible; },
    dispose() { pixel.removeFromParent(); for (const m of [...bright, ...lines.flat().map((l) => l.own)]) m.dispose(); },
  };
}

// The lighthouse's beam: a cone of light that is brightest at the lamp and gone at its far end.
const BEAM = { long: 3.4, near: 0.07, far: 0.42, bits: 28, bright: 0.6 };
export function createBeam() {
  const g = new THREE.CylinderGeometry(BEAM.far, BEAM.near, BEAM.long, BEAM.bits, 6, true).rotateX(PI / 2).translate(0, 0, BEAM.long / 2);
  const z = g.attributes.position, colors = new Float32Array(z.count * 3), warm = new THREE.Color(P.lamp_warm);
  for (let i = 0; i < z.count; i++) { const k = max(0, 1 - z.getZ(i) / BEAM.long) ** 1.4; colors.set([warm.r * k, warm.g * k, warm.b * k], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Its light only adds up, so both sides can be drawn at once, with one shader.
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
  const root = new THREE.Mesh(g, m);
  root.renderOrder = 5;
  return {
    root,
    // k: how bright; short: how many metres before `to` it is gone.
    aim(from, to, k, short = 0) {
      root.position.copy(from); root.lookAt(to);
      root.scale.z = max(0.3, from.distanceTo(to) - short) / BEAM.long;
      m.opacity = BEAM.bright * k;
    },
    dispose() { root.removeFromParent(); g.dispose(); m.dispose(); },
  };
}

// The thank-you note: a sticky note, curled up a little at the bottom, with its front toward +z.
const NOTE = { w: 0.27, h: 0.24, curl: 0.03, px: 512 };
export function createNote() {
  const canvas = document.createElement('canvas');
  canvas.width = NOTE.px; canvas.height = Math.round((NOTE.px * NOTE.h) / NOTE.w);
  const c = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  c.fillStyle = P.duck_yellow; c.fillRect(0, 0, W, H);
  c.fillStyle = P.ink; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = '700 150px Fredoka, sans-serif';
  c.fillText('THANK', W / 2, H * 0.19); c.fillText('YOU', W / 2 - 62, H * 0.5);
  c.fillStyle = P.role_designer;
  c.save(); c.translate(W / 2 + 150, H * 0.48); c.scale(5.4, 5.4); c.beginPath();
  c.moveTo(0, 9); c.bezierCurveTo(-16, -3, -8, -15, 0, -6); c.bezierCurveTo(8, -15, 16, -3, 0, 9); c.fill(); c.restore();
  c.fillStyle = P.ink; c.font = '700 74px Fredoka, sans-serif';
  c.fillText('your customers', W / 2, H * 0.83, W * 0.94);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const g = new THREE.PlaneGeometry(NOTE.w, NOTE.h, 1, 6), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, NOTE.curl * max(0, 0.5 - p.getY(i) / NOTE.h) ** 2);
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.9, side: THREE.DoubleSide });
  const root = new THREE.Mesh(g, m);
  root.castShadow = true;
  return { root, high: NOTE.h, glow(k) { m.emissiveIntensity = k; }, dispose() { root.removeFromParent(); g.dispose(); m.dispose(); map.dispose(); } };
}

// How a stage pops up: a little too big, then right.
export const pop = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;
