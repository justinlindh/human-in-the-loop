// Several people off to a big training together, and back from it together (#3423): where they stand, and
// the scene of their return. training.js owns the people, their bags and the cards, and calls this.
//
// They stand in a row as for a group photo, every other one a little further back. Coming home they each
// take something out of their bag (training-prizes.js) and show it in turn while their numbers count, and
// at the end every cap goes up at once.

import { lensHalf, offLine } from './swoop.js';
import { GROUP_MEDIUM } from './training-beats.js';
import { LAST_M, RISE, TURNS, WAY_IN, allAtOnce, around, openView, pillarsInShot, shotSteps } from './training-spot.js';

const { sin, cos, hypot, abs, SQRT2 } = Math;
const ROOM_M = 0.27;                        // what somebody standing there needs around them
const SEAT_M = 1.1;                         // from the middle of a desk's chair, which keeps them clear of the desk's corners too
const BAG = { across: 0.33,ahead: 0.06, room: 0.12 };   // where their bag stands beside them, as in training.js
// Metres to the lens, before and after the pause; how high it is, and what it looks at. The people are in
// the upper part of the picture: the card is under them.
// narrow: how close it ends in a window taller than it is wide, where the card is as wide as the picture.
export const FILM = { from: 3.9, to: 3.6, narrow: 3.05, y: 1.12, look: 0.44, fov: 38 };
const LINE_M = 0.5;                         // others keep this far from the lines the camera looks along
const APART_M = 0.6;                        // and from everyone in the group
const PILLAR_M = 1.2;                   // from above, a pillar this far to the side of somebody is clear of them and their bag
const OVER_M = 20;                          // how far toward the overhead camera the view has to be free
const TRIES = 60;                           // places the camera is tried at before a worse way in will do
const TURN_S = 0.9, STEP_S = 0.16;          // how long somebody has the floor, and how long the hop forward takes first
const AHEAD_M = 0.35, HEAD_M = 0.22;      // how far that goes, and what a head needs there, or bent over a bag

// For the close camera a group of any size is as wide as the card under it, whose columns share it evenly, so
// everybody is right above their own numbers. Seen from above they stand as close as four do.
const ROW_M = 2.4, BACK_M = 0.2;            // that width, and how far back every other one stands
const formation = (n, film) => Array.from({ length: n }, (_, i) => [(i - (n - 1) / 2) * (ROW_M / (film ? n : 4)), i % 2 ? -BACK_M : 0]);   // metres to the right (of the picture) and forward

// Open floor for n people (one to four), nearest `near`, or null. sees(p, q): nothing stands between two points.
//   film    the camera comes in close: it has to see everyone from there, with no pillar in the picture. Otherwise from above.
//   others  where everybody else stands, or is heading
//   flies(q)  whether the camera's path to a place and back is clear
//   -> { x, z, yaw, d, rt, slots: [{ x, z }], lens }, slots left to right in the picture
// lineUpSteps is the same search in small steps, for one that takes several frames (training-spot.js inSlices).
export const lineUp = (ask) => allAtOnce(lineUpSteps(ask));
export function* lineUpSteps({ n, office, yaw, near, others = [], sees = null, flies, film = false, aspect = 16 / 9 }) {
  const { L } = office.current, nav = office.nav(), found = [];
  const seats = [...(office.placed?.values() ?? [])].map((e) => e.desk?.seat).filter(Boolean);
  const shape = formation(n, film);
  for (const turn of film ? TURNS : [0]) {
    const a = yaw + turn, d = [sin(a), cos(a)], rt = [cos(a), -sin(a)];
    const at = (q, right, fwd) => ({ x: q.x + rt[0] * right + d[0] * fwd, z: q.z + rt[1] * right + d[1] * fwd });
    for (let x = -L.W / 2 + 0.6; x <= L.W / 2 - 0.6; x += 0.4, yield) for (let z = -L.D / 2 + 0.6; z <= L.D / 2 - 0.6; z += 0.4) {
      const q = { x, z }, slots = shape.map(([r, f]) => at(q, r, f));
      if (slots.some((s) => nav.isBlocked(s.x, s.z, ROOM_M) || seats.some((o) => hypot(o.x - s.x, o.z - s.z) < SEAT_M))) continue;
      if (slots.some((s) => { const f = at(s, 0, AHEAD_M); return nav.isBlocked(f.x, f.z, HEAD_M); })) continue;
      if (slots.some((s) => { const b = at(s, BAG.across, BAG.ahead); return nav.isBlocked(b.x, b.z, BAG.room); })) continue;
      const lens = at(q, 0, FILM.from);
      if (others.some((o) => slots.some((s) => hypot(o.x - s.x, o.z - s.z) < APART_M || (film && offLine(o, lens, s) < LINE_M)))) continue;
      // Better with nobody near the lens at the edge of the picture either: they would fill a corner of it.
      const close = film ? others.filter((o) => { const u = o.x - lens.x, v = o.z - lens.z, deep = -(u * d[0] + v * d[1]); return deep > -0.3 && deep < FILM.from - 0.8 && abs(u * rt[0] + v * rt[1]) < 0.4 + 0.62 * deep; }).length : 0;
      // From above, a pillar in front of them turns see-through, but it still lies over them.
      const pillars = film ? 0 : (office.current.columns ?? []).filter((c) => slots.some((s) => {
        const u = c.x - s.x, v = c.z - s.z, deep = u * d[0] + v * d[1];
        return deep > 0 && deep < c.h * SQRT2 + 1 && abs(u * rt[0] + v * rt[1]) < PILLAR_M;
      })).length;
      found.push({ x, z, yaw: a, d, rt, slots, lens, cost: hypot(x - near.x, z - near.z) + abs(turn) * 2 + close * 1.5 + pillars * 8 });
    }
  }
  found.sort((p, q) => p.cost - q.cost);
  if (!sees) return found[0] ?? null;
  const close = ({ x, z, d, slots }) => {
    const by = around(sees, [x, FILM.y, z], FILM.from + 0.5);
    return [FILM.from, FILM.to].every((k) => slots.every((s) => [0.45, 0.85].every((y) => by([s.x, y, s.z], [x + d[0] * k, FILM.y, z + d[1] * k], y > 0.5 ? 0.3 : 0))));
  };
  // From above, all of each of them from side to side.
  const above = ({ slots, rt }) => slots.every((s) => [-0.24, 0, 0.24].every((w) => [0.3, 0.85].every((y) => {
    const x = s.x + rt[0] * w, z = s.z + rt[1] * w;
    return sees([x, y, z], [x + sin(yaw) * OVER_M, y + OVER_M / SQRT2, z + cos(yaw) * OVER_M]);
  })));
  if (!film) {
    for (const q of found.slice(0, TRIES * 3)) { if (above(q)) return q; yield; }
    return null;
  }
  const picture = { y: FILM.y, look: FILM.look, fov: FILM.fov, aspect, past: BACK_M + 0.4 }, shot = (q) => pillarsInShot(office.current.columns, q, picture);
  const clear = (q) => close(q) && [FILM.from, FILM.to].every((k) => openView(sees, q, k, picture));
  const wayIn = (q) => WAY_IN.every((m) => sees([q.x, 0.8, q.z], [q.x + q.d[0] * (FILM.from + m), FILM.y + m * RISE, q.z + q.d[1] * (FILM.from + m)]))
    && LAST_M.every((m) => openView(sees, q, FILM.from + m, { ...picture, y: FILM.y + m * RISE }));
  return yield* shotSteps([found], { shot, at: [FILM.from, FILM.to], clear, wayIn, flies, tries: TRIES });
}

// People from left to right in the picture, so nobody crosses in front of another on the way to their place.
export function leftToRight(people, { rt }) {
  const across = (r) => r.pos.x * rt[0] + r.pos.z * rt[1];
  return [...people].sort((a, b) => across(a) - across(b));
}

// The camera for a group's return, and back overhead. narrow: a window taller than it is wide.
export function groupKeys({ x, z, d }, b, narrow = false) {
  const { y, fov } = FILM, to = narrow ? FILM.narrow : FILM.to, from = to + FILM.from - FILM.to;
  const at = (k, h) => [x + d[0] * k, h, z + d[1] * k], look = [x, FILM.look, z];
  return [
    { t: 0, overhead: true },
    { t: 1.1, pos: at(from, y), look, fov },
    { t: b.hush + 0.02, pos: at(from - 0.03, y), look, fov },
    { t: b.turns[0], pos: at(to + 0.04, y - 0.05), look, fov },
    { t: b.close, pos: at(to, y - 0.05), look, fov },
    { t: b.end, overhead: true },
  ];
}

// How wide the whole row is in a picture `height` pixels high once the camera is there: the card's columns
// together, for each to be under its person.
export const rowWidth = (aspect, height) => Math.round((ROW_M * height) / (2 * (aspect < 1 ? FILM.narrow : FILM.to) * lensHalf(FILM.fov, aspect)));

// What a group's return tells besides the numbers, in order: which, and whose.
export const extrasOf = (people) => ['breakthrough', 'idea'].flatMap((what) => people.flatMap((e, i) => (e[what] ? [{ what, i }] : [])));
const rose = (e) => e.stats.some((x) => x.to > x.from);

// Whoever holds something up is a hop ahead of the others, where nobody's head covers it. It goes toward the
// camera, so they stay above their numbers and inside the picture.
export function hopAhead(c, { lens }, dt) {
  const was = c.at ?? 0;
  if (!c.toward) { const x = lens.x - c.r.pos.x, z = lens.z - c.r.pos.z, l = hypot(x, z); c.toward = [x / l, z / l]; }
  c.at = was + ((c.ahead ?? 0) - was) * (1 - Math.exp(-dt * 11));
  c.r.pos.x += c.toward[0] * (c.at - was);
  c.r.pos.z += c.toward[1] * (c.at - was);
  const off = c.r.temp.goal.yaw - c.r.yaw;
  c.r.yaw += Math.atan2(sin(off), cos(off)) * (1 - Math.exp(-dt * 9));
}

// One step of the scene. s: the run (training.js) with cast: [{ r, i }], everyone who is there, i their
// place on the card. Then what it needs done: { card, sound, once, beat, unpack(c), toss(c), confetti(), begin(), finish() }.
export function filmGroup(s, { card, sound, once, beat, unpack, toss, confetti, begin, finish }) {
  const { beats: b, people, cast } = s, n = people.length;
  const all = (fn) => { for (const c of cast) fn(c); };
  const face = (name, hold = 9) => all(({ r }) => r.char.express(name, { hold }));
  // Somebody hops forward and holds theirs out, and takes it down again before they step back.
  const turn = (key, i, at, seconds) => {
    const c = cast.find((x) => x.i === i);
    if (!c) return;
    once(`${key}step`, at, () => {
      c.ahead = AHEAD_M;
      c.r.char.express('delighted', { hold: 9 });
      all((m) => { if (m !== c) m.r.char.lookAt(c.r.char.head, { hold: seconds }); });
    });
    once(`${key}up`, at + STEP_S, () => { c.r.temp.anim = 'prizeup'; });
    once(`${key}down`, at + seconds, () => { c.r.temp.anim = 'prizehold'; c.r.char.express('proud', { hold: 9 }); });
    once(`${key}back`, at + seconds + STEP_S, () => { c.ahead = 0; });
  };
  once('start', 0, () => { beat('reveal'); begin(); face('delighted'); });
  all((c) => once(`unpack${c.i}`, 0.08 * cast.indexOf(c), () => unpack(c)));
  once('card', b.card, () => card('open'));
  once('hush', b.hush, () => { sound('held'); face('awed'); });
  b.turns.forEach((at, i) => {
    const e = people[i], good = rose(e);
    once(`stat${i}`, at, () => card('person', { i }));
    once(`land${i}`, at + 0.25, () => sound(!good ? 'zero' : i === n - 1 ? 'biggest' : 'stat', good && i < n - 1 ? { step: Math.min(3, i + 1) } : {}));
    if (good) turn(`turn${i}`, i, at, TURN_S);
  });
  s.extras.forEach(({ what, i }, k) => {
    once(`extra${k}`, b.extras[k], () => { card(what, { i }); sound(what); face('awed', 3); });
    turn(`news${k}`, i, b.extras[k], 1);
  });
  once('means', b.means, () => {
    card('means');
    sound('chord');
    beat('cheer');
    face('delighted');
    all((c) => { c.ahead = 0; c.r.temp.anim = 'prizecheer'; });
    confetti();
  });
  all((c) => once(`toss${c.i}`, b.means + 0.05 * cast.indexOf(c), () => toss(c)));
  once('calm', b.means + 1.15, () => { beat('after'); face('proud'); all((c) => { c.r.temp.anim = 'prizehold'; }); });
  once('close', b.close, () => card('close'));
  if (s.t >= b.end) finish();
}

// The same from above, while the clock runs: everybody at once.
export function seeGroup(s, { card, sound, once, beat, unpack, toss, confetti, finish }) {
  const M = GROUP_MEDIUM, { cast } = s, all = (fn) => { for (const c of cast) fn(c); };
  once('open', M.open, () => { beat('small'); card('open'); all((c) => { c.r.char.express('delighted', { hold: M.close }); unpack(c); }); });
  once('stats', M.stats, () => { card('person', { all: true }); all((c) => { c.r.temp.anim = 'prizecheer'; }); confetti(); });
  all((c) => once(`toss${c.i}`, M.stats + 0.05 * cast.indexOf(c), () => toss(c)));
  once('land', M.stats + 0.25, () => sound(s.people.some(rose) ? 'biggest' : 'zero'));
  s.extras.forEach(({ what, i }, k) => once(`extra${k}`, M.extra + 0.2 * k, () => { card(what, { i }); if (!k) sound(what); }));
  once('means', M.means, () => { card('means'); sound('chord'); all((c) => { c.r.temp.anim = 'prizehold'; }); });
  if (s.t >= M.close) { card('close'); finish(); }
}
