// The closing scene of what the company is for (state.ambition): once its last step is reached, a few people
// gather round the piece in the office, it does what it was built for, and the last picture stays until the
// player has answered the ending.
//
// createAmbitionScenes({ office, recs, walkTo, parent, spotlights, scenes, clear, makeWay, busy, sinceStaged, getYaw, burst })
//   office       its current.ambition is the piece; readyPiece gets it ready for the scene as they walk over, and
//                stagePiece opens it
//   scenes       ambition id -> its scene (createRocketScene in ambition-rocket.js), with its
//                places   { star, look, prop, back, button, room, partner, least, most, extras, trod, air, wide, high }: where the star stands and the point they face;
//                         the rest is for a scene with something or somebody beside them. look, prop, back and
//                         button are from the star: where that stands, where it goes when it is done with, and
//                         what the player has to see of the two. room: metres free round it; partner: it is
//                         one of the others, who has the part in run.partner. least, most: how many others
//                         stand round it. extras: up to so many more people, in run.extras, whom the closing
//                         is about first (closing.staffIds): out of sight from the first picture to the end
//                         of the scene, for a scene that shows them somewhere else. stay: they are in sight
//                         until the scene hides them. run.hide(r) and
//                         run.show(r) do the same for anybody on the way. trod: where else the star or the
//                         prop will be, from the piece's middle, so the others keep off it and out from
//                         behind it. air: metres the others keep from the star, where that is more than from
//                         each other (APART): two who turn round that near brush each other's hair. wide: how far to either side of its middle the piece hides somebody
//                         behind it, where that is more than WIDE.piece. high: metres from the floor to the top
//                         of whatever the overhead picture has to show, where that is more than it shows anyway
//                Its prepare(run), if it has one, builds what takes a while, unseen, as they walk over;
//                its waiting(run, dt), if it has one, comes every frame from then until it starts.
//                Its close camera is in swoops.js (CLOSING); without one it is seen from overhead.
//   clear, makeWay, busy, sinceStaged: as in million.js
//   burst(p)     confetti at a place
//   -> { sync(state), land(events), update(dt), posed(), keepsOut(r), settle(), reset({ moved }), wanted, showing, active, debug }
//   posed()      once the people have moved: a scene's own posed(run), if it has one, puts what they hold in their hands
//
// `ambitionDone` is the whole signal. The cast walks up while the clock runs, and it stands still from the
// first picture until state.ambition.closing is null again. UI hears window event hitl:ambitionScene
// { phase, id }: 'start', then 'settled' when the last picture stands and its ending may open over the bottom
// of it, then 'end'. 'settled' comes at once, without a scene, when the office has no piece or no room round
// it, when the company has too few people for the scene or too few have a way to their places, when nobody is
// left for its extras, and after LAST_CALL_S when something else has the floor all that time.
// A press on the way goes to the last picture (settle).

import { Vector3 } from 'three';
import { askSwoop, offLine } from './swoop.js';
import { quietMarks } from './emotes.js';

const { sin, cos, tan, hypot, min, max, atan2, exp, abs, PI, SQRT2 } = Math;
export const KIND = 'ambition';
export const GAP_S = 20;          // seconds of play after the last staged scene
export const LAST_CALL_S = 90;    // and how long it waits for the floor
const MEET_S = 16;                // seconds they have to get there; after that it starts over
const WAY_S = 3;                  // the most they wait, all in place, for others to walk out of the picture
const RETRY_S = 2;
const THERE_M = 0.35;             // metres from their place that somebody counts as standing at it
const START_S = 0.4;              // the piece's new look is drawn for the first time meanwhile, and the agents make room for it
const LEAST = 2, MOST = 5;        // how many others stand round it, unless the scene says
const ROOM = 0.24, HALF = 1;      // metres free round a body; the piece's own floor is 2 x 2
const APART = 0.55;               // metres between any two of them
// The layout in metres from the piece's middle: `deep` toward the camera, `side` to its right. Each scene
// says where its star stands and what is beside them (`places`); all of it moves out together where the
// floor is taken. The others stand round it, given in degrees from the camera's side, the best places first,
// each as near as there is room and the last picture sees them.
const OUT = [1, 1.12, 1.25, 1.4];
const CHAIR_R = 0.28;             // metres from a chair's middle to its edge
const DUCK = 0.45;               // metres free round somebody who may flinch or cower
const OTHERS = [84, 104, 66, 126, 150], NEAR = 1.3, FAR = 2.6;
const LENS = { side: 0, deep: 5.2, y: 1.5 }, FOOT = { side: -0.6, deep: 1.9, y: 0.34 };   // where the last picture and the low one are taken from (rocketShot in swoop.js)
const WIDE = { piece: 0.6, body: 0.36, arms: 0.35 };   // what hides somebody behind it, metres either side of its middle; and all of a body, cheering
const GIVES_S = 0.9;              // seconds before the last picture that the furniture in front of it gives way
// How far the whole of it may turn from the player's view: further where the close camera films it, which
// goes round to wherever its front is.
const turned = (...a) => a.map((d) => (d * PI) / 180), TURNS = turned(0, 30, -30, 60, -60), QUARTER = turned(90, -90), ROUND = [...QUARTER, ...turned(120, -120)];
const FILMED_WELL = 3.5;          // the close camera's best answer: nothing tall in the side of any picture, and no low wall before the last
const SIGHT_M = 20;               // how far toward the overhead camera the view is best free
const KEEP = { side: 2.4, front: 5, behind: -1.8 }, AHEAD_M = 0.5;   // nobody else walks in here; how far before it a walker stops
// The overhead shot (momentcam.js), without the close camera: the piece with everybody round it, or the
// piece and the two beside it. An upright window has only the piece and the prop, `right` metres to the
// right of it in the picture. A scene that goes up higher than that has the top of it in there as well.
const OVER_Y = 1, UP = SQRT2 / Math.sqrt(3);   // UP: how much of a height the overhead picture shows
export function overhead(right, high = 0) {
  const box = (dx, w, h) => { const top = max(h / 2, (high - OVER_Y) * UP); return { dx, dy: (top - h / 2) / 2, w, h: h / 2 + top }; };
  const a = min(-0.75, right - 0.45), b = max(0.75, right + 0.45);
  return {
    wide: { y: OVER_Y, across: 5.6, see: [box(0, 3.8, 2.8), box(0.3, 2.6, 2.4)] },
    upright: { y: OVER_Y, across: 3, see: [box((a + b) / 2, b - a, 2.8), box(0, 1.4, 2.4)] },
  };
}
const wrap = (a) => atan2(sin(a), cos(a));
// A place in the layout, on the floor.
export const spotAt = (c, yaw, flip, { side, deep }) => ({ x: c.x + sin(yaw) * deep + cos(yaw) * side * flip, z: c.z + cos(yaw) * deep - sin(yaw) * side * flip });

// The other way about: a camera's place in the room, in the layout.
export const layoutOf = (c, yaw, flip, [x, , z]) => ({ side: (cos(yaw) * (x - c.x) - sin(yaw) * (z - c.z)) * flip, deep: sin(yaw) * (x - c.x) + cos(yaw) * (z - c.z) });

// Whether something at q stands before o in a picture taken from `lens`.
const hides = (q, o, lens, wide = WIDE.body) => hypot(q.side - lens.side, q.deep - lens.deep) < hypot(o.side - lens.side, o.deep - lens.deep)
  && offLine({ x: q.side, z: q.deep }, { x: lens.side, z: lens.deep }, { x: o.side, z: o.deep }) < wide;

// Whether all of somebody at o is between the sides of a wide picture taken from `lens`, where it is known
// what that looks at (`aim`) and how far it shows to either side a metre away (`half`).
const inside = (o, { side, deep, aim, half }) => {
  if (!aim) return true;
  const x = aim.side - side, z = aim.deep - deep, l = hypot(x, z), a = o.side - side, b = o.deep - deep;
  return abs(a * z - b * x) / l + WIDE.arms < ((a * x + b * z) / l) * half;
};
const lensOf = (c, yaw, flip, { pos, look, fov }) => ({ ...layoutOf(c, yaw, flip, pos), ...(look && { aim: layoutOf(c, yaw, flip, look), half: (tan((fov * PI) / 360) * 16) / 9 }) });

// Where the others stand round it, in the layout, once the star and the prop have their places: `at` puts a
// place in the room, and `lenses` are where the last picture is taken from. Fewer than `least` in full view
// are made up with some who aren't. wide: how far to either side the piece hides somebody behind it.
function crowd({ layout, at, free, shows, lenses, least, wide = WIDE.piece }) {
  const taken = [layout.star, layout.back, ...(layout.trod ?? [])].filter(Boolean), others = [];
  const inView = (o) => lenses.every((lens) => inside(o, lens) && !hides({ side: 0, deep: 0 }, o, lens, wide) && !taken.some((q) => hides(q, o, lens) || hides(o, q, lens)) && shows(at(lens), at(o)));
  for (const seen of [true, false]) for (const deg of OTHERS) for (const s of [-1, 1]) {
    if (!seen && others.length >= least) break;
    for (let r = NEAR; r <= FAR + 1e-6; r += 0.1) {
      const o = { side: sin((deg * PI) / 180) * r * s, deep: cos((deg * PI) / 180) * r };
      if (taken.some((q) => hypot(q.side - o.side, q.deep - o.deep) < (q === layout.star ? layout.air ?? APART : APART)) || !free(at(o), ROOM) || (seen && !inView(o))) continue;
      taken.push(o); others.push(o);
      break;
    }
  }
  return others;
}

// The others of a way found by arrange(), placed again for where its close camera really stands: keys end
// with the last picture and how far it drifts. A piece's own width counts only here: which way round is best
// is chosen from a camera whose place is a guess.
export function regroup(c, { yaw, flip, layout, keys }, free, shows = () => true, { least = LEAST, most = MOST, wide } = {}) {
  const at = (o) => spotAt(c, yaw, flip, o);
  return crowd({ layout, at, free, shows, least, wide, lenses: keys.slice(-2).map((k) => lensOf(c, yaw, flip, k)) }).slice(0, most).map(at);
}

// The others of a way found by arrange() who aren't right behind the piece as the overhead camera sees it from
// `yaw`: all of them where too few are left without those.
export function besides(c, { yaw: facing, flip, others }, yaw, { least = LEAST, wide = WIDE.piece } = {}) {
  const at = ({ x, z }) => layoutOf(c, facing, flip, [x, 0, z]), lens = at({ x: c.x + sin(yaw) * SIGHT_M, z: c.z + cos(yaw) * SIGHT_M });
  const seen = others.filter((p) => !hides({ side: 0, deep: 0 }, at(p), lens, wide));
  return seen.length < least ? others : seen;
}

// Who stands where round a piece at c, for a camera at `yaw`: free(p, r) says whether a body of that radius
// fits at p, cost(layout) what a layout has against it, shows(lens, p) whether the last picture's camera
// sees somebody at p past the furniture.
// -> every way there is, the best first: [{ yaw, flip, star, look, prop, others, layout: { star, look, prop, back, button } }];
// prop, back and button only where the scene has them.
export function arrange(c, yaw, free, { places, cost = () => 0, shows = () => true, turns = TURNS }) {
  const ways = [], { star, prop, back = prop, room = ROOM, least = LEAST, most = MOST } = places;
  for (const turn of turns) for (const flip of [1, -1]) {
    const facing = yaw + turn, at = (o) => o && spotAt(c, facing, flip, o);
    const from = (k, o) => o && { side: star.side * k + o.side, deep: star.deep * k + o.deep }, own = { side: 0, deep: 0 };
    const k = OUT.find((k) => free(at(from(k, own)), ROOM) && [prop, back].every((o) => !o || free(at(from(k, o)), room)));
    if (!k) continue;
    const layout = { star: from(k, own), look: from(k, places.look), prop: from(k, prop), back: from(k, back), button: from(k, places.button), trod: places.trod, air: places.air };
    const others = crowd({ layout, at, free, shows, least, lenses: [LENS] });
    if (others.length < least) continue;
    const value = abs(turn) + 2 * (k - 1) - 0.25 * min(most, others.length) + cost({ yaw: facing, flip, layout });
    ways.push({ value, yaw: facing, flip, star: at(layout.star), prop: at(layout.prop), look: at(layout.look), others: others.slice(0, most).map(at), layout });
  }
  return ways.sort((a, b) => a.value - b.value);
}

export function createAmbitionScenes({ office, recs, walkTo, parent, spotlights, scenes, clear, makeWay = () => {}, busy, sinceStaged, getYaw, burst = () => {} }) {
  let run = null, due = null, state = null;
  let search = null;   // under way: { at, view, steps }, the way round the piece at `at` for a camera at `view` (around)
  // Where the piece stands, or null for none.
  const home = () => { const g = office.current?.ambition?.group; return g ? { group: g, x: g.position.x, z: g.position.z, yaw: g.rotation.y } : null; };
  // Moved, rebuilt for a new stage, or gone, since they were called to it.
  const shifted = () => { const h = home(); return h?.group !== run.at.group || hypot(h.x - run.at.x, h.z - run.at.z) > 0.05; };
  const tell = (phase, id) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hitl:ambitionScene', { detail: { phase, id } })); };
  const sceneOf = () => scenes[state?.ambition?.id] ?? null;
  const here = (r) => !!r && !r.hidden && r.mode === 'placed' && !r.staff.remote && !busy(r) && r.staff.mood !== 'away' && r.staff.mood !== 'burnout';

  // Whether a body of radius r at p touches no furniture, chairs included: people walk through where a chair
  // stands, so the floor plan leaves them out.
  function clearOf() {
    const nav = office.nav(), seats = [...office.placed.values()].flatMap((e) => (e.desk?.seat ? [e.desk.seat] : []));
    return (p, r) => !nav.isBlocked(p.x, p.z, r) && seats.every((s) => hypot(s.x - p.x, s.z - p.z) > CHAIR_R + r);
  }
  // How the scene lies round a piece at c now: the best way the close camera can film, or without it the
  // best one for the overhead camera. It is a lot of work, so it stops now and then for the next frame: the
  // generator returns the way, or null for none.
  function* around(c) {
    // The layout goes round the piece itself: only what else is in the way counts.
    const { L } = office.current, sees = askSwoop('sight', { without: c.group }), room = clearOf();
    const free = (p, r) => abs(p.x) < L.W / 2 - r && abs(p.z) < L.D / 2 - r && (abs(p.x - c.x) > HALF + r || abs(p.z - c.z) > HALF + r) && room(p, r);
    // Better where the overhead camera sees the star, what is beside them, and what they do with it: how much
    // of each is behind something, across the width of a body and down to the waist.
    const { id } = state.ambition, { places } = sceneOf(), view = getYaw(), d = [sin(view), cos(view)];
    const unseen = (q) => (!sees ? 0 : [q.layout.star, q.layout.prop, q.layout.button].filter(Boolean).reduce((sum, o) => {
      const p = spotAt(c, q.yaw, q.flip, o), points = [-0.2, 0, 0.2].flatMap((s) => [0.45, 0.75].map((y) => [p.x + d[1] * s, y, p.z - d[0] * s]));
      return sum + points.filter(([x, y, z]) => !sees([x, y, z], [x + d[0] * SIGHT_M, y + SIGHT_M / SQRT2, z + d[1] * SIGHT_M])).length / points.length;
    }, 0));
    // And where nothing stands in the front of the pictures taken from the floor.
    const blocked = (q) => {
      if (!sees) return 0;
      const to = (o, y) => { const p = spotAt(c, q.yaw, q.flip, o); return [p.x, y, p.z]; }, wide = to(LENS, LENS.y), foot = to(FOOT, FOOT.y);
      return [-2.2, -1.2, 0, 1.2, 2.2].filter((side) => !sees(wide, to({ side, deep: 0.4 }, 0.8))).length
        + [-1.5, -0.7, 0, 0.7].filter((side) => !sees(foot, to({ side, deep: 0.4 }, 1.1))).length;
    };
    const shows = (lens, p) => !sees || sees([lens.x, LENS.y, lens.z], [p.x, 0.75, p.z]);
    // The same across the width of a body and down to the waist: all of it but one corner.
    const showsAll = (lens, p) => {
      const far = hypot(p.x - lens.x, p.z - lens.z), x = (p.z - lens.z) / far, z = (lens.x - p.x) / far;
      return !sees || [-0.2, 0, 0.2].flatMap((s) => [0.45, 0.8].map((y) => [p.x + x * s, y, p.z + z * s])).filter((q) => !sees([lens.x, LENS.y, lens.z], q)).length <= 1;
    };
    if (askSwoop(KIND, { id, plan: true })) {
      const ways = arrange(c, view, free, { places, cost: (q) => 0.35 * blocked(q), shows, turns: [...TURNS, ...ROUND] });
      // A flight through a pillar only where no way round the piece has a clear one.
      for (const strict of [true, false]) {
        let best = null;
        for (const q of ways) {
          yield;
          const shot = askSwoop(KIND, { id, plan: true, strict, at: c, yaw: q.yaw, flip: q.flip, layout: q.layout });
          if (shot && !(best?.well >= shot.well)) best = { ...q, ...shot };
          if (best?.well === FILMED_WELL) break;
        }
        if (best) {
          yield;
          const others = regroup(c, best, free, showsAll, places);
          return others.length < (places.least ?? LEAST) ? best : { ...best, others };
        }
      }
    }
    const [best = null] = arrange(c, view, free, { places, cost: (q) => 1.2 * unseen(q), turns: [...TURNS, ...QUARTER] });
    return best && { ...best, others: besides(c, best, view, places) };
  }

  function call(at, spot) {
    const all = [...recs.values()].filter(here);
    const star = all.sort((a, b) => (!!b.staff.founder - !!a.staff.founder) || (a.staff.hiredWeek ?? 0) - (b.staff.hiredWeek ?? 0))[0];
    const scene = sceneOf(), { yaw, flip } = spot, { partner: withPartner, least = LEAST, extras } = scene.places, helped = withPartner ? 1 : 0;
    // With extras, only whoever is left over comes to watch, and whom the closing is about only where there is
    // nobody else.
    const about = (r) => extras > 0 && state.ambition.closing.staffIds.includes(r.id);
    const watch = extras > 0 ? min(spot.others.length, Math.max(least, all.length - 1 - helped - extras)) : spot.others.length;
    const near = all.filter((r) => r !== star).sort((a, b) => about(a) - about(b) || hypot(a.pos.x - at.x, a.pos.z - at.z) - hypot(b.pos.x - at.x, b.pos.z - at.z)).slice(0, watch + helped);
    if (!star || near.length < least + helped) return;
    // Whoever is nearest to where the partner stands.
    const partner = helped ? [...near].sort((a, b) => hypot(a.pos.x - spot.prop.x, a.pos.z - spot.prop.z) - hypot(b.pos.x - spot.prop.x, b.pos.z - spot.prop.z))[0] : null;
    run = {
      id: state.ambition.id, scene, at, yaw, flip, partner, prop: spot.prop, layout: spot.layout, keys: spot.keys, spots: spot.prop ? [spot.prop] : [], star, watchers: near, extras: [], away: new Set(), calls: [], prepared: false, t: 0, ready: 0, phase: 'meet', done: {}, key: null,
      point: (o) => spotAt(at, yaw, flip, o),
      // The turn that faces the camera: the close one, or without it the overhead one, which may look from the side.
      front: yaw,
      // Which way they face from now on: toward a place, or the camera.
      turnTo(r, x, z) { r.temp.faces = x == null ? this.front : atan2(x - r.pos.x, z - r.pos.z); },
      // Partly round to the camera from what they look at.
      openUp(r, k) { r.temp.faces += wrap(this.front - r.temp.faces) * k; },
      // Whether they have the room to duck without going into a desk.
      roomy: (r) => clearOf()(r.pos, DUCK),
      say(r, face, hold) { r.char.express(face, { hold }); },
      beat(name) { for (const r of [star, ...near]) if (r.temp?.moment === KIND) r.temp.stage.beat = name; },
      // Out of the player's sight until they are shown again, or the scene is over. They stay where they are.
      hide(r) { this.away.add(r); r.offstage = true; r.char.root.visible = false; },
      show(r) { this.away.delete(r); r.offstage = false; r.char.root.visible = !r.hidden; },
      burst,
      // Everybody else in the office joins in from where they are.
      cheer() {
        for (const r of recs.values()) {
          if (!here(r) || r.path.length || r.offstage || cast().includes(r)) continue;
          r.char.gesture(r.char.seated ? 'growthclap' : 'growthpump', 2.2);
          r.char.express('delighted', { hold: 3 });
        }
      },
    };
    // They set off one a frame, since finding somebody's way there takes a while.
    const send = (r, q, face, role, target) => {
      run.spots.push(q);
      run.calls.push({ r, go() {
        const goal = { ...q, yaw: atan2(face.x - q.x, face.z - q.z) };
        r.temp = { anim: 'idle', t: 1e6, goal, spot: q, faces: goal.yaw, moment: KIND, stage: { beat: 'meet', role, target } };
        walkTo(r, goal, true);
      } });
    };
    const piece = new Vector3(at.x, 1, at.z);
    send(star, spot.star, spot.look, 'star', spot.prop ? new Vector3(spot.prop.x, 0.85, spot.prop.z) : piece);
    if (partner) send(partner, spot.prop, spot.star, 'partner', new Vector3(spot.star.x, 0.85, spot.star.z));
    // Each to the place nearest them that is left.
    const left = [...spot.others];
    for (const r of near) {
      if (r === partner) continue;
      const q = left.sort((a, b) => hypot(a.x - r.pos.x, a.z - r.pos.z) - hypot(b.x - r.pos.x, b.z - r.pos.z)).shift();
      send(r, q, at, 'watcher', piece);
    }
  }
  const cast = () => (run ? [run.star, ...run.watchers] : []);
  // Everybody in it is still there for it, those who have yet to set off too.
  const still = () => cast().every((r) => recs.get(r.id) === r && (r.temp?.moment === KIND || (run.calls.some((c) => c.r === r) && here(r))));
  // Whether somebody who has set off can't get to their place: a walk to one that is shut off ends as near to
  // it as there is a way.
  const shutOut = (r) => { const end = r.path.at(-1) ?? r.pos; return r.temp?.moment === KIND && hypot(end.x - r.temp.spot.x, end.z - r.temp.spot.z) > THERE_M; };
  // How many people the scene cannot do without.
  const needs = ({ partner, least = LEAST }) => 1 + least + (partner ? 1 : 0);

  // Who there is for the scene's extras now.
  function spare() {
    const about = state.ambition.closing.staffIds, first = (r) => (about.includes(r.id) ? about.indexOf(r.id) : about.length);
    return [...recs.values()].filter((r) => here(r) && !cast().includes(r)).sort((a, b) => first(a) - first(b)).slice(0, run.scene.places.extras ?? 0);
  }
  function begin() {
    const s = run, { x, z } = s.at;
    s.phase = 'play'; s.t = 0;
    s.leaving = new Set([...recs.values()].filter((r) => passing(r) && inShot(r.pos)));
    s.parts = office.stagePiece(true).parts;
    s.extras = spare();
    if (!s.scene.places.stay) for (const r of s.extras) s.hide(r);
    s.scene.start(s);
    // Pressed away on the way, the last picture has the clock and the camera in its turn. Pressed away once
    // more, or let go by the game loop, it stands there without them. With no prop, an upright one has the
    // piece in its middle.
    const prop = s.point(s.layout.back ?? { side: 0, deep: 0 }), right = (prop.x - x) * cos(getYaw()) - (prop.z - z) * sin(getYaw()), above = overhead(right, s.scene.places.high);
    s.right = right;
    const hold = (cut) => { s.key = spotlights.begin(KIND, cut, () => s.scene.beats.settled - min(s.t, s.scene.beats.settled), () => ({ x, z, wide: { x, z, ...above.wide }, upright: { x, z, ...above.upright } }), () => run === s); };
    hold(() => { if (s.phase === 'play') { settle(); hold(null); } });
    for (const r of cast()) { r.temp.keepPos = true; r.temp.tick = (o, dt) => { o.yaw += wrap(o.temp.faces - o.yaw) * (1 - exp(-dt * 9)); return false; }; }
    s.filmed = !!askSwoop(KIND, { id: s.id, at: s.at, yaw: s.yaw, flip: s.flip, layout: s.layout, keys: s.keys, hits: s.scene.hits });
    if (!s.filmed) s.front = getYaw();
    tell('start', s.id);
  }
  // The player's furniture between the close camera's last picture and anybody in it turns see-through, and is
  // whole again when the scene ends.
  function giveWay(s) {
    if (s.cleared || !s.filmed || !s.keys) return;
    s.cleared = true;
    const points = [[s.at.x, 0.5, s.at.z], [s.at.x, 1.5, s.at.z]];
    for (const lens of s.keys.slice(-2)) for (const p of s.spots) {
      const x = p.x - lens.pos[0], z = p.z - lens.pos[2], l = hypot(x, z);
      for (const k of [-WIDE.arms, 0, WIDE.arms]) for (const y of [0.25, 0.8]) points.push([p.x + (z / l) * k, y, p.z - (x / l) * k]);
    }
    office.clearFor(s.keys.slice(-2).map((k) => k.pos), points, s.at.group);
    goAlong(s);
  }
  // Whoever is at furniture that has given way goes with it, those who get there later included.
  function goAlong(s) {
    if (!s.cleared) return;
    for (const r of recs.values()) if (!r.hidden && !r.offstage && !cast().includes(r) && office.gaveWay(r.pos)) s.hide(r);
  }
  // The last picture stands: by itself, or because the player pressed something on the way.
  function settle() {
    const s = run;
    if (!s || s.phase !== 'play') return;
    s.phase = 'settled';
    giveWay(s);
    s.scene.settle(s);
    due = null;
    tell('settled', s.id);
  }
  // The ending is answered, or something took its people away: everybody goes back to what they were doing.
  function leave(again = false) {
    const s = run;
    if (!s) return;
    run = null;
    if (!again) due = null;
    if (s.phase !== 'meet') {
      s.scene.end(s);
      office.clearFor();
      office.stagePiece(false);
      if (s.phase === 'play') tell('settled', s.id);
      tell('end', s.id);
      askSwoop(KIND, { id: s.id, ended: true });
    } else {
      if (s.prepared && s.scene.prepare) s.scene.end(s);
      if (s.parts) office.stagePiece(false);
    }
    spotlights.end(s.key);
    for (const r of [...s.away]) s.show(r);
    for (const r of [s.star, ...s.watchers]) letGo(r);
  }
  function letGo(r) {
    if (r.temp?.moment !== KIND) return;
    r.temp = null;
    r.char.express(null);
    if (r.goal && hypot(r.goal.x - r.pos.x, r.goal.z - r.pos.z) > 0.05) walkTo(r, r.goal);
  }
  // Whoever has no way to their place goes back to work, and it plays without them. -> whether it can.
  function manage() {
    for (const r of cast().filter(shutOut)) {
      if (r === run.star || r === run.partner || cast().length <= needs(run.scene.places)) return false;
      run.watchers = run.watchers.filter((w) => w !== r);
      letGo(r);
    }
    return true;
  }

  // No marks over heads from the scene's first picture until the ending is answered, nor behind an ending
  // that has no scene.
  const quiet = () => quietMarks(!!state?.ambition?.closing && (run ? run.phase !== 'meet' : !due));
  function sync(next) {
    state = next;
    quiet();
  }
  function land(events) {
    if (events?.some((e) => e.type === 'ambitionDone')) due = { t: 0, wait: START_S };
    quiet();
  }
  function update(dt) {
    advance(dt);
    quiet();
  }
  function advance(dt) {
    // The ending opens without a scene.
    const over = () => { due = null; tell('settled', state.ambition.id); };
    if (run) {
      run.t += dt;
      if (run.phase === 'meet' && run.prepared) run.scene.waiting?.(run, dt);
      if (!still() || shifted() || !state?.ambition?.closing) leave(run.phase === 'meet');
      else if (run.phase === 'meet' && !manage()) { leave(); return over(); }
      else if (run.phase !== 'meet') {
        for (const r of run.leaving) if (!r.path.length || !inShot(r.pos)) run.leaving.delete(r);
        run.scene.step(run, dt);
        if (run.cleared) goAlong(run); else if (run.t >= run.keys?.at(-3).t - GIVES_S) giveWay(run);
        if (run.t >= run.scene.beats.settled) settle();
      } else if (run.calls.length) run.calls.shift().go();
      else if (!run.parts) run.parts = office.readyPiece() ?? {};
      else if (!run.prepared) { run.prepared = true; run.scene.prepare?.(run); }
      else if (cast().every((r) => !r.path.length) && clear()) {
        run.ready += dt;
        if (run.ready <= WAY_S && [...recs.values()].some((r) => passing(r) && inShot(r.pos))) return;
        // A scene about people who show up in it, with nobody left who could.
        if (run.scene.places.extras && !spare().length) { leave(); return over(); }
        begin();
      } else if (run.t > MEET_S || (run.t > 0.5 && !clear())) leave(true);
    }
    if (!due || run) { search = null; return; }
    if (!state?.ambition?.closing) { due = null; return; }
    due.t += dt; due.wait -= dt;
    const at = home(), scene = sceneOf(), need = scene && needs(scene.places) + (scene.places.extras ? 1 : 0);
    if (!scene || (office.current && !at) || due.t >= LAST_CALL_S || state.staff.filter((p) => !p.remote).length < need) return over();
    // Nobody is called to where the piece no longer stands, or while something else has the floor.
    if (search && (!clear() || at?.group !== search.at.group || hypot(at.x - search.at.x, at.z - search.at.z) > 0.05 || getYaw() !== search.view)) { search = null; due.wait = 0; }
    if (!search) {
      if (due.wait > 0 || sinceStaged() < GAP_S) return;
      if (!clear()) { makeWay(); return; }
      due.wait = RETRY_S;
      // Looking for the way round takes a while: not before there is somebody to send.
      if (at && [...recs.values()].filter(here).length >= need) search = { at, view: getYaw(), steps: around(at) };
      return;
    }
    const { done, value: spot } = search.steps.next();
    if (!done) return;
    search = null;
    if (spot) call(at, spot); else over();
  }
  function inShot(p) {
    const x = p.x - run.at.x, z = p.z - run.at.z, deep = x * sin(run.yaw) + z * cos(run.yaw);
    return deep > KEEP.behind && deep < KEEP.front && abs(x * cos(run.yaw) - z * sin(run.yaw)) < KEEP.side;
  }
  const passing = (r) => !cast().includes(r) && !r.hidden && r.path.length > 0;
  // Nobody else steps into the picture once the cast is in place; someone walking through it goes on out.
  function keepsOut(r) {
    if (!run || (run.phase === 'meet' && !run.ready) || !passing(r)) return false;
    if (inShot(r.pos)) return run.phase !== 'meet' && !run.leaving.has(r);
    const next = r.path[0], k = min(1, AHEAD_M / (hypot(next.x - r.pos.x, next.z - r.pos.z) || 1));
    return inShot({ x: r.pos.x + (next.x - r.pos.x) * k, z: r.pos.z + (next.z - r.pos.z) * k });
  }
  // moved: the same company in a new office, where a scene still waiting for its place goes on waiting.
  function reset({ moved = false } = {}) {
    leave(run?.phase === 'meet');
    if (!moved) { due = null; state = null; }
    quiet();
  }
  return {
    sync, land, update, keepsOut, settle, reset,
    posed() { if (run && run.phase !== 'meet') run.scene.posed?.(run); },
    dispose() { reset(); for (const s of Object.values(scenes)) s.dispose(); },
    get active() { return !!run; },
    get wanted() { return !!due; },
    // It has the clock: it plays on, whatever opens over it.
    get showing() { return !!run && run.phase !== 'meet'; },
    // Checks: what it is doing, who is in it and where, and the scene itself.
    get cast() { return cast().map((r) => ({ id: r.id, role: r.temp?.stage?.role, x: r.pos.x, z: r.pos.z, hands: r.char.probe().hands })); },
    get scene() { return run?.scene ?? null; },
    get extras() { return run?.extras ?? []; },
    get debug() { const at = home(); return { phase: run?.phase ?? null, t: +(run?.t ?? 0).toFixed(2), waiting: due ? +due.t.toFixed(1) : null, searching: !!search, home: at && { x: at.x, z: at.z }, turn: run ? +wrap(run.yaw - getYaw()).toFixed(2) : null, flip: run?.flip ?? null, filmed: !!run?.filmed, right: run?.right ?? null, lens: run?.keys?.at(-1).pos ?? null, who: cast().map((r) => r.id) }; },
  };
}
