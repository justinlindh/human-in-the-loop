// When a swoop plays (swoop.js holds the camera and its shots, swoop-rules.js how often): the office
// move and the printer smash ask here, and get today's zoom instead whenever the answer is no.
//
// createSwoops({ rig, getOffice, getStaff, getSurroundings, busy }) ->
//   setGame(id)          the game being played, by its seed.
//   beforeMove()         an office move is about to start: null, or { wait, back }, the seconds the new
//                        office should hold off for the camera, and whether that comes from the far side.
//   move(theirs)         the new office and its furniture are in place: films it, or drops it at once.
//                        theirs: the ids of the desks somebody has, who will be sitting there.
//   step(dt, playDt)     true while a swoop draws the frame, with `camera`.
//   spotlight(s)         the spotlight on show, marked holds: true while a swoop films it: the game
//                        clock stops for all of it.
//   ending(state)        the run is over: films it, and stays on the wide view behind the score until
//                        endingOver() (Keep playing) or cancel().
//   cancel()             ends it, as a press would.
//
// The end of a run announces itself, for the score screen and the sound: window event hitl:ending
//   { phase: 'start', won, reason, face, leave, wide }   seconds from now to the beats below; face and
//                                                        leave are null with nobody to film
//   { phase: 'face' }              beside them, and they have turned to the camera
//   { phase: 'leave' }             it starts back
//   { phase: 'wide', skipped }     the whole view, or the player pressed: always once after a start
//   { phase: 'end' }               the player has the camera again
// busy() is true while the player is doing something a camera move would interrupt: placing furniture,
// reading a card, looking through someone's eyes. A swoop never starts then, and ends if it begins.
// busy(closing, cardWaits): with cardWaits an open question doesn't count, since its card waits for the shot.

import * as THREE from 'three';
import { createSwoop, setSwoopAsk, stretches, moveShot, smashShot, launchShot, againShot, goodbyeShot, alarmShot, y2kShot, offLine, endShot, rocketShot, heartShot, trustShot, treeShot, MOVE, SMASH, GOODBYE, RESTS_S, ALARM, ENDING, Y2K } from './swoop.js';
import { ROCKET_SHOT as ROCKET, HEART_SHOT as HEART, TRUST_SHOT as TRUST, TREE_SHOT as TREE } from './ambition-beats.js';
import { createSwoopRules } from './swoop-rules.js';
import { showMarks } from './emotes.js';
import { solidTester } from './solid-hits.js';

const HANDS_OFF_MS = 4000;   // the player steered the camera this recently: leave it alone
const SEEN_S = 1;            // a swoop that ran this long counts as seen
const TALL = 0.9;           // metres: something this high beside the desks hides them from a low camera
const HAIR = 0.33, HEAD_CLEAR = 0.5;   // a head with its hair, metres; radians off the middle of the picture
const SITS_Y = 1;            // metres up: the middle of the head of somebody at a desk
const BESIDE = 1.6, IN_FRONT = 0.12;   // a head nearer the lens than this fills the picture, metres; one this near the line, radians, is in the way
const ROUND = 6;             // metres round a desk whose furniture can hide a goodbye there
const PILLAR = 0.45;         // metres from the middle of a pillar that a clear line keeps
const FLIGHT = Array.from({ length: Math.round((GOODBYE.seconds + RESTS_S) * 30) + 1 }, (_, i) => i / 30);   // seconds into a goodbye
const FLY_TOP = 5;           // metres up: over everything in an office
const LENS_R = 0.09;         // metres round the lens that must be clear as it flies: nearer, a thing fills the picture
const LENS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];   // its middle and round it, in shares of that
const BEND = 0.015;         // metres a stretch of the way may bend and count as straight
// Whether something close fills the picture: lines this many metres long through it, and how many of them may be stopped.
const NEAR = { m: 2.5, across: [-0.9, -0.55, -0.2, 0.2, 0.55, 0.9], up: [-0.8, -0.3, 0.3, 0.8], most: 4 };
const LEAVES = 1;            // metres from the middle of a plant, or of anything but a desk, to the lens
const GLARE = 1.5;           // metres: another desk's screen this near the lens is a block of light in the picture
const IN_VIEW = 0.85;        // radians off the middle: the edge of the picture, and half a screen more
const OTHERS = 3;            // how many people it tries for the end of a run when no founder is at a desk
const MARKS = [6, 9];       // metres up: under the first the marks over people's heads are hidden, over the second they show
const GROUND_S = 0.5;        // seconds the ground past the board takes to come in while the camera is at a desk
const STRIP = { x: 0.84, z: 0.66 };   // where the rocket's cable starts, from its middle (`cable_strip` in its model)
// The closing scene of each ambition (ambition-scene.js): when the last picture stands and how long the way
// home takes, and its shot, from { at, yaw, flip, layout, ok, fly }.
const CLOSING = {
  craft: { times: HEART, shot: heartShot },
  trust: { times: TRUST, shot: trustShot },
  growth: {
    times: ROCKET,
    shot: ({ at, ...o }) => {
      const sin = Math.sin(at.yaw), cos = Math.cos(at.yaw);
      return rocketShot({ at, strip: { x: at.x + cos * STRIP.x + sin * STRIP.z, z: at.z + cos * STRIP.z - sin * STRIP.x }, ...o });
    },
  },
  people: { times: TREE, shot: treeShot },
};
const THUMP = 0.022, BLOW = 0.012, JOLT = 0.01;   // how hard a landing, a bat and an alarm knock the camera

// The player's settings (hitl:cameraSettings): swoops on or off; without that setting, off for anyone
// who turned the moment camera off or asked for less motion.
let wanted = null;
let momentCamera = true;
if (typeof window !== 'undefined') {
  window.addEventListener('hitl:cameraSettings', (e) => {
    wanted = e.detail?.swoops ?? null;
    momentCamera = e.detail?.momentCamera !== false;
  });
}
const lessMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const swoopsOn = () => wanted ?? (momentCamera && !lessMotion?.matches);

export function createSwoops({ rig, getOffice, getStaff, getSurroundings, busy = () => false }) {
  const rules = createSwoopRules();
  let moving = false;  // an office move is being filmed
  let way = null;      // what the last shot's flight passes through: 'clear', 'pillars' or 'through' (clearest)
  let key = null;      // its spotlight
  let watched = null;  // the wall the team watches for the last seconds of 1999, and the way it faces
  let beats = [];      // what the end of the run has still to announce: [{ t, phase }]
  let ground = null;   // how much of the ground past the board shows `t` seconds in: it fades while nobody can see it, or slowly
  const swoop = createSwoop({ rig, onEnd, onSettle: (kind, skipped) => { if (kind === 'ending') wide(skipped); else getStaff()?.ambition.settle(); } });
  const tell = (detail) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hitl:ending', { detail })); };
  let waited = false;  // the score screen has yet to hear 'wide'
  function wide(skipped) {
    if (!waited) return;
    waited = false; beats = [];
    tell({ phase: 'wide', skipped });
  }

  // steered: whether the player has just moved the view themselves counts against it.
  const taken = (closing = false, cardWaits = false, steered = true) => (!swoopsOn() ? 'camera off' : swoop.active ? `filming ${swoop.kind}` : busy(closing, cardWaits) ? 'player busy'
    : rig.dragging || (steered && performance.now() - rig.lastInput < HANDS_OFF_MS) ? 'player steering' : null);
  const free = (...how) => !taken(...how);
  const HOW = (kind) => [kind === 'growth_scene', kind === 'first_alarm', kind !== 'y2k'];   // how each kind of shot asks taken()

  // skipped: false when it ran its course, 'press' when the player ended it, true when something else did.
  function onEnd(kind, skipped) {
    const staff = getStaff();
    showMarks(1);
    // The run is over: nothing after it is held back by it, and no moment's zoom is under it.
    if (kind === 'ending') { getSurroundings().reach(null); wide(true); tell({ phase: 'end' }); return; }
    // Its last picture stays without the camera too, until the player has answered.
    if (kind === 'ambition') { staff?.ambition.settle(); return; }
    // Cut as it starts (the Skip that top speed presses by itself), it hasn't been seen. A training
    // scene plays every time, so it counts however soon it is cut.
    if (kind === 'training' || swoop.t >= SEEN_S) rules.played(kind);
    if (kind === 'office_move') { getOffice()?.dropNow(); staff?.spotlights.end(key); key = null; }
    if (kind.startsWith('launch')) staff?.launches.finish();
    if (kind === 'goodbye') staff?.goodbyes.finish();
    if (kind === 'first_alarm') staff?.firstAlarm.finish();
    // The countdown and the printer's scene go on after their shot, unless a press ended the shot: Skip is
    // out of sight during it, so the press does what Skip does.
    if (skipped === 'press' && (kind === 'y2k' || kind === 'printer_jam')) staff?.endSpotlight();
    // The printer's own zoom is under the swoop; whoever pressed wants the view they had before it.
    if (skipped) staff?.giveViewBack();
    if (kind === 'training') staff?.training.filmed(skipped);
    if (kind === 'growth_scene') staff?.growthScenes.filmed(skipped);
  }

  function beforeMove() {
    moving = free() && rules.want('office_move');
    return moving ? { wait: MOVE.fall, back: Math.cos(rig.yaw) < 0 } : null;
  }
  function move(theirs = new Set()) {
    if (!moving) return false;
    const office = getOffice(), { L, columns } = office.current, { gy, street } = getSurroundings().exterior();
    const placed = [...office.placed.values()];
    // The middle of the desks with the most desks round them.
    const seats = placed.map((e) => e.desk?.seat).filter(Boolean);
    const crowd = seats.map((s) => seats.filter((o) => Math.hypot(o.x - s.x, o.z - s.z) < 2.5)).sort((a, b) => b.length - a.length)[0] ?? [{ x: 0, z: 0 }];
    const mid = (k) => crowd.reduce((n, s) => n + s[k], 0) / crowd.length;
    const apart = (list, r) => (p) => list.every((q) => Math.hypot(q.x - p[0], q.z - p[2]) > r);
    const box = new THREE.Box3(), items = placed.filter((e) => e.target);
    const tall = items.filter((e) => !e.desk && box.setFromObject(e.obj).max.y - box.min.y > TALL);
    const inside = apart(items.map((e) => e.target), 0.7), pillars = apart(columns ?? [], 0.9);
    const ok = (p) => pillars(p) && inside(p), sees = apart([...tall.map((e) => e.target), ...(columns ?? [])], 0.75);
    const heads = [...office.placed].filter(([id, e]) => theirs.has(id) && e.desk?.seat).map(([, e]) => e.desk.seat);
    const nearest = (p) => Math.min(...heads.map((q) => Math.hypot(q.x - p[0], SITS_Y - p[1], q.z - p[2])));
    const keys = clearest((fly) => moveShot({ hw: L.W / 2 + 0.2, hd: L.D / 2 + 0.2, gy, street, focus: { x: mid('x'), z: mid('z') }, yaw: rig.yaw, ok, sees, nearest, fly }), sight());
    if (!keys) { moving = false; office.dropNow(); return false; }
    getSurroundings().holdTraffic(MOVE.fall);
    return swoop.play('office_move', keys, { beats: [{ t: MOVE.land, amp: THUMP }] });
  }

  // The run is over: back from a founder at their desk to the whole office and the skyline. It plays at
  // any speed and however lately the player moved the camera.
  function ending(state) {
    if (!swoopsOn() || !getOffice()?.current) return false;
    swoop.cancel();
    const staff = getStaff(), { L, desks } = getOffice().current, clear = sight();
    const people = state.staff.map((s) => ({ s, char: staff.charOf(s.id) })).filter((q) => q.char?.root.visible)
      .map((q) => ({ ...q, head: q.char.head.getWorldPosition(new THREE.Vector3()), ball: headBall(q.char.head) }));
    const screens = desks.filter((d) => d.screen).map((d) => ({ d, at: new THREE.Box3().setFromObject(d.screen).getCenter(new THREE.Vector3()) }));
    const still = people.map((q) => ({ ...q, walk: staff.walkOf(q.s.id) })).filter((q) => !q.walk.path.length);
    const sat = still.filter((q) => q.char.seated).map((q) => ({ ...q, by: screens.find(({ d }) => Math.hypot(d.seat.x - q.head.x, d.seat.z - q.head.z) < 0.6) })).filter((q) => q.by)
      .map((q) => ({ ...q, seat: q.by.d.seat, screen: q.by.at }));
    // On their feet, as when the whole company is round a broken rack: filmed from behind them, where
    // the room is, as they turn from it.
    const up = still.filter((q) => !q.char.seated && (!q.walk.temp || q.walk.temp.moment === 'respond')).map((q) => {
      const { x, z } = q.walk.at, yaw = q.char.root.rotation.y;
      return { ...q, seat: { x, z }, screen: { x: x - Math.sin(yaw) * 0.6, y: 0.9, z: z - Math.cos(yaw) * 0.6 } };
    });
    // A founder; with none of them there, whoever has been here longest.
    const first = (list) => {
      const founders = list.filter((q) => q.s.founder);
      return founders.length ? founders : list.sort((a, b) => (a.s.hiredWeek ?? 0) - (b.s.hiredWeek ?? 0)).slice(0, OTHERS);
    };
    let stars = first(sat);
    const others = (i) => people.filter((o) => o.s !== stars[i].s).map((o) => o.ball);
    // Another desk's screen, its lit side to the lens, close by and in the picture.
    const dazzled = (p, q, i) => screens.some(({ d, at }) => {
      const x = at.x - p[0], y = at.y - p[1], z = at.z - p[2], far = Math.hypot(x, y, z);
      if (d === stars[i].by?.d || far > GLARE || (d.seat.x - at.x) * -x + (d.seat.z - at.z) * -z < 0) return false;
      const lx = q[0] - p[0], ly = q[1] - p[1], lz = q[2] - p[2];
      return (x * lx + y * ly + z * lz) / (far * Math.hypot(lx, ly, lz)) > Math.cos(IN_VIEW);
    });
    const film = () => {
      const heads = stars.map((_, i) => others(i)), ok = remember((p, q, i) => !crowded(heads[i], p, q) && clear(p, q, -0.15));
      const shot = (fly) => endShot({
        W: L.W, D: L.D, yaw: rig.yaw,
        desks: stars.map(({ seat, screen, head }) => ({ seat, screen, head: head.y })),
        ok, plain: (p, q, i) => !dazzled(p, q, i), fly,
      });
      return clearest((fly) => { const s = shot(fly); return s.who < 0 ? null : s; }, clear) ?? shot();
    };
    let { keys, who } = film();
    if (who < 0 && up.length) { stars = first(up); ({ keys, who } = film()); }
    if (!swoop.play('ending', keys, { settle: ENDING.wide })) return false;
    // In beside a desk the camera sees none of it; with nobody to film it stays up, and it comes in slowly.
    ground = who >= 0 ? (t) => (t - ENDING.in) / GROUND_S : (t) => t / ENDING.in;
    getSurroundings().reach(0);
    const { won = false, reason = null } = state.gameOver ?? {};
    if (who >= 0) staff.faceCamera(stars[who].s.id, new THREE.Vector3(...keys.find((k) => k.t === ENDING.in).pos), won ? 'beaming' : 'worried', ENDING.rise, [ENDING.in, ENDING.leave]);
    const [face, leave] = who >= 0 ? [ENDING.in, ENDING.leave] : [null, null];
    beats = who >= 0 ? [{ t: face, phase: 'face' }, { t: leave, phase: 'leave' }] : [];
    waited = true;
    tell({ phase: 'start', won, reason, face, leave, wide: ENDING.wide });
    return true;
  }
  // The score is put away and the company carries on.
  function endingOver() {
    if (swoop.kind !== 'ending') return;
    ground = (t) => 1 - t / ENDING.home;
    if (!swoop.home(ENDING.home)) swoop.cancel();
  }

  // clear(p, q, extra, rough): nothing in the office stands between two points, or within `extra` metres
  // past q. rough: a quick guess, for rating many places (solidTester).
  // near: only the furniture round that point, without the walls, for a search that asks often.
  // pillars: false looks through the pillars. without: a piece of furniture that doesn't count.
  function sight(near = null, pillars = true, without = null) {
    const { targets: every, drawn } = getOffice().sightBlockers({ shell: !near, pillars, plates: true }), all = without ? every.filter((o) => o !== without) : every;
    // The signs on people's desks are one mesh, wherever the desks are.
    const targets = near ? all.filter((o) => o.name === 'nameplates' || Math.hypot(o.position.x - near.x, o.position.z - near.z) < ROUND) : all;
    const ray = new THREE.Raycaster(), from = new THREE.Vector3(), way = new THREE.Vector3();
    const asks = (meets) => {
      const clear = (p, q, extra = 0, rough = false) => {
        from.set(...p);
        way.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        ray.far = way.length() + extra;
        ray.set(from, way.normalize());
        return !meets(ray, rough);
      };
      // For many questions that stay within `m` metres of a point (solidTester).
      clear.around = (p, m) => asks(meets.around(from.set(...p), m));
      return clear;
    };
    return asks(solidTester(targets, drawn));
  }
  // fly(keys, from, to): the camera touches nothing on that stretch of a shot, in seconds (all of it by
  // default). clear() is a sight(); floor as swoop.play has it. The way is taken as the few straight
  // lines it is nearly made of, each tested through the middle of the lens and at its edges. What is
  // between the two sides of a cut isn't on it.
  function flight(clear, floor = -Infinity) {
    const flies = leg(clear, floor);
    return (keys, from = 0, to = keys.at(-1).t) => stretches(keys, from, to).every(([a, b]) => flies(keys, a, b));
  }
  function leg(clear, floor) {
    return (keys, from, to) => {
      const n = Math.max(1, Math.ceil((to - from) * 30));
      const way = swoop.along(keys, Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n)).map(({ pos: [x, y, z] }) => [x, Math.max(floor, y), z]);
      const straight = (a, b) => {
        const [x, y, z] = way[a], dx = way[b][0] - x, dy = way[b][1] - y, dz = way[b][2] - z, l2 = dx * dx + dy * dy + dz * dz || 1;
        for (let i = a + 1; i < b; i++) {
          const px = way[i][0] - x, py = way[i][1] - y, pz = way[i][2] - z, k = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / l2));
          if ((px - dx * k) ** 2 + (py - dy * k) ** 2 + (pz - dz * k) ** 2 > BEND * BEND) return false;
        }
        return true;
      };
      const legs = [];
      for (let a = 0; a < way.length - 1;) {
        let b = a + 1;
        if (Math.min(way[a][1], way[b][1]) < FLY_TOP) {
          while (b < way.length - 1 && way[b + 1][1] < FLY_TOP && straight(a, b + 1)) b++;
          const l = Math.hypot(...way[a].map((v, j) => v - way[b][j])), d = way[a].map((v, j) => (way[b][j] - v) / l), h = Math.hypot(d[0], d[2]);
          // Across the way it flies: level, and square to that.
          const e = h > 1e-3 ? [d[2] / h, 0, -d[0] / h] : [1, 0, 0], u = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
          if (l > 1e-4) legs.push({ a: way[a], b: way[b], e, u });
        }
        a = b;
      }
      return LENS.every(([x, y]) => legs.every(({ a, b, e, u }) => {
        const [p, q] = [a, b].map((v) => v.map((w, j) => Math.max(j === 1 ? floor : -Infinity, w + (e[j] * x + u[j] * y) * LENS_R)));
        return clear(p, q);
      }));
    };
  }
  // The same for a shot that comes in low between furniture: on the way nothing right before the lens fills
  // much of the picture either, not for a single frame.
  function openFlight(clear) {
    const flies = flight(clear);
    const open = ({ x, y, z, lens, pos }) => {
      if (pos[1] > FLY_TOP) return true;
      const dx = x - pos[0], dy = y - pos[1], dz = z - pos[2], l = Math.hypot(dx, dy, dz), flat = Math.hypot(dx, dz) || 1, wide = lens * swoop.camera.aspect;
      const f = [dx / l, dy / l, dz / l], r = [-dz / flat, 0, dx / flat], u = [-f[1] * (dx / flat), flat / l, -f[1] * (dz / flat)];
      const by = clear.around(pos, NEAR.m * Math.hypot(1, wide, lens));
      let shut = 0;
      for (const v of NEAR.up) for (const w of NEAR.across) {
        const way = f.map((c, j) => c + r[j] * w * wide + u[j] * v * lens);
        // As far as the floor, when that is nearer.
        const far = Math.min(NEAR.m, way[1] < 0 ? (pos[1] - 0.1) / -way[1] : Infinity);
        if (!by(pos, pos.map((c, j) => c + way[j] * far)) && ++shut > NEAR.most) return false;
      }
      return true;
    };
    return (keys, from = 0, to = keys.at(-1).t) => flies(keys, from, to) && stretches(keys, from, to).every(([a, b]) => {
      const n = Math.max(1, Math.ceil((b - a) * 60));
      return swoop.along(keys, Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n)).every(open);
    });
  }
  // The shot film(fly) finds that touches nothing; failing that, one that only passes through pillars,
  // which clear away for it (office.js fadeColumns); failing that, whatever stops at a clear spot. Which
  // of the three it was is counted for the checks.
  function clearest(film, clear, floor) {
    const flights = [flight(clear, floor), () => flight(sight(null, false), floor), () => true];
    for (const [i, fly] of flights.entries()) {
      const s = film(i === 1 ? fly() : fly);
      if (s) { way = ['clear', 'pillars', 'through'][i]; return s; }
    }
    return null;
  }
  // The same answers without asking again: a search tries the same places for every way there.
  const remember = (fn) => {
    const known = new Map();
    return (...args) => {
      const key = args.join();
      if (!known.has(key)) known.set(key, fn(...args));
      return known.get(key);
    };
  };
  // The printer in plain sight, and whoever has the bat, and nothing within a hand's breadth of the lens.
  function smashSight({ c, bat }) {
    const clear = sight();
    return (p) => clear([c.x, 0.45, c.z], p, 0.25) && clear([bat.x, 0.75, bat.z], p, 0.1)
      && [0, 1, 2, 3].every((i) => clear(p, [p[0] + Math.sin(i * 1.571) * 0.2, p[1] + 0.05, p[2] + Math.cos(i * 1.571) * 0.2]));
  }
  // Someone's head between the camera at p and q, near enough to the middle of the picture to fill it.
  // A head is its middle, and `r` when its size is known (headBall).
  const crowded = (heads, p, q, apart = HEAD_CLEAR) => {
    const way = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]), far = way.length(), to = new THREE.Vector3();
    return heads.some(({ x, y, z, r = HAIR }) => {
      const d = to.set(x - p[0], y - p[1], z - p[2]).length();
      return d < r + 0.2 || (d < far && to.angleTo(way) - Math.asin(r / d) < apart);
    });
  };
  // A head with its hair and hat, as a ball.
  const headBox = new THREE.Box3(), headSize = new THREE.Vector3();
  const headBall = (head) => {
    head.updateWorldMatrix(true, false);
    const { x, y, z } = headBox.setFromObject(head, true).getCenter(new THREE.Vector3());
    headBox.getSize(headSize);
    return { x, y, z, r: Math.max(headSize.x, headSize.y, headSize.z) / 2 };
  };
  // A moment asks as its camera should leave: null for no, or something true. For a launch that is
  // { side, end }: the side of the desk the camera comes to, 1 for the left arm of whoever sits there
  // and -1 for the right (character.js's arms), and where it is for the cheer. heads: where everyone
  // else's are. launch_again is a later launch's. For a goodbye it is { mark, lens, rests }: which of
  // `marks` they stop at to look back, where the camera stands, and the extra seconds it stays on what
  // they leave behind (`thing`, a point); its heads are models or points. For the
  // printer it is { lens }, where the camera stands; `watchers` is where those who carried it will stand.
  // A training scene, a career path and a legend bring their own shot (`keys`); the last two ask as a
  // menu closes, which doesn't hold them off; with `plan` they, and a goodbye, only ask whether the
  // camera is free, the last seconds of 1999 whether it may come seconds later, and with `ended` they say
  // it is over. The last seconds of 1999 have everybody lined up for the camera, which comes however lately
  // the player turned the view. 'sight' is for finding a spot the camera will see (`without`: past that
  // piece of furniture), 'flight' for whether a stretch of a scene's own `keys` is clear (`sees`: by a 'sight' it already has), and 'filming' is whether some other moment has the camera. The closing scene of an
  // ambition (`id`) asks with `plan` whether it may be filmed at all, and with a `layout` too, how well that one
  // can be: { well, keys }, well from 1 to 3.5, the best, or null for not at all; `strict` asks for a way that
  // doesn't pass through a pillar either. `at` is where the piece stands: { group, x, z, yaw }. It hands the
  // keys back when it starts, and they are flown if the way is still clear.
  // For the first of the worst incidents it is { who }: which of `stars` it films. 'why' is what keeps the
  // camera from a shot `of` a kind before any place is tried, or null. `sooner` is the rules' (swoop-rules.js).
  setSwoopAsk((kind, { id, c, bat, watchers = [], hits = [], seat, screen, head, facing, heads = [], marks = [], thing = null, stars = [], clock, rotY, row, plan = false, strict = false, keys: given, ended = false, at = null, yaw = 0, flip = 1, layout, without = null, of = null, sooner = null, sees = null } = {}) => {
    if (kind === 'sight') return sight(null, true, without);
    if (kind === 'flight') return openFlight(sees ?? sight());
    if (kind === 'filming') return swoop.active && swoop.kind !== 'training';
    if (kind === 'why') return taken(...HOW(of)) ?? rules.why(of, sooner);
    const own = kind === 'training' || kind === 'growth_scene';
    if (own && ended) return swoop.kind === kind ? swoop.cancel() : false;
    if (kind === 'ambition') {
      const scene = CLOSING[id];
      if (ended) return swoop.kind === kind && ((scene && swoop.home(scene.times.home)) || swoop.cancel());
      if (!scene || !(plan ? swoopsOn() : free(false, false, false)) || !rules.want(kind)) return null;
      if (plan && !layout) return true;
      // The piece is what it looks at, so it is only in the way of the flight.
      const clear = sight(), past = sight(null, true, at.group), ok = remember((p, q) => past(p, q, -0.25));
      // Outside a back wall the panelling that stays when the wall is cut away covers people's legs in the last
      // picture: from in front of it where that is as tidy.
      const { L } = getOffice().current, before = (p) => p[0] > -L.W / 2 && p[2] > -L.D / 2, clean = (s) => s.keys.slice(-3).every((k) => before(k.pos));
      const film = (fly, may = ok) => scene.shot({ at, yaw, flip, layout, ok: may, fly });
      if (plan) {
        const best = (may) => (strict ? film(flight(clear), may) : clearest((fly) => film(fly, may), clear));
        let s = best(ok);
        if (s && !clean(s)) { const inner = best((p, q) => before(p) && ok(p, q)); if (inner?.tidy >= s.tidy) s = inner; }
        return s && { well: 1 + s.tidy + (clean(s) ? 0.5 : 0), keys: s.keys };
      }
      const kept = given && flight(clear)(given, 0, scene.times.settle);
      if (kept) way = 'clear';
      const s = kept ? { keys: given } : clearest(film, clear);
      return s && swoop.play(kind, s.keys, { settle: scene.times.settle, beats: hits.map(([t, amp]) => ({ t, amp: amp * JOLT })) }) ? {} : null;
    }
    if (kind === 'y2k' && plan) return swoopsOn() && rules.want(kind);
    if (!free(...HOW(kind))) return null;
    if (own) return rules.want(kind, sooner) ? plan || swoop.play(kind, given) || null : null;
    if (kind === 'launch' || kind === 'launch_again') {
      if (!rules.want(kind)) return null;
      const clear = sight(), shot = kind === 'launch' ? launchShot : againShot;
      const seen = remember((p, q) => clear(p, q, -0.15)), film = (ok) => clearest((fly) => shot({ seat, screen, head, facing, yaw: rig.yaw, ok, fly }), clear);
      let s = film((p, q) => !crowded(heads, p, q) && seen(p, q));
      // The first is worth filming past someone's hair.
      if (!s && kind === 'launch') s = film(seen);
      return s && swoop.play(kind, s.keys) ? { side: s.side, end: s.end } : null;
    }
    if (kind === 'first_alarm') {
      if (!rules.want(kind)) return null;
      const clear = sight(), ok = remember((p, q, i) => !crowded(stars[i].heads, p, q) && clear(p, q, -0.15));
      const s = clearest((fly) => alarmShot({ stars, yaw: rig.yaw, ok, fly }), clear);
      return s && swoop.play(kind, s.keys, { beats: [{ t: ALARM.red, amp: JOLT }] }) ? { who: s.who } : null;
    }
    if (kind === 'y2k') {
      if (!rules.want(kind)) return null;
      const clear = sight(), { L } = getOffice().current;
      const inside = (p) => Math.abs(p[0]) < L.W / 2 - 0.2 && Math.abs(p[2]) < L.D / 2 - 0.2;
      const ok = remember((p, q) => inside(p) && !crowded(heads, p, p) && clear(p, q, -0.2));
      const s = clearest((fly) => y2kShot({ clock, rotY, row, head, yaw: rig.yaw, ok, fly }), clear);
      watched = { wall: clock.wall, in: new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY)) };
      return s && swoop.play(kind, s.keys) ? { side: s.side } : null;
    }
    if (kind === 'goodbye') {
      if (!rules.want(kind)) return null;
      if (plan) return true;
      const { L, columns } = getOffice().current, clear = sight(seat), balls = heads.map((h) => (h.isObject3D ? headBall(h) : h));
      const things = [...getOffice().placed.values()].filter((e) => e.target && !e.desk).map((e) => e.target);
      const inside = (p) => Math.abs(p[0]) < L.W / 2 - 0.25 && Math.abs(p[2]) < L.D / 2 - 0.25 && things.every((t) => Math.hypot(t.x - p[0], t.z - p[2]) > LEAVES);
      const pillar = (p, q) => (columns ?? []).some((c) => offLine(c, { x: p[0], z: p[2] }, { x: q[0], z: q[2] }) < PILLAR);
      // Down past the pillars and back up: from above their tops, the way between two frames is a line.
      const whole = flight(sight());
      const fly = (keys) => {
        const at = swoop.along(keys, FLIGHT).map((f) => f.pos);
        return !(columns ?? []).some((c) => at.some((p, i) => i && Math.min(p[1], at[i - 1][1]) < (c.h ?? 3) && offLine(c, { x: p[0], z: p[2] }, { x: at[i - 1][0], z: at[i - 1][2] }) < PILLAR)) && whole(keys);
      };
      const seen = (p, q, slack) => !pillar(p, q) && clear(p, q, -slack);
      const film = (full) => goodbyeShot({
        seat, screen, marks, head, thing, yaw: rig.yaw, fly,
        ok: (p, q, slack) => inside(p) && !full(balls, p, q) && seen(p, q, slack),
        gap: (p, q, slack) => inside(p) && !crowded(balls, p, q, IN_FRONT) && seen(p, q, slack),
      });
      // With nobody else near the middle of the picture; in a full row of desks, with nobody in the way.
      const s = film(crowded) ?? film((all, p, q) => crowded(all.filter((b) => Math.hypot(b.x - p[0], b.y - p[1], b.z - p[2]) < BESIDE), p, q) || crowded(all, p, q, IN_FRONT));
      return s && swoop.play(kind, s.keys) ? { mark: s.mark, lens: s.lens, rests: s.rests } : null;
    }
    if (kind !== 'printer_jam' || !rules.want(kind)) return null;
    const floor = (c.y ?? 0) + 0.12, ok = remember(smashSight({ c, bat }));
    const keys = clearest((fly) => smashShot({ c, bat, watchers, yaw: rig.yaw, aspect: swoop.camera.aspect, ok, fly }), sight(), floor);
    return swoop.play(kind, keys, { beats: hits.map((t) => ({ t, amp: BLOW })), floor }) ? { lens: keys.find((k) => k.t === SMASH.in + SMASH.hold).pos } : null;
  });

  // playDt: 0 while the game is paused. Midnight waits for the player to come back, and its camera with it.
  function step(dt, playDt = dt) {
    rules.tick(playDt);
    const staged = getStaff()?.spotlights.current?.();
    if (staged) rules.scene(staged.kind);
    // A question can come up in the week the run ends: it waits behind the score, so the ending plays on.
    // An incident can bring its question with it: that waits for the close-up too.
    // The ending of an ambition opens over its last picture.
    if (swoop.active && swoop.kind !== 'ending' && swoop.kind !== 'ambition' && busy(false, swoop.kind === 'first_alarm')) swoop.cancel(true);
    if (!swoop.active) return false;
    // The clock holds for the office move as it does for any staged moment, from its first frame.
    if (swoop.kind === 'office_move') key ??= getStaff()?.spotlights.begin('office_move', () => swoop.cancel(true), MOVE.seconds) ?? null;
    const film = swoop.kind;
    if (film === 'y2k' && dt > 0) swoop.hold(playDt === 0);
    if (!swoop.step(swoop.held ? 0 : dt)) return false;
    if (film === 'ending') {
      while (beats.length && swoop.t >= beats[0].t) tell({ phase: beats.shift().phase });
      getSurroundings().reach(Math.min(1, Math.max(0, ground(swoop.t))));
    }
    showMarks(Math.min(1, Math.max(0, (swoop.camera.position.y - MARKS[0]) / (MARKS[1] - MARKS[0]))));
    return true;
  }

  return {
    setGame: rules.setGame, beforeMove, move, ending, endingOver, step,
    cancel: () => swoop.cancel(true),
    get kind() { return swoop.kind; },
    // Something big happened that no spotlight shows (an incident).
    scene: () => rules.scene(),
    spotlight: (s) => (s && swoop.active ? { ...s, holds: true } : s),
    dispose() { setSwoopAsk(null); swoop.cancel(true); },
    camera: swoop.camera,
    get active() { return swoop.active; },
    // Waiting in the middle of a shot for the game to go on.
    get held() { return swoop.held; },
    // The wall with the clock on it while the camera is down at it, though the player's view cuts it
    // away: from when the camera is in front of it, until it turns to look from behind it again.
    get facing() {
      if (swoop.kind !== 'y2k' || swoop.t < Y2K.in) return null;
      const look = swoop.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      return swoop.t < Y2K.leave || look.dot(watched.in) < 0.2 ? watched.wall : null;
    },
    // How fast the camera flies, 0 to 1, and whether it flies right by a column, which then clears away
    // (office.js fadeColumns).
    get pace() { return swoop.pace; },
    passing(x, z, h) { return swoop.passing(x, z, h); },
    // Checks: what is playing, what its flight passes through (clearest), how far in, and where the camera is.
    get debug() { return swoop.active ? { kind: swoop.kind, way, t: +swoop.t.toFixed(2), pos: swoop.camera.position.toArray().map((v) => +v.toFixed(2)), fov: +swoop.camera.fov.toFixed(1) } : null; },
  };
}
