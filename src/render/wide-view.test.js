import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OFFICE_STAGES, officeShape } from '../data/office.js';

let kit = null;
vi.mock('./models.js', () => ({ getTemplate: (name) => (name === 'out_kit' ? kit : null) }));
const { layOutdoors } = await import('./outdoors-stages.js');
const { groundY } = await import('./surroundings.js');
const { endShot, ENDING } = await import('./swoop.js');
const { BOARD } = await import('./wide-view.js');
const { APRON_OUT } = await import('./outdoors.js');

const WALL = 0.25;
const OFFICES = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [2, 3]].map(([stage, n]) => {
  const { w: W, h: D } = n ? officeShape(2, n).grid : OFFICE_STAGES[stage].grid;
  return { name: `${OFFICE_STAGES[stage].id} ${W} by ${D}`, stage, W, D };
});
const SHAPES = [0.46, 0.56, 0.75, 1, 1.33, 1.78, 2.16, 2.4];
const VIEWS = [0, 1, 2, 3].map((k) => Math.PI / 4 + (k * Math.PI) / 2);
const board = ({ stage, W, D }) => {
  const gy = groundY(stage), hw = W / 2 + WALL, hd = D / 2 + WALL;
  return { gy, ...layOutdoors({ stage, L: { W, D, openings: [] }, hw, hd, up: -0.3 - gy, gy, lite: true, life: null, sign: false, plot: null }).ext };
};
const each = (f) => {
  for (const o of OFFICES) for (const yaw of VIEWS) for (const aspect of SHAPES) {
    for (const k of endShot({ W: o.W, D: o.D, yaw, desks: [] }).keys.filter((q) => q.t >= ENDING.wide)) {
      const { pos, look, fov } = k.view(aspect), cam = new THREE.PerspectiveCamera(fov, aspect, 0.1, 300);
      cam.position.set(...pos); cam.lookAt(...look); cam.updateMatrixWorld();
      f(cam, o, `${o.name}, from ${yaw.toFixed(1)}, ${aspect} wide, at ${k.t} s`);
    }
  }
};

describe('the whole office in a window of any shape', () => {
  beforeAll(async () => {
    const file = readFileSync(resolve(__dirname, '../../public/models/out_kit.glb'));
    kit = (await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')).scene;
  });

  it('counts on no more ground than every office has', () => {
    for (const o of OFFICES) {
      const b = board(o);
      expect(Math.min(b.x1, -b.x0) - o.W / 2, o.name).toBeGreaterThanOrEqual(BOARD[0] - 1e-6);
      expect(Math.min(b.z1, -b.z0) - o.D / 2, o.name).toBeGreaterThanOrEqual(BOARD[1] - 1e-6);
    }
  });

  // A tall window and the garage make do with the board. The others have the ground past it too, which must
  // still be mostly there at the bottom of the picture and may only run out further up.
  it('never shows where the ground ends this side of the office', () => {
    const boards = new Map(OFFICES.map((o) => [o, board(o)])), bare = [], ray = new THREE.Vector3(), [full, gone] = APRON_OUT;
    each((cam, o, name) => {
      const b = boards.get(o), p = cam.position;
      for (const u of [-1, 1]) for (let v = -1; v <= 1; v += 0.1) {
        ray.set(u, v, 0.5).unproject(cam).sub(p);
        if (ray.y >= 0) break;
        const t = (b.gy - p.y) / ray.y, x = p.x + ray.x * t, z = p.z + ray.z * t;
        const past = Math.hypot(Math.max(0, b.x0 - x, x - b.x1), Math.max(0, b.z0 - z, z - b.z1));
        const most = cam.aspect < 1.3 || !o.stage ? 0 : v < -0.75 ? (full + gone) / 2 : gone;
        if (x * p.x + z * p.z > 0 && past > most) bare.push(`${name}: ${u}, ${v.toFixed(1)}, ${past.toFixed(1)} m past`);
      }
    });
    expect(bare).toEqual([]);
  });

  it('holds the whole floor: large in a tall window, with room for the park round it in a wide one', () => {
    each((cam, { W, D }, name) => {
      const at = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => new THREE.Vector3((x * W) / 2, 0, (z * D) / 2).project(cam));
      const xs = at.map((q) => q.x), wide = Math.max(...xs.map(Math.abs)), low = -Math.min(...at.map((q) => q.y));
      expect(Math.max(wide, low), name).toBeLessThan(1.04);
      if (cam.aspect < 1.3) expect(Math.max(wide, low), name).toBeGreaterThan(0.7);
      else {
        const share = (Math.max(...xs) - Math.min(...xs)) / 2;
        expect(share, name).toBeGreaterThan(0.28);
        expect(share, name).toBeLessThan(0.65);
      }
    });
  });
});
