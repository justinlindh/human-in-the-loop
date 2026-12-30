import * as THREE from 'three';
import { lathe, mergeStatic, roundedBox, roundedCylinder } from './prims.js';
import { glow, mat } from './materials.js';

// What people bring back from a big training, one thing for each, so the six can be told apart. Every
// one stands on its origin, its front to +z, and is as big as a head: it has to read from above too.

const { PI, sin, cos } = Math;
const part = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; return o; };
const ball = (r, w = 18) => new THREE.SphereGeometry(r, w, Math.ceil(w * 0.7));

// A parcel, taped shut, with its label: it ships.
function parcel() {
  const g = new THREE.Group(), W = 0.27, H = 0.2, D = 0.2;
  g.add(part(roundedBox(W, H, D, 0.012, 2), mat('cardboard'), 0, H / 2));
  g.add(part(roundedBox(0.06, H + 0.006, D + 0.006, 0.004, 1), mat('marker_blue'), 0, H / 2));
  g.add(part(roundedBox(0.1, 0.075, 0.006, 0.002, 1), mat('paper_sheet'), 0.085, 0.13, D / 2 + 0.002));
  const bow = [-1, 1].map((k) => { const o = part(new THREE.TorusGeometry(0.036, 0.013, 8, 16), mat('marker_blue'), k * 0.036, H + 0.028); o.rotation.x = PI / 2 - 0.9; o.rotation.z = k * 0.3; return o; });
  g.add(...bow, part(ball(0.02, 12), mat('marker_blue'), 0, H + 0.02));
  return g;
}

// A painter's palette with its dabs of colour, and the brush stuck through it.
function palette() {
  const g = new THREE.Group(), R = 0.17, board = new THREE.Shape();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * 2 * PI, r = R * (1 + 0.1 * cos(2 * a) - 0.2 * Math.exp(-(((a - 5.3) / 0.35) ** 2)));
    board[i ? 'lineTo' : 'moveTo'](r * cos(a), r * 0.86 * sin(a));
  }
  const hole = new THREE.Path();
  hole.absellipse(0.055, -0.065, 0.026, 0.03, 0, 2 * PI, true);
  board.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(board, { depth: 0.018, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 16 });
  g.add(part(geo, mat('wood_honey'), 0, 0.17, -0.01));
  ['marker_blue', 'led_red', 'duck_yellow', 'marker_green', 'marker_purple'].forEach((c, i) => {
    const a = 0.35 + i * 0.68, dab = part(ball(0.031, 12), mat(c), 0.112 * cos(a), 0.17 + 0.096 * sin(a), 0.016);
    dab.scale.z = 0.55;
    g.add(dab);
  });
  const brush = new THREE.Group();
  brush.add(part(new THREE.CylinderGeometry(0.009, 0.006, 0.26, 8), mat('wood_walnut')), part(new THREE.CylinderGeometry(0.013, 0.012, 0.04, 10), mat('metal_soft'), 0, 0.14), part(new THREE.ConeGeometry(0.018, 0.06, 10), mat('led_red'), 0, 0.185));
  brush.position.set(-0.07, 0.14, 0.045);
  brush.rotation.z = 0.45;
  g.add(brush);
  return g;
}

// A camping lantern, lit.
function lantern() {
  const g = new THREE.Group();
  g.add(part(roundedCylinder(0.085, 0.1, 0.06, 0.012, 24), mat('fabric_sage'), 0, 0.03));
  g.add(part(new THREE.CylinderGeometry(0.072, 0.072, 0.15, 20), glow('lamp_warm', 1.5, 'lantern'), 0, 0.13));
  for (let i = 0; i < 4; i++) g.add(part(new THREE.CylinderGeometry(0.007, 0.007, 0.16, 6), mat('metal_dark'), 0.08 * cos(PI / 4 + (i * PI) / 2), 0.13, 0.08 * sin(PI / 4 + (i * PI) / 2)));
  g.add(part(roundedCylinder(0.05, 0.1, 0.055, 0.012, 24), mat('fabric_sage'), 0, 0.235));
  g.add(part(ball(0.02, 10), mat('metal_dark'), 0, 0.27));
  const bail = part(new THREE.TorusGeometry(0.075, 0.008, 6, 18, PI), mat('metal_dark'), 0, 0.245);
  g.add(bail);
  return g;
}

// A light bulb, lit: a big idea.
function lightBulb() {
  const g = new THREE.Group();
  const globeOf = [[0, 0.33], [0.045, 0.322], [0.088, 0.296], [0.113, 0.252], [0.114, 0.212], [0.096, 0.168], [0.066, 0.13], [0.05, 0.1], [0.048, 0.085], [0, 0.085]].reverse();
  g.add(part(lathe(globeOf, 28, 'prize_bulb'), glow('duck_yellow', 0.75, 'bulb')));
  g.add(part(roundedCylinder(0.05, 0.046, 0.075, 0.008, 20), mat('metal_soft'), 0, 0.055));
  for (const y of [0.035, 0.056, 0.077]) { const o = part(new THREE.TorusGeometry(0.05, 0.007, 6, 20), mat('metal_soft'), 0, y); o.rotation.x = PI / 2; g.add(o); }
  g.add(part(roundedCylinder(0.03, 0.02, 0.022, 0.006, 16), mat('metal_dark'), 0, 0.01));
  return g;
}

// The book itself: a thick one, with a gold star.
function tome() {
  const g = new THREE.Group(), W = 0.23, H = 0.3, D = 0.085;
  g.add(part(roundedBox(W - 0.02, H - 0.024, D - 0.024, 0.006, 1), mat('paper_sheet'), 0.008, H / 2));
  for (const k of [-1, 1]) g.add(part(roundedBox(W, H, 0.014, 0.006, 2), mat('fabric_plum'), 0, H / 2, k * (D / 2 - 0.006)));
  g.add(part(roundedBox(0.016, H, D, 0.007, 2), mat('fabric_plum'), -W / 2 + 0.006, H / 2));
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.032 : 0.074, a = PI / 2 + (i * PI) / 5; star[i ? 'lineTo' : 'moveTo'](r * cos(a), r * sin(a)); }
  star.closePath();
  g.add(part(new THREE.ExtrudeGeometry(star, { depth: 0.008, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 }), mat('gold'), 0.004, H * 0.56, D / 2 + 0.002));
  g.add(part(roundedBox(0.13, 0.014, 0.006, 0.002, 1), mat('gold'), 0.004, H * 0.2, D / 2 + 0.003));
  return g;
}

// A globe on its stand.
function globe() {
  const g = new THREE.Group(), R = 0.118, sphere = new THREE.Group();
  g.add(part(roundedCylinder(0.05, 0.085, 0.035, 0.01, 20), mat('wood_walnut'), 0, 0.018), part(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 8), mat('gold'), 0, 0.05));
  sphere.add(part(ball(R, 24), mat('marker_blue')));
  for (const [lon, lat, r, sx, sy] of [[0.1, 0.5, 0.062, 1.25, 0.8], [0.55, -0.25, 0.05, 0.8, 1.2], [-0.75, 0.05, 0.056, 0.8, 1.15], [-0.5, 0.85, 0.045, 1.2, 0.8], [2.2, 0.3, 0.07, 1.2, 0.9], [3.6, -0.1, 0.06, 0.9, 1.1]]) {
    const land = part(ball(r, 14), mat('leaf'));
    land.position.setFromSphericalCoords(R - r * 0.12, PI / 2 - lat, lon);
    land.lookAt(land.position.clone().multiplyScalar(2));
    land.scale.set(sx, sy, 0.22);
    sphere.add(land);
  }
  sphere.position.y = 0.19;
  sphere.rotation.z = -0.4;
  g.add(sphere);
  const arc = part(new THREE.TorusGeometry(R + 0.018, 0.009, 8, 28, PI), mat('gold'), 0, 0.19);
  arc.rotation.z = -PI / 2 - 0.4;
  g.add(arc);
  return g;
}

const MAKE = { shipping_school: parcel, design_school: palette, reliability_camp: lantern, idea_lab: lightBulb, masterclass: tome, grand_tour: globe };
const models = new Map();   // built once; every copy shares their geometry
// The thing somebody brings back from this training, or null.
export function prize(trainingId) {
  if (!Object.hasOwn(MAKE, trainingId)) return null;
  let m = models.get(trainingId);
  if (!m) {
    m = mergeStatic(MAKE[trainingId]());
    m.name = 'prize';
    m.userData.prize = trainingId;
    models.set(trainingId, m);
  }
  return m.clone();
}
