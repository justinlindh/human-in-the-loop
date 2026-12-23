// When a swoop plays (swoop.js holds the camera and its shots, swoop-rules.js how often): the office
// move and the printer smash ask here, and get today's zoom instead whenever the answer is no.
//
// createSwoops({ rig, getOffice, getStaff, getSurroundings, busy }) ->
//   setGame(id)          the game being played, by its seed.
//   beforeMove()         an office move is about to start: null, or { wait }, the seconds the new office
//                        should hold off for the camera.
//   move()               the new office and its furniture are in place: films it, or drops it at once.
//   step(dt, playDt)     true while a swoop draws the frame, with `camera`.
//   spotlight(s)         the spotlight on show, marked holds: true while a swoop films it: the game
//                        clock stops for all of it.
//   cancel()             ends it, as a press would.
// busy() is true while the player is doing something a camera move would interrupt: placing furniture,
// reading a card, looking through someone's eyes. A swoop never starts then, and ends if it begins.

import * as THREE from 'three';
import { createSwoop, setSwoopAsk, moveShot, smashShot, launchShot, againShot, MOVE } from './swoop.js';
import { createSwoopRules } from './swoop-rules.js';
import { solidHits } from './solid-hits.js';

const HANDS_OFF_MS = 4000;   // the player steered the camera this recently: leave it alone
const SEEN_S = 1;            // a swoop that ran this long counts as seen
const TALL = 0.9;           // metres: something this high beside the desks hides them from a low camera
const HAIR = 0.33, HEAD_CLEAR = 0.5;   // a head with its hair, metres; radians off the middle of the picture
const THUMP = 0.022, BLOW = 0.012;   // how hard a landing and a bat knock the camera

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
  let key = null;      // its spotlight
  const swoop = createSwoop({ rig, onEnd });

  const free = () => swoopsOn() && !swoop.active && !busy() && !rig.dragging && performance.now() - rig.lastInput >= HANDS_OFF_MS;

  function onEnd(kind, skipped) {
    const staff = getStaff();
    // Cut as it starts (the Skip that top speed presses by itself), it hasn't been seen. A training
    // scene plays every time, so it counts however soon it is cut.
    if (kind === 'training' || swoop.t >= SEEN_S) rules.played(kind);
    if (kind === 'office_move') { getOffice()?.dropNow(); staff?.spotlights.end(key); key = null; }
    if (kind.startsWith('launch')) staff?.launches.finish();
    // The printer's own zoom is under the swoop; whoever pressed wants the view they had before it.
    if (skipped) staff?.giveViewBack();
    if (kind === 'training') staff?.training.filmed(skipped);
  }

  function beforeMove() {
    moving = free() && rules.want('office_move');
    return moving ? { wait: MOVE.fall } : null;
  }
  function move() {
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
    const keys = moveShot({ hw: L.W / 2 + 0.2, hd: L.D / 2 + 0.2, gy, street, focus: { x: mid('x'), z: mid('z') }, yaw: rig.yaw, ok, sees });
    if (!keys) { moving = false; office.dropNow(); return false; }
    getSurroundings().holdTraffic(MOVE.fall);
    return swoop.play('office_move', keys, { beats: [{ t: MOVE.land, amp: THUMP }] });
  }

  // clear(p, q, extra): nothing in the office stands between two points, or within `extra` metres past q.
  function sight() {
    const { targets, drawn } = getOffice().sightBlockers({ shell: true });
    const ray = new THREE.Raycaster(), from = new THREE.Vector3(), way = new THREE.Vector3();
    return (p, q, extra = 0) => {
      from.set(...p);
      way.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      ray.far = way.length() + extra;
      ray.set(from, way.normalize());
      return !solidHits(ray, targets).some((h) => drawn(h.object));
    };
  }
  // The printer in plain sight, and whoever has the bat, and nothing within a hand's breadth of the lens.
  function smashSight({ c, bat }) {
    const clear = sight();
    return (p) => clear([c.x, 0.45, c.z], p, 0.25) && clear([bat.x, 0.75, bat.z], p, 0.1)
      && [0, 1, 2, 3].every((i) => clear(p, [p[0] + Math.sin(i * 1.571) * 0.2, p[1] + 0.05, p[2] + Math.cos(i * 1.571) * 0.2]));
  }
  // Someone's head between the camera at p and q, near enough to the middle of the picture to fill it.
  const crowded = (heads, p, q) => {
    const way = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]), far = way.length(), to = new THREE.Vector3();
    return heads.some((h) => {
      const d = to.set(h.x - p[0], h.y - p[1], h.z - p[2]).length();
      return d < HAIR + 0.2 || (d < far && to.angleTo(way) - Math.asin(HAIR / d) < HEAD_CLEAR);
    });
  };
  // A moment asks as its camera should leave: null for no, or something true. For a launch that is
  // { side, end }: the side of the desk the camera comes to, 1 for the left arm of whoever sits there
  // and -1 for the right (character.js's arms), and where it is for the cheer. heads: where everyone
  // else's are. launch_again is a later launch's.
  // A training scene brings its own shot (`keys`); with `plan` it only asks whether the camera is
  // free, and with `ended` says it is over. 'sight' is for finding a spot the camera will see,
  // 'filming' is whether some other moment has the camera, and 'filmed' whether one had it too
  // recently for a training scene.
  setSwoopAsk((kind, { c, bat, hits = [], seat, screen, head, facing, heads = [], plan = false, keys: given, ended = false } = {}) => {
    if (kind === 'sight') return sight();
    if (kind === 'filming') return swoop.active && swoop.kind !== 'training';
    if (kind === 'filmed') return !rules.want('training');
    if (kind === 'training' && ended) return swoop.kind === 'training' ? swoop.cancel() : false;
    if (!free()) return null;
    if (kind === 'training') return rules.want(kind) ? plan || swoop.play(kind, given) || null : null;
    if (kind === 'launch' || kind === 'launch_again') {
      if (!rules.want(kind)) return null;
      const clear = sight(), shot = kind === 'launch' ? launchShot : againShot;
      const film = (ok) => shot({ seat, screen, head, facing, yaw: rig.yaw, ok });
      let s = film((p, q) => clear(p, q, -0.15) && !crowded(heads, p, q));
      // The first is worth filming past someone's hair.
      if (!s && kind === 'launch') s = film((p, q) => clear(p, q, -0.15));
      return s && swoop.play(kind, s.keys) ? { side: s.side, end: s.end } : null;
    }
    if (kind !== 'printer_jam' || !rules.want(kind)) return null;
    const keys = smashShot({ c, bat, yaw: rig.yaw, ok: smashSight({ c, bat }) });
    return swoop.play(kind, keys, { beats: hits.map((t) => ({ t, amp: BLOW })), floor: (c.y ?? 0) + 0.12 });
  });

  function step(dt, playDt = dt) {
    rules.tick(playDt);
    if (getStaff()?.spotlights.current?.()) rules.scene();
    if (swoop.active && busy()) swoop.cancel(true);
    if (!swoop.active) return false;
    // The clock holds for the office move as it does for any staged moment, from its first frame.
    if (swoop.kind === 'office_move') key ??= getStaff()?.spotlights.begin('office_move', () => swoop.cancel(true), MOVE.seconds) ?? null;
    return swoop.step(dt);
  }

  return {
    setGame: rules.setGame, beforeMove, move, step,
    cancel: () => swoop.cancel(true),
    // Something big happened that no spotlight shows (an incident).
    scene: rules.scene,
    spotlight: (s) => (s && swoop.active ? { ...s, holds: true } : s),
    dispose() { setSwoopAsk(null); swoop.cancel(true); },
    camera: swoop.camera,
    get active() { return swoop.active; },
    // Checks: what is playing, how far in, and where the camera is.
    get debug() { return swoop.active ? { kind: swoop.kind, t: +swoop.t.toFixed(2), pos: swoop.camera.position.toArray().map((v) => +v.toFixed(2)), fov: +swoop.camera.fov.toFixed(1) } : null; },
  };
}
