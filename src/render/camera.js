import * as THREE from 'three';
import { panelsOver } from './clear-shot.js';

// Orthographic isometric camera: yaw 45 degrees plus 90 degree steps, pitch atan(1/sqrt(2)).
const PITCH = Math.atan(1 / Math.SQRT2);
const DISTANCE = 60;
const ZOOM_MIN = 0.7;
const ZOOM_MAX = 5;           // the closest zoom on the Office Floor, a desk prop filling a good part of the view; a bigger office allows more (officeScale)
// The Office Floor's span: its fitted height in metres for a reference 16:10 view with no HUD. An
// office's span against it is its officeScale, which depends on the office alone, not the window.
// Set a little above the Floor's own span, so every Office Floor layout keeps a scale of exactly 1.
const FLOOR_SPAN_M = 14.5;
const REF_ASPECT = 1.6;
// Screen space kept clear for the HUD, in CSS px; the office is centred and fitted in what is left.
const INSET = { top: 100, bottom: 90, left: 120, right: 150 };
const SIDES = Object.keys(INSET);
const BARE = 16;              // the margin on each side of a screen with no HUD, such as the title
// Keys that pan the view (lower-cased `KeyboardEvent.key`), as [x, y] screen directions.
const LEFT = [1, 0], RIGHT = [-1, 0], UP = [0, 1], DOWN = [0, -1];
export const PAN_KEYS = new Map([
  ['arrowleft', LEFT], ['a', LEFT],
  ['arrowright', RIGHT], ['d', RIGHT],
  ['arrowup', UP], ['w', UP],
  ['arrowdown', DOWN], ['s', DOWN],
]);
// The pan direction for the keys held: a key and its twin (W and the up arrow) count once.
export function panDir(held) {
  const dirs = new Set();
  for (const k of held) { const d = PAN_KEYS.get(k); if (d) dirs.add(d); }
  let x = 0, y = 0;
  for (const [dx, dy] of dirs) { x += dx; y += dy; }
  return [x, y];
}

export function createCameraRig(canvas) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const target = new THREE.Vector3(0, 0, 0);
  const goal = new THREE.Vector3(0, 0, 0);
  const bounds = new THREE.Box3(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 3, 5));
  const shakeOffset = new THREE.Vector3();
  let yaw = Math.PI / 4;
  let yawGoal = yaw;
  let zoom = 1;
  let zoomGoal = 1;
  let fitHeight = 12;
  let fitShown = 12;       // fitHeight as drawn: eases toward it after an eased setBounds
  let officeScale = 1;
  // The closest zoom frames the same metres in every office.
  const zoomMax = () => ZOOM_MAX * officeScale;
  // How far in the player's own fingers or wheel go: a view that was brought closer than their limit stays there
  // until they zoom out.
  const closest = () => Math.max(zoomMax(), zoomGoal);
  let aspect = 1;
  let viewW = 1, viewH = 1;
  const covered = { top: 0, bottom: 0, left: 0, right: 0 };     // setInset's strips
  let hudShown = true;
  const insetShown = { ...INSET };                              // the insets as drawn, easing to insets()
  let shakeTime = 0;
  let shakeDur = 0;
  let shakeAmp = 0;
  const keys = new Set();

  const tmp = new THREE.Vector3();
  const dirV = new THREE.Vector3();
  const rightV = new THREE.Vector3();
  const upV = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const center = new THREE.Vector3();
  const WORLD_UP = new THREE.Vector3(0, 1, 0);

  function viewDir(y, out = dirV) {
    return out.set(Math.sin(y) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(y) * Math.cos(PITCH));
  }

  function insets() {
    // Small windows shrink the reserved bands proportionally. A card's strip is in real px, so it
    // counts whole, and the wider of the two holds on each side.
    const k = Math.min(1, viewH / 1080), out = {};
    for (const side of SIDES) out[side] = Math.max(hudShown ? INSET[side] * k : BARE, covered[side]);
    return out;
  }

  // The strips of the view a card covers, in CSS px in from each edge: the office is centred and fitted
  // in what is left. All 0 leaves only the HUD's own bands, or a small margin on a screen without it.
  function setInset(strips = {}, { instant = false, hud = true } = {}) {
    for (const side of SIDES) covered[side] = Math.max(0, Number(strips[side]) || 0);
    hudShown = hud;
    refit();
    if (instant) settleInset();
  }
  function settleInset() {
    fitShown = fitHeight;
    Object.assign(insetShown, insets());
  }

  // Fit the bounds box into the HUD-free part of the view at the goal yaw.
  function refit() {
    const dir = viewDir(yawGoal);
    rightV.crossVectors(WORLD_UP, dir).normalize();
    upV.crossVectors(dir, rightV).normalize();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    bounds.getCenter(center);
    for (let i = 0; i < 8; i++) {
      tmp.set(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y, i & 4 ? bounds.max.z : bounds.min.z).sub(center);
      const x = tmp.dot(rightV), y = tmp.dot(upV);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const ins = insets();
    const innerH = Math.max(80, viewH - ins.top - ins.bottom);
    const innerW = Math.max(80, viewW - ins.left - ins.right);
    const needH = (maxY - minY) * 1.04;
    const needW = (maxX - minX) * 1.04;
    fitHeight = Math.max(needH * viewH / innerH, needW * viewH / innerW);
    officeScale = Math.max(1, Math.max(needH, needW / REF_ASPECT) / FLOOR_SPAN_M);
  }

  // ease: glide the view to the new framing (an office move) instead of cutting to it.
  function setBounds(box, recenter = true, ease = false) {
    bounds.copy(box);
    refit();
    if (!ease) fitShown = fitHeight;
    if (recenter) {
      box.getCenter(center);
      goal.copy(center);
      if (!ease) target.copy(goal);
    }
  }

  function resize(w, h) {
    viewW = Math.max(1, w); viewH = Math.max(1, h);
    aspect = viewW / viewH;
    refit();
    settleInset();
  }

  function clampGoal(p = goal) {
    const pad = 1.5;
    p.x = THREE.MathUtils.clamp(p.x, bounds.min.x - pad, bounds.max.x + pad);
    p.z = THREE.MathUtils.clamp(p.z, bounds.min.z - pad, bounds.max.z + pad);
    return p;
  }

  function worldPerPx() {
    return fitHeight / zoom / viewH;
  }

  function panScreen(dxPx, dyPx) {
    const wpp = worldPerPx();
    const dir = viewDir(yaw);
    rightV.set(Math.cos(yaw), 0, -Math.sin(yaw));
    fwd.set(-dir.x, 0, -dir.z).normalize();
    // Screen up maps to ground forward scaled by 1/sin(pitch) because the ground is foreshortened.
    goal.addScaledVector(rightV, -dxPx * wpp);
    goal.addScaledVector(fwd, (dyPx * wpp) / Math.sin(PITCH));
    clampGoal();
  }

  // Input: one pointer pans; two (a pinch) zoom and pan by their midpoint. The canvas takes touch
  // gestures itself, so the browser does not zoom the page instead.
  canvas.style.touchAction = 'none';
  const pts = new Map();         // pointerId -> { x, y }
  let dragging = false;
  let lastX = 0, lastY = 0;
  let pinchDist = 0;
  // After a pointer comes or goes, restart the gesture from where the fingers are now, so lifting one
  // finger of a pinch does not make the view jump.
  const regrip = () => {
    const p = [...pts.values()];
    if (p.length >= 2) {
      pinchDist = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) || 1;
      lastX = (p[0].x + p[1].x) / 2; lastY = (p[0].y + p[1].y) / 2;
    } else if (p.length === 1) { lastX = p[0].x; lastY = p[0].y; }
  };
  // When the player last touched the camera (scripted eases stay out of their way), and how fast
  // the view follows its goal (scripted eases use a slower rate; player input restores the default).
  let lastInput = -1e9;
  let followRate = 10;
  const touched = () => { lastInput = performance.now(); followRate = 10; };
  // While another camera draws the picture, the player can't move this one unseen.
  let locked = false;
  function lock(on) {
    locked = on;
    if (on) onBlur();
  }
  const onDown = (e) => {
    if (locked) return;
    touched();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging = true;
    regrip();
    // Capture can fail (a pointer that already ended); a drag works without it.
    try { canvas.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
  };
  const onMove = (e) => {
    if (!dragging || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.values()];
    if (p.length >= 2) {
      // Pinch: the zoom follows the fingers at once, and the midpoint pans.
      const dist = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) || 1;
      const mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2;
      zoomGoal = THREE.MathUtils.clamp(zoomGoal * dist / pinchDist, ZOOM_MIN, closest());
      zoom = zoomGoal;
      pinchDist = dist;
      panScreen(mx - lastX, my - lastY);
      lastX = mx; lastY = my;
      touched();
      return;
    }
    panScreen(e.clientX - lastX, e.clientY - lastY);
    lastX = e.clientX; lastY = e.clientY;
  };
  const onUp = (e) => {
    pts.delete(e.pointerId);
    dragging = pts.size > 0;
    regrip();
    if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  };
  const onWheel = (e) => {
    e.preventDefault();
    if (locked) return;
    touched();
    zoomGoal = THREE.MathUtils.clamp(zoomGoal * Math.exp(-e.deltaY * 0.0015), ZOOM_MIN, closest());
  };
  const ignore = (e) => {
    const t = e.target;
    return e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey
      || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable));
  };
  // A quarter turn of the view: -1 is Q's way, +1 is E's.
  function rotate(dir) {
    if (locked) return;
    touched();
    yawGoal += Math.sign(dir) * Math.PI / 2;
    refit();
  }
  const onKeyDown = (e) => {
    if (locked || ignore(e)) return;
    const k = e.key.toLowerCase();
    if (k === 'q' || k === 'e') rotate(k === 'q' ? -1 : 1);
    else if (PAN_KEYS.has(k)) { touched(); keys.add(k); }
  };
  const onKeyUp = (e) => keys.delete(e.key.toLowerCase());
  const onBlur = () => { keys.clear(); pts.clear(); dragging = false; };
  const onContext = (e) => e.preventDefault();

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContext);
  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', onBlur);

  function shake(amp = 0.25, dur = 0.4) {
    shakeAmp = amp; shakeDur = dur; shakeTime = dur;
  }

  // closest: how far in it may go, the player's own limit unless a filmed moment says otherwise.
  function focus(point, zoomTo = null, rate = 10, closest = zoomMax()) {
    followRate = rate;
    goal.set(point.x, point.y ?? center.y, point.z);
    clampGoal();
    if (zoomTo) zoomGoal = THREE.MathUtils.clamp(zoomTo, ZOOM_MIN, closest);
  }
  // The window at a zoom, in CSS px: its size, where the look point shows (home), and metres per px.
  function windowAt(z) {
    const ins = insets();
    return { w: viewW, h: viewH, home: { x: (viewW + ins.left - ins.right) / 2, y: (viewH + ins.top - ins.bottom) / 2 }, wpp: fitHeight / z / viewH };
  }
  // The look point that shows a point that many px right of home and below it. Up and down goes by
  // height, which the office's edges don't hold back.
  function lookFor(p, dx, dy, z) {
    const wpp = fitHeight / z / viewH;
    return { x: p.x - Math.cos(yaw) * dx * wpp, y: p.y + dy * wpp / Math.cos(PITCH), z: p.z + Math.sin(yaw) * dx * wpp };
  }
  // The picture once the view has come to rest on a look point at a zoom: what is in its middle, and the
  // metres from there to its top edge.
  function restAt(look, z) {
    const at = clampGoal(new THREE.Vector3(look.x, look.y, look.z)), { w, h, home, wpp } = windowAt(z), dir = viewDir(yawGoal, new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(WORLD_UP, dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
    return { mid: at.addScaledVector(right, (w / 2 - home.x) * wpp).addScaledVector(up, (home.y - h / 2) * wpp), half: (h * wpp) / 2 };
  }
  // A closer look at a point: never wider than the view is now, and close enough for a metre to be
  // metrePx or more. On a small window that can be closer than a player can go.
  function closeUp(point, zoomTo, metrePx) {
    focus(point, Math.max(Math.min(zoomTo, zoomMax()), zoomGoal, windowAt(1).wpp * metrePx), 10, Infinity);
  }
  // Whether somebody standing at p with their arms up is in the picture once the camera has come to rest: all
  // of them inside the window, and under no panel. side, high: metres they take to either side, and up.
  function shows(p, { side = 0.35, high = 1.3 } = {}) {
    const { w, h, home, wpp } = windowAt(zoomGoal), c = Math.cos(yawGoal), s = Math.sin(yawGoal);
    const dx = p.x - goal.x, dz = p.z - goal.z, x = home.x + (dx * c - dz * s) / wpp;
    const down = (y) => home.y - ((y - goal.y) * Math.cos(PITCH) - (dx * s + dz * c) * Math.sin(PITCH)) / wpp;
    const left = x - side / wpp, right = x + side / wpp, top = down(high), bottom = down(0);
    return left >= 0 && right <= w && top >= 0 && bottom <= h
      && !panelsOver(canvas).some((q) => q.left < right && q.right > left && q.top < bottom && q.bottom > top);
  }
  // The same as focus, there already.
  function jump(point, zoomTo) {
    focus(point, zoomTo);
    target.copy(goal);
    zoom = zoomGoal;
  }

  function update(dt) {
    const speed = 900 * dt;
    const [kx, ky] = panDir(keys);
    if (kx || ky) panScreen(kx * speed, ky * speed);

    const k = 1 - Math.exp(-dt * followRate);
    target.lerp(goal, k);
    yaw += (yawGoal - yaw) * (1 - Math.exp(-dt * 8));
    zoom += (zoomGoal - zoom) * k;
    fitShown += (fitHeight - fitShown) * (1 - Math.exp(-dt * 4));

    shakeOffset.set(0, 0, 0);
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      const a = shakeAmp * (shakeTime / shakeDur);
      const t = performance.now() * 0.05;
      shakeOffset.set(Math.sin(t * 1.7) * a, Math.sin(t * 2.3) * a * 0.5, Math.cos(t * 1.9) * a);
    }

    // Shift the view so the target lands in the center of the HUD-free area.
    const dir = viewDir(yaw);
    rightV.crossVectors(WORLD_UP, dir).normalize();
    upV.crossVectors(dir, rightV).normalize();
    const ins = insets(), kIns = 1 - Math.exp(-dt * 4);
    for (const side of SIDES) insetShown[side] += (ins[side] - insetShown[side]) * kIns;
    const wpp = fitShown / zoom / viewH;
    const ox = (insetShown.right - insetShown.left) / 2 * wpp;
    const oy = (insetShown.top - insetShown.bottom) / 2 * wpp;
    tmp.copy(target).add(shakeOffset).addScaledVector(rightV, ox).addScaledVector(upV, oy);
    camera.position.copy(tmp).addScaledVector(dir, DISTANCE);
    camera.up.set(0, 1, 0);
    camera.lookAt(tmp);
    const hh = fitShown / zoom / 2;
    camera.left = -hh * aspect; camera.right = hh * aspect;
    camera.top = hh; camera.bottom = -hh;
    camera.updateProjectionMatrix();
  }

  function dispose() {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('contextmenu', onContext);
    removeEventListener('keydown', onKeyDown);
    removeEventListener('keyup', onKeyUp);
    removeEventListener('blur', onBlur);
  }

  return {
    camera, target, setBounds, setInset, resize, update, shake, focus, closeUp, shows, jump, dispose, rotate, lock, windowAt, lookFor, restAt,
    panels: (but) => panelsOver(canvas, but),
    get yaw() { return yaw; },
    // Which of the four views the camera is turning to, 0 to 3 (0 is the starting view).
    get yawStep() { return ((Math.round((yawGoal - Math.PI / 4) / (Math.PI / 2)) % 4) + 4) % 4; },
    get zoom() { return zoom; },
    // The office's span against the Office Floor's (1 there and smaller), and the closest zoom it allows.
    get officeScale() { return officeScale; },
    get zoomMax() { return zoomMax(); },
    // The frame as last drawn (its height and the covered strips), which eases after the strips change.
    get drawn() { return [fitShown, insetShown.left, insetShown.right, insetShown.top, insetShown.bottom]; },
    setZoom(z, ease = false) { zoomGoal = THREE.MathUtils.clamp(z, ZOOM_MIN, zoomMax()); if (!ease) zoom = zoomGoal; },
    get dragging() { return dragging; },
    get aspect() { return aspect; },
    get lastInput() { return lastInput; },
    get goal() { return goal.clone(); },
    get zoomGoal() { return zoomGoal; },
    // How far up the picture the framed office sits, 0 (bottom) to 1: the middle with no card, whatever
    // the HUD's own bands.
    get focusLine() {
      const own = hudShown ? (INSET.bottom - INSET.top) * Math.min(1, viewH / 1080) : 0;
      const line = 0.5 + (insetShown.bottom - insetShown.top - own) / 2 / viewH;
      return Math.abs(line - 0.5) < 1e-4 ? 0.5 : line;
    },
  };
}
