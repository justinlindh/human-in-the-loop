import * as THREE from 'three';
import { mat, color } from './materials.js';
import { roundedCylinder, mesh } from './prims.js';
import { PALETTE as P } from './palette.js';
import { wallGap, kindOf } from './office.js';
import { packsOf, EARNED_PACKS } from './packs.js';

// Light rival touches from state.rival: a dartboard on the left back wall with the rival's logo
// colour as the bullseye (three darts in it), and "beat <name>" scribbled on the whiteboard,
// crossed out once the rival is gone (dead, acquired, or merged).
//
// With the Rival Trophies pack (#547), a rival that died or was bought while the company ran is
// outlasted: a "We outlasted <name>" plaque hangs near where the dartboard was (moved along the
// walls until it clears windows, wall pieces, tall furniture and wall props), and the board retires
// to a little shelf over the trophy case. That shelf also carries a medallion for each earned
// pack this company was founded with.

const GONE = new Set(['dead', 'acquired', 'merged']);
const OUTLASTED = new Set(['dead', 'acquired']);

function muted(hex) {
  const c = new THREE.Color(hex);
  return c.lerp(color('wall_cream'), 0.15);
}

function dartboard(rival) {
  const g = new THREE.Group();
  const ringCols = [P.ink, P.paper, P.ink, P.paper, P.ink];
  g.add(mesh(roundedCylinder(0.26, 0.26, 0.05, 0.012, 32), mat('wood_dark'), 0, 0, 0));
  ringCols.forEach((c, i) => {
    const r = 0.22 - i * 0.035;
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshStandardMaterial({ color: new THREE.Color(c).lerp(color('wood_light'), 0.25), roughness: 0.9 }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.051 + i * 0.001;
    g.add(m);
  });
  // The bullseye is a paper logo in the rival's colour with their initial.
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = `#${muted(rival.logoColor ?? P.role_sales).getHexString()}`;
  ctx.beginPath(); ctx.arc(32, 32, 31, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = P.paper;
  ctx.font = '700 38px Fredoka, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText((rival.name ?? '?').slice(0, 1).toUpperCase(), 32, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const logo = new THREE.Mesh(new THREE.CircleGeometry(0.075, 24), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
  logo.rotation.x = -Math.PI / 2;
  logo.rotation.z = Math.PI;
  logo.position.y = 0.058;
  g.add(logo);
  for (const [x, z, a] of [[0.02, 0.01, 0.2], [-0.04, 0.05, -0.3], [0.06, -0.08, 0.5]]) {
    const dart = new THREE.Group();
    dart.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 6), mat('metal_dark'), 0, 0.055, 0));
    dart.add(mesh(new THREE.ConeGeometry(0.018, 0.035, 4), mat('fabric_mustard'), 0, 0.11, 0));
    dart.position.set(x, 0.055, z);
    dart.rotation.set(0.25, a, 0.2);
    g.add(dart);
  }
  return g;
}

function scribble(rival, crossed) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = P.marker_blue;
  ctx.fillStyle = P.marker_blue;
  ctx.font = '700 40px "Comic Sans MS", Fredoka, sans-serif';
  ctx.textBaseline = 'middle';
  const text = `beat ${rival.name ?? 'them'}!`;
  ctx.save();
  ctx.translate(128, 48);
  ctx.rotate(-0.06);
  const w = Math.min(236, ctx.measureText(text).width);
  ctx.fillText(text, -w / 2, 0, 236);
  // Underline, twice, as you do.
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-w / 2, 22); ctx.lineTo(w / 2, 20); ctx.moveTo(-w / 2 + 6, 28); ctx.lineTo(w / 2 - 4, 27); ctx.stroke();
  if (crossed) {
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-w / 2 - 6, 4); ctx.lineTo(w / 2 + 6, -6); ctx.stroke();
    ctx.lineWidth = 4;
    ctx.fillStyle = P.marker_green;
    ctx.font = '700 34px "Comic Sans MS", Fredoka, sans-serif';
    ctx.fillText('done', w / 2 - 50, -30);
  }
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.25), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.userData.dynamic = true;
  m.userData.noAO = true;
  m.renderOrder = 3;
  return m;
}

const canvasTexture = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};

// A walnut plaque with a brass plate: WE OUTLASTED over the rival's name, their logo dot beside it.
export const PLAQUE = { w: 0.7, h: 0.36 };
function plaque(rival) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(PLAQUE.w, PLAQUE.h, 0.03), mat('wood_walnut'), 0, 0, 0.015));
  const tex = canvasTexture(512, 240, (ctx, W, H) => {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#f3d27a'); grad.addColorStop(0.5, '#d6a83f'); grad.addColorStop(1, '#f0cb6c');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#8a6420'; ctx.lineWidth = 8; ctx.strokeRect(10, 10, W - 20, H - 20);
    ctx.fillStyle = '#4a3410';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 46px Fredoka, sans-serif';
    ctx.fillText('WE OUTLASTED', W / 2, 78);
    ctx.font = '700 64px Fredoka, sans-serif';
    ctx.fillText(String(rival.name ?? 'them').toUpperCase(), W / 2 + 26, 158, W - 120);
    ctx.fillStyle = `#${muted(rival.logoColor ?? P.role_sales).getHexString()}`;
    ctx.beginPath(); ctx.arc(62, 158, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#4a3410'; ctx.lineWidth = 4; ctx.stroke();
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(PLAQUE.w - 0.08, PLAQUE.h - 0.08), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.35 }));
  plate.position.z = 0.031;
  plate.userData.noAO = true;
  g.add(plate);
  return g;
}

// An earned pack's medallion: a gold disc on a little stand with the pack's mark in its colour.
const MEDALS = {
  throwback: { color: P.screen_amber, mark: 'crt' },
  incident_room: { color: P.alarm_red, mark: 'shield' },
  rival_trophies: { color: P.role_sales, mark: 'dart' },
};
function medalMark(ctx, mark, W) {
  const c = W / 2;
  ctx.fillStyle = P.paper; ctx.strokeStyle = P.paper; ctx.lineWidth = 9; ctx.lineJoin = 'round';
  if (mark === 'crt') {
    ctx.strokeRect(c - 34, c - 30, 68, 50);
    ctx.fillRect(c - 12, c + 24, 24, 8); ctx.fillRect(c - 24, c + 32, 48, 7);
  } else if (mark === 'shield') {
    ctx.beginPath(); ctx.moveTo(c, c - 40); ctx.lineTo(c + 34, c - 26); ctx.lineTo(c + 28, c + 12); ctx.lineTo(c, c + 40); ctx.lineTo(c - 28, c + 12); ctx.lineTo(c - 34, c - 26); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(c - 14, c); ctx.lineTo(c - 2, c + 12); ctx.lineTo(c + 16, c - 12); ctx.stroke();
  } else {
    for (const r of [36, 20]) { ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(c, c, 6, 0, Math.PI * 2); ctx.fill();
  }
}
function medallion(pack) {
  const m = MEDALS[pack];
  const g = new THREE.Group();
  const R = 0.085;
  g.add(mesh(new THREE.BoxGeometry(0.07, 0.02, 0.05), mat('wood_walnut'), 0, 0.01, 0));
  const disc = mesh(new THREE.CylinderGeometry(R, R, 0.016, 28), mat('gold'), 0, 0.02 + R, 0);
  disc.rotation.x = Math.PI / 2;
  g.add(disc);
  const tex = canvasTexture(128, 128, (ctx, W) => {
    ctx.fillStyle = m.color; ctx.beginPath(); ctx.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2); ctx.fill();
    medalMark(ctx, m.mark, W);
  });
  const face = new THREE.Mesh(new THREE.CircleGeometry(R * 0.78, 28), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  face.position.set(0, 0.02 + R, 0.0085);
  face.userData.noAO = true;
  g.add(face);
  return g;
}

// Where the dartboard or plaque (w wide) hangs: the preferred spot on wall x if it is clear, else
// the nearest clear stretch of wall x, else of wall z from the corner they share. busy is
// { wall, a, b } along the wall. It keeps a hand's width from its neighbours, or a finger's when
// no stretch is that wide. Returns { wall, at }, or null when neither wall has room.
const WALL_GAPS = [0.15, 0.05];
export const BOARD_W = 0.52;
export function rivalSpot(L, busy, prefer, w) {
  for (const gap of WALL_GAPS) {
    for (const wall of ['x', 'z']) {
      const len = wall === 'x' ? L.D : L.W;
      const half = w / 2 + gap;
      const spans = busy.filter((b) => b.wall === wall);
      const free = (at) => at - half > -len / 2 + 0.3 && at + half < len / 2 - 0.3 && spans.every((b) => at + half <= b.a || at - half >= b.b);
      const want = wall === 'x' ? prefer : -len / 2;
      for (let k = 0; k <= len * 20; k++) {
        for (const at of [want + k * 0.05, want - k * 0.05]) if (free(at)) return { wall, at };
      }
    }
  }
  return null;
}

// The shelf over the trophy case: a floating walnut shelf on the wall behind it (or, for a case
// standing in the room, its own top), holding the retired dartboard and the medallions.
const SHELF = { w: 0.9, d: 0.2, gap: 0.32 };
function trophyShelf(L, e, { rival, packs, top }) {
  const g = new THREE.Group();
  const { x, z, rotY } = e.target;
  const bx = -Math.sin(rotY), bz = -Math.cos(rotY);
  const half = (Math.abs(bx) > 0.5 ? e.target.w : e.target.h) / 2;
  const back = { x: x + bx * half, z: z + bz * half };
  const wall = bx < -0.5 && Math.abs(back.x + L.W / 2) < 0.35 ? 'x' : bz < -0.5 && Math.abs(back.z + L.D / 2) < 0.35 ? 'z' : null;
  const shelfY = Math.min(top + SHELF.gap, L.wallH - 0.55);
  // A window or door behind the case leaves no wall for the shelf: things stand on the case instead.
  const along = wall === 'x' ? back.z : back.x;
  const open = wall && (L.openings ?? []).some((o) => o.wall === wall && Math.abs(o.at - along) < (o.width + SHELF.w) / 2 && shelfY + 0.35 > (o.bottom ?? 0) && shelfY - 0.15 < (o.top ?? L.wallH));
  const onWall = !!wall && !open;
  let y = top + 0.005, depth = 0;
  if (onWall) {
    y = shelfY;
    g.add(mesh(new THREE.BoxGeometry(SHELF.w, 0.035, SHELF.d), mat('wood_walnut'), 0, -0.018, SHELF.d / 2));
    for (const sx of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.025, 0.12, 0.12), mat('metal_dark'), sx * (SHELF.w / 2 - 0.12), -0.09, 0.07));
    depth = SHELF.d / 2;
    g.userData.hangs = wall;
  }
  g.position.set(onWall ? back.x - bx * 0.06 : x, y, onWall ? back.z - bz * 0.06 : z);
  g.rotation.y = rotY;
  const items = [];
  if (rival) {
    const board = dartboard(rival);
    board.scale.setScalar(0.6);
    board.rotation.x = Math.PI / 2 - 0.2;
    board.position.set(0, 0.16, depth - 0.02);
    items.push([board, 0.34]);
  }
  for (const p of packs) items.push([medallion(p), 0.2]);
  const span = items.reduce((a, [, w]) => a + w, 0);
  let at = -span / 2;
  for (const [o, w] of items) { o.position.x = at + w / 2; if (o.position.z === 0) o.position.z = depth; at += w; g.add(o); }
  g.traverse((c) => { if (c.isMesh) c.castShadow = true; });
  return g;
}

export function createRival({ office, wallProps = () => [] }) {
  let board = null;
  let note = null;
  let shelf = null;
  let key = '';
  let stageSeen = null;
  const ray = new THREE.Raycaster();

  function clear() {
    board?.removeFromParent(); board = null;
    note?.removeFromParent(); note = null;
    shelf?.removeFromParent(); shelf = null;
  }

  // The whiteboard face in its item's own frame: cast from in front at writing height.
  function boardFace(e) {
    const o = e.obj;
    const saved = { p: o.position.clone(), r: o.rotation.y, v: o.visible };
    o.position.set(0, 0, 0); o.rotation.y = 0; o.visible = true;
    o.updateMatrixWorld(true);
    const meshes = [];
    o.traverse((c) => { if (c.isMesh) meshes.push(c); });
    const vis = meshes.map((m) => m.visible);
    meshes.forEach((m) => { m.visible = true; });
    let hit = null;
    for (const y of [1.25, 1.1, 1.0, 0.9]) {
      ray.set(new THREE.Vector3(0, y, 3), new THREE.Vector3(0, 0, -1));
      hit = ray.intersectObjects(meshes, false)[0];
      if (hit) { hit = { y, z: hit.point.z }; break; }
    }
    meshes.forEach((m, i) => { m.visible = vis[i]; });
    o.position.copy(saved.p); o.rotation.y = saved.r; o.visible = saved.v;
    o.updateMatrixWorld(true);
    return hit;
  }

  // The trophy case's height as built (not mid pop-in): its box with the item's own scale undone.
  function caseTop(e) {
    const s = e.obj.scale.clone();
    e.obj.scale.set(1, 1, 1);
    e.obj.updateMatrixWorld(true);
    const top = new THREE.Box3().setFromObject(e.obj).max.y;
    e.obj.scale.copy(s);
    e.obj.updateMatrixWorld(true);
    return top;
  }

  function sync(state) {
    const cur = office.current;
    const rival = state.rival;
    const packs = packsOf(state);
    const outlasted = !!rival && packs.has('rival_trophies') && OUTLASTED.has(rival.status);
    const medals = EARNED_PACKS.filter((p) => packs.has(p));
    const tc = [...office.placed.values()].find((e) => e.itemId === 'trophy_case');
    if (!cur || (!rival && !(tc && medals.length))) { if (board || note || shelf) clear(); key = ''; return; }
    const wb = rival && [...office.placed.values()].find((e) => kindOf(e.itemId) === 'whiteboard' || e.itemId === 'whiteboard_wall');
    const gone = !!rival && GONE.has(rival.status);
    const tk = tc ? `${tc.id}@${tc.x},${tc.y},${tc.rot ?? 0},${tc.level}` : '';
    // The board or plaque re-places when anything on the walls moves.
    const busy = rival ? office.wallBusy.concat(wallProps()) : [];
    const bk = busy.map((b) => `${b.wall}${b.a.toFixed(2)},${b.b.toFixed(2)}`).sort().join(';');
    const k = `${cur.stage}|${rival?.name}|${rival?.logoColor}|${gone}|${outlasted}|${wb?.id ?? ''}|${tk}|${medals}|${bk}`;
    if (k === key && stageSeen === cur && (!note || note.parent === wb?.obj)) return;
    key = k;
    stageSeen = cur;
    clear();
    const L = cur.L;
    const gap = wallGap(L, 'x');
    const w = outlasted ? PLAQUE.w : BOARD_W;
    const spot = rival && rivalSpot(L, busy, gap ? gap[1] - 0.45 : 0, w);
    if (spot) {
      const onX = spot.wall === 'x';
      const y = outlasted ? 1.45 : 1.6;
      board = outlasted ? plaque(rival) : dartboard(rival);
      if (outlasted) board.rotation.y = onX ? Math.PI / 2 : 0;
      else if (onX) board.rotation.z = -Math.PI / 2;
      else board.rotation.x = Math.PI / 2;
      if (onX) board.position.set(-L.W / 2 + 0.03, y, spot.at);
      else board.position.set(spot.at, y, -L.D / 2 + 0.03);
      board.userData.movesOver = true;
      board.userData.span = { wall: spot.wall, a: spot.at - w / 2, b: spot.at + w / 2 };
      cur.root.add(board);
    }
    if (tc && (outlasted || medals.length)) {
      shelf = trophyShelf(L, tc, { rival: outlasted ? rival : null, packs: medals, top: caseTop(tc) });
      cur.root.add(shelf);
    }
    if (wb) {
      const face = boardFace(wb);
      if (face) {
        note = scribble(rival, gone);
        note.position.set(0.05, face.y - 0.02, face.z + 0.012);
        wb.obj.add(note);
      }
    }
  }

  // The dartboard or plaque on the wall, for checks.
  return { sync, clear, get board() { return board; } };
}
