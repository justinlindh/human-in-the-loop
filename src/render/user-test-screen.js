import * as THREE from 'three';
import { PALETTE as P } from './palette.js';

// What is on the stranger's screen in the first user test: the one problem they are stuck on, with
// their pointer going round it. It shows on the desk's own monitor, and large in a frame over it that
// faces the camera, since a monitor is too small to read.
//
// drawStuck(ctx, problem, t, name) paints the screen t seconds after they got stuck, on a W x H canvas.
// createStuckScreen(problem, name, side) -> { material, frame, stand(x, y, z), draw(t), show(on), update(dt, camera), dispose() }
//   material  for the monitor; frame: the large one, standing on its tail's tip.

const W = 512, H = 320, BAR = 46;
const FONT = 'Fredoka, sans-serif';
const PAGE = '#eef1f8', INK = P.screen_bg, SOFT = '#7c86a8', LINE = '#c9d0e2', BLUE = '#2f7fd6';

const ease = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
function box(ctx, x, y, w, h, r, fill, stroke = null, line = 4) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
function text(ctx, s, x, y, px, fill = INK, align = 'left', most = undefined) {
  ctx.font = `600 ${px}px ${FONT}`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = fill;
  ctx.fillText(s, x, y, most);
}
// The pointer, its tip at x, y; down: 0 to 1, pressed.
function pointer(ctx, x, y, down = 0) {
  const k = 2.5 - down * 0.4;
  ctx.beginPath();
  [[0, 0], [0, 17], [4.2, 13.2], [7, 19.5], [10, 18.2], [7.2, 12], [12.6, 11.6]].forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo'](x + a * k, y + b * k));
  ctx.closePath();
  ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke();
}
// A ring that opens from a click, k from 0 to 1.
function ring(ctx, x, y, k) {
  if (k <= 0 || k >= 1) return;
  ctx.globalAlpha = 1 - k;
  ctx.beginPath(); ctx.arc(x, y, 14 + 46 * k, 0, Math.PI * 2);
  ctx.strokeStyle = P.alarm_red; ctx.lineWidth = 9; ctx.stroke();
  ctx.globalAlpha = 1;
}
// Between the stops, `each` seconds apiece: where the pointer is, and which stop it is at or on its way to.
function tour(stops, t, each) {
  const n = Math.floor(t / each), k = ease((t / each - n) / 0.45);
  const a = stops[(n + stops.length - 1) % stops.length], b = stops[n % stops.length];
  return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, at: n % stops.length, there: k >= 1, k: (t / each - n - 0.45) / 0.55 };
}

export const STUCK = {
  // Every button but the one they want.
  save_button(ctx, t) {
    const names = ['Open', 'Print', 'Export', 'Fax', 'Help'], w = 92;
    const p = tour(names.map((_, i) => [28 + i * w + w * 0.45, BAR + 46]), t, 0.75);
    names.forEach((s, i) => {
      const on = p.there && p.at === i;
      box(ctx, 24 + i * w + 4, BAR + 14, w - 8, 46, 10, on ? '#ffe3a8' : '#ffffff', on ? P.screen_amber : LINE);
      text(ctx, s, 24 + i * w + w / 2, BAR + 38, 24, INK, 'center', w - 18);
    });
    [430, 464, 380, 300].forEach((len, i) => box(ctx, 26, BAR + 86 + i * 30, len, 14, 7, LINE));
    const lit = Math.sin(t * 6) > -0.3;
    box(ctx, 0, H - 66, W, 66, 0, lit ? P.alarm_red : '#a8433f');
    text(ctx, 'Not saved yet!', W / 2, H - 32, 40, '#ffffff', 'center');
    pointer(ctx, p.x, p.y);
  },
  // Page after page, to the one where they stop.
  long_form(ctx, t) {
    const page = Math.min(4, 2 + Math.floor(t / 0.9)), stuck = t - 1.8;
    const rows = { 2: ['First name', 'Last name', 'Other name'], 3: ['Street', 'City', 'Previous city'], 4: ['Fax number', 'Second fax number', "First boss's name"] }[page];
    const tried = stuck > 1 ? (stuck - 1) % 1.5 : -1, red = tried >= 0.15 && tried < 1.1;
    text(ctx, 'Registration', 26, BAR + 30, 30, INK);
    text(ctx, `Page ${page} of 11`, W - 26, BAR + 30, 34, page === 4 ? P.alarm_red : BLUE, 'right');
    rows.forEach((s, i) => {
      const y = BAR + 60 + i * 48, full = page < 4 && (t / 0.9) % 1 > 0.2 + i * 0.2;
      text(ctx, s, 26, y + 18, 23, INK, 'left', 210);
      box(ctx, 246, y, 240, 38, 8, '#ffffff', red ? P.alarm_red : LINE);
      if (full) box(ctx, 258, y + 12, 120 + i * 30, 14, 7, SOFT);
      else if (red) text(ctx, 'Required', 258, y + 20, 22, P.alarm_red);
    });
    // Two pages done of eleven.
    box(ctx, 26, H - 50, 270, 22, 11, LINE);
    box(ctx, 26, H - 50, 270 * (page - 1) / 11, 22, 11, BLUE);
    box(ctx, W - 146, H - 64, 120, 48, 12, page < 4 ? BLUE : '#a9b7d1');
    text(ctx, 'Next', W - 86, H - 39, 28, '#ffffff', 'center');
    const down = page < 4 ? Math.max(0, 1 - Math.abs((t / 0.9) % 1 - 0.9) * 10) : tried >= 0 && tried < 0.15 ? 1 : 0;
    pointer(ctx, W - 92 - Math.max(0, Math.sin(t * 1.7)) * 26 * (page === 4 ? 1 : 0), H - 36, down);
  },
  // Whichever they press, the same question comes back on top.
  ok_cancel(ctx, t) {
    const each = 0.85, n = Math.floor(t / each), k = (t / each) % 1, open = Math.min(6, 1 + n % 9);
    [420, 460, 350, 440, 300, 380].forEach((len, i) => box(ctx, 26, BAR + 24 + i * 38, len, 14, 7, LINE));
    const w = 280, h = 148, spot = (i) => [30 + i * 34, BAR + 6 + i * 17];
    for (let i = 0; i < open; i++) {
      const [x, y] = spot(i);
      box(ctx, x, y, w, h, 14, '#ffffff', INK, 5);
      text(ctx, 'Are you sure?', x + w / 2, y + 38, 31, INK, 'center');
      box(ctx, x + 18, y + 78, 116, 50, 12, BLUE);
      text(ctx, 'OK', x + 76, y + 104, 30, '#ffffff', 'center');
      box(ctx, x + 146, y + 78, 116, 50, 12, '#dfe4f0', SOFT);
      text(ctx, 'Cancel', x + 204, y + 104, 28, INK, 'center');
    }
    // OK, then Cancel, then OK: from the last press to the next button on the newest box.
    const [x, y] = spot(open - 1), [x0, y0] = spot(Math.max(0, open - 2)), ok = n % 2 === 0;
    const to = [x + (ok ? 84 : 212), y + 106], from = [x0 + (ok ? 212 : 84), y0 + 106], m = ease(k / 0.55);
    const px = from[0] + (to[0] - from[0]) * m, py = from[1] + (to[1] - from[1]) * m;
    ring(ctx, px, py, (k - 0.72) / 0.28);
    pointer(ctx, px, py, k > 0.7 && k < 0.86 ? 1 : 0);
  },
  // The logo looks like the button to start with. It isn't.
  logo_click(ctx, t, name) {
    const each = 0.42, burst = 11, n = Math.floor(t / each) % (burst + 3), k = (t / each) % 1, clicking = n < burst;
    const cx = W / 2, cy = BAR + 92, squash = clicking && k < 0.35 ? 1 - 0.07 * Math.sin(k / 0.35 * Math.PI) : 1, r = 66 * squash;
    box(ctx, cx - r, cy - r, r * 2, r * 2, 30, P.screen_amber, INK, 6);
    text(ctx, (name.trim()[0] ?? 'L').toUpperCase(), cx, cy + 5, 92 * squash, INK, 'center');
    text(ctx, name, cx, BAR + 188, 40, INK, 'center', W - 60);
    text(ctx, 'Welcome! Press Start to begin.', cx, BAR + 234, 26, SOFT, 'center', W - 40);
    const wob = Math.sin(t * 2.3) * 7, px = cx + 18 + wob, py = cy + 14 + Math.cos(t * 1.9) * 5;
    if (clicking) ring(ctx, px, py, k);
    pointer(ctx, px, py, clicking && k < 0.4 ? 1 : 0);
    const count = Math.min(burst, clicking ? n + 1 : burst);
    box(ctx, W - 128, BAR + 24, 100, 56, 28, P.alarm_red);
    text(ctx, `x${count}`, W - 78, BAR + 54, 38, '#ffffff', 'center');
  },
};

export function drawStuck(ctx, problem, t, name) {
  ctx.fillStyle = PAGE; ctx.fillRect(0, 0, W, H);
  STUCK[problem](ctx, Math.max(0, t), name);
  ctx.fillStyle = INK; ctx.fillRect(0, 0, W, BAR);
  text(ctx, name, 20, BAR / 2 + 2, 26, P.paper, 'left', W - 130);
  [P.screen_green, P.screen_amber, P.screen_pink].forEach((c, i) => { ctx.beginPath(); ctx.arc(W - 84 + i * 28, BAR / 2, 9, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill(); });
}

// Metres: the large screen, the frame round it, the tail down to the monitor, and how far to one side of
// the tail the screen hangs.
const FRAME_W = 2, EDGE = 0.07, TAIL = 0.26, ASIDE = 0.78, NEARER = 5, BODY = 0.2, POP_S = 0.25;
export const STUCK_HIGH = FRAME_W * H / W + EDGE * 2;          // the frame, top to bottom
export const STUCK_TOP = TAIL + STUCK_HIGH;                    // the frame's top over the tail's tip
const FRAMES = 12;             // drawings a second
const ORDER = 40;              // over the room, under the marks

function frameShape(w, h, r, tail, off) {
  const s = new THREE.Shape(), x1 = off + w / 2, x0 = off - w / 2;
  s.moveTo(0, 0); s.lineTo(0.13, tail); s.lineTo(x1 - r, tail);
  s.quadraticCurveTo(x1, tail, x1, tail + r); s.lineTo(x1, tail + h - r);
  s.quadraticCurveTo(x1, tail + h, x1 - r, tail + h); s.lineTo(x0 + r, tail + h);
  s.quadraticCurveTo(x0, tail + h, x0, tail + h - r); s.lineTo(x0, tail + r);
  s.quadraticCurveTo(x0, tail, x0 + r, tail); s.lineTo(-0.13, tail); s.closePath();
  return s;
}

const _q = new THREE.Quaternion(), _p = new THREE.Vector3();
// Whether a large screen standing at `foot` and hanging to `side` would cover the head or shoulders of
// someone at x, z, crouched or on their feet, as the camera sees them.
export function coveredBy(foot, side, x, z, camera) {
  if (!camera) return false;
  camera.getWorldQuaternion(_q).invert();
  return [0.3, 0.65, 1.05].some((y) => {
    _p.set(x, y, z).sub(foot).applyQuaternion(_q);
    return Math.abs(_p.x - side * ASIDE) < FRAME_W / 2 + EDGE + BODY && _p.y > TAIL - BODY && _p.y < TAIL + FRAME_W * H / W + EDGE * 2 + BODY;
  });
}

// side: which way the large screen hangs from its tail as the camera sees it, -1 left or 1 right.
export function createStuckScreen(problem, name, side = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;                        // as the monitors' own pictures are
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  const material = new THREE.MeshBasicMaterial({ map, color: new THREE.Color().setScalar(1.1) });
  // Under what glows (post.js), or the glow would eat the words.
  const lit = new THREE.Color().setScalar(0.84);
  // Drawn after the room and over it, so no desk or head cuts into it. Solid, or the contact shadows
  // behind it would be painted across it.
  const over = { depthTest: false, fog: false };
  const picture = new THREE.MeshBasicMaterial({ map, color: lit, ...over });
  const h = FRAME_W * H / W, off = side * ASIDE, frame = new THREE.Group();
  frame.name = 'user_test_screen';
  const back = new THREE.Mesh(new THREE.ShapeGeometry(frameShape(FRAME_W + EDGE * 2, h + EDGE * 2, 0.13, TAIL, off), 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(P.paper).multiplyScalar(0.9), ...over }));
  const edge = new THREE.Mesh(new THREE.ShapeGeometry(frameShape(FRAME_W + EDGE * 2 + 0.05, h + EDGE * 2 + 0.05, 0.15, TAIL - 0.025, off), 6), new THREE.MeshBasicMaterial({ color: P.screen_bg, ...over }));
  const plane = new THREE.PlaneGeometry(FRAME_W, h), uv = plane.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  const screen = new THREE.Mesh(plane, picture);
  screen.position.set(off, TAIL + EDGE + h / 2, 0);
  edge.position.y = -0.02;
  [edge, back, screen].forEach((m, i) => { m.renderOrder = ORDER + i; m.position.z = i * 0.01; m.castShadow = m.receiveShadow = false; frame.add(m); });
  frame.visible = false;
  let want = false, k = 0, drawn = -1;
  const foot = new THREE.Vector3(), toward = new THREE.Vector3();

  return {
    material, frame, screen,
    // How far the frame reaches either side of the tail's tip across the picture, in metres.
    span: [off - FRAME_W / 2 - EDGE, off + FRAME_W / 2 + EDGE],
    // Where the tip of the tail stands.
    stand(x, y, z) { foot.set(x, y, z); frame.position.copy(foot); },
    covers: (x, z, camera) => coveredBy(foot, side, x, z, camera),
    draw(t) {
      const f = Math.floor(t * FRAMES);
      if (f === drawn) return;
      drawn = f;
      drawStuck(ctx, problem, f / FRAMES, name);
      map.needsUpdate = true;
    },
    show(on) { want = on; },
    update(dt, camera) {
      k = Math.min(1, Math.max(0, k + (want ? dt : -dt) / POP_S));
      const q = k - 1, s = k <= 0 ? 0 : Math.max(0.001, 1 + 2.4 * q ** 3 + 1.4 * q ** 2);
      frame.visible = s > 0;
      frame.scale.setScalar(s || 0.001);
      if (!camera) return;
      camera.getWorldQuaternion(frame.quaternion);
      // Well out in front of the room, where it is seen from above it looks no different, and it casts no
      // contact shadow on what is behind it.
      frame.position.copy(foot);
      if (camera.isOrthographicCamera) frame.position.addScaledVector(toward.set(0, 0, 1).applyQuaternion(frame.quaternion), NEARER);
    },
    dispose() {
      frame.removeFromParent();
      map.dispose(); material.dispose();
      for (const m of frame.children) { m.geometry.dispose(); m.material.dispose(); }
    },
  };
}
