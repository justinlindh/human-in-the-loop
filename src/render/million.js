// The first month with $1M in income, once a game: a founder walks up with a giant check, another takes
// the other end, and they bounce it between them while the whole office cheers. Afterwards it hangs
// framed on the wall (big-check.js) for the rest of the game.
//
// createMillion({ office, recs, walkTo, parent, spotlights, clear, makeWay, busy, sinceStaged, getYaw, party, banner, burst })
//   clear()      whether nothing else has the floor: no question, card, incident, film or other scene
//   makeWay()    asks an everyday scene that has the floor to end early
//   busy(r)      whether someone is taken by another moment
//   party(text, { rain })  the office's ordinary party, with a banner when there is a text; rain: with confetti
//   banner(text, at, seconds, y, off)  words over a place, left out where they would cover `off`
//   -> { sync(state), land(events), update(dt), posed(), keepsOut(r), reset({ moved }), wanted, active, debug }
//      wanted: from the goal until it has been shown, so nothing everyday should start
//
// The goal `mrr_1m` is the whole signal. The scene waits for a free place; the two of them meet while the
// clock runs, and it stands still only while they show the check. With no free place in LAST_CALL_S the
// office gets the ordinary party. A save already past it has the check on the wall and no scene.

import * as THREE from 'three';
import { pickSpot, spotDebug } from './spots.js';
import { askSwoop } from './swoop.js';
import { createBigCheck, CHECK } from './big-check.js';

const { sin, cos, hypot, min, max, PI, atan2 } = Math;
export const KIND = 'million';
export const GOAL = 'mrr_1m';
export const BANNER = '$1M a month!';
export const GAP_S = 60;          // seconds of play after the last staged scene
export const LATE_S = 60;         // it leaves that gap this long; one that has waited longer comes right after
export const LAST_CALL_S = 120;   // and how long it looks for its place
const MEET_S = 14;                // seconds they have to get there; after that it waits for another try
const WAY_S = 3;                  // the most they wait, both in place, for others to walk out of the picture
const RETRY_S = 2;
const EVENT_S = 3;                // the goal shows as done this long before its event may still come
// Seconds from the clock's stop: the check is in their hands, they set off, the other takes an end,
// everybody cheers, and it is put away.
export const BEATS = { show: 0.1, go: 0.45, share: 1.45, cheer: 2, away: 4.7, end: 5 };
const RUN_UP = 1.3;               // metres they carry it, straight toward the camera
const APART = 0.46;               // metres each of the two stands from the check's middle
const ASIDE = 1.12;               // and where the other one waits
const IN_FRONT = 0.3, GRIP = 0.03;  // the check ahead of their bodies; its top edge over their hands
const ROOM = 0.24, CLEAR_M = 1.1; // what a body needs; nobody walks this close to the line to the camera
const AHEAD_M = 0.5;              // how far before it a walker stops
// The shot for an upright window (momentcam.js): the check from side to side with both faces over it, or
// with little room the check alone.
const UPRIGHT = { y: 0.6, across: 2.3, see: [{ dx: 0, dy: 0.1, w: 1.8, h: 1.4 }, { dx: 0, dy: -0.15, w: CHECK.w, h: CHECK.h }] };
// And for a wide one: the check about a third of the picture, the faces and the banner over them.
const WIDE = { y: 0.6, across: 4.3, see: [{ dx: 0, dy: 0.2, w: 2, h: 1.4 }, { dx: 0, dy: 0.1, w: 1.8, h: 1.2 }] };
const BANNER_Y = 1.6;      // metres up: just over their heads
const PILLAR = 1.6;        // half the width on screen the two and the check need free of a see-through column
const SIGHT_M = 20;             // how far toward the overhead camera the view has to be free (it looks down isometrically)
const wrap = (a) => atan2(sin(a), cos(a));
const ease = (x) => { const k = min(1, max(0, x)); return k * k * (3 - 2 * k); };
const lessMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export function createMillion({ office, recs, walkTo, parent, spotlights, clear, makeWay = () => {}, busy, sinceStaged, getYaw, party, banner, burst = () => {} }) {
  const check = createBigCheck({ office });
  let run = null, due = null, state = null, seen = null, guess = 0, pop = false;

  const here = (r) => !!r && !r.hidden && r.mode === 'placed' && !r.staff.remote && !busy(r) && r.staff.mood !== 'away' && r.staff.mood !== 'burnout';
  // The founders; whoever has been here longest stands in for one who isn't there.
  function pair() {
    const all = [...recs.values()].filter(here).sort((a, b) => (!!b.staff.founder - !!a.staff.founder) || (a.staff.hiredWeek ?? 0) - (b.staff.hiredWeek ?? 0));
    return all.length >= 2 ? all.slice(0, 2) : null;
  }

  // Open floor for the walk and the two of them, that the camera sees, nearest the middle and them.
  function place([a, b]) {
    const { L } = office.current, nav = office.nav(), yaw = getYaw(), d = [sin(yaw), cos(yaw)], rt = [cos(yaw), -sin(yaw)];
    const at = (c, side, deep) => ({ x: c.x + d[0] * deep + rt[0] * side, z: c.z + d[1] * deep + rt[1] * side });
    const sees = askSwoop('sight'), spots = [];
    for (let x = -L.W / 2 + 1; x <= L.W / 2 - 1; x += 0.5) for (let z = -L.D / 2 + 1; z <= L.D / 2 - 1; z += 0.5) spots.push({ x, z });
    const sitting = [...recs.values()].filter((r) => !r.hidden && r.char.seated);
    const free = (c, run) => {
      for (let deep = -run; deep <= 0.55; deep += 0.3) for (const side of [-0.75, -0.4, 0, 0.4, 0.75]) {
        const q = at(c, side, deep);
        if (nav.isBlocked(q.x, q.z, ROOM) || sitting.some((r) => hypot(r.pos.x - q.x, r.pos.z - q.z) < 0.6)) return false;
      }
      return !nav.isBlocked(...Object.values(at(c, ASIDE, 0)), ROOM) || !nav.isBlocked(...Object.values(at(c, -ASIDE, 0)), ROOM);
    };
    // A column between them and the camera turns see-through, so a sight line passes it, but it still lies over them.
    const pillared = (q) => (office.current.columns ?? []).some((c) => {
      const x = c.x - q.x, z = c.z - q.z, deep = x * d[0] + z * d[1];
      return deep > -q.walk && deep < c.h * Math.SQRT2 + 1 && Math.abs(x * rt[0] + z * rt[1]) < PILLAR;
    });
    const checks = {
      room: (q) => free(q, q.walk),
      column: (q) => !pillared(q),
      seen: (q) => !sees || [-0.7, -0.35, 0, 0.35, 0.7].every((side) => [0.08, 0.4, 0.8].every((y) => { const p = at(q, side, IN_FRONT); return sees([p.x, y, p.z], [p.x + d[0] * SIGHT_M, y + SIGHT_M / Math.SQRT2, p.z + d[1] * SIGHT_M]); })),
    };
    const far = (r, q) => hypot(r.pos.x - q.x, r.pos.z - q.z);
    const score = (q) => hypot(q.x, q.z) + 0.25 * (far(a, q) + far(b, q));
    const spot = pickSpot({ x: 0, z: 0 }, {
      candidates: [RUN_UP, 0.4].flatMap((walk) => spots.map((q) => ({ ...q, walk, score: score(q) + (walk < RUN_UP ? 40 : 0) }))),
      needs: ['room', 'column', 'seen'], checks, score: (q) => q.score, debug: spotDebug(office), moment: KIND,
    });
    if (!spot) return null;
    // The other one waits on the side they come from.
    const sides = [1, -1].filter((s) => { const q = at(spot, s * ASIDE, 0); return !nav.isBlocked(q.x, q.z, ROOM); })
      .sort((p, q) => far(b, at(spot, p * ASIDE, 0)) - far(b, at(spot, q * ASIDE, 0)));
    const side = sides[0];
    return { yaw, d, rt, side, at: spot, start: { ...at(spot, 0, -spot.walk), yaw }, mid: { x: spot.x, z: spot.z }, wait: { ...at(spot, side * ASIDE, 0), yaw: wrap(yaw - side * PI / 2 * 0.8) }, ends: [at(spot, -side * APART, 0), at(spot, side * APART, 0)] };
  }

  function call() {
    const people = pair();
    if (!people) return false;
    const view = place(people);
    if (!view) return false;
    const [a, b] = people;
    run = { a, b, view, t: 0, ready: 0, phase: 'meet', key: null, held: null };
    for (const [r, goal, role] of [[a, view.start, 'carrier'], [b, view.wait, 'partner']]) {
      r.temp = { anim: 'idle', t: 1e6, goal, moment: KIND, stage: { beat: 'meet', role } };
      walkTo(r, goal, true);
    }
    return true;
  }
  const people = () => (run ? [run.a, run.b] : []);
  const still = () => people().every((r) => recs.get(r.id) === r && r.temp?.moment === KIND);

  function begin() {
    const s = run;
    s.phase = 'show'; s.t = 0;
    s.leaving = new Set([...recs.values()].filter((r) => passing(r) && inShot(r.pos)));
    s.held = check.held(state.companyName ?? 'Our Company');
    s.held.scale.setScalar(0.001);
    parent.add(s.held);
    for (const r of people()) r.temp.stage.held = s.held;
    s.key = spotlights.begin(KIND, () => finish(), () => BEATS.end - (run?.t ?? BEATS.end), () => ({ ...s.view.mid, upright: { ...s.view.mid, ...UPRIGHT }, wide: { ...s.view.mid, ...WIDE } }), () => run === s);
    for (const r of people()) { r.temp.keepPos = true; r.temp.tick = (o, dt) => stand(o, dt); r.char.express('delighted', { hold: BEATS.end }); }
    s.a.temp.anim = 'holdcheck';
    beat('show');
  }
  const beat = (name) => { for (const r of people()) if (r.temp?.moment === KIND) r.temp.stage.beat = name; };
  const once = (key, at, fn) => { if (!run[key] && run.t >= at) { run[key] = true; fn(); } };

  // Where the two of them are, `t` seconds in.
  function stand(r, dt) {
    const s = run;
    if (!s || s.phase !== 'show') return false;
    const { view: v, t } = s, { go, share } = BEATS, mine = r === s.a;
    const k = ease((t - go) / (share - go)), side = ease((t - share + 0.2) / 0.45);
    const from = mine ? v.start : v.wait, to = mine ? v.mid : v.wait, end = v.ends[mine ? 0 : 1];
    const x = from.x + (to.x - from.x) * k, z = from.z + (to.z - from.z) * k;
    r.pos.x = x + (end.x - x) * side; r.pos.z = z + (end.z - z) * side;
    const yaw = mine || t > share - 0.25 ? v.yaw : v.wait.yaw;
    r.yaw += wrap(yaw - r.yaw) * (1 - Math.exp(-dt * 12));
    return false;
  }
  // The check is in their hands wherever their arms are this frame.
  function posed() {
    const s = run;
    if (!s?.held) return;
    const { view: v, t } = s, shared = ease((t - BEATS.share) / 0.25), [a, b] = [s.a, s.b].map((r) => r.char.probe().hands);
    const top = (h) => (h[0].y + h[1].y) / 2;
    const y = top(a) + (top(b) - top(a)) * shared / 2 + GRIP - CHECK.h / 2;
    const x = s.a.pos.x + (v.mid.x - s.a.pos.x) * shared, z = s.a.pos.z + (v.mid.z - s.a.pos.z) * shared;
    // It slants from one pair of hands to the other, and its low corner stays off the floor.
    const slant = atan2(v.side * (top(b) - top(a)), 2 * APART) * shared;
    const lowest = (CHECK.h * cos(slant) + CHECK.w * Math.abs(sin(slant))) / 2 + 0.01;
    s.held.position.set(x + sin(v.yaw) * IN_FRONT, max(lowest, y), z + cos(v.yaw) * IN_FRONT);
    s.held.rotation.set(0, v.yaw, slant);
    const inHand = ease((t - BEATS.show) / 0.25) * (1 - ease((t - BEATS.away) / (BEATS.end - BEATS.away)));
    s.held.scale.setScalar(max(0.001, inHand));
  }

  function show() {
    const s = run, moving = s.t >= BEATS.go && s.t < BEATS.share + 0.25;
    for (const r of s.leaving) if (!r.path.length || !inShot(r.pos)) s.leaving.delete(r);
    if (s.t < BEATS.cheer) {
      s.a.temp.anim = moving ? 'holdcheckwalk' : 'holdcheck';
      s.b.temp.anim = s.t < BEATS.share - 0.2 ? 'growthclap' : moving ? 'holdcheckwalk' : 'holdcheck';
    }
    once('shared', BEATS.share, () => beat('hold'));
    once('cheered', BEATS.cheer, () => {
      s.a.temp.anim = s.b.temp.anim = 'bouncecheck';
      beat('cheer');
      banner(BANNER, s.view.mid, BEATS.end - BEATS.cheer, BANNER_Y, s.held.userData.face);   // gone before the camera leaves
      party(null, { rain: !lessMotion?.matches });
      if (!lessMotion?.matches) for (const side of [-1, 1]) burst({ x: s.view.mid.x + s.view.rt[0] * side * 1.2 - s.view.d[0] * 0.5, z: s.view.mid.z + s.view.rt[1] * side * 1.2 - s.view.d[1] * 0.5 });
    });
    if (s.t >= BEATS.end) finish();
  }

  // Over, or the player pressed: the check goes up on the wall.
  function finish(again = false) {
    const s = run;
    if (!s) return;
    run = null;
    s.held?.removeFromParent();
    if (!again) { due = null; pop = true; }
    spotlights.end(s.key);
    for (const r of [s.a, s.b]) {
      if (r.temp?.moment !== KIND) continue;
      r.temp = null;
      if (r.goal && hypot(r.goal.x - r.pos.x, r.goal.z - r.pos.z) > 0.05) walkTo(r, r.goal);
    }
  }

  function sync(next) {
    const done = !!next?.goals?.[GOAL]?.done;
    // Done from one look to the next: its event is on its way, and the check waits for the scene.
    if (next === state && seen === false && done && !due) guess = EVENT_S;
    if (next !== state) { state = next; guess = 0; pop = false; }
    seen = done;
  }
  function land(events) {
    if (events?.some((e) => e.type === 'goal' && e.goalId === GOAL)) { due = { t: 0, wait: 0 }; guess = 0; }
  }
  function update(dt) {
    guess = max(0, guess - dt);
    if (run) {
      run.t += dt;
      if (!still()) finish(run.phase === 'meet');
      else if (run.phase === 'show') show();
      else if (people().every((r) => !r.path.length) && clear()) {
        run.ready += dt;
        if (run.ready > WAY_S || ![...recs.values()].some((r) => passing(r) && inShot(r.pos))) begin();
      }
      else if (run.t > MEET_S || (run.t > 0.5 && !clear())) finish(true);
    }
    if (due && !run) {
      due.t += dt; due.wait -= dt;
      if (due.t >= LAST_CALL_S) { due = null; pop = true; party(BANNER); }
      else if (due.wait <= 0 && sinceStaged() >= (due.t < LATE_S ? GAP_S : 0)) {
        if (!clear()) makeWay();
        else { due.wait = RETRY_S; if (office.current) call(); }
      }
    }
    check.wall(state?.companyName ?? 'Our Company', !!seen && !due && !run && !guess, { pop, dt });
    if (check.hung) pop = false;   // only the first time: in a new office, or under a new name, it is simply there
  }
  // Between the camera and them, or right at their sides.
  function inShot(p) {
    const { d, rt, mid } = run.view, x = p.x - mid.x, z = p.z - mid.z, deep = x * d[0] + z * d[1];
    return deep > -0.2 && deep < 4 && Math.abs(x * rt[0] + z * rt[1]) < CLEAR_M;
  }
  const passing = (r) => r !== run.a && r !== run.b && !r.hidden && r.path.length > 0;
  // Nobody steps into the picture once the two are in place. Someone walking through it goes on out, but
  // while the check is up nobody in it sets off: the party would bring them in front of it.
  function keepsOut(r) {
    if (!run || (run.phase !== 'show' && !run.ready) || !passing(r)) return false;
    if (inShot(r.pos)) return run.phase === 'show' && !run.leaving.has(r);
    const next = r.path[0], k = min(1, AHEAD_M / (hypot(next.x - r.pos.x, next.z - r.pos.z) || 1));
    return inShot({ x: r.pos.x + (next.x - r.pos.x) * k, z: r.pos.z + (next.z - r.pos.z) * k });
  }
  // moved: the same company in a new office, where a scene still waiting for its place goes on waiting.
  function reset({ moved = false } = {}) {
    finish(run?.phase !== 'show');
    if (!moved) { due = null; state = null; seen = null; guess = 0; pop = false; }
    check.wall('', false);
  }
  function dispose() { reset(); check.dispose(); }
  return {
    sync, land, update, posed, keepsOut, reset, dispose,
    get active() { return !!run; },
    get wanted() { return !!due; },
    // Checks: what it is doing, where the check is, and where the two stand and have their hands.
    get cast() { return people().map((r) => ({ id: r.id, x: r.pos.x, z: r.pos.z, hands: r.char.probe().hands })); },
    get debug() { return { phase: run?.phase ?? null, t: +(run?.t ?? 0).toFixed(2), waiting: due ? +due.t.toFixed(1) : null, who: run ? [run.a.id, run.b.id] : null, spot: run?.view.mid ?? null, walk: run?.view.at.walk ?? null, held: run?.held ?? null, hung: check.hung }; },
  };
}
