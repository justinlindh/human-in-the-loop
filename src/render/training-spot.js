// Where somebody back from a training stands for the camera that comes in close (training.js; a group's
// place is training-group.js's), and how much of a picture the office's pillars take.
import { lensHalf, offLine } from './swoop.js';

const { sin, cos, hypot, min, max } = Math;
export const PUSH = { from: 2.85, to: 2.25 };   // metres from the camera to them, before and after the pause
export const LENS = 38, EYE_Y = 0.98, LOOK_Y = 0.72;   // the lens, how high it comes down to and what it looks at
export const TURNS = [0, 0.4, -0.4, 0.8, -0.8];     // radians they may face away from the player's view
export const SIDE_M = 0.85;                        // people keep this far from the line the camera looks along
export const WAY_IN = [1.5, 5, 14];                // metres back along the camera's way in that are checked
export const RISE = 0.7;                           // how much higher it is for each of those
export const LAST_M = [0.4, 1.5];                  // the last stretch, where furniture right under the lens fills the picture
const TRIES = 80;                           // the nearest places that are looked at closely
const FLIGHTS = 12;                         // and those the camera's whole path is tried for
const CUT_AT = 0.45;                        // a cut comes this far into the time the flight would take
const MATES_BACK = 0.8;                     // how far behind them the two colleagues stand

const PILLAR_HALF = 0.27;                   // half a pillar's width, seen corner on
const EDGE = 1.08;                          // the picture, and a little beside it
const PASSING = [0.3, 0.7, 1.1, 1.5, 2, 2.6, 3.3, 4.2, 5.5, 7];
export const PASSING_SHARE = 0.1;           // a pillar this small in the picture may slip by on the way in

// The share of the picture, 0 to 1, that pillars cover: those in front of somebody at `person`, and with
// `past` those beside them too, up to that many metres behind them.
//   from, look   the lens, and what it looks at: [x, y, z]
//   half         half the picture's height, a metre from the lens
export function pillarShare(columns, from, look, person, { half, aspect, past = -0.3 }) {
  if (!columns?.length) return 0;
  const [vx, vy, vz] = look.map((v, i) => v - from[i]), l = hypot(vx, vy, vz), flat = hypot(vx, vz) || 1;
  const f = [vx / l, vy / l, vz / l], r = [-vz / flat, vx / flat], u = [-f[1] * (vx / flat), flat / l, -f[1] * (vz / flat)];
  const reach = ((person.x - from[0]) * vx + (person.z - from[2]) * vz) / flat + past;
  let share = 0;
  for (const c of columns) {
    const x = c.x - from[0], z = c.z - from[2], ahead = (x * vx + z * vz) / flat, across = x * r[0] + z * r[1];
    if (ahead > reach || ahead < -PILLAR_HALF) continue;
    const h = c.h ?? 3, steps = 8;
    let below = null;
    for (let i = 0; i <= steps; i++) {
      const y = (h * i) / steps - from[1], deep = max(0.12, x * f[0] + y * f[1] + z * f[2]), up = (x * u[0] + y * u[1] + z * u[2]) / (deep * half * EDGE);
      const wide = deep * half * aspect * EDGE, left = max(-1, (across - PILLAR_HALF) / wide), right = min(1, (across + PILLAR_HALF) / wide);
      const at = { up: max(-1, min(1, up)), wide: max(0, right - left) };
      if (below) share += (max(0, at.up - below.up) * (at.wide + below.wide)) / 8;
      below = at;
    }
  }
  return min(1, share);
}

// The same for a camera that comes down to `k` metres in front of a place, `side` to the right of it: at rest
// there, and the most at any moment on its way in.
//   shot: { x, z, d, rt }, side, y, look (heights), fov, aspect
//   past  how far behind them a pillar still counts at rest: beside people it fills as much as before them
export function pillarsInShot(columns, { x, z, d, rt }, { side = 0, y, look, fov, aspect, past }) {
  const lens = { half: lensHalf(fov, aspect), aspect }, aim = [x + rt[0] * side, look, z + rt[1] * side];
  const share = (k, up, more) => pillarShare(columns, [aim[0] + d[0] * k, y + up, aim[2] + d[1] * k], aim, { x, z }, { ...lens, ...more });
  return { still: (...ks) => max(...ks.map((k) => share(k, 0, { past }))), passing: (k) => max(...PASSING.map((m) => share(k + m, m * RISE))) };
}

// The same sees() for questions that stay within `m` metres of p, sooner answered where it can be (swoops.js sight).
export const around = (sees, p, m) => sees.around?.(p, m) ?? sees;

// Whether next to nothing stands in the rest of the picture either, nearer the lens than the people: tall
// furniture beside the line to them can still fill half of it. The same shot as pillarsInShot, k metres away.
const ACROSS = [-0.9, -0.55, -0.2, 0.2, 0.55, 0.9], UP = [-0.45, 0.1, 0.65], NEARER_M = 0.45;
export function openView(sees, { x, z, d, rt }, k, { side = 0, y, look, fov, aspect }) {
  const deep = k - NEARER_M, half = lensHalf(fov, aspect), lens = [x + rt[0] * side + d[0] * k, y, z + rt[1] * side + d[1] * k];
  const by = around(sees, lens, hypot(deep, half * aspect * deep, Math.abs(look - y) + half * deep));
  let shut = 0;
  for (const u of UP) for (const w of ACROSS) {
    const across = side + w * half * aspect * deep;
    const p = [x + rt[0] * across + d[0] * NEARER_M, max(0.1, y + ((look - y) * deep) / k + u * half * deep), z + rt[1] * across + d[1] * NEARER_M];
    if (!by(p, lens) && ++shut > 1) return false;
  }
  return true;
}

// The first place with no pillar in the picture and nothing before anybody; best one that also has the
// camera's whole way in free. Null when a pillar or something else is in every picture.
//   lists              places, best first, in one list or several: a later one is only made and looked at
//                      when no earlier one has a place with a free way in
//   tries              how many places of each list are looked at closely
//   shot(q)            pillarsInShot for that place, and `at` the distances it is seen from, nearest last
//   clear(q), wayIn(q) nothing stands before anybody there, or on the way in
//   flies(q)           the camera's real path there and back is clear. The slowest question, so it comes last and
//                      only for so many places: after that the scene cuts to the first (cutWay).
// It is made of small steps, for a search that takes several frames (inSlices): it yields after each of
// them, and so may `lists`, with nothing. allAtOnce runs the same steps to the end.
export const bestShot = (lists, ask) => allAtOnce(shotSteps(lists, ask));
export function* shotSteps(lists, { shot, at, clear, wayIn, flies = () => true, tries }) {
  let first = null, flights = 0;
  for (const places of lists) {
    if (!places) { yield; continue; }
    let tried = 0;
    for (const q of places) {
      yield;
      const { still, passing } = shot(q);
      if (still(...at) > 0) continue;
      const slips = passing(at[0]);
      if (first && slips > PASSING_SHARE) continue;
      if (++tried > tries) break;
      if (!clear(q)) continue;
      if (slips <= PASSING_SHARE && wayIn(q)) {
        if (flies(q)) return q;
        if (++flights >= FLIGHTS) return first ?? q;
      }
      first ??= q;
    }
  }
  return first;
}
export function allAtOnce(steps) {
  for (;;) { const { done, value } = steps.next(); if (done) return value; }
}
// A search a frame at a time: each call goes on with it for SLICE_MS, and says { done, value }.
const SLICE_MS = 3;
export function inSlices(steps, now = () => performance.now()) {
  let last = { done: false };
  return () => {
    for (const from = now(); !last.done && now() - from < SLICE_MS;) last = steps.next();
    return last;
  };
}

// The same shot with a cut in place of its way in, its way out or both, where the camera would pass through
// something or have it right before the lens. The first and last keys are the overhead view.
//   flies(keys, from, to)   that stretch of it is clear, in seconds; null when nobody can say
export function cutWay(keys, flies) {
  if (!flies) return keys;
  const near = keys[1], last = keys.at(-2), end = keys.at(-1);
  const into = flies(keys, 0, near.t) ? keys.slice(0, 1) : [keys[0], { ...near, t: near.t * CUT_AT, cut: true }];
  const out = flies(keys, last.t, end.t) ? [end] : [{ ...last, t: last.t + (end.t - last.t) * (1 - CUT_AT) }, { ...end, t: last.t + (end.t - last.t) * (1 - CUT_AT) + 1e-3, cut: true }, end];
  return [...into, ...keys.slice(1, -1), ...out];
}

// Open floor near somebody that the camera sees them on, with room for a colleague either side and no pillar
// in the picture, or null.
//   pos, home   where they are, and where they are going
//   others      where everyone else stands, or is heading: nobody ends up between the camera and them
//   sees(p, q, more)   nothing stands between two points
//   side        how far to the right of them the camera looks
//   flies(q)    whether the camera's path to a place and back is clear
//   -> { x, z, yaw, d, rt, mates: [{ x, z }] }
export const soloSpot = (ask) => allAtOnce(soloSteps(ask));
export function* soloSteps({ office, yaw, pos, home, others = [], sees, flies, side = 0, aspect = 16 / 9 }) {
  const nav = office.nav(), { L, columns } = office.current;
  function* facing(a) {
    const d = [sin(a), cos(a)], rt = [cos(a), -sin(a)], free = [];
    const at = (x, z, fwd, right) => ({ x: x + d[0] * fwd + rt[0] * right, z: z + d[1] * fwd + rt[1] * right });
    for (let x = -L.W / 2 + 0.8; x < L.W / 2 - 0.8; x += 0.4, yield) for (let z = -L.D / 2 + 0.8; z < L.D / 2 - 0.8; z += 0.4) {
      if (nav.isBlocked(x, z, 0.4)) continue;
      const mates = [at(x, z, -MATES_BACK, -0.92), at(x, z, 0.06 - MATES_BACK, 0.7)];
      if (mates.some((m) => nav.isBlocked(m.x, m.z, 0.28))) continue;
      const lens = at(x, z, PUSH.from + 0.3, side);
      if (others.some((o) => offLine(o, lens, { x, z }) < SIDE_M || mates.some((m) => hypot(o.x - m.x, o.z - m.z) < 0.45))) continue;
      free.push({ x, z, yaw: a, d, rt, mates, at, cost: 0.7 * hypot(x - home.x, z - home.z) + hypot(x - pos.x, z - pos.z) });
    }
    yield free.sort((p, q) => p.cost - q.cost);
  }
  // Facing the player's view if they can, and turned away from it only when no place like that is free.
  function* lists() { for (const turn of TURNS) yield* facing(yaw + turn); }
  const picture = { side, y: EYE_Y, look: LOOK_Y, fov: LENS, aspect, past: MATES_BACK + 0.4 }, shot = (q) => pillarsInShot(columns, q, picture);
  const clear = (q) => [PUSH.from, PUSH.to].map((k) => q.at(q.x, q.z, k, side))
    .every((c) => sees([q.x, 0.75, q.z], [c.x, 0.85, c.z], 0.3) && sees([q.mates[0].x, 0.8, q.mates[0].z], [c.x, 0.85, c.z]))
    && [PUSH.from, PUSH.to].every((k) => openView(sees, q, k, picture));
  // And best nothing crosses the picture while the camera is on its way down from the overhead view.
  const wayIn = (q) => { const c = q.at(q.x, q.z, PUSH.from, side); return WAY_IN.every((m) => sees([q.x, 0.75, q.z], [c.x + q.d[0] * m, 0.85 + m * RISE, c.z + q.d[1] * m])) && LAST_M.every((m) => openView(sees, q, PUSH.from + m, { ...picture, y: EYE_Y + m * RISE })); };
  return yield* shotSteps(lists(), { shot, at: [PUSH.from, PUSH.to], clear, wayIn, flies, tries: TRIES });
}

// The camera for one person's return, and back overhead. b: sceneBeats; side: how far to the right of them it
// looks. Without room beside the card (side 0) it looks lower, and they are in the upper part of the picture.
export function soloKeys({ x, z, d, rt }, b, side = 0) {
  const low = side ? 0 : 0.42, look = [x + rt[0] * side, LOOK_Y - low, z + rt[1] * side];
  const at = (k, y) => [look[0] + d[0] * k, y - low, look[2] + d[1] * k];
  return [
    { t: 0, overhead: true },
    { t: min(1.1, b.hush), pos: at(PUSH.from, EYE_Y), look, fov: LENS },
    { t: max(1.12, b.hush + 0.02), pos: at(PUSH.from - 0.03, 0.97), look, fov: LENS },
    { t: b.stats[0], pos: at(PUSH.to, 0.88), look, fov: LENS },
    { t: b.close, pos: at(PUSH.to - 0.08, 0.86), look, fov: LENS },
    { t: b.end, overhead: true },
  ];
}
