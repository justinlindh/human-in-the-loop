import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { EYE_Y, LENS, LOOK_Y, PUSH, pillarShare, soloSpot } from './training-spot.js';
import { FILM, lineUp } from './training-group.js';

const VIEWS = [0, 1, 2, 3].map((k) => Math.PI / 4 + (k * Math.PI) / 2), ASPECT = 1.6, SIDE = 0.54, HALF = 0.17;
const STARTS = [{ x: -5, z: -4 }, { x: 0, z: 0 }, { x: 4, z: 3 }, { x: -3, z: 4 }];
const L = { W: 16, D: 13 };
const PILLARS = [-4, 0, 4].flatMap((x) => [-2.5, 2.5].map((z) => ({ x, z, h: 3 })));
// Tall furniture: shelves in short rows, with room to walk between them.
const SHELVES = [-5, -1, 3].flatMap((x) => [-4, 0, 4].map((z) => ({ x, z, w: 1.6, d: 0.4, h: 2.1 })));

const boxOf = (o) => new THREE.Box3(new THREE.Vector3(o.x - (o.w ?? 2 * HALF) / 2, 0, o.z - (o.d ?? 2 * HALF) / 2), new THREE.Vector3(o.x + (o.w ?? 2 * HALF) / 2, o.h, o.z + (o.d ?? 2 * HALF) / 2));
function room({ columns = [], shelves = [] }) {
  const solid = [...columns, ...shelves], boxes = solid.map(boxOf), ray = new THREE.Ray(), to = new THREE.Vector3(), hit = new THREE.Vector3();
  const crosses = (from, dir, far) => { ray.origin.copy(from); ray.direction.copy(dir); return boxes.some((b) => ray.intersectBox(b, hit) && hit.distanceTo(from) < far); };
  const isBlocked = (x, z, r = 0) => Math.abs(x) > L.W / 2 - r || Math.abs(z) > L.D / 2 - r || boxes.some((b) => x > b.min.x - r && x < b.max.x + r && z > b.min.z - r && z < b.max.z + r);
  const sees = (p, q) => { const from = new THREE.Vector3(...p), far = to.set(...q).sub(from).length(); return !crosses(from, to.clone().normalize(), far); };
  return { office: { current: { L, columns }, placed: new Map(), nav: () => ({ isBlocked }) }, sees, crosses };
}

// The share of the picture that something solid fills, counted line by line: in front of the people, or up
// to `past` metres behind the one at `person`.
function filled(crosses, pos, look, fov, person, past = -0.45) {
  const cam = new THREE.PerspectiveCamera(fov, ASPECT, 0.01, 100), fwd = new THREE.Vector3(), dir = new THREE.Vector3();
  cam.position.set(...pos); cam.lookAt(...look); cam.updateMatrixWorld(); cam.getWorldDirection(fwd);
  const tan = Math.tan(THREE.MathUtils.degToRad(fov / 2)), depth = dir.set(...person).sub(cam.position).dot(fwd) + past, nx = 32, ny = 20;
  let n = 0;
  for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) {
    dir.set((((a + 0.5) / nx) * 2 - 1) * tan * ASPECT, (((b + 0.5) / ny) * 2 - 1) * tan, -1);
    const far = depth * dir.length();
    if (crosses(cam.position, dir.normalize().transformDirection(cam.matrixWorld), far)) n++;
  }
  return n / nx / ny;
}
const back = ({ x, z, d, rt }, side, k, y) => [x + d[0] * k + rt[0] * side, y, z + d[1] * k + rt[1] * side];
const solo = (r, q, k, up = 0, past) => filled(r.crosses, back(q, SIDE, k + up, EYE_Y + up * 0.7), [q.x + q.rt[0] * SIDE, LOOK_Y, q.z + q.rt[1] * SIDE], LENS, [q.x, 0.75, q.z], past);
const group = (r, q, k, up = 0, past) => filled(r.crosses, back(q, 0, k + up, FILM.y + up * 0.7), [q.x, FILM.look, q.z], FILM.fov, [q.x, 0.75, q.z], past);

const eachPlace = (r, n) => VIEWS.flatMap((yaw) => STARTS.map((pos) => (n === 1
  ? soloSpot({ office: r.office, yaw, pos, home: pos, sees: r.sees, side: SIDE, aspect: ASPECT })
  : lineUp({ n, office: r.office, yaw, near: pos, sees: r.sees, film: true, aspect: ASPECT }))));

describe('where the close camera finds people who are back from a training', () => {
  // A pillar beside them, level with their colleagues, fills as much of it as one in front.
  for (const [what, r, past] of [['pillars', room({ columns: PILLARS }), { solo: 1, group: 0.4 }], ['tall furniture', room({ shelves: SHELVES }), {}]]) {
    it(`keeps ${what} out of the picture, wherever they are and whichever way the view is turned`, () => {
      for (const n of [1, 2, 3, 4]) for (const q of eachPlace(r, n)) {
        expect(q).toBeTruthy();
        for (const k of n === 1 ? [PUSH.from, PUSH.to] : [FILM.from, FILM.to]) expect(n === 1 ? solo(r, q, k, 0, past.solo) : group(r, q, k, 0, past.group)).toBeLessThan(0.06);
      }
    });
  }

  it('comes in without a pillar passing close by', () => {
    const r = room({ columns: PILLARS });
    for (const n of [1, 2, 4]) for (const q of eachPlace(r, n)) for (const up of [0.4, 1.5, 3, 5]) {
      expect((n === 1 ? solo : group)(r, q, n === 1 ? PUSH.from : FILM.from, up)).toBeLessThan(0.15);
    }
  });

  it('has no shelf right under it as it arrives', () => {
    const r = room({ shelves: [[-4, -3], [0, 0], [4, 3], [-4, 3], [4, -3]].map(([x, z]) => ({ x, z, w: 1.6, d: 0.4, h: 2.1 })) });
    for (const n of [1, 2, 4]) for (const q of eachPlace(r, n).filter(Boolean)) for (const up of [0.4, 1, 1.5]) {
      expect((n === 1 ? solo : group)(r, q, n === 1 ? PUSH.from : FILM.from, up)).toBeLessThan(0.1);
    }
  });

  it('faces the player when a place like that is free, and turns away only when none is', () => {
    const open = room({});
    for (const q of eachPlace(open, 1)) expect(VIEWS).toContain(q.yaw);
    // Whatever looks straight along the player's view is shut.
    const yaw = VIEWS[0], shut = ([px, , pz], [qx, , qz]) => Math.abs(Math.sin(Math.atan2(qx - px, qz - pz) - yaw)) > 0.36;
    const q = soloSpot({ office: open.office, yaw, pos: STARTS[1], home: STARTS[1], sees: shut, aspect: 0.5 });
    expect(Math.abs(q.yaw - yaw)).toBeGreaterThan(0.3);
    expect(soloSpot({ office: open.office, yaw, pos: STARTS[1], home: STARTS[1], sees: () => false })).toBe(null);
  });
});

describe('how much of a picture a pillar covers', () => {
  const lens = { half: Math.tan(THREE.MathUtils.degToRad(LENS / 2)), aspect: ASPECT }, from = [0, 1, 3], look = [0, 0.9, 0], person = { x: 0, z: 0 };
  const share = (x, z) => pillarShare([{ x, z, h: 3 }], from, look, person, lens);
  it('is most right before the lens, less further away, and nothing beside the picture or behind them', () => {
    expect(share(0, 2.4)).toBeGreaterThan(0.6);
    expect(share(0, 1)).toBeLessThan(share(0, 2.4));
    expect(share(0, 1)).toBeGreaterThan(0.1);
    expect(share(4, 1)).toBe(0);
    expect(share(0, -1)).toBe(0);
    expect(share(0, 4)).toBe(0);
  });
});
