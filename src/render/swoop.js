import * as THREE from 'three';
import { wideView } from './wide-view.js';
import { ROCKET_SHOT as ROCKET, HEART_SHOT as HEART, HEART_SPOTS, TRUST_SHOT as TRUST, TREE_SHOT as TREE } from './ambition-beats.js';

// The swoop: for a few big moments the camera leaves the overhead view, flies in close and low, and
// comes back to exactly the view the player had. This is the camera and its shots; swoops.js decides
// when one plays.
//
// createSwoop({ rig, onEnd, onSettle }) ->
//   { play(kind, keys, { beats, floor, settle }), step(dt), cancel(), home(seconds), hold(on), camera, active, kind, t, settled, held }
//   keys: [{ t, pos: [x, y, z], look: [x, y, z], fov }], seconds from the start; `overhead: true` in
//     place of a position is the player's own view. The first and last keys are overhead. `cut: true`: the
//     camera jumps to this key, and stands at the one before until then. An overhead key's `rest` is the view
//     it will have come to by then (camera.js restAt), for asking about a shot ahead of time.
//   beats: [{ t, amp }], when the camera is knocked (a blow, a landing).
//   floor: the lowest the camera may go: pulling back while it looks up would sink it.
//   onEnd(kind, skipped): it ended, by itself or because the player pressed something.
//   settle: a shot that stays. From this many seconds in, presses are the player's again and the last
//     view holds until home() takes the camera back, in so many seconds, or cancel(). A press before
//     then goes straight there. onSettle(kind, skipped) says it has.
//   hold(on): the game is paused in the middle of it. The camera waits where it is, presses are the
//     player's (to go on with the game) and it is announced over, so the interface is there to press;
//     hold(false) announces it again and it carries on.
// While one plays, any press ends it and does nothing else. Every start and end is announced: window
// event hitl:swoop { active, kind }; a shot that stays is announced over as it settles.
//
// The overhead view has no perspective, so a swoop draws it through a very long lens from far away,
// which looks the same. A view is held as the point looked at, the direction to the camera, its
// distance and its lens; easing those from one key to the next closes the distance as the lens
// widens, so the picture never cuts.

const LONG = 2.2;              // degrees: the lens standing in for the overhead view
const KNOCK_S = 0.35;
const SHOT_ASPECT = 1.3;       // a window narrower than this gets a wider lens, so the shot keeps its sides
const WIDEST = 84;             // degrees
const PACE = [0.8, 2.5], PACE_S = 1 / 60;   // metres a second: under the first the camera only drifts, over the second it is on its way; seconds either side that is measured over
const PASSES = { near: [0.8, 1.15], span: [0.12, 0.4], step: 0.08 };   // metres from the camera's way to an upright it flies right by, and well clear of; seconds from passing it, likewise; seconds between looks along the way
const { tan, log, exp, atan2, hypot, sin, cos, PI } = Math;
const half = (fov) => tan((fov * PI) / 360);
// Half the height of what a lens of `fov` degrees shows a metre away, in a window of this shape.
export const lensHalf = (fov, aspect) => Math.max(half(fov), Math.min(half(WIDEST), (half(fov) * SHOT_ASPECT) / aspect));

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
  if (t.length < 2) return v[0];
  let i = 0;
  while (i < t.length - 2 && s > t[i + 1]) i++;
  const h = t[i + 1] - t[i], u = Math.min(1, Math.max(0, (s - t[i]) / h)), u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v[i] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * v[i + 1] + (u3 - u2) * h * m[i + 1];
}

// A shot's keys from one cut to the next: the camera flies within each, and jumps between them.
const takes = (keys) => {
  const first = keys.flatMap((k, i) => (!i || k.cut ? [i] : []));
  return first.map((a, i) => keys.slice(a, first[i + 1]));
};
const CUT_S = 1e-4;            // seconds before a cut that still show the last of what was before it
// [from, to] in seconds, in the stretches the camera flies without a cut.
export function stretches(keys, from, to) {
  const cuts = keys.filter((k) => k.cut && k.t > from && k.t <= to).map((k) => k.t);
  return [from, ...cuts].map((a, i) => [a, i < cuts.length ? cuts[i] - CUT_S : to]);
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

export function createSwoop({ rig, onEnd = () => {}, onSettle = () => {} }) {
  const camera = new THREE.PerspectiveCamera(LONG, 16 / 9, 0.05, 300);
  let shot = null, t = 0, held = false;
  const dir = new THREE.Vector3();
  const guard = createPressGuard(() => { if (shot && shot.settle != null) settle(true); else cancel('press'); });

  // [look x, y, z, yaw, pitch, log distance, log lens], yaw kept within half a turn of `near`.
  function channels(k, near) {
    let look, yaw, pitch, dist, lens;
    if (k.overhead) {
      const c = rig.camera;
      c.getWorldDirection(dir).negate();
      look = k.rest ? k.rest.mid : c.position.clone().addScaledVector(dir, -60);
      lens = half(LONG);
      yaw = atan2(dir.x, dir.z); pitch = Math.asin(dir.y);
      dist = (k.rest ? k.rest.half : (c.top - c.bottom) / 2 / c.zoom) / lens;
    } else {
      // A key with its own view for each shape of window is taken as it is.
      const own = k.view?.(camera.aspect), { pos, look: to, fov } = own ?? k;
      look = new THREE.Vector3(...to);
      const dx = pos[0] - look.x, dy = pos[1] - look.y, dz = pos[2] - look.z;
      lens = own ? half(fov) : lensHalf(fov, camera.aspect);
      yaw = atan2(dx, dz); pitch = atan2(dy, hypot(dx, dz)); dist = hypot(dx, dy, dz);
    }
    if (near != null) yaw += Math.round((near - yaw) / (2 * PI)) * 2 * PI;
    return [look.x, look.y, look.z, yaw, pitch, log(dist), log(lens)];
  }

  // Where the camera is at each of these seconds of a shot, and what it looks at.
  function along(keys, at) {
    // The overhead view goes on easing under the swoop, so its keys are read afresh.
    const ways = takes(keys).map((part) => {
      let near = null;
      const rows = part.map((k) => { const c = channels(k, near); near = c[3]; return c; });
      const ts = part.map((k) => k.t);
      return { ts, all: rows[0].map((_, j) => { const v = rows.map((r) => r[j]); return [v, slopes(ts, v)]; }) };
    });
    return at.map((s) => {
      const { ts, all } = ways.filter((w) => w.ts[0] <= s).at(-1) ?? ways[0];
      const [x, y, z, yaw, pitch, ld, ll] = all.map(([v, m]) => curve(ts, v, m, s)), dist = exp(ld);
      return { x, y, z, dist, lens: exp(ll), pos: [x + sin(yaw) * cos(pitch) * dist, y + sin(pitch) * dist, z + cos(yaw) * cos(pitch) * dist] };
    });
  }

  function aim(s) {
    const [{ x, y, z, dist, lens, pos }] = along(shot.keys, [s]);
    camera.position.set(...pos);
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
    const { kind, settled } = shot;
    shot = null;
    guard.listen(false);
    if (held) rig.lock(false);
    if (!settled && !held) announce(false, kind);
    onEnd(kind, skipped);
    return true;
  }
  function settle(skipped) {
    if (shot.settled) return;
    shot.settled = true;
    t = Math.max(t, shot.settle);
    guard.listen(false);
    announce(false, shot.kind);
    onSettle(shot.kind, skipped);
  }
  function play(kind, keys, { beats = [], floor = -Infinity, settle: at = null } = {}) {
    if (shot || !keys) return false;
    shot = { kind, keys, beats, floor, settle: at, settled: false }; t = 0; held = false;
    guard.listen(true);
    announce(true, kind);
    return true;
  }
  // Waiting, it lets the player's presses through to the interface, and none to the view it will return to.
  function hold(on) {
    if (!shot || held === on) return;
    held = on;
    guard.listen(!on);
    rig.lock(on);
    announce(!on, shot.kind);
  }
  // From a shot that stays, back to the player's view: true once it is on its way. A press ends it there.
  function home(seconds) {
    if (!shot?.settled) return false;
    if (shot.settle == null) return true;
    const { look, fov } = shot.keys.at(-1);
    shot = { ...shot, settle: null, beats: [], keys: [{ t: 0, pos: camera.position.toArray(), look, fov }, { t: seconds, overhead: true }] };
    t = 0;
    guard.listen(true);
    return true;
  }
  function step(dt) {
    if (!shot) return false;
    const last = shot.keys.at(-1).t;
    t += dt;
    if (shot.settle != null) {
      t = Math.min(t, last);
      if (t >= shot.settle) settle(false);
      if (!shot) return false;
    } else if (t >= last) { cancel(); return false; }
    aim(t);
    return true;
  }
  // So many seconds from now, or as near to it as the camera flies without a cut.
  function flown(s) {
    const [from, to] = stretches(shot.keys, 0, shot.keys.at(-1).t).filter(([a]) => a <= t).at(-1);
    return Math.min(to, Math.max(from, t + s));
  }
  // The camera's way just before and just after now, as points `at` seconds from now.
  let ahead = { t: null, way: [] };
  function wayNow() {
    if (ahead.t === t && ahead.shot === shot) return ahead.way;
    const at = [];
    for (let s = -PASSES.span[1]; s < PASSES.span[1] + 1e-6; s += PASSES.step) at.push(s);
    const way = along(shot.keys, at.map(flown)).map((f, i) => ({ at: at[i], pos: f.pos }));
    ahead = { t, shot, way };
    return way;
  }

  return {
    camera, play, step, cancel, home, hold, along,
    get held() { return !!shot && held; },
    get active() { return !!shot; }, get kind() { return shot?.kind ?? null; }, get t() { return t; }, get settled() { return !!shot?.settled; },
    // How fast the camera flies: 0 while it stands or drifts, 1 on its way somewhere.
    get pace() {
      if (!shot || held) return 0;
      const [a, b] = along(shot.keys, [flown(-PACE_S), flown(PACE_S)]).map((f) => f.pos);
      return THREE.MathUtils.smoothstep(hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (2 * PACE_S), ...PACE);
    },
    // Whether the camera is flying right by an upright at x, z, `h` metres tall: 1 as it passes, 0 a moment
    // before and after, 0 for one it stays clear of, and 0 while it stands or drifts.
    passing(x, z, h) {
      const pace = this.pace;
      if (!pace) return 0;
      const way = wayNow(), { smoothstep, clamp } = THREE.MathUtils;
      let most = 0;
      for (let i = 1; i < way.length; i++) {
        const { at: s, pos: p } = way[i - 1], { at: e, pos: q } = way[i], dx = q[0] - p[0], dz = q[2] - p[2];
        const k = clamp(((x - p[0]) * dx + (z - p[2]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const gap = hypot(p[0] + dx * k - x, Math.max(0, p[1] + (q[1] - p[1]) * k - h), p[2] + dz * k - z);
        most = Math.max(most, (1 - smoothstep(gap, ...PASSES.near)) * (1 - smoothstep(Math.abs(s + (e - s) * k), ...PASSES.span)));
      }
      return pace * most;
    },
  };
}

// A shot flies clear when nothing solid is on the camera's way: fly(keys, from, to) says so for that
// stretch of it, in seconds. route() finds a way in and a way out for `body`, the keys in the middle of
// a shot: the first of `ins` and of `outs` (the keys before and after it, each to its own end) that are
// clear -> the whole shot, or null when none is, or when the middle isn't clear itself.
export function route({ body, ins, outs, fly }) {
  const a = body[0].t, z = body.at(-1).t;
  const into = ins.find((i) => fly([...i, ...body, ...outs[0]], 0, a));
  const out = into && outs.find((o) => fly([...into, ...body, ...o], z, o.at(-1).t));
  const keys = out && [...into, ...body, ...out];
  return keys && fly(keys, a, z) ? keys : null;
}
const OVERHEAD = { t: 0, overhead: true };
const ABOVE = 3.2;             // metres up: over everybody, and over all but the pillars
// Straight up over where a key stands.
const above = (key, t, y = ABOVE) => ({ t, pos: [key.pos[0], y, key.pos[2]], look: key.look, fov: key.fov });
// Up and in toward what it looks at: the way out from a spot with a wall or a plant right behind it.
const tuck = (key, t) => ({ t, pos: [key.pos[0] * 0.6 + key.look[0] * 0.4, key.pos[1] + 0.6, key.pos[2] * 0.6 + key.look[2] * 0.4], look: key.look, fov: key.fov });
const TUCK_S = 0.16;

// Moving in: down to the street, along it, up the front of the building and in over the desks, just
// after the new office lands. fall: when it starts to come down; land: when it hits.
export const MOVE = { fall: 1.98, land: 2.7, seconds: 5 };
const LOW = 1.35;   // metres: the camera's height among the desks
// How far from the desks' middle it may stop, nearest first, and how far that has to be from the nearest
// head, best first: nearer, somebody's back fills the picture. Metres.
const STOPS = [3.2, 3.5, 3.8, 4.1, 4.4, 4.7, 5], CLEAR_OF = [2.1, 1.7, 0];
// focus is the busiest desks' middle, where it ends up; ok(pos) says whether the camera fits there,
// sees(pos) whether it can see past what stands there, and nearest(pos) how far the nearest head is.
// The walls and the scenery toward the overhead view are down, so the camera comes in from that
// side: worked out for the starting view, and mirrored for the other three. Only the front has a
// street to fly along; from behind it comes in over the trees. Null when no way in is clear.
export function moveShot({ hw, hd, gy, street, focus, yaw = PI / 4, ok = () => true, sees = ok, nearest = () => Infinity, fly = () => true }) {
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
  const open = (a, y, stop) => {
    const p = line(a), far = (hd - f.z) / cos(a);
    // Through the front, not round the side, where there may be a neighbour's roof.
    if (p(outside(a), y)[0] > hw + 0.5) return false;
    return [stop, (stop + far) / 2, far].every((d) => ok(flip(p(d, y)))) && (y > LOW || [stop - 0.5, stop - 1.1, stop - 1.7].every((d) => sees(flip(p(d, y)))));
  };
  const look = [f.x, 0.75, f.z];
  const way = (a, end, d) => { const at = line(a), out = outside(a); return [
    OVERHEAD,
    ...(back ? [
      { t: 0.8, pos: [hw + 10, 9, hd + 12], look: [hw - 4, 1.5, hd], fov: 44 },
      { t: 1.45, pos: [hw + 5, 5.6, hd + 10], look: [hw - 6, 1.6, hd - 1], fov: 54 },
      { t: 2.1, pos: [hw - 0.5, 4.9, hd + 9], look: [f.x + 1, 1.5, hd - 1.5], fov: 56 },
    ] : [
      { t: 0.75, pos: [hw + 11, gy + (up ? 12 : 8), zs + 0.5], look: [hw - 4, gy + (up ? 4 : 1.5), zs - 3], fov: 42 },
      { t: 1.35, pos: [hw + 7, gy + 1.35, zs], look: [hw - 5, gy + (up ? 3.6 : 1.9), zs - 3.5], fov: 58 },
      { t: 2.05, pos: [hw + 0.8, gy + 2, zs - 0.2], look: [hw - 6, up ? -1.5 : 1.4, hd - 1.5], fov: 58 },
      // Up at the office as it falls into the picture from above, and down with it to the desks.
      { t: 2.32, pos: [hw + 0.8 + (at(out)[0] - hw - 0.8) * 0.34, up ? -3.1 : 1.7, zs - 0.2 + (at(out)[2] - zs + 0.2) * (plaza ? 0.52 : 0.34)], look: [f.x * 0.3, up ? 5 : 5.5, 1], fov: 62 },
    ]),
    { t: 2.85, pos: at(out + (back ? 1.5 : 0), back ? 3.3 : up ? 2.1 : 1.8), look, fov: 56 },
    { t: 4.05, pos: at(d, end), look, fov: 50 },
    { t: MOVE.seconds, overhead: true },
  ].map((k) => (k.overhead ? k : { ...k, pos: flip(k.pos), look: flip(k.look) })); };
  for (const room of CLEAR_OF) for (const end of [LOW, 2.3]) for (const a of [0.5, 0.35, 0.65, 0.2, 0.8, 0.05, -0.15, -0.35, -0.5, 0.95]) {
    const d = STOPS.find((m) => nearest(flip(line(a)(m, end))) >= room);
    if (!d || !open(a, end, d)) continue;
    const keys = way(a, end, d);
    if (fly(keys, MOVE.land, MOVE.seconds)) return keys;
  }
  return null;
}

// The printer: low on the floor beside it, looking up past it at the bat. in: when the camera is
// there; hold: how long it stays; over: how long before and after that it is above the spot, when the
// straight way there isn't clear.
export const SMASH = { over: 0.35, in: 0.78, hold: 3.72, seconds: 5.4 };
const SIDE_ON = 1.7;   // radians: the furthest round from facing them the camera stands
const SMASH_FOV = 54, NEAR = 1.5, FURTHEST = 3;   // degrees; metres from the printer: where it stands with room at the sides, and the furthest back
const PRINTER_R = 0.6, SWING_R = 0.5, WATCHER_R = 0.35;   // metres: how far the printer and whoever swings reach from their middles; the room those who watch leave the view of them
// c is the printer, bat where the one with the bat stands, watchers where the others will stand, yaw the
// overhead view's, aspect the window's shape; ok(pos) says whether the camera fits there and sees them.
export function smashShot({ c, bat, yaw, watchers = [], aspect = 16 / 9, ok = () => true, fly = () => true }) {
  const ux = bat.x - c.x, uz = bat.z - c.z, ul = hypot(ux, uz) || 1;
  const away = atan2(-ux / ul, -uz / ul);
  let turn = yaw - away;
  turn -= Math.round(turn / (2 * PI)) * 2 * PI;
  const side = Math.sign(turn) || 1;
  // Toward the overhead view's side, but never behind whoever has the bat: their back would hide it all.
  turn = side * Math.min(Math.abs(turn), SIDE_ON);
  const look = [c.x + (ux / ul) * 0.42, 0.78, c.z + (uz / ul) * 0.42];
  const wide = Math.atan(lensHalf(SMASH_FOV, aspect) * aspect);
  // Where to look from pos to have the printer and whoever swings in the picture from side to side:
  // at `look`, or else halfway between their outer edges. fits: whether the lens is wide enough, as it
  // is in any window that isn't narrow.
  const aim = (pos) => {
    if (aspect >= SHOT_ASPECT) return { look, fits: true };
    const dx = look[0] - pos[0], dz = look[2] - pos[2], l = hypot(dx, dz);
    const edges = [[c, PRINTER_R], [bat, SWING_R]].flatMap(([p, r]) => {
      const x = p.x - pos[0], z = p.z - pos[2], off = atan2(x * dz - z * dx, x * dx + z * dz), reach = Math.asin(Math.min(1, r / hypot(x, z)));
      return [off - reach, off + reach];
    });
    const lo = Math.min(...edges), hi = Math.max(...edges);
    if (lo >= -wide && hi <= wide) return { look, fits: true };
    const w = atan2(dx, dz) + (lo + hi) / 2;
    return { look: [pos[0] + sin(w) * l, look[1], pos[2] + cos(w) * l], fits: hi - lo <= 2 * wide };
  };
  const stands = (round, R) => {
    const a = away + round, way = Math.sign(round) || 1;
    const at = (da, r, y) => [c.x + sin(a + da) * r, y, c.z + cos(a + da) * r];
    return [at(-0.12 * way, R * 1.12, 0.14), at(0.16 * way, R * 0.95, 0.18)];
  };
  // From further back, those who watch can come between the camera and the two of them.
  const hides = (pos) => watchers.some((w) => [c, bat].some((p) => offLine(w, { x: pos[0], z: pos[2] }, p) < WATCHER_R));
  // Side on to the swing if there is room, so the printer doesn't stand in front of whoever has the bat.
  // In a narrow window it first tries as far back as the two of them need, more toward their face, where
  // they need less, and on the other side of the swing (below 0) when those who watch stand on this one.
  const tries = [NEAR, 1.3].flatMap((R) => [0.95, 1.1, 0.8, 1.25, 0.65, 0.45].map((k) => [turn * k, R]));
  if (aspect < SHOT_ASPECT) tries.unshift(...[0.65, 0.8, -0.65, -0.8, 0.95, -0.95, 1.1, 1.25].map((k) => [side * SIDE_ON * k, null]));
  for (const [round, near] of tries) {
    let R = near ?? NEAR;
    while (near == null && R < FURTHEST && !stands(round, R).every((p) => aim(p).fits)) R += 0.1;
    const [from, to] = stands(round, R);
    if (!ok(from) || !ok(to) || (R > NEAR && (hides(from) || hides(to)))) continue;
    const first = { t: SMASH.in, pos: from, look: aim(from).look, fov: SMASH_FOV }, last = { t: SMASH.in + SMASH.hold, pos: to, look: aim(to).look, fov: SMASH_FOV }, home = { t: SMASH.seconds, overhead: true };
    const keys = route({ body: [first, last], ins: [[OVERHEAD], [OVERHEAD, above(first, SMASH.in - SMASH.over)]], outs: [[home], [above(last, last.t + SMASH.over), home]], fly });
    if (keys) return keys;
  }
  return null;
}

// The first launch: over a founder's shoulder at their screen, then round to their face as they
// cheer. ready: the build is done; press: the hand lands on the button and the screen goes live;
// cheer: up go the arms; round: the camera has come round; up: how long it takes to rise over the desk
// as it leaves, when the straight way back isn't clear.
export const LAUNCH = { over: 0.5, in: 0.95, ready: 1.4, press: 2, cheer: 2.4, live: 0.7, round: 3.5, hold: 0.95, up: 0.35, seconds: 5.5 };
// A later launch: one shot from close by, with the screen and the face both in it. out: the camera has
// come round for the cheer; hold: how long it stays.
export const AGAIN = { in: 0.5, over: 0.2, ready: 0.6, press: 1.2, live: 0.12, cheer: 1.42, out: 2, hold: 0.55, seconds: 3 };
// Where the button they press is: in front of whoever sits at `seat` facing `yaw`, to the pressing
// arm's side (1 left, -1 right), where the hand comes down.
export function buttonAt(seat, yaw, side) {
  const ahead = 0.27, out = 0.3 * side, x = sin(yaw), z = cos(yaw);
  return [seat.x + x * ahead - z * out, 0.57, seat.z + z * ahead + x * out];
}
const SCREEN_TOP = 0.17;       // metres from the middle of a screen up to its top edge
const ROOM = 0.76;             // how far from the middle of the picture (1 is its edge) the two may be
// A key that has both the button and the top of the screen in the picture, whatever the screen's
// height: tilted off `look` as little as that needs, with a wider lens when they are too far apart.
function pressKey(t, pos, look, fov, top, button) {
  const up = (p) => atan2(p[1] - pos[1], hypot(p[0] - pos[0], p[2] - pos[2]));
  const hi = up(top), lo = up(button), lens = Math.max(half(fov), tan((hi - lo) / 2) / ROOM), reach = Math.atan(lens * ROOM);
  const pitch = Math.min(lo + reach, Math.max(hi - reach, up(look)));
  return { t, pos, look: [look[0], pos[1] + tan(pitch) * hypot(look[0] - pos[0], look[2] - pos[2]), look[2]], fov: (Math.atan(lens) * 360) / PI };
}
// Round a desk: at(f, s, y) is f metres toward the screen from the seat, s to the left arm's side and
// y up. sides: the one toward the overhead view first, where the walls are down.
function deskFrame({ seat, screen, head, yaw, facing = atan2(screen.x - seat.x, screen.z - seat.z) }) {
  let fx = screen.x - seat.x, fz = screen.z - seat.z;
  const l = hypot(fx, fz) || 1; fx /= l; fz /= l;
  const near = Math.sign(fx * cos(yaw) - fz * sin(yaw)) || 1;
  const at = (f, s, y) => [seat.x + fx * f - fz * s, y, seat.z + fz * f + fx * s];
  return {
    at, eye: [seat.x + fx * 0.1, head - 0.02, seat.z + fz * 0.1], scr: [screen.x, screen.y + 0.04, screen.z],
    press: (t, side, pos, look, fov) => pressKey(t, pos, look, fov, [screen.x, screen.y + SCREEN_TOP, screen.z], buttonAt(seat, facing, side)),
    sides: [near, -near],
  };
}
// How far p is from the line a to b, on the floor.
export function offLine(p, a, b) {
  const x = b.x - a.x, z = b.z - a.z, k = Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z || 1)));
  return hypot(p.x - a.x - x * k, p.z - a.z - z * k);
}

// The goodbye: from across an empty desk at whoever has just got up from it, then down to the desk.
// stop: they stand still and look back; go: they walk on; dark: their screen goes off; desk: the camera
// has come down to the chair; leave: it starts back.
export const GOODBYE = { over: 0.3, in: 1, stop: 1.7, go: 3, dark: 3.4, desk: 3.9, leave: 4.3, seconds: 5 };
const GOODBYE_FOV = 42, HALF_HEAD = 0.24;   // degrees; metres
const PASSING = 1.35;       // metres from the lens to them as they walk off: nearer, their head fills the picture
// seat is their chair, screen the middle of their screen, marks where they may stop ({ x, z, pass }, with
// where they are on the way there while the camera comes in), head a
// standing person's eyes, yaw the overhead view's; ok(pos, target, slack) says whether the camera fits
// there and sees the target, or to within `slack` metres of it, with nobody near the middle of the
// picture; gap() the same with nobody right in the way; and fly(keys) whether it can get there and
// back; thing is the middle of what they leave on the desk, if anything. -> { mark, lens, keys, rests }
// or null: mark is the index of the one they stop at, rests the extra seconds spent looking at the thing.
export const RESTS_S = 1;
const THING_NEAR = [0.95, 1.15], THING_UP = [0.5, 0.65];   // metres from it, along the floor and up
const HALF_THING = 0.12, BEFORE_LENS = 0.6;   // metres: half as wide as one, and how far before the lens is kept clear
export function goodbyeShot({ seat, screen, marks, head, yaw, thing = null, ok = () => true, gap = ok, fly = () => true }) {
  const nx = seat.x - screen.x, nz = seat.z - screen.z, nl = hypot(nx, nz) || 1;
  const tries = [];
  marks.forEach((m, mark) => {
    const back = atan2(seat.x - m.x, seat.z - m.z);
    for (const turn of [0.35, -0.35, 0.15, -0.15, 0.55, -0.55, 0.75, -0.75]) for (const r of [1.5, 1.75, 1.3]) for (const y of [1.5, 1.8]) {
      const a = back + turn, pos = [seat.x + sin(a) * r, y, seat.z + cos(a) * r];
      if (m.pass?.some((q) => hypot(q.x - pos[0], q.z - pos[2]) < PASSING)) continue;
      const dx = pos[0] - screen.x, dz = pos[2] - screen.z;
      // The lit side of their screen in the picture, the side toward the overhead view, not too high, and
      // them near enough to read.
      const lit = (dx * nx + dz * nz) / (hypot(dx, dz) * nl), open = cos(a - yaw), far = hypot(m.x - pos[0], m.z - pos[2]);
      tries.push({ mark, m, a, r, y, pos, open, lit, score: Math.min(0.5, lit) * 1.6 + open * 0.5 - (y - 1.5) * 0.8 - Math.abs(far - 3.4) * 0.35 - Math.abs(Math.abs(turn) - 0.35) * 0.5 });
    }
  });
  tries.sort((p, q) => q.score - p.score);
  // `s` metres to the side of the line from p to q, `k` of the way along it.
  const beside = (p, q, k, s) => {
    const x = q[0] - p[0], z = q[2] - p[2], f = hypot(x, z) || 1;
    return [p[0] + x * k + (z / f) * s, p[1] + (q[1] - p[1]) * k, p[2] + z * k - (x / f) * s];
  };
  // Nothing stands right before the lens on either side, where it would fill the picture's edge.
  const clearLens = (p, q) => {
    const k = BEFORE_LENS / hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    return [-0.36, -0.18, 0.18, 0.36].every((s) => gap(p, beside(p, q, k, s), 0));
  };
  // First a view that ends on all of what they left; then one that is clear; where nowhere is, one with
  // something at its edge.
  for (const [strict, shown] of [...(thing ? [[true, true]] : []), [true, false], [false, false]]) for (const { mark, m, a, r, y, pos, open, lit } of tries) {
    const held = [seat.x + sin(a) * (r - 0.1), y - 0.03, seat.z + cos(a) * (r - 0.1)];
    const down = [seat.x + sin(a) * (r - 0.15), y - 0.12, seat.z + cos(a) * (r - 0.15)];
    const face = [m.x, head, m.z], chest = [m.x, 0.8, m.z], chair = [seat.x, 0.7, seat.z];
    // Both sides of the face as well as its middle: a screen's edge would cut it in half.
    const l = hypot(m.x - pos[0], m.z - pos[2]), wx = ((m.z - pos[2]) / l) * HALF_HEAD, wz = ((pos[0] - m.x) / l) * HALF_HEAD;
    const sides = [[m.x + wx, head, m.z + wz], [m.x - wx, head, m.z - wz]];
    if (!ok(pos, face, 0.2) || !sides.every((q) => ok(pos, q, 0.2)) || !ok(pos, chest, 0.25) || !ok(pos, chair, 0.45)) continue;
    if (![face, ...sides].every((q) => ok(held, q, 0.2)) || !ok(down, chair, 0.45)) continue;
    // Both in the picture: them above the middle of it and the back of their chair below.
    const look = [0, 1, 2].map((i) => face[i] * 0.6 + chair[i] * 0.4);
    if (strict && ![[pos, look], [held, look], [down, chair]].every(([p, q]) => clearLens(p, q))) continue;
    // The chair and the dark screen; from behind the screen, the chair.
    const k = lit > 0.1 ? 0.5 : 0;
    const desk = [seat.x + (screen.x - seat.x) * k, 0.8, seat.z + (screen.z - seat.z) * k];
    const top = { t: GOODBYE.in - GOODBYE.over, pos: [seat.x + sin(a) * r * 0.5, 3.3, seat.z + cos(a) * r * 0.5], look, fov: GOODBYE_FOV };
    // It ends on what they left behind, from close by where that can be seen, else from where it stands.
    const ends = [{ pos: down, look: desk, rests: 0 }];
    if (thing) {
      const from = atan2(pos[0] - thing[0], pos[2] - thing[2]), near = [];
      for (const side of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7]) for (const far of THING_NEAR) for (const up of THING_UP) near.push([thing[0] + sin(from + side) * far, thing[1] + up, thing[2] + cos(from + side) * far]);
      // All of it shows, not only its middle.
      const at = [...near, down].find((p) => ok(p, thing, 0.28) && (p === down || gap(held, p, 0)) && (!strict || ([-HALF_THING, HALF_THING].every((s) => gap(p, beside(p, thing, 1, s), 0.28)) && clearLens(p, thing))));
      if (at) ends.unshift({ pos: at, look: thing, rests: RESTS_S });
      if (shown) ends.length = at ? 1 : 0;
    }
    // From the walls' side, or with something in the straight way in, it goes over the top, both ways.
    for (const end of ends) for (const over of open > 0.2 ? [[], [top]] : [[top]]) {
      const { rests } = end;
      const keys = [
        { t: 0, overhead: true },
        ...over,
        { t: GOODBYE.in, pos, look, fov: GOODBYE_FOV },
        { t: GOODBYE.go, pos: held, look, fov: GOODBYE_FOV - 2 },
        { t: GOODBYE.desk, pos: end.pos, look: end.look, fov: GOODBYE_FOV - 2 },
        { t: GOODBYE.leave + rests, pos: end.pos, look: end.look, fov: GOODBYE_FOV - 2 },
        ...over.map((k) => ({ ...k, t: GOODBYE.leave + GOODBYE.over + rests, look: end.look })),
        { t: GOODBYE.seconds + rests, overhead: true },
      ];
      if (fly(keys)) return { mark, lens: { x: pos[0], z: pos[2] }, keys, rests };
    }
  }
  return null;
}
// The worst incident of a game: beside whoever sees it first, then in on their face, then back overhead,
// where every other screen is in the picture as it turns. red: their screen turns; dread: the first
// shock has worn off; close: as near as it gets; leave: it starts back; spread: when the first and the
// last of the other screens turn; land: the incident begins.
export const ALARM = { over: 0.3, in: 0.9, red: 1.35, dread: 1.9, close: 2.2, leave: 2.9, spread: [3.3, 4], land: 4.1, seconds: 4.3 };
// stars: what deskFrame takes for each person it may film, the first choice first; ok(pos, target, i) as
// in againShot, for the i-th. -> { who, side, keys } or null.
const ALARM_CLOSE = [1, 0.6, 0.25, 0];   // how much of the way in to their face it goes, where something is in the way
export function alarmShot({ stars, yaw, ok = () => true, fly = () => true }) {
  for (const [who, s] of stars.entries()) {
    const { at, eye, scr, sides } = deskFrame({ ...s, yaw });
    const between = (k) => [0, 1, 2].map((i) => scr[i] * k + eye[i] * (1 - k));
    // From the side and a little ahead: past any hair to their eyes, with the lit side of the screen.
    for (const side of sides) for (const [f, out, y] of [[0.3, 1.3, 1.2], [0.2, 1.35, 1.3], [0.35, 1.15, 1.35], [0.1, 1.35, 1.45], [0, 1.2, 1.65]]) {
      const from = at(f, out * side, y), held = at(f + 0.03, (out - 0.06) * side, y - 0.02);
      const near = at(0.62, 0.82 * side, 1.1), last = at(0.64, 0.77 * side, 1.1), face = at(-0.04, 0, eye[1]);
      if (!ok(from, scr, who) || !ok(from, eye, who)) continue;
      // To the side away from the overhead view it goes over the top of them, as the walls stand there.
      const away = side !== sides[0], over = (t, y) => ({ t, pos: at(0.1, out * 0.7 * side, y), look: between(0.5), fov: 42 });
      const first = { t: ALARM.in, pos: from, look: between(0.45), fov: 42 }, up = ALARM.in - ALARM.over, off = ALARM.leave + ALARM.over;
      const ins = [[OVERHEAD, over(up, ABOVE)], [OVERHEAD, above(first, up)]];
      if (!away) ins.unshift([OVERHEAD]);
      // As close as there is room for, with a longer lens from further off, so their face is as big.
      for (const k of ALARM_CLOSE) {
        const come = (p) => p.map((v, i) => held[i] + (v - held[i]) * k), far = (p) => hypot(...p.map((v, i) => v - face[i]));
        const lens = (p, whole, fov) => (Math.atan((half(fov) * far(whole)) / far(p)) * 360) / PI;
        const [pos, end] = [come(near), come(last)];
        if (!ok(pos, eye, who)) continue;
        const stay = { t: ALARM.leave, pos: end, look: face, fov: lens(end, last, 40) }, home = { t: ALARM.seconds, overhead: true };
        const keys = route({
          body: [first, { t: ALARM.dread, pos: held, look: between(0.38), fov: 40 }, { t: ALARM.close, pos, look: face, fov: lens(pos, near, 42) }, stay],
          // Up first: the way back from here is through the screens.
          ins, outs: [[over(off, away ? ABOVE : 2.4), home], [above(stay, off), home], [tuck(stay, stay.t + TUCK_S), over(off, ABOVE), home]], fly,
        });
        if (keys) return { who, side, keys };
      }
    }
  }
  return null;
}
// The closing scenes of what the company is for (ambition-beats.js has their times) start at the star and end
// far enough out that the piece and everybody round it stand in the upper two thirds of the picture, where
// the camera stays and drifts. What their shots share:
//   at(side, deep, y)   a place in the scene's layout (ambition-scene.js), in the room
//   open(p, q, fov)     nothing beside the lens either, where it would fill a side of the picture
//   free(id, keys, a, b)   whether the way from a to b is clear. Many shots share a stretch of it, and each is
//                       tested once. The keys before and after a stretch bend it a little, so a shot whose
//                       stretches are all clear is tested once more as a whole.
//   ends(T, see, how)   every last picture there is room for that sees the places in `see`, the best first:
//                       { tidy, id, wide, settle, tail }, the last three keys for the times T. From as far as
//                       there is room for, with a wider lens the nearer it has to be, and moved over to where
//                       nothing tall stands in the side of it. how: LAST, or what a scene has otherwise:
//                       from [[metres away, fov]], over [metres to the star's side, the best first], eye its
//                       height, aim { side, y } what it looks at and upright the side a window taller than it
//                       is wide has in its middle, `across` metres of it either way (else as wide as the
//                       lens goes), drift how far it goes on, low: whether what is only waist high counts as
//                       tall, sill: how far below that window's middle the floor a metre before the piece is,
//                       as a share of half its height (else it looks at the aim's own height)
// Shots take: at, the piece's middle; yaw, flip and layout, ambition-scene.js's arrange(); ok(pos, target) as
// in againShot. -> { keys, tidy } or null; tidy: 2 where nothing tall stands in the side of any picture, 1
// where nothing does in the last one, else 0.
const LAST = { from: [[5.2, 45], [4.6, 50], [4, 56], [3.5, 62]], over: [0, 0.5, 0.9, -0.5], eye: 1.5, aim: { side: 0.15, y: 0.72 }, upright: 0.6, across: null, drift: 0.9, low: false, sill: null };
const WAIST = 0.7;           // metres
const TALLEST = 1.2;         // the most of a window taller than it is wide that a lens may show, as lensHalf has it
function closing({ at: c, yaw, flip = 1, ok, fly }) {
  const at = (side, deep, y) => [c.x + sin(yaw) * deep + cos(yaw) * side * flip, y, c.z + cos(yaw) * deep - sin(yaw) * side * flip];
  const open = (p, q, fov, y = p[1]) => [-1, 1].every((s) => {
    const x = q[0] - p[0], z = q[2] - p[2], k = s * 1.3 * Math.tan((fov * PI) / 360);
    return ok(p, [q[0] + z * k, y, q[2] - x * k]);
  });
  const known = new Map(), free = (id, keys, from, to) => {
    if (!known.has(id)) known.set(id, fly(keys, from, to));
    return known.get(id);
  };
  function* ends(T, see, how = {}) {
    const { from, over: overs, eye, aim, upright, across, drift, low, sill } = { ...LAST, ...how };
    for (const tidy of [2, 1, 0]) for (const [far, fov] of from) for (const over of tidy ? overs : overs.slice(0, 1)) {
      const on = over < 0 ? -drift : drift, turn = (over - overs[0]) * 0.7;
      const wide = at(over, far, eye), end = at(over + on, far * 0.98, eye + 0.15), all = at(aim.side + turn, 0, aim.y);
      if (![wide, end].every((p) => see.every((q) => ok(p, q)))) continue;
      if (tidy && ![wide, end].every((p) => open(p, all, fov) && (!low || open(p, all, fov, WAIST)))) continue;
      // The drift is tested as if it took a second: it is slow, and nearly straight.
      // A window taller than it is wide has the star's side in its middle, so what happens there is not cut off.
      const tall = at(upright + turn, 0, aim.y), lens = (aspect) => (across ? Math.min(TALLEST, across / (far * aspect)) : lensHalf(fov, aspect));
      // The aim that has the floor before the piece `sill` below the middle, in a window that shows `lens` to its top.
      const aimed = (pos, k) => (sill == null ? tall : [tall[0], pos[1] + hypot(tall[0] - pos[0], tall[2] - pos[2]) * tan(Math.atan(sill * k) - Math.atan(pos[1] / (far - 1))), tall[2]]);
      const last = (pos) => ({ pos, look: all, fov, view: (aspect) => (aspect < 1 ? { pos, look: aimed(pos, lens(aspect)), fov: (Math.atan(lens(aspect)) * 360) / PI } : null) });
      const id = `${far} ${over}`, tail = { t: T.seconds, ...last(end) };
      if (free(`drift ${id}`, [{ ...tail, t: 0, pos: wide }, { ...tail, t: 1 }], 0, 1)) yield { tidy, id, wide: { t: T.wide, ...last(wide) }, settle: { t: T.settle, ...last(at(over + on / 15, far, eye + 0.01)) }, tail };
    }
  }
  return { at, open, free, ends };
}
// The rocket: the two at the button, the press, then low at the rocket's foot, and out. strip: where its cable
// starts, on the floor.
const AIMS = [0.05, -0.15, -0.3, -0.45], EDGE = 0.72, STAR_HEAD = 0.29;   // EDGE: of the way from the middle of a wide picture to its side; STAR_HEAD: metres, hair and all
export function rocketShot({ at: c, strip, yaw, flip, layout: { star, prop }, ok = () => true, fly = () => true }) {
  const { at, open, free, ends } = closing({ at: c, yaw, flip, ok, fly });
  const mid = (star.side + prop.side) / 2, two = at(mid, star.deep, 0.74), button = at(mid + 0.02, star.deep, 0.66);
  const nose = at(0.05, 0, 1.3), pull = [(strip.x + c.x) / 2, 0.5, (strip.z + c.z) / 2];
  // The low pictures look past the star's shoulder, and turn away from them until their head is at the very
  // edge: the first of AIMS (metres to the rocket's other side) that does it, or the last.
  const head = at(star.side, star.deep, 0), aside = (p, q, fov) => {
    const x = q[0] - p[0], z = q[2] - p[2], hx = head[0] - p[0], hz = head[2] - p[2];
    const off = Math.abs(Math.atan2(x * hz - z * hx, x * hx + z * hz)) - Math.asin(Math.min(1, STAR_HEAD / hypot(hx, hz)));
    return off > Math.atan((EDGE * half(fov) * 16) / 9);
  };
  const past = (p, fov, look) => look(AIMS.find((s) => aside(p, look(s), fov)) ?? AIMS.at(-1));
  for (const { tidy, id: out, wide, settle, tail } of ends(ROCKET, [nose, two])) {
    for (const [deep, y] of [[2.2, 1.05], [1.9, 1.25], [1.7, 1.5]]) for (const [side, low] of [[-0.6, 1.9], [-0.9, 1.8], [-0.4, 1.8], [-0.2, 1.8], [-0.1, 2.1]]) {
      const first = at(mid + 0.15, star.deep + deep, y), near = at(mid + 0.05, star.deep + deep - 0.45, y + 0.04), foot = at(side, low, 0.34);
      const back = at(side, low + 0.45, 0.72), held = at(side + 0.08, low + 0.55, 0.8);
      if (!ok(first, two) || !ok(near, button) || !ok(foot, nose) || !ok(back, pull) || !ok(held, pull)) continue;
      const up = past(foot, 60, (s) => at(s, 0, 1.3)), cord = past(back, 46, (s) => at(s, 0.3, 0.45)), drop = past(held, 46, (s) => at(s, 0.3, 0.45));
      if (tidy > 1 && !(open(foot, up, 60) && open(held, drop, 46))) continue;
      const lead = { t: ROCKET.in, pos: first, look: two, fov: 40 };
      const body = [
        lead,
        { t: ROCKET.near, pos: near, look: button, fov: 38 },
        { t: ROCKET.press, pos: near, look: button, fov: 38 },
        { t: ROCKET.low, pos: foot, look: up, fov: 60 },
        { t: ROCKET.look, pos: at(side + 0.02, low + 0.05, 0.36), look: [up[0], 1.35, up[2]], fov: 62 },
        { t: ROCKET.cable, pos: back, look: cord, fov: 46 },
        { t: ROCKET.land, pos: held, look: drop, fov: 46 },
        wide, settle,
      ];
      const ins = [[OVERHEAD], [OVERHEAD, above(lead, ROCKET.in - ROCKET.over)]];
      const n = ins.findIndex((into, i) => free(`in ${i} ${deep}`, [...into, ...body], 0, ROCKET.press));
      if (n < 0) break;
      const keys = [...ins[n], ...body, tail];
      if (free(`foot ${side}`, keys, ROCKET.low, ROCKET.land) && free(`dive ${deep} ${side}`, keys, ROCKET.press, ROCKET.low)
        && free(`back ${side} ${out}`, keys, ROCKET.land, ROCKET.settle) && free(`all ${deep} ${side} ${out}`, keys, 0, ROCKET.settle)) return { keys, tidy };
    }
  }
  return null;
}
// The heart: the star and the gap they can't reach, still through both jumps and the lift, close on the gap as
// the pixel goes in, and out as the heart lights up. The last picture is full of the heart and the people,
// who stand to the star's other side more than to theirs.
const HEART_LAST = { from: [[4.2, 46], [3.8, 50], [3.4, 55]], over: [-0.25, -0.7, 0.2, 0.6], eye: 1.45, aim: { side: -0.25, y: 0.5 }, upright: 0.12, across: 2.25, drift: 0.6, low: true, sill: 0.3 };
export function heartShot({ at: c, yaw, flip, ok = () => true, fly = () => true }) {
  const { at, open, free, ends } = closing({ at: c, yaw, flip, ok, fly }), { gap, star, helper } = HEART_SPOTS;
  const hole = at(gap.side, gap.deep, gap.y), face = at(star.side, star.deep, 0.8), m2 = (gap.side + star.side) / 2 - 0.25, m3 = (gap.side + helper.side) / 2 - 0.25, two = at(m2, 0, 0.98), pair = at(m3, 0, 1);
  // A window taller than it is wide gets a wider lens still, turned to the heart, or half of it is cut off.
  const upright = (pos, side, y, across) => ({ pos, view: (aspect) => (aspect < 1 ? { pos, look: at(side, 0, y), fov: (Math.atan(Math.min(TALLEST, across / aspect)) * 360) / PI } : null) });
  for (const { tidy, id: out, wide, settle, tail } of ends(HEART, [at(0, 0, 1.1), face], HEART_LAST)) {
    for (const [deep, y] of [[2.5, 1.05], [2.2, 1.2], [1.9, 1.5]]) for (const side of [0.9, 1.3, 0.5, 1.7]) {
      const first = at(side, deep, y), near = at(side - 0.02, deep - 0.18, y), back = at(side + 0.08, deep, y + 0.05), close = at(side * 0.6 + 0.35, 1.35, 1.2);
      if (!ok(first, face) || !ok(first, hole) || !ok(near, hole) || !ok(back, face) || !ok(close, hole)) continue;
      if (tidy > 1 && !(open(first, two, 42) && open(back, pair, 46))) continue;
      const lead = { t: HEART.in, look: two, fov: 42, ...upright(first, m2 - 0.2, 0.98, 0.45) }, held = { pos: close, look: at(gap.side + 0.14, 0, gap.y), fov: 40 };
      const body = [
        lead,
        { t: HEART.hops, look: two, fov: 42, ...upright(near, m2 - 0.2, 0.98, 0.45) },
        { t: HEART.hold, look: pair, fov: 46, ...upright(back, m3 - 0.12, 1, 0.5) },
        { t: HEART.close, ...held }, { t: HEART.stay, ...held },
        wide, settle,
      ];
      const ins = [[OVERHEAD], [OVERHEAD, above(lead, HEART.in - HEART.over)]], own = `${deep} ${side}`;
      const n = ins.findIndex((into, i) => free(`in ${i} ${own}`, [...into, ...body], 0, HEART.hops));
      if (n < 0) continue;
      const keys = [...ins[n], ...body, tail];
      if (free(`lift ${own}`, keys, HEART.hops, HEART.stay) && free(`back ${side} ${out}`, keys, HEART.stay, HEART.settle) && free(`all ${own} ${out}`, keys, 0, HEART.settle)) return { keys, tidy };
    }
  }
  return null;
}
// The lighthouse: the star beside it, a step back for the way of the beam, close on the back of their head when it
// has come back to the note, and out to the last picture with the note in their hands.
const TRUST_LAST = { from: [[4.6, 42], [4, 47], [3.5, 53]], over: [0.35, 0, 0.8, -0.4], eye: 1.45, aim: { side: 0.6, y: 0.85 }, upright: 0.8, across: 1.5, drift: 0.6, low: false };
export function trustShot({ at: c, yaw, flip = 1, layout: { star }, ok = () => true, fly = () => true }) {
  const { at, open, free, ends } = closing({ at: c, yaw, flip, ok, fly }), head = at(star.side, star.deep, 0.72), lamp = at(0, 0, 1.7), two = at(star.side * 0.66, star.deep * 0.5, 1), all = at(star.side * 0.3, 0, 0.95);
  // A window taller than it is wide gets a wider lens, turned to the star, or they are cut off at its edge.
  const upright = (pos, side, across) => ({ pos, view: (aspect) => (aspect < 1 ? { pos, look: at(side, 0, 0.95), fov: (Math.atan(Math.min(TALLEST, across / aspect)) * 360) / PI } : null) });
  for (const { tidy, id: out, wide, settle, tail } of ends(TRUST, [lamp, head, ...[-0.2, 0.2].map((s) => at(star.side + s, star.deep + 0.25, 0.45))], TRUST_LAST)) {
    for (const [deep, y] of [[2.7, 1.05], [2.4, 1.15], [3, 1.1]]) for (const s of [0.9, 0.5, 1.3]) for (const turn of [-46, -34, -56]) {
      const a = (turn * PI) / 180, near = (far, h) => at(star.side + Math.sin(a) * far, star.deep + Math.cos(a) * far, h);
      const first = at(s, deep, y), held = at(s - 0.1, deep + 0.1, y), back = at(s - 0.4, deep + 0.7, y + 0.35), on = at(s - 0.3, deep + 0.65, y + 0.3), close = near(1.25, 0.98), stay = near(1.12, 0.94);
      const chest = at(star.side + 0.08, star.deep, 0.62), proud = at(star.side - 0.15, star.deep + 1.75, 0.95), read = at(star.side - 0.12, star.deep + 1.65, 0.93);
      if (![first, held, back, on].every((p) => ok(p, head) && ok(p, lamp)) || ![close, stay, proud].every((p) => ok(p, head))) continue;
      if (tidy > 1 && !(open(first, two, 46) && open(back, all, 50))) continue;
      const lead = { t: TRUST.in, look: two, fov: 46, ...upright(first, star.side - 0.3, 0.33) };
      const body = [
        lead,
        { t: TRUST.held, look: two, fov: 46, ...upright(held, star.side - 0.3, 0.33) },
        { t: TRUST.round, look: all, fov: 50, ...upright(back, 0.75, 0.34) },
        { t: TRUST.follow, look: all, fov: 50, ...upright(on, 0.75, 0.34) },
        { t: TRUST.close, pos: close, look: head, fov: 38 },
        { t: TRUST.stay, pos: stay, look: head, fov: 38 },
        { t: TRUST.proud, pos: proud, look: chest, fov: 38 },
        { t: TRUST.read, pos: read, look: chest, fov: 38 },
        wide, settle,
      ];
      const ins = [[OVERHEAD], [OVERHEAD, above(lead, TRUST.in - TRUST.over)]], own = `${deep} ${s}`;
      const n = ins.findIndex((into, i) => free(`in ${i} ${own}`, [...into, ...body], 0, TRUST.follow));
      if (n < 0) break;
      const keys = [...ins[n], ...body, tail];
      if (free(`near ${own} ${turn}`, keys, TRUST.follow, TRUST.stay) && free(`back ${turn} ${out}`, keys, TRUST.stay, TRUST.settle) && free(`all ${own} ${turn} ${out}`, keys, 0, TRUST.settle)) return { keys, tidy };
    }
  }
  return null;
}
// For the treehouse: behind the founder, who looks up at it; nearer to the windows as they fill; a cut to the
// house alone; a little up for whoever comes out on top; and out to the last picture, as for the rocket. All of
// it from the corner that shows two sides of the house, more of one than of the other.
// at: the tree's middle, and yaw how the house stands; the rest and the answer as for rocketShot, but for
// tidy: 1 where nothing tall stands in the side of a picture of the windows, 2 where the founder isn't in
// front of them either.
const HOUSE = { near: 1.62, cut: 1.86, up: 2.05, last: 1.81 };    // metres up: what each picture has in its middle; in the last one the game's bar is over the top, and the ending over the bottom
const ASIDE = 0.4;
// The two sides of a house turned by `house` that a camera at `yaw` sees best, and where from. a, b: which way
// they face; view: the camera's own angle, more to the front of a; right: 1 when b is on the right of it, or -1.
export function sidesOf(yaw, house, flip = 1) {
  const a = house + Math.round((yaw - house) / (PI / 2)) * (PI / 2), off = Math.atan2(sin(yaw - a), cos(yaw - a)), right = Math.abs(off) > 0.02 ? Math.sign(off) : flip;
  return { a, b: a + (right * PI) / 2, view: a + (right * 34 * PI) / 180, right };
}
export function treeShot({ at: c, yaw, flip = 1, layout: { star } = {}, ok = () => true, fly = () => true }) {
  const { view } = sidesOf(yaw, c.yaw ?? 0, flip), at = (side, deep, y) => [c.x + sin(view) * deep + cos(view) * side, y, c.z + cos(view) * deep - sin(view) * side];
  const windows = at(0, 0, HOUSE.near), top = at(0, 0, 2.7), foot = [at(-1.2, 0.4, 0.7), at(1.2, 0.4, 0.7)];
  const known = new Map(), free = (id, keys, from, to) => { if (!known.has(id)) known.set(id, fly(keys, from, to)); return known.get(id); };
  // How far the founder's head is from the middle of a picture of the windows, 1 at its side.
  const head = star && [c.x + sin(yaw) * star.deep + cos(yaw) * star.side * flip, c.z + cos(yaw) * star.deep - sin(yaw) * star.side * flip];
  const beside = (p, fov) => {
    if (!head) return 1;
    const x = c.x - p[0], z = c.z - p[2], hx = head[0] - p[0], hz = head[1] - p[2];
    return Math.abs(Math.atan2(x * hz - z * hx, x * hx + z * hz)) / Math.atan((half(fov) * 16) / 9);
  };
  // Whether nothing stands beside the lens, where it would fill a side of the picture.
  const sidesClear = (p, q, fov) => [-1, -0.6, 0.6, 1].every((s) => {
    const x = q[0] - p[0], z = q[2] - p[2], k = s * 1.5 * half(fov);
    return ok(p, [q[0] + z * k, p[1], q[2] - x * k]);
  });
  for (const tidy of [2, 1, 0]) for (const [far, fov] of [[6, 42], [5.3, 47], [4.7, 52], [4.1, 58], [3.6, 65]]) for (const over of [0, 0.6, -0.6]) {
    const wide = at(over, far, 1.75), end = at(over + (over < 0 ? -0.7 : 0.7), far * 0.98, 1.85), all = at(over * 0.4, 0, HOUSE.last);
    if (![wide, end].every((p) => ok(p, windows) && ok(p, top) && foot.filter((q) => ok(p, q)).length > Math.min(1, tidy))) continue;
    const tail = { t: TREE.seconds, pos: end, look: all, fov };
    if (!free(`drift ${far} ${over}`, [{ ...tail, t: 0, pos: wide }, { ...tail, t: 1 }], 0, 1)) continue;
    for (const side of [0, 0.4, -0.4, 0.8, -0.8]) for (const deep of [3.95, 3.6, 3.3]) {
      const first = at(side, deep, 0.95), near = at(side, deep - 0.5, 1.2), cut = at(side + 0.1, deep - 0.25, 1.35), up = at(side + 0.1, deep - 0.2, 1.5);
      if (![first, near, cut, up].every((p) => ok(p, windows) && ok(p, top)) || (tidy > 1 && beside(first, 42) < ASIDE)
        || (tidy && ![first, near, cut, up].every((p) => sidesClear(p, windows, 42)))) continue;
      const lead = { t: TREE.in, pos: first, look: at(0, 0, 1.4), fov: 42 };
      const body = [lead, { t: TREE.near, pos: near, look: windows, fov: 41 }];
      const after = [
        { t: TREE.cut, pos: cut, look: at(0, 0, HOUSE.cut), fov: 41, cut: true },
        { t: TREE.up, pos: up, look: at(0, 0, HOUSE.up), fov: 41 },
        { t: TREE.wide, pos: wide, look: all, fov },
        { t: TREE.settle, pos: at(over + 0.05, far, 1.76), look: all, fov },
        tail,
      ];
      const ins = [[OVERHEAD], [OVERHEAD, above(lead, TREE.in - TREE.over)]];
      const n = ins.findIndex((into, i) => free(`in ${i} ${side} ${deep}`, [...into, ...body], 0, TREE.near));
      if (n < 0) continue;
      if (free(`out ${side} ${deep} ${far} ${over}`, after, TREE.cut, TREE.settle)) return { keys: [...ins[n], ...body, ...after], tidy };
    }
  }
  return null;
}
// The last seconds of 1999: down between the wall and the people watching the clock on it, along their
// faces, then round the end of the row to stand well behind them, all of them and the clock in the
// picture as it turns and they drop. While they are down it goes back round to the front, and stays
// there until they have come up again. faces: when it has passed along them; round: when it is at the
// end of the row; clock: when it stands behind them; duck: they drop; midnight: the clock turns; turn:
// it sets off for the front; front: it is there; peek: the first of them comes up; up: the others start
// to; leave: the camera starts back.
export const Y2K = { over: 0.35, in: 1.1, faces: 2.9, round: 3.45, clock: 4.1, duck: 4.7, midnight: 4.8, turn: 6.1, front: 7, peek: 8.2, up: 9.1, leave: 11.2, seconds: 12.2 };
// Metres in front of the row, and past its end by the time the faces are done; how far along the row the
// way starts, 0 its middle and 1 its end. Closer in, and nearer the end, where furniture takes the room.
const Y2K_FACES = [[1.25, 0.35, 0], [1.25, 0.35, 0.8], [1.05, 0.5, 0.4], [0.9, 0.6, 0.9], [0.8, 0.8, 1.2]];
// Behind the row: metres past its end, or in from it, and back from it, the lens's height and its angle.
// Higher, and nearer the middle, where something tall is in the way or the room ends.
const Y2K_BEHIND = [[0.7, 2.7, 1.8, 48], [0.2, 2.8, 1.9, 48], [0.7, 2.3, 1.8, 51], [0.2, 2.5, 1.85, 51], [-0.6, 2.6, 1.95, 51], [0.7, 1.9, 2, 52], [0, 2, 2.1, 54], [-0.8, 2, 2.2, 56], [0.3, 1.6, 2.3, 62], [-0.8, 1.5, 2.4, 66]];
// In front of it while they are down, the same way: metres past its end and in front of it. Along a row
// of more than three the camera stands nearer its middle, or whoever is at the end hides the others.
const Y2K_FRONT = [[0.75, 1.35, 1.2, 44], [0.4, 1.4, 1.25, 48], [0, 1.45, 1.3, 54], [0.9, 0.9, 1.35, 48], [0.2, 1.2, 1.5, 60], [-0.5, 1.2, 1.6, 66]];
const Y2K_FRONT_LONG = [[-0.55, 1.6, 1.3, 60], [-0.9, 1.5, 1.35, 64], [-0.4, 1.3, 1.45, 64], [-0.9, 1.2, 1.6, 68]], LONG_ROW = 0.75;
// Round the end of the row from its faces to its backs: metres past its end, behind it, and over their
// eyes. Higher and closer in, where something stands beside the row.
const Y2K_ROUND = [[0.8, 0.35, 0.4], [0.55, 0.2, 0.65], [0.3, 0.1, 1]];
const CROUCH_Y = 0.4;   // metres: the middle of somebody ducking
// clock is where its middle hangs, rotY the way it faces; row { a, half, out }: the middle of the front
// row along the wall from the clock, half its length, and how far out it stands; head the height of
// their eyes; yaw the overhead view's; ok(pos, target) as in againShot. -> { side, keys } or null.
export function y2kShot({ clock, rotY, row, head, yaw, ok = () => true, fly = () => true }) {
  // a: metres along the wall to the clock's right, o: metres out from it.
  const at = (a, o, y) => [clock.x + cos(rotY) * a + sin(rotY) * o, y, clock.z - sin(rotY) * a + cos(rotY) * o];
  const dial = [clock.x, clock.y, clock.z], near = Math.sign(sin(yaw - rotY)) || 1;
  const mid = at(row.a, row.out, head);
  // With no room in front from either end it stays behind them until it leaves.
  for (const fronts of [[...(row.half > LONG_ROW ? Y2K_FRONT_LONG : []), ...Y2K_FRONT], null]) for (const side of [near, -near]) {
    const along = (k, past = 0) => row.a + side * (row.half * k + past);
    const faces = Y2K_FACES.map(([o, past, start]) => ({ from: at(along(start), row.out - o, head + 0.1), held: at(along(1, past), row.out - o, head + 0.12) }))
      .find(({ from, held }) => ok(from, at(along(0.5), row.out, head)) && ok(held, mid) && ok(held, at(along(-1), row.out, head)));
    const low = [-1, 0, 1].map((k) => at(along(k), row.out, CROUCH_Y)), all = (p) => low.every((q) => ok(p, q));
    const behind = Y2K_BEHIND.map(([past, o, y, fov]) => ({ pos: at(along(1, past), row.out + o, y), last: at(along(1, past - 0.12), row.out + o - 0.12, y - 0.03), fov }))
      .find(({ pos, last }) => ok(pos, dial) && ok(last, dial) && all(pos) && all(last));
    // Nothing tall beside the lens either: at the edge of the picture it would cover a good part of it.
    const roomy = (p, fov) => [-1, 1].every((s) => {
      const a = Math.atan2(mid[0] - p[0], mid[2] - p[2]) + s * Math.min(1, fov / 57 * 0.8);
      return ok(p, [p[0] + sin(a) * 0.9, p[1], p[2] + cos(a) * 0.9]);
    });
    const front = fronts?.map(([past, o, y, fov]) => ({ pos: at(along(1, past), row.out - Math.min(o, row.out - 0.3), y), last: at(along(1, past - 0.25), row.out - Math.min(o, row.out - 0.3), y - 0.08), fov }))
      .find(({ pos, last, fov }) => all(pos) && all(last) && roomy(pos, fov) && roomy(last, fov));
    const back = at(along(1, 0.9), row.out + 0.3, 1.5);
    if (!faces || !behind || (fronts && (!front || !ok(back, mid)))) continue;
    // Between the clock and the row, so that both are in the picture.
    const both = at(row.a * 0.6, row.out * 0.55, clock.y * 0.5 - 0.12), them = at(along(0.12), row.out + 0.1, CROUCH_Y + 0.08);
    for (const [past, o, y] of Y2K_ROUND) {
      const round = at(along(1, past), row.out + o, head + y);
      if (!ok(round, mid)) continue;
      const keys = [
      { t: 0, overhead: true },
      { t: Y2K.in - Y2K.over, pos: at(along(0.4), row.out - 0.9, 2.7), look: mid, fov: 42 },
      { t: Y2K.in, pos: faces.from, look: at(along(-0.1), row.out, head - 0.04), fov: 42 },
      { t: Y2K.faces, pos: faces.held, look: at(along(0.2), row.out, head - 0.04), fov: 40 },
      { t: Y2K.round, pos: round, look: at(along(0.1), row.out - 0.7, head + 0.1), fov: 42 },
      { t: Y2K.clock, pos: behind.pos, look: both, fov: behind.fov },
      ...(front ? [
        { t: Y2K.turn, pos: behind.last, look: both, fov: behind.fov - 1 },
        { t: (Y2K.turn + Y2K.front) / 2, pos: back, look: at(along(0.4), row.out, CROUCH_Y + 0.1), fov: 48 },
        { t: Y2K.front, pos: front.pos, look: them, fov: front.fov },
        { t: Y2K.up, pos: front.last, look: them, fov: front.fov },
        { t: Y2K.leave, pos: front.last, look: at(along(0.12), row.out + 0.1, head - 0.3), fov: front.fov },
        { t: Y2K.leave + Y2K.over, pos: at(along(0.4), row.out - 0.9, 2.7), look: mid, fov: 42 },
      ] : [
        { t: Y2K.leave, pos: behind.last, look: both, fov: behind.fov - 1 },
        // Up from where it is: over their heads it would have to turn right round on the way.
        { t: Y2K.leave + Y2K.over, pos: at(along(0.6), row.out + 1.8, 2.9), look: mid, fov: 44 },
      ]),
      { t: Y2K.seconds, overhead: true },
      ];
      if (fly(keys)) return { side, keys };
    }
  }
  return null;
}
// Both: seat is where they sit, screen the middle of their screen, head the height of their eyes,
// facing the way their body faces (some screens stand off to one side), yaw the overhead view's;
// ok(pos, target) says whether the camera fits there and sees the target. -> { side, end, keys } or null:
// end is where the camera stands for the cheer.
export function againShot(o) {
  const { at, eye, scr, press, sides } = deskFrame(o), { ok = () => true, fly = () => true } = o;
  const between = (k) => [0, 1, 2].map((i) => scr[i] * k + eye[i] * (1 - k));
  // From behind their shoulder for the press, then round beside the desk for the cheer.
  for (const side of sides) for (const [f, s, y] of [[-0.45, 1.25, 1.5], [-0.6, 1.1, 1.75], [-0.75, 0.9, 1.9], [-0.9, 0.7, 2]]) {
    const from = at(f, s * side, y), held = at(f + 0.06, s * side, y - 0.03), to = at(f + 0.55, (s + 0.05) * side, y - 0.22), end = at(f + 0.6, s * side, y - 0.24);
    if (![from, to].every((p) => ok(p, scr) && ok(p, eye))) continue;
    // To the side away from the overhead view it goes over the top of them, both ways: swinging round
    // the desk would take it through the walls that stand there.
    const over = (t) => ({ t, pos: at(f + 0.3, s * 0.8 * side, ABOVE), look: between(0.5), fov: 42 });
    const first = press(AGAIN.in, side, from, between(0.5), 44), last = { t: AGAIN.out + AGAIN.hold, pos: end, look: between(0.3), fov: 40 };
    const up = AGAIN.in - AGAIN.over, off = last.t + AGAIN.over, home = { t: AGAIN.seconds, overhead: true };
    const ins = [[OVERHEAD, over(up)], [OVERHEAD, above(first, up)]], outs = [[over(off), home], [above(last, off), home]];
    if (side === sides[0]) { ins.unshift([OVERHEAD]); outs.unshift([home]); }
    const keys = route({ body: [first, press(AGAIN.press + AGAIN.live, side, held, between(0.5), 43), { t: AGAIN.out, pos: to, look: between(0.35), fov: 42 }, last], ins, outs, fly });
    if (keys) return { side, end, keys };
  }
  return null;
}
// The end of a run: in at a founder's desk, then up over it and back until the office and the whole row
// of buildings behind it are in the picture, where the score opens. in: beside the desk, and above it
// `over` seconds before that on the side by the walls; leave: it starts back; wide: it has the whole
// view, and drifts from there until seconds; home: how long it takes to give the camera back.
export const ENDING = { over: 0.35, in: 0.9, leave: 1.75, rise: 2.7, wide: 4.6, seconds: 14, home: 1.2 };
// W and D are the office's floor, yaw the overhead view's, desks what deskFrame takes for each person
// it may film, the first choice first; ok(pos, target, i) as in againShot, for desk i; plain(pos,
// target, i) says no bright screen but theirs fills the picture. -> { keys, who }: who is the index of
// the desk it goes to, -1 for none.
export function endShot({ W, D, yaw, desks, ok = () => true, plain = () => true, fly = () => true }) {
  const mx = sin(yaw) < 0 ? -1 : 1, mz = cos(yaw) < 0 ? -1 : 1;
  let shape = 0, whole = null;
  // The whole office, `turn` round from its best view and that much of the way out to it.
  const wide = (turn, out) => (aspect) => {
    if (aspect !== shape) { whole = wideView(W, D, aspect); shape = aspect; }
    const { angle, pitch, dist, back, lift, fov } = whole, a = angle + turn, r = dist * out;
    const look = [-mx * sin(angle) * back, lift, -mz * cos(angle) * back];
    return { look, pos: [look[0] + mx * sin(a) * r * cos(pitch), lift + r * sin(pitch), look[2] + mz * cos(a) * r * cos(pitch)], fov };
  };
  const out = [[ENDING.wide, wide(0.07, 0.94)], [ENDING.seconds, wide(0, 1)]].map(([t, view]) => ({ t, ...view(16 / 9), view }));
  const frames = desks.map((d) => deskFrame({ ...d, yaw }));
  // The whole of them in the open, so nothing cuts across the picture; failing that, their face.
  const face = (p, eye, i) => ok(p, eye, i);
  const open = (p, eye, i) => {
    const l = hypot(eye[0] - p[0], eye[2] - p[2]), x = ((eye[2] - p[2]) / l) * 0.35, z = ((p[0] - eye[0]) / l) * 0.35;
    return [[0, 0, 0], [0, -0.25, 0], [x, 0, z], [-x, 0, -z]].every((d) => ok(p, eye.map((v, j) => v + d[j]), i));
  };
  const best = (p, eye, i) => plain(p, eye, i) && open(p, eye, i);
  for (const fits of [best, open, face]) for (const [i, { at, eye, scr, sides }] of frames.entries()) {
    for (const side of sides) for (const [f, s, y] of [[0.6, 1.25, 1.2], [0.8, 1.1, 1.2], [0.4, 1.3, 1.25], [0.95, 1.15, 1.2], [0.25, 1.4, 1.4], [0, 1.35, 1.55], [-0.3, 1.2, 1.75]]) {
      const near = at(f, s * side, y), held = at(f - 0.05, (s + 0.12) * side, y + 0.03);
      if (![near, held].every((p) => fits(p, eye, i))) continue;
      // Above the eyes, so a legend's ring is in the picture too.
      const look = [0, 1, 2].map((j) => eye[j] * 0.94 + scr[j] * 0.06 + (j === 1 ? 0.08 : 0));
      // To the side away from the overhead view it comes down from above them: straight in would take it
      // through the walls that stand there.
      const first = { t: ENDING.in, pos: near, look, fov: 44 }, last = { t: ENDING.leave, pos: held, look, fov: 44 };
      const over = { t: ENDING.in - ENDING.over, pos: at(0.3, s * 0.4 * side, 3.4), look, fov: 43 }, ins = [[OVERHEAD, over], [OVERHEAD, above(first, over.t)]];
      if (side === sides[0]) ins.unshift([OVERHEAD]);
      // Up first, over whoever sits between here and the open side. A way round takes longer, so the
      // view doesn't whip about.
      const rise = (t) => [{ t, pos: [look[0] + mx * 3.4, 5.4, look[2] + mz * 4.4], look: [look[0], 1.1, look[2]], fov: 42 }, ...out], up = ENDING.leave + 0.5, late = rise(ENDING.rise + 0.3);
      const keys = route({ body: [first, last], ins, outs: [rise(ENDING.rise), [above(last, up, 3.4), ...late], [tuck(last, last.t + 0.22), { ...over, t: up }, ...late]], fly });
      if (keys) return { who: i, keys };
    }
  }
  return { who: -1, keys: [{ t: 0, overhead: true }, ...out] };
}
export function launchShot(o) {
  const { at, eye, scr, press, sides } = deskFrame(o), { ok = () => true, fly = () => true } = o;
  for (const side of sides) for (const [s, ahead] of [[1.15, 0.95], [1, 0.75], [1.3, 1.1], [0.85, 0.55]]) {
    const from = at(-0.5, s * side, 1.72), to = at(-0.4, (s - 0.08) * side, 1.6);
    if (!ok(from, scr) || !ok(to, scr)) continue;
    // In front of them for the cheer; where that way round isn't clear, less far round and higher.
    for (const [f, out, y] of [[ahead, 1.15, 1.12], [0.5, 1.1, 1.3], [0.2, 1.1, 1.5]]) {
      const front = at(f, out * side, y), end = at(f + 0.08, (out - 0.13) * side, y - 0.04);
      if (!ok(front, eye) || !ok(end, eye)) continue;
      const first = press(LAUNCH.in, side, from, scr, 36), last = { t: LAUNCH.round + LAUNCH.hold, pos: end, look: eye, fov: 48 };
      const over = (t) => ({ t, pos: at(0.3, 1.35 * side, 3.1), look: scr, fov: 38 }), off = last.t + LAUNCH.up, home = { t: LAUNCH.seconds, overhead: true };
      const keys = route({
        body: [first, press(LAUNCH.press + LAUNCH.live, side, to, scr, 31), { t: LAUNCH.round, pos: front, look: eye, fov: 48 }, last],
        // Down from above the desk, inside the room: straight in would come through the wall behind them.
        ins: [[OVERHEAD, over(LAUNCH.over)], [OVERHEAD, above(first, LAUNCH.over)]], outs: [[home], [above(last, off), home], [{ ...over(off), look: eye }, home]], fly,
      });
      if (keys) return { side, end, keys };
    }
  }
  return null;
}
