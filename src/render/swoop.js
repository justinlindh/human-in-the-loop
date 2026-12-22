import * as THREE from 'three';

// The swoop: for a few big moments the camera leaves the overhead view, flies in close and low, and
// comes back to exactly the view the player had. This is the camera and its shots; swoops.js decides
// when one plays.
//
// createSwoop({ rig, onEnd }) -> { play(kind, keys, { beats, floor }), step(dt), cancel(), camera, active, kind, t }
//   keys: [{ t, pos: [x, y, z], look: [x, y, z], fov }], seconds from the start; `overhead: true` in
//     place of a position is the player's own view. The first and last keys are overhead.
//   beats: [{ t, amp }], when the camera is knocked (a blow, a landing).
//   floor: the lowest the camera may go: pulling back while it looks up would sink it.
//   onEnd(kind, skipped): it ended, by itself or because the player pressed something.
// While one plays, any press ends it and does nothing else. Every start and end is announced: window
// event hitl:swoop { active, kind }.
//
// The overhead view has no perspective, so a swoop draws it through a very long lens from far away,
// which looks the same. A view is held as the point looked at, the direction to the camera, its
// distance and its lens; easing those from one key to the next closes the distance as the lens
// widens, so the picture never cuts.

const LONG = 2.2;              // degrees: the lens standing in for the overhead view
const KNOCK_S = 0.35;
const SHOT_ASPECT = 1.3;       // a window narrower than this gets a wider lens, so the shot keeps its sides
const WIDEST = 84;             // degrees
const { tan, log, exp, atan2, hypot, sin, cos, PI } = Math;
const half = (fov) => tan((fov * PI) / 360);

// Something in the office that wants a swoop asks here; swoops.js answers while it is set.
let ask = null;
export function setSwoopAsk(fn) { ask = fn; }
export function askSwoop(kind, info) { return ask?.(kind, info) ?? null; }

// Slopes for a smooth curve through the values that never overshoots one (Fritsch and Carlson).
export function slopes(t, v) {
  const n = t.length, d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((v[i + 1] - v[i]) / (t[i + 1] - t[i]));
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) continue;
    const a = t[i] - t[i - 1], b = t[i + 1] - t[i], w1 = 2 * b + a, w2 = b + 2 * a;
    m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  }
  return m;
}
export function curve(t, v, m, s) {
  let i = 0;
  while (i < t.length - 2 && s > t[i + 1]) i++;
  const h = t[i + 1] - t[i], u = Math.min(1, Math.max(0, (s - t[i]) / h)), u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v[i] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * v[i + 1] + (u3 - u2) * h * m[i + 1];
}

// Any press while a swoop plays: it ends the swoop and reaches nothing else, so neither the button
// under a faded screen nor the person under the pointer answers it. A key held with Ctrl, Alt or
// Cmd is the browser's, and still does its own work.
const PRESS = ['pointerdown', 'keydown', 'wheel'];
const REST = ['mousedown', 'pointerup', 'pointercancel', 'mouseup', 'touchstart', 'touchend', 'click', 'dblclick'];
const CLICK_MS = 350;          // how long after the pointer lifts its click may still arrive
const SCROLL_MS = 250;         // a pause this long ends a scroll
function createPressGuard(onPress) {
  const w = typeof window === 'undefined' ? null : window;
  const opts = { capture: true, passive: false };
  let timer = 0;
  const quiet = (e) => {
    e.stopPropagation();
    if (e.cancelable && !e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
  };
  // The rest of a press (its lift and its click) belongs to it too, up to the next one.
  const rest = (e) => {
    quiet(e);
    if (e.type === 'pointerup' || e.type === 'pointercancel') { clearTimeout(timer); timer = setTimeout(letGo, CLICK_MS); }
  };
  function letGo() {
    clearTimeout(timer);
    w.removeEventListener('pointerdown', letGo, opts);
    for (const n of REST) w.removeEventListener(n, rest, opts);
  }
  function press(e) {
    quiet(e);
    listen(false);
    if (e.type === 'pointerdown') {
      for (const n of REST) w.addEventListener(n, rest, opts);
      w.addEventListener('pointerdown', letGo, opts);
    } else if (e.type === 'wheel') swallowScroll();
    else swallowKey(e.code ?? e.key);
    onPress();
  }
  // One scroll is many wheel events: it is over once none has come for a moment.
  function swallowScroll() {
    let quietFor = 0;
    const over = () => w.removeEventListener('wheel', more, opts);
    const wait = () => { clearTimeout(quietFor); quietFor = setTimeout(over, SCROLL_MS); };
    const more = (e) => { quiet(e); wait(); };
    w.addEventListener('wheel', more, opts);
    wait();
  }
  // A held key repeats until it is lifted. Another key pressed meanwhile works as usual.
  function swallowKey(held) {
    const same = (e) => (e.code ?? e.key) === held;
    const over = () => { w.removeEventListener('keydown', more, opts); w.removeEventListener('keyup', up, opts); w.removeEventListener('blur', over); };
    const more = (e) => { if (!same(e)) return; if (e.repeat) quiet(e); else over(); };
    const up = (e) => { if (same(e)) { quiet(e); over(); } };
    w.addEventListener('keydown', more, opts);
    w.addEventListener('keyup', up, opts);
    w.addEventListener('blur', over);
  }
  function listen(on) { for (const n of PRESS) w?.[on ? 'addEventListener' : 'removeEventListener'](n, press, opts); }
  return { listen };
}

export function createSwoop({ rig, onEnd = () => {} }) {
  const camera = new THREE.PerspectiveCamera(LONG, 16 / 9, 0.05, 300);
  let shot = null, t = 0;
  const dir = new THREE.Vector3();
  const guard = createPressGuard(() => cancel(true));

  // [look x, y, z, yaw, pitch, log distance, log lens], yaw kept within half a turn of `near`.
  function channels(k, near) {
    let look, yaw, pitch, dist, lens;
    if (k.overhead) {
      const c = rig.camera;
      c.getWorldDirection(dir).negate();
      look = c.position.clone().addScaledVector(dir, -60);
      lens = half(LONG);
      yaw = atan2(dir.x, dir.z); pitch = Math.asin(dir.y);
      dist = (c.top - c.bottom) / 2 / c.zoom / lens;
    } else {
      look = new THREE.Vector3(...k.look);
      const dx = k.pos[0] - look.x, dy = k.pos[1] - look.y, dz = k.pos[2] - look.z;
      lens = Math.max(half(k.fov), Math.min(half(WIDEST), (half(k.fov) * SHOT_ASPECT) / camera.aspect));
      yaw = atan2(dx, dz); pitch = atan2(dy, hypot(dx, dz)); dist = hypot(dx, dy, dz);
    }
    if (near != null) yaw += Math.round((near - yaw) / (2 * PI)) * 2 * PI;
    return [look.x, look.y, look.z, yaw, pitch, log(dist), log(lens)];
  }

  function aim(s) {
    // The overhead view goes on easing under the swoop, so its keys are read afresh.
    let near = null;
    const rows = shot.keys.map((k) => { const c = channels(k, near); near = c[3]; return c; });
    const ts = shot.keys.map((k) => k.t);
    const [x, y, z, yaw, pitch, ld, ll] = rows[0].map((_, j) => { const v = rows.map((r) => r[j]); return curve(ts, v, slopes(ts, v), s); });
    const dist = exp(ld), lens = exp(ll);
    camera.position.set(x + sin(yaw) * cos(pitch) * dist, y + sin(pitch) * dist, z + cos(yaw) * cos(pitch) * dist);
    camera.position.y = Math.max(shot.floor, camera.position.y);
    camera.up.set(0, 1, 0);
    camera.lookAt(x, y, z);
    for (const b of shot.beats) {
      const q = s - b.t;
      if (q < 0 || q > KNOCK_S) continue;
      const a = b.amp * (1 - q / KNOCK_S) ** 2;
      camera.rotateX(sin(q * 62) * a); camera.rotateZ(sin(q * 47) * a * 0.7);
    }
    camera.fov = (Math.atan(lens) * 360) / PI;
    camera.near = Math.max(0.05, dist > 20 ? dist - 60 : 0.05);
    camera.far = dist + 300;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  const announce = (active, kind) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hitl:swoop', { detail: { active, kind } })); };
  function cancel(skipped = false) {
    if (!shot) return false;
    const { kind } = shot;
    shot = null;
    guard.listen(false);
    announce(false, kind);
    onEnd(kind, skipped);
    return true;
  }
  function play(kind, keys, { beats = [], floor = -Infinity } = {}) {
    if (shot || !keys) return false;
    shot = { kind, keys, beats, floor }; t = 0;
    guard.listen(true);
    announce(true, kind);
    return true;
  }
  function step(dt) {
    if (!shot) return false;
    t += dt;
    if (t >= shot.keys.at(-1).t) { cancel(); return false; }
    aim(t);
    return true;
  }
  return { camera, play, step, cancel, get active() { return !!shot; }, get kind() { return shot?.kind ?? null; }, get t() { return t; } };
}

// Moving in: down to the street, along it, up the front of the building and in over the desks, just
// after the new office lands. fall: when it starts to come down; land: when it hits.
export const MOVE = {
  full: { fall: 1.98, land: 2.7, seconds: 5 },
  short: { fall: 0.3, land: 1.02, seconds: 2.2 },
};
const LOW = 1.35;   // metres: the camera's height among the desks
// focus is the busiest desks' middle, where it ends up; ok(pos) says whether the camera fits there,
// and sees(pos) whether it can see past what stands there.
// The walls and the scenery toward the overhead view are down, so the camera comes in from that
// side: worked out for the starting view, and mirrored for the other three. Only the front has a
// street to fly along; from behind it comes in over the trees. Null when no way in is clear.
export function moveShot({ hw, hd, gy, street, focus, yaw = PI / 4, length = 'full', ok = () => true, sees = ok }) {
  const mx = sin(yaw) < 0 ? -1 : 1, mz = cos(yaw) < 0 ? -1 : 1;
  const flip = (p) => [mx * p[0], p[1], mz * p[2]];
  const f = { x: mx * focus.x, z: mz * focus.z };
  const up = gy < -2, back = mz < 0, plaza = !back && street.z0 - hd > 8;
  // Down the middle of the road, or on the campus nearer the office: the trees opposite lean over it.
  const zs = street.z0 + street.width / 2 + (plaza ? -0.9 : 0.3);
  // The way in: from outside the front to a few metres short of the desks, on a line nothing stands
  // on. It ends low, with nothing tall between it and the desks, or else high enough to look over.
  const line = (a) => (d, y) => [f.x + sin(a) * d, y, f.z + cos(a) * d];
  const outside = (a) => (hd + (plaza ? 4 : 2.4) - f.z) / cos(a);
  const open = (a, y) => {
    const p = line(a), far = (hd - f.z) / cos(a);
    // Through the front, not round the side, where there may be a neighbour's roof.
    if (p(outside(a), y)[0] > hw + 0.5) return false;
    return [3.2, (3.2 + far) / 2, far].every((d) => ok(flip(p(d, y)))) && (y > LOW || [2.7, 2.1, 1.5].every((d) => sees(flip(p(d, y)))));
  };
  let a, end;
  for (end of [LOW, 2.3]) { a = [0.5, 0.35, 0.65, 0.2, 0.8, 0.05, -0.15, -0.35, -0.5, 0.95].find((k) => open(k, end)); if (a != null) break; }
  if (a == null) return null;
  const at = line(a), out = outside(a), look = [f.x, 0.75, f.z];
  const { land, seconds } = MOVE[length];
  const keys = length === 'short' ? [
    { t: 0, overhead: true },
    { t: land - 0.15, pos: at(out + 3, back ? 4.6 : 2.6), look: [f.x, 1.1, hd - 2], fov: 54 },
    { t: land + 0.4, pos: at(out + 1.6, back ? 3.8 : 2.1), look, fov: 54 },
    { t: seconds, overhead: true },
  ] : [
    { t: 0, overhead: true },
    ...(back ? [
      { t: 0.8, pos: [hw + 10, 9, hd + 12], look: [hw - 4, 1.5, hd], fov: 44 },
      { t: 1.45, pos: [hw + 5, 5.6, hd + 10], look: [hw - 6, 1.6, hd - 1], fov: 54 },
      { t: 2.1, pos: [hw - 0.5, 4.9, hd + 9], look: [f.x + 1, 1.5, hd - 1.5], fov: 56 },
    ] : [
      { t: 0.75, pos: [hw + 11, gy + (up ? 12 : 8), zs + 0.5], look: [hw - 4, gy + (up ? 4 : 1.5), zs - 3], fov: 42 },
      { t: 1.35, pos: [hw + 7, gy + 1.35, zs], look: [hw - 5, gy + (up ? 3.6 : 1.9), zs - 3.5], fov: 58 },
      { t: 2.05, pos: [hw + 0.8, gy + 2, zs - 0.2], look: [hw - 6, up ? -1 : 1.4, hd - 1.5], fov: 58 },
    ]),
    { t: 2.85, pos: at(out + (back ? 1.5 : 0), back ? 3.3 : up ? 2.1 : 1.8), look, fov: 56 },
    { t: 4.05, pos: at(3.2, end), look, fov: 50 },
    { t: seconds, overhead: true },
  ];
  return keys.map((k) => (k.overhead ? k : { ...k, pos: flip(k.pos), look: flip(k.look) }));
}

// The printer: low on the floor beside it, looking up past it at the bat. in: when the camera is
// there; hold: how long it stays; before: how long before the last blow the short one starts.
export const SMASH = {
  full: { in: 0.78, hold: 3.72, seconds: 5.4 },
  short: { in: 0.5, hold: 1, seconds: 2.2, before: 1.1 },
};
const SIDE_ON = 1.7;   // radians: the furthest round from facing them the camera stands
// c is the printer, bat where the one with the bat stands, yaw the overhead view's; ok(pos) says
// whether the camera fits there and sees them.
export function smashShot({ c, bat, yaw, length = 'full', ok = () => true }) {
  const time = SMASH[length];
  const ux = bat.x - c.x, uz = bat.z - c.z, ul = hypot(ux, uz) || 1;
  const away = atan2(-ux / ul, -uz / ul);
  let turn = yaw - away;
  turn -= Math.round(turn / (2 * PI)) * 2 * PI;
  const side = Math.sign(turn) || 1;
  // Toward the overhead view's side, but never behind whoever has the bat: their back would hide it all.
  turn = side * Math.min(Math.abs(turn), SIDE_ON);
  const look = [c.x + (ux / ul) * 0.42, 0.78, c.z + (uz / ul) * 0.42];
  // Side on to the swing if there is room, so the printer doesn't stand in front of whoever has the bat.
  for (const R of [1.5, 1.3]) for (const k of [0.95, 1.1, 0.8, 1.25, 0.65, 0.45]) {
    const a = away + turn * k;
    const at = (da, r, y) => [c.x + sin(a + da) * r, y, c.z + cos(a + da) * r];
    const from = at(-0.12 * side, R * 1.12, 0.14), to = at(0.16 * side, R * 0.95, 0.18);
    if (!ok(from) || !ok(to)) continue;
    return [
      { t: 0, overhead: true },
      { t: time.in, pos: from, look, fov: 54 },
      { t: time.in + time.hold, pos: to, look, fov: 54 },
      { t: time.seconds, overhead: true },
    ];
  }
  return null;
}
