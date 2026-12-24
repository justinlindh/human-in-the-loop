// The giant check for the first month with $1M in income (million.js stages it): one two people hold
// up between them, and the same one in a gold frame on the office wall for the rest of the game.
//
// createBigCheck({ office }) -> { held(company), wall(company, up), dispose }
//   held(company)      the check to hold: its middle at the origin, facing +z
//   wall(company, up)  every frame: hangs it (again in a new office) while `up`, and takes it down otherwise

import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { mat as paint } from './materials.js';
import { mesh, roundedBox } from './prims.js';
import { wallSpot } from './props.js';

export const CHECK = { w: 1.5, h: 0.62, thick: 0.03 };
const TEX = { w: 1024, h: 424 };
const FRAME = { rim: 0.07, y: 1.62, deep: 0.05 };   // metres round the check; up the wall; off it
const POP_S = 0.45;

// The largest type, up to `size`, that fits `text` in `width`.
function fit(c, text, size, width, weight = 700) {
  let s = size;
  do c.font = `${weight} ${s}px Fredoka, sans-serif`; while (c.measureText(text).width > width && (s -= 4) > 20);
}

function drawCheck(c, company) {
  const { w, h } = TEX, ink = P.screen_bg;
  c.fillStyle = P.paper; c.fillRect(0, 0, w, h);
  c.fillStyle = '#d8efdc'; c.fillRect(18, 18, w - 36, h - 36);
  c.strokeStyle = '#2f8f5b'; c.lineWidth = 10; c.strokeRect(23, 23, w - 46, h - 46);
  c.fillStyle = ink; c.textBaseline = 'middle';
  c.textAlign = 'left';
  fit(c, company, 58, 560); c.fillText(company, 62, 88);
  // The amount in its box, big enough to read from across the office.
  c.fillStyle = P.paper; c.beginPath(); c.roundRect(w - 386, 46, 324, 100, 14); c.fill();
  c.strokeStyle = '#2f8f5b'; c.lineWidth = 6; c.stroke();
  c.fillStyle = '#1f7a49'; c.textAlign = 'center'; fit(c, '$1,000,000', 62, 290); c.fillText('$1,000,000', w - 224, 100);
  c.fillStyle = ink; c.textAlign = 'center';
  fit(c, 'One million dollars', 104, w - 120); c.fillText('One million dollars', w / 2, 226);
  c.fillStyle = '#2f8f5b'; c.fillRect(62, 288, w - 124, 5);
  c.fillStyle = ink; c.textAlign = 'left';
  c.font = '600 40px Fredoka, sans-serif'; c.fillText('this month', 66, 340);
  c.fillRect(62, 368, 330, 4);
  // A signature: one confident squiggle.
  c.strokeStyle = '#3d5bd9'; c.lineWidth = 8; c.lineCap = c.lineJoin = 'round';
  c.beginPath(); c.moveTo(640, 356);
  for (const [x1, y1, x2, y2] of [[660, 296, 690, 346], [706, 376, 726, 322], [748, 290, 764, 348], [790, 372, 822, 326], [858, 300, 944, 338]]) c.quadraticCurveTo(x1, y1, x2, y2);
  c.stroke();
  c.fillRect(620, 368, 340, 4);
}

export function createBigCheck({ office }) {
  let face = null, named = null, hung = null, at = null, t = 0;

  function material(company) {
    if (face && named === company) return face;
    if (!face) {
      const canvas = document.createElement('canvas');
      canvas.width = TEX.w; canvas.height = TEX.h;
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
      face = new THREE.MeshStandardMaterial({ map, roughness: 0.85 });
    }
    named = company;
    drawCheck(face.map.image.getContext('2d'), company);
    face.map.needsUpdate = true;
    return face;
  }
  function held(company) {
    const g = new THREE.Group();
    g.name = 'big_check';
    const front = new THREE.Mesh(new THREE.PlaneGeometry(CHECK.w - 0.03, CHECK.h - 0.03), material(company));
    front.position.z = CHECK.thick / 2 + 0.002;
    g.userData.face = front;
    g.add(mesh(roundedBox(CHECK.w, CHECK.h, CHECK.thick, 0.012), paint('paper'), 0, 0, 0), front);
    return g;
  }

  function takeDown() {
    if (!hung) return;
    hung.removeFromParent();
    hung.traverse((o) => { if (o.isMesh && o.geometry.type === 'PlaneGeometry') o.geometry.dispose(); });
    hung = at = null;
    office.settleWalls?.();
  }
  function hang(company) {
    const { L, root } = office.current, w = CHECK.w + 2 * FRAME.rim;
    // Nearest the middle of the back wall: the era's own pieces make room for it.
    const spot = wallSpot(L, { x: Math.floor(L.W / 2), y: 0 }, office.wallBusy.filter((b) => !b.decor).concat(office.hungSpans?.() ?? []), w);
    const onX = spot.wall === 'x', check = held(company);
    hung = new THREE.Group();
    hung.name = 'framed_check';
    check.position.z = FRAME.deep;
    hung.add(mesh(roundedBox(w, CHECK.h + 2 * FRAME.rim, FRAME.deep, 0.02), paint('gold'), 0, 0, FRAME.deep / 2), check);
    hung.position.set(onX ? -L.W / 2 + 0.02 : spot.at, FRAME.y, onX ? spot.at : -L.D / 2 + 0.02);
    if (onX) hung.rotation.y = Math.PI / 2;
    // Which wall, and how much of it, for whatever else hangs there.
    hung.userData.span = { wall: spot.wall, a: spot.at - w / 2, b: spot.at + w / 2 };
    root.add(hung);
    at = office.current;
    office.settleWalls?.();
  }
  // pop: it has just been put up, rather than been there all along.
  function wall(company, up, { pop = false, dt = 0 } = {}) {
    if (!up || !office.current) { takeDown(); return; }
    if (at !== office.current || (named && named !== company)) { takeDown(); hang(company); t = pop ? 0 : POP_S; }
    if (t > POP_S) return;
    t += dt;
    const k = Math.min(1, t / POP_S), back = 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2;
    hung.scale.setScalar(Math.max(0.001, back));
  }
  function dispose() { takeDown(); face?.map.dispose(); face?.dispose(); face = named = null; }
  return { held, wall, dispose, get hung() { return hung; } };
}
