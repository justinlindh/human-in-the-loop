// The company's own sign: its name in its color with the motto under it, on two walls that face each other,
// so that one of them is up in every view. Each office has its own make: boards painted by hand in the
// garage, an enamel plate on the Office Floor, lit letters in the headquarters.
//
// createCompanySign({ office }) -> { sync(state), preview({ name, color, motto }), drop(), dispose(), signs, shown }
//   sync(state)   every frame: hangs, moves and repaints the signs when they have to be
//   preview(v)    shows these instead of the state's own, for as long as that state is the one on screen
//   shown         { name, color, motto } on the signs now

import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { mat } from './materials.js';
import { mergeStatic, mesh, roundedBox } from './prims.js';

const NOBODY = 'Loopworks', PLAIN = '#ffb020';
const NAME_MAX = 24, MOTTO_MAX = 48;
const PX = 400;                                 // texture pixels to a metre
const FONT = 'Fredoka, sans-serif';
// w, h: metres; bare: the height without a motto; y: of the middle.
export const SIGNS = [
  { id: 'boards', w: 2.3, h: 1.08, bare: 0.76, y: 1.74, deep: 0.05, rim: 0, body: 'wood_light', rough: 0.9 },
  { id: 'enamel', w: 2.8, h: 1.16, bare: 0.8, y: 1.76, deep: 0.06, rim: 0.05, body: 'wood_walnut', rough: 0.45 },
  { id: 'letters', w: 2.85, h: 1.36, bare: 0.86, y: 1.88, deep: 0.08, rim: 0.03, body: 'metal_dark', rough: 0.6, lit: true },
];
const PAIRS = [['x', 'px'], ['z', 'pz']];
const NARROW = [1, 0.9, 0.8, 0.7];                 // where no stretch of wall takes it whole
const GAP = 0.12;                               // metres to a window or whatever else hangs there

const channel = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const bright = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * channel(((n >> 16) & 255) / 255) + 0.7152 * channel(((n >> 8) & 255) / 255) + 0.0722 * channel((n & 255) / 255); };
// How much of its light a painted color keeps on an office wall. Dark letters lose the most by it.
const ON_WALL = 0.28;
// The contrast of two colors painted on a wall.
export const contrast = (a, b) => { const [p, q] = [bright(a) * ON_WALL, bright(b) * ON_WALL]; return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05); };
const mixed = (a, b, k) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;
// Letters on a painted color: ink, or paper with a dark edge where that reads better.
export const lettersOn = (color) => (contrast(color, P.ink) >= contrast(color, P.paper) ? { fill: P.ink, edge: null } : { fill: P.paper, edge: mixed(color, P.ink, 0.75) });
export const EDGE = 0.14;                       // the width of the edge's stroke, in letter sizes

const words = (v, most) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, most);
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v ?? '') ? v : PLAIN);
export const signOf = ({ name, color, motto }) => ({ name: words(name, NAME_MAX) || NOBODY, color: hex(color), motto: words(motto, MOTTO_MAX) });
const ownOf = (state) => signOf({ name: state.companyName, color: state.founding?.logoColor, motto: state.founding?.tagline });

// The lines and the size at which a text is largest in w by h, on one line or two. measure(text): its width at 1 px.
export function fitText(measure, text, w, h, most = Infinity) {
  const size = (lines) => Math.min(most, h / (lines.length * 1.08), w / Math.max(...lines.map(measure), 1e-6));
  let best = { lines: [text], px: size([text]) };
  const parts = text.split(' ');
  for (let i = 1; i < parts.length; i++) {
    const lines = [parts.slice(0, i).join(' '), parts.slice(i).join(' ')], px = size(lines);
    // Two lines only where they make it a good deal larger.
    if (px > best.px * (best.lines.length > 1 ? 1 : 1.15)) best = { lines, px };
  }
  return best;
}
function write(g, text, x, y, w, h, { weight = 700, most, fill, edge = null, glow = null, tilt = 0 }) {
  const font = (px) => `${weight} ${px}px ${FONT}`;
  g.font = font(100);
  const { lines, px } = fitText((t) => (g.measureText(t)?.width ?? 0) / 100, text, w, h, most);
  g.save();
  g.translate(x, y); g.rotate(tilt);
  g.font = font(px); g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((line, i) => {
    const at = (i - (lines.length - 1) / 2) * px * 1.08 + px * 0.05;
    if (glow) { g.fillStyle = glow; g.fillText(line, px * 0.035, at + px * 0.05); }
    if (edge) { g.strokeStyle = edge; g.lineWidth = px * EDGE; g.lineJoin = 'round'; g.strokeText(line, 0, at); }
    g.fillStyle = fill; g.fillText(line, 0, at);
  });
  g.restore();
}

// Three boards, a coat of the company's color over most of them, and the letters by hand.
function boards(g, W, H, { name, color, motto }) {
  const rows = 3, high = H / rows;
  [P.plank_a, P.plank_c, P.plank_b].forEach((c, i) => {
    g.fillStyle = c; g.fillRect(0, i * high, W, high);
    g.strokeStyle = P.plank_gap; g.globalAlpha = 0.25; g.lineWidth = 2;
    for (let k = 1; k < 5; k++) { const y = i * high + (k * high) / 5; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(W * 0.3, y + 7 - k * 3, W * 0.6, y - 8 + k * 2, W, y + 3); g.stroke(); }
    g.globalAlpha = 1;
  });
  const foot = motto ? H * 0.63 : H - 26, n = 9;
  g.fillStyle = color; g.beginPath(); g.moveTo(30, 28);
  // The brush went up and down a little.
  for (let i = 1; i <= n; i++) g.lineTo(30 + ((W - 60) * i) / n, 26 + ((i * 7) % 5) * 2);
  g.lineTo(W - 24, foot - 8);
  for (let i = n; i >= 0; i--) g.lineTo(28 + ((W - 56) * i) / n, foot - ((i * 5) % 4) * 3);
  g.closePath(); g.fill();
  g.fillStyle = P.plank_gap;
  for (let i = 1; i < rows; i++) g.fillRect(0, i * high - 3, W, 6);
  g.fillStyle = P.metal_dark;
  for (let i = 0; i < rows; i++) for (const x of [15, W - 15]) { g.beginPath(); g.arc(x, (i + 0.5) * high, 6, 0, Math.PI * 2); g.fill(); }
  write(g, name, W / 2, (26 + foot) / 2, W - 110, foot - 60, { ...lettersOn(color), tilt: -0.012 });
  if (motto) write(g, motto, W / 2, (foot + H) / 2 - 2, W - 90, H - foot - 26, { fill: P.ink, weight: 600, most: 66, tilt: 0.006 });
}
// A plate of the company's color, the motto on a paper strip along its foot.
function enamel(g, W, H, { name, color, motto }) {
  const foot = motto ? H * 0.62 : H;
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  if (motto) { g.fillStyle = P.paper; g.fillRect(0, foot, W, H - foot); }
  const how = lettersOn(color);
  g.strokeStyle = how.fill; g.globalAlpha = 0.55; g.lineWidth = 6; g.beginPath(); g.roundRect(18, 18, W - 36, foot - 36, 22); g.stroke(); g.globalAlpha = 1;
  write(g, name, W / 2, foot / 2, W - 120, foot - 84, how);
  if (motto) write(g, motto, W / 2, (foot + H) / 2, W - 70, H - foot - 24, { fill: P.ink, weight: 600, most: 72 });
}
// Letters that shine in the company's color on a dark panel.
function letters(g, W, H, { name, color, motto }) {
  const foot = motto ? H * 0.58 : H;
  g.fillStyle = P.ink; g.fillRect(0, 0, W, H);
  g.fillStyle = color; g.fillRect(0, 0, W, 10);
  write(g, name, W / 2, foot / 2 + 6, W - 90, foot - 60, { fill: mixed(color, P.paper, 0.12), glow: mixed(color, P.ink, 0.62) });
  if (motto) write(g, motto, W / 2, (foot + H) / 2 - 8, W - 90, H - foot - 28, { fill: P.paper, weight: 600, most: 78 });
}
const PAINT = { boards, enamel, letters };

// Where a sign w wide goes on a wall, nearest its middle: metres along it, or null. busy: [{ wall, a, b }].
export function signSpot(L, wall, busy, w) {
  const len = wall === 'x' || wall === 'px' ? L.D : L.W, half = w / 2 + GAP, spans = busy.filter((b) => b.wall === wall);
  const free = (at) => at - half >= -len / 2 + 0.2 && at + half <= len / 2 - 0.2 && spans.every((b) => at + half <= b.a || at - half >= b.b);
  for (let k = 0; k <= len * 10; k++) for (const at of [k * 0.05, -k * 0.05]) if (free(at)) return at;
  return null;
}
// The first two walls that face each other and both have room for one, each as large as it fits:
// [{ wall, at, scale }]. With no such pair, whichever walls have room.
export function signPlaces(L, busy, w) {
  const on = (wall) => { for (const scale of NARROW) { const at = signSpot(L, wall, busy, w * scale); if (at !== null) return { wall, at, scale }; } return null; };
  const pairs = PAIRS.map((pair) => pair.map(on).filter(Boolean));
  return pairs.find((p) => p.length === 2) ?? pairs.flat();
}
const PLACE = {
  x: (L, at) => [-L.W / 2 + 0.02, at, Math.PI / 2], px: (L, at) => [L.W / 2 - 0.02, at, -Math.PI / 2],
  z: (L, at) => [at, -L.D / 2 + 0.02, 0], pz: (L, at) => [at, L.D / 2 - 0.02, Math.PI],
};

// The shelf under one of the signs: an open box of shirts in the company's color, with a mug of it beside. No
// deeper than people keep from a wall as they walk.
const SHELF = { w: 0.95, d: 0.28, y: 0.62 };
function merch(paint) {
  const g = new THREE.Group(), card = mat('cardboard'), w = 0.5, h = 0.2, d = 0.24, t = 0.015, at = -0.17;
  const flat = (...size) => new THREE.BoxGeometry(...size);
  g.add(mesh(roundedBox(SHELF.w, 0.035, SHELF.d, 0.01, 1), mat('wood_walnut'), 0, -0.018, SHELF.d / 2));
  for (const x of [-1, 1]) g.add(mesh(flat(0.03, 0.13, 0.16), mat('metal_dark'), x * (SHELF.w / 2 - 0.12), -0.1, 0.08));
  g.add(mesh(flat(w, t, d), card, at, t / 2, SHELF.d / 2));
  for (const z of [-1, 1]) g.add(mesh(flat(w, h, t), card, at, h / 2, SHELF.d / 2 + z * (d - t) / 2));
  for (const x of [-1, 1]) g.add(mesh(flat(t, h, d - 2 * t), card, at + x * (w - t) / 2, h / 2, SHELF.d / 2));
  // Folded, two piles, a little over the rim. Only the ones that show: nobody sees into the box.
  for (const [x, n] of [[-0.115, 5], [0.115, 4]]) for (let i = 2; i < n; i++) g.add(mesh(roundedBox(0.2, 0.05, 0.19, 0.02, 1), paint, at + x + (i % 2) * 0.008, 0.045 + i * 0.054, SHELF.d / 2));
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.12, 14), paint, 0.27, 0.06, SHELF.d / 2 + 0.02));
  g.add(mesh(new THREE.TorusGeometry(0.034, 0.011, 5, 10), paint, 0.325, 0.062, SHELF.d / 2 + 0.02, { cast: false }));
  const out = mergeStatic(g);
  out.name = 'company_merch';
  return out;
}

export function createCompanySign({ office }) {
  let signs = [], shelf = null, hungIn = null, asked = '', placed = '', face = null, painted = '', shown = null, held = null;
  const paintColor = new THREE.MeshStandardMaterial({ color: PLAIN, roughness: 0.8 });

  function takeDown() {
    for (const s of signs) { s.removeFromParent(); s.userData.front.geometry.dispose(); }
    shelf?.removeFromParent(); shelf?.traverse((o) => o.geometry?.dispose());
    signs = []; shelf = null;
  }
  // Under the first sign with nothing standing there.
  function shelfPlace(L, places) {
    const things = office.obstacles().filter((o) => o.by !== 'floor');
    return places.find(({ wall, at }) => {
      const [x, z] = PLACE[wall](L, at), along = wall === 'z' || wall === 'pz', deep = 0.75, half = SHELF.w / 2 + 0.1;
      const inX = -Math.sign(x), inZ = -Math.sign(z);
      const r = along ? { x0: at - half, x1: at + half, z0: Math.min(z, z + inZ * deep), z1: Math.max(z, z + inZ * deep) } : { x0: Math.min(x, x + inX * deep), x1: Math.max(x, x + inX * deep), z0: at - half, z1: at + half };
      return !things.some((o) => o.x0 < r.x1 && r.x0 < o.x1 && o.z0 < r.z1 && r.z0 < o.z1);
    }) ?? null;
  }
  function dropFace() { face?.material.dispose(); face?.map.dispose(); face = null; painted = ''; }
  function paint(look, high) {
    const key = `${look.id}|${high}`;
    if (face?.key !== key) {
      dropFace();
      const canvas = document.createElement('canvas');
      canvas.width = Math.round((look.w - 2 * look.rim) * PX); canvas.height = Math.round((high - 2 * look.rim) * PX);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
      // A lit face is made like the screens, so it needs no shader of its own.
      const material = look.lit ? new THREE.MeshBasicMaterial({ map }) : new THREE.MeshStandardMaterial({ map, roughness: look.rough });
      face = { key, canvas, map, material };
      const mine = face;
      document.fonts?.load?.(`700 62px Fredoka`).then(() => { if (face === mine) painted = ''; }, () => {});
    }
    const now = JSON.stringify(shown);
    if (painted === now) return;
    painted = now;
    PAINT[look.id](face.canvas.getContext('2d'), face.canvas.width, face.canvas.height, shown);
    face.map.needsUpdate = true;
  }
  function make(look, high) {
    const g = new THREE.Group();
    g.name = 'company_sign';
    const front = new THREE.Mesh(new THREE.PlaneGeometry(look.w - 2 * look.rim, high - 2 * look.rim), face.material);
    front.position.z = look.deep + 0.002;
    front.receiveShadow = true;
    g.userData.front = front;
    g.add(mesh(roundedBox(look.w, high, look.deep, 0.015, 1), mat(look.body), 0, 0, look.deep / 2), front);
    return g;
  }

  function sync(state) {
    const cur = office.current;
    if (!cur) return;
    if (held && (held.state ??= state) !== state) held = null;
    shown = held ? held.sign : ownOf(state);
    const look = SIGNS[Math.min(cur.stage, SIGNS.length - 1)], high = shown.motto ? look.h : look.bare;
    paint(look, high);
    // Whatever else hangs there stays where it is.
    const others = office.hungSpans(), clock = office.clock;
    const key = `${look.id}|${high}|${office.navVersion}|${clock ? clock.wall + clock.a.toFixed(2) : ''}|${others.map((b) => `${b.wall}${b.a.toFixed(2)},${b.b.toFixed(2)}`)}`;
    paintColor.color.set(shown.color);
    if (hungIn === cur && key === asked) return;
    asked = key;
    // People and furniture come and go far more often than a sign has to move.
    const places = signPlaces(cur.L, office.wallsTaken().concat(others), look.w), under = shelfPlace(cur.L, places), now = JSON.stringify([look.id, high, places, under]);
    if (hungIn === cur && now === placed) return;
    hungIn = cur; placed = now;
    takeDown();
    if (under) {
      const [x, z, turn] = PLACE[under.wall](cur.L, under.at);
      shelf = merch(paintColor);
      shelf.position.set(x, SHELF.y, z); shelf.rotation.y = turn;
      shelf.userData.hangs = under.wall;
      shelf.visible = cur.walls[under.wall].visible;
      cur.root.add(shelf);
    }
    for (const { wall, at, scale } of places) {
      const g = make(look, high), [x, z, turn] = PLACE[wall](cur.L, at), half = (look.w * scale) / 2;
      g.position.set(x, look.y, z); g.rotation.y = turn; g.scale.set(scale, scale, 1);
      g.userData.span = { wall, a: at - half, b: at + half };
      g.userData.sign = g.userData.movesOver = true;
      g.visible = cur.walls[wall].visible;
      cur.root.add(g);
      signs.push(g);
    }
    office.settleWalls();
  }
  return {
    sync,
    preview(v) { held = { sign: signOf(v), state: null }; },
    drop() { held = null; },
    dispose() { takeDown(); dropFace(); hungIn = null; asked = placed = ''; },
    get signs() { return signs; },
    get shelf() { return shelf; },
    get shown() { return shown; },
  };
}
