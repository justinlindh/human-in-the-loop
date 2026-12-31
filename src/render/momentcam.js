// The moment camera: while a staged moment plays, the camera glides onto it (following it if it
// moves) and zooms in a little (further in a bigger office, so a moment frames the same metres at
// every stage), then glides back to where the player had it. It keeps its hands off
// whenever the player has steered the camera recently, lets go for good once they steer during the
// moment, and does nothing with the player's "Moment camera" setting off (hitl:cameraSettings).
//
// createMomentCamera(rig) -> { hold(key, target, { zoom }), release(key), giveBack(), update(dt), rests(point, { zoom }), enabled }
//   target: a { x, z } point, an Object3D, or a function returning either. A point's own zoom goes before the hold's.
//           Its upright { x, y, z, across, see } is the shot for a window taller than it is wide: such a window fits the whole
//           office by its width, so the same zoom shows everything far smaller there. across is the metres from side to side
//           at its closest; see the boxes to keep clear of every panel, { dx, dy, w, h } in metres right of the point and
//           above it in the picture, the fullest first. It comes in as close as the first box fits, or else the next.
//           Its wide is a shot of the same shape for every other window; without one the zoom holds there.
//   giveBack: the player's own view again at once, without the glide.
//
// The glide is a critically damped spring on the point the camera looks at: it starts from rest,
// speeds up and settles without overshoot, so neither the start nor the end of a moment jolts. The
// rig then follows that point closely. Where a panel of the interface would cover the moment, the shot
// puts it in the nearest part of the window that is free (clear-shot.js).

import { clearShot } from './clear-shot.js';

const HANDS_OFF_MS = 4000;   // the player steered this recently: leave the camera alone
const GLIDE_S = 0.7;         // the spring's smoothing time: about how long a glide takes to settle
const RIG_RATE = 12;         // how closely the rig tracks the gliding point (rig.focus rate)
const PANELS_S = 0.4;        // how often the panels over the scene are looked at
const ROOM = { w: 4.5, h: 3.2 };   // metres of the scene to keep clear of them, across and up the picture
// An upright shot: how much smaller each try is, how small a fuller box may get before the next one is
// tried, and how much closer a new shot has to come before it replaces one that is still clear.
const UPRIGHT = { step: 0.94, least: 0.65, closer: 1.15 };
// A moment's zoom is set for the Office Floor; a bigger office is fitted wider, so the zoom scales by
// its officeScale (camera.js) to frame the same metres, whatever the window's shape.

let enabled = true;
if (typeof window !== 'undefined') {
  addEventListener('hitl:cameraSettings', (e) => { enabled = e.detail?.momentCamera !== false; });
}

// One step of a critically damped spring from x toward goal (Game Programming Gems 4, SmoothDamp).
function damp(x, v, goal, dt) {
  const w = 2 / GLIDE_S, k = w * dt;
  const e = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
  const d = x - goal, t = (v + w * d) * dt;
  return [goal + (d + t) * e, (v - w * t) * e];
}

export function createMomentCamera(rig) {
  let held = null;   // { key, target, zoom, from: { goal, zoom }, at }
  let back = null;   // gliding back to the player's view: { goal, zoom }
  let glide = null;  // the gliding look point: { x, y, z, vx, vy, vz, zoom, vzoom }
  const now = () => performance.now();
  const point = (t) => {
    const v = typeof t === 'function' ? t() : t;
    if (!v) return null;
    return v.isObject3D ? { x: v.position.x, z: v.position.z } : v;
  };
  // The glide starts where the camera looks now, not where it was headed, so it never lurches.
  const start = () => { const t = rig.target ?? rig.goal; return { x: t.x, y: t.y ?? 0.6, z: t.z, vx: 0, vy: 0, vz: 0, zoom: rig.zoom ?? rig.zoomGoal, vzoom: 0 }; };

  function hold(key, target, { zoom = 1.8 } = {}) {
    if (!rig || !enabled || now() - rig.lastInput < HANDS_OFF_MS) return false;
    // A new moment takes over from one already held, but the way back stays the player's view.
    const from = held?.from ?? back ?? { goal: rig.goal, zoom: rig.zoomGoal };
    held = { key, target, zoom, from, at: now() };
    back = null;
    glide ??= start();
    return true;
  }

  function release(key) {
    if (!held || held.key !== key) return;
    // Back to the player's view, unless they took the camera during the moment.
    if (rig.lastInput < held.at && enabled) back = { ...held.from, at: held.at };
    else glide = null;
    held = null;
  }

  // The player wants their own view now: straight back to it, and this moment's hold is over.
  function giveBack() {
    const from = held?.from ?? back;
    const theirs = from && rig.lastInput < (held ?? back).at;
    held = null; back = null; glide = null;
    if (theirs) rig.jump(from.goal, from.zoom);
  }

  function step(to, zoom, dt) {
    [glide.x, glide.vx] = damp(glide.x, glide.vx, to.x, dt);
    [glide.y, glide.vy] = damp(glide.y, glide.vy, to.y ?? 0.6, dt);
    [glide.z, glide.vz] = damp(glide.z, glide.vz, to.z, dt);
    [glide.zoom, glide.vzoom] = damp(glide.zoom, glide.vzoom, zoom, dt);
    rig.focus({ x: glide.x, y: glide.y, z: glide.z }, glide.zoom, RIG_RATE, Infinity);   // update() sets the limit
  }

  // The look point that puts the moment where no panel covers it, at `zoom`.
  function aimed(p, zoom, dt) {
    if (!rig.windowAt) return p;
    const { w, h, home, wpp } = rig.windowAt(zoom);
    held.look = (held.look ?? 0) - dt;
    if (held.look <= 0 || !held.shot) {
      held.look = PANELS_S;
      held.shot = clearShot({ w, h, home, size: { w: ROOM.w / wpp, h: ROOM.h / wpp }, panels: rig.panels(), now: held.shot });
    }
    return rig.lookFor(p, held.shot.x - home.x, held.shot.y - home.y, zoom);
  }

  // How close a hold's zoom comes: no wider than the player had it, and no closer than they could go.
  const closeness = (set, widest) => Math.max(Math.min(set * (rig.officeScale ?? 1), rig.zoomMax ?? set), widest);
  // The view a hold on a point would come to rest on, as rig.restAt() has it, for planning a shot that starts
  // from there. Null when the camera would stay where it is.
  function rests(p, { zoom = 1.8 } = {}) {
    if (!rig?.restAt || !enabled || now() - rig.lastInput < HANDS_OFF_MS) return null;
    const z = closeness(zoom, (held?.from ?? back)?.zoom ?? rig.zoomGoal), { w, h, home, wpp } = rig.windowAt(z);
    const c = clearShot({ w, h, home, size: { w: ROOM.w / wpp, h: ROOM.h / wpp }, panels: rig.panels() });
    return rig.restAt(rig.lookFor({ x: p.x, y: 0.6, z: p.z }, c.x - home.x, c.y - home.y, z), z);
  }

  // Where box `i` of an upright shot goes at `zoom`, as px off home for the shot's own point.
  function tryBox(p, i, zoom, panels, now = null) {
    const { w, h, home, wpp } = rig.windowAt(zoom), b = p.see[i], ox = b.dx / wpp, oy = -b.dy / wpp;
    const at = now ? { x: home.x + now.x + ox, y: home.y + now.y + oy } : { x: home.x + ox, y: home.y + oy };
    const c = clearShot({ w, h, home: at, size: { w: b.w / wpp, h: b.h / wpp }, panels, whole: true });
    return { i, zoom, x: c.x - home.x - ox, y: c.y - home.y - oy, fit: c.fit ?? 1, still: c === at };
  }
  // The closest shot with a box clear. Where not even the last one fits, the one that shows most of it.
  function uprightShot(p, closest, widest, panels) {
    let best = null;
    for (let i = 0; i < p.see.length; i++) {
      const least = i < p.see.length - 1 ? Math.max(widest, closest * UPRIGHT.least) : widest;
      for (let zoom = Math.max(closest, least); ; zoom = Math.max(least, zoom * UPRIGHT.step)) {
        const got = tryBox(p, i, zoom, panels);
        if (got.fit === 1) return got;
        if (!best || got.i > best.i || got.fit > best.fit + 0.02) best = got;
        if (zoom <= least) break;
      }
    }
    return best;
  }
  function framed(p, dt) {
    const { w, wpp } = rig.windowAt(1), widest = held.from.zoom;
    held.look = (held.look ?? 0) - dt;
    if (held.look <= 0 || !held.close) {
      held.look = PANELS_S;
      const panels = rig.panels(), was = held.close, next = uprightShot(p, w * wpp / p.across, widest, panels);
      const keep = was && was.i <= next.i && next.zoom < was.zoom * UPRIGHT.closer && tryBox(p, was.i, was.zoom, panels, was).still;
      if (!keep) held.close = next;
    }
    const { x, y, zoom } = held.close;
    step(rig.lookFor(p, x, y, zoom), zoom, dt);
  }

  function update(dt = 1 / 60) {
    if (held) {
      if (!enabled || rig.lastInput >= held.at) { held = null; glide = null; return; }
      const p = point(held.target);
      if (!p) return;
      // No shot is wider than the player had it. A framed one may come in closer than a player can.
      const all = (p.upright || p.wide) && rig.windowAt?.(1), tall = !!all && all.w < all.h, shot = all && (tall ? p.upright : p.wide);
      if (held.tall !== tall) { held.tall = tall; held.close = null; }   // the window was turned: framed anew
      if (shot) { framed(shot, dt); return; }
      const zoom = closeness(p.zoom ?? held.zoom, held.from.zoom);
      step(aimed({ x: p.x, y: 0.6, z: p.z }, zoom, dt), zoom, dt);
      return;
    }
    if (back) {
      if (!enabled || rig.lastInput >= back.at) { back = null; glide = null; return; }
      step(back.goal, back.zoom, dt);
      // Settled: the player's own view again, exactly.
      if (Math.hypot(glide.x - back.goal.x, glide.y - back.goal.y, glide.z - back.goal.z) < 0.01 && Math.hypot(glide.vx, glide.vy, glide.vz) < 0.01) {
        rig.focus(back.goal, back.zoom, RIG_RATE);
        back = null; glide = null;
      }
    }
  }

  return { hold, release, giveBack, update, rests, get held() { return held?.key ?? null; }, get enabled() { return enabled; } };
}
