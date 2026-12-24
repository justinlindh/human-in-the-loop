// The underside of an office that is on its way down: the bottom of a packing crate, stencilled. The
// camera of an office move looks up at it from the street.
//
// crateFloor({ w, d, y, back }) -> { mesh, dispose }
//   w, d   the size of the floor above it, in metres; y its height there
//   back   the camera is on the far side (-z), so the lettering turns round to be read from there

import * as THREE from 'three';
import { PALETTE as P } from './palette.js';

const PX = 64;                 // pixels to a metre
const PLANK = 1.1;             // metres
const WORDS = ['THIS SIDE', 'DOWN'];

function draw(c, w, h) {
  const plank = PLANK * PX, n = Math.round(h / plank);
  for (let i = 0; i < n; i++) {
    c.fillStyle = i % 2 ? P.wood_light : P.plank_c;
    c.fillRect(0, (i * h) / n, w, h / n);
    c.fillStyle = P.plank_gap;
    c.fillRect(0, (i * h) / n - 3, w, 6);
  }
  // The battens round the edge that hold the planks.
  const edge = PX * 0.7;
  c.fillStyle = P.wood_honey;
  for (const r of [[0, 0, w, edge], [0, h - edge, w, edge], [0, 0, edge, h], [w - edge, 0, edge, h]]) c.fillRect(...r);
  c.strokeStyle = P.plank_gap; c.lineWidth = 6;
  c.strokeRect(edge, edge, w - edge * 2, h - edge * 2);
  c.fillStyle = P.wood_walnut; c.textAlign = 'center'; c.textBaseline = 'middle';
  const line = (h - edge * 2) / 2.5;
  WORDS.forEach((text, i) => {
    let px = line * 1.05;
    do c.font = `700 ${px}px Fredoka, sans-serif`; while (c.measureText(text).width > w * 0.62 && (px *= 0.95) > 20);
    c.fillText(text, w / 2, h / 2 + (i - 0.5) * line);
  });
  // An arrow on each side, the way it goes.
  for (const x of [edge + w * 0.075, w - edge - w * 0.075]) {
    const a = w * 0.05, top = h * 0.24, tip = h * 0.76;
    c.beginPath();
    for (const [dx, y] of [[-a * 0.4, top], [a * 0.4, top], [a * 0.4, tip - a * 1.2], [a, tip - a * 1.2], [0, tip], [-a, tip - a * 1.2], [-a * 0.4, tip - a * 1.2]]) c.lineTo(x + dx, y);
    c.fill();
  }
}

export function crateFloor({ w, d, y, back = false }) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * PX); canvas.height = Math.round(d * PX);
  draw(canvas.getContext('2d'), canvas.width, canvas.height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  // No light reaches it from below, so it brings a little of its own.
  const material = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.4, roughness: 0.9 });
  const geometry = new THREE.PlaneGeometry(w, d);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'crate_floor';
  mesh.position.y = y;
  // Face down, with the top of the lettering nearest whoever looks up at it.
  mesh.rotation.set(Math.PI / 2, 0, back ? Math.PI : 0);
  return { mesh, dispose() { mesh.removeFromParent(); geometry.dispose(); map.dispose(); material.dispose(); } };
}
