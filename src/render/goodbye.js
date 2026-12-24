// The first person to leave after years at the company, filmed from across their empty desk: they walk
// off with a packed box, stop, look back at it, and go. Their screen goes dark behind them.
//
// createGoodbyes({ office, recs, spotlights, walkTo, stepWalker, speed }) ->
//   { meet(state), start(state, e), drives(r), drive(r, dt), keepsOut(r), deskId, update(dt), finish(), forget(), active, debug }
//   meet     a game begins or is loaded: one that has already said goodbye to somebody after this long
//            films nobody else. Asked only then, since the state counts somebody in the week they go.
//   start    a resign event, before the person is gone from recs: true when it is filmed.
//   drives   whether this scene moves someone on their way out; drive does, one frame of it.
//   keepsOut whether someone walking is about to step into the picture: they wait outside it.
//   deskId   the desk whose screen this scene holds, or null.
//   finish   ends it, played out or not: they go on to the door. forget drops it with nobody left to move.

import * as THREE from 'three';
import { askSwoop, offLine, GOODBYE as T } from './swoop.js';

export const VETERAN_WEEKS = 8 * 52;
const SHOWN_OUT = new Set(['fired', 'exposed']);   // nobody looks back fondly from these
const OUT_SPEED = 1;                 // metres a second, on to the door
const NEAR = 1.4, FAR = 3, STEP = 0.32;   // metres along their way out that they may stop at
const APART = 0.75;                  // metres from anyone else there
const CLEAR = 0.7;                   // metres a passer keeps from the line between the camera and them
const EYES = 1.24;                   // metres: a standing person's eyes
const BODY = 0.3;
const ARRIVING = [T.in - 0.15, T.in, T.in + 0.15, T.in + 0.3];   // seconds
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// What the caption says while it plays, by why they go (a resign event's reason; any other is moved_on):
// {name} and {years} are filled in.
export const LINES = {
  moved_on: [
    'After {years} years, {name} is moving on.',
    '{name} is leaving for something new after {years} years here.',
    'It\'s the last day for {name}, after {years} years here.',
  ],
  poached: [
    'After {years} years, {name} is leaving for another company.',
    'Another company hired {name} away, after {years} years here.',
    '{name} took another offer after {years} years here.',
  ],
  burnout: [
    'After {years} years, {name} is burnt out and leaving.',
    '{name} is leaving after {years} years here, burnt out.',
    '{name} is burnt out. After {years} years, this is goodbye.',
  ],
};
const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const inWords = (n) => (n > 99 ? String(n) : n < 20 ? ONES[n] : [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join('-'));
// Which wording is the leaver's own, so the same game always says the same one.
export function goodbyeLine(staff, week, reason) {
  const lines = LINES[reason] ?? LINES.moved_on, pick = [...`${staff.id}${staff.name}`].reduce((k, c) => k + c.charCodeAt(0), 0) % lines.length;
  const says = { name: staff.name, years: inWords(Math.floor((week - staff.hiredWeek) / 52)) };
  return lines[pick].replace(/\{(\w+)\}/g, (_, k) => says[k]);
}

// The point `far` metres along a path from `from`, and the corners passed on the way there.
export function along(from, path, far) {
  const kept = [];
  let at = from, left = far;
  for (const q of path) {
    const d = Math.hypot(q.x - at.x, q.z - at.z);
    if (d >= left) {
      const k = d ? left / d : 0;
      return [...kept, { x: at.x + (q.x - at.x) * k, z: at.z + (q.z - at.z) * k }];
    }
    left -= d; kept.push(q); at = q;
  }
  return null;
}

export function createGoodbyes({ office, recs, spotlights, walkTo, stepWalker, speed = () => 1 }) {
  let run = null, refused = null, hadOne = false;

  // Someone who goes during a tick is counted before the week moves on, and filmed after it: a week less.
  function meet(state) { hadOne = (state?.flags?.longestServedLeft ?? 0) + 1 >= VETERAN_WEEKS; }

  function start(state, e) {
    const r = recs.get(e.staffId);
    refused = null;
    const no = (why) => { refused = why; return false; };
    if (run || !r || e.fired || SHOWN_OUT.has(e.reason) || state.week - (r.staff.hiredWeek ?? state.week) < VETERAN_WEEKS) return false;
    if (hadOne) return no('not the first');
    if (spotlights.current() || state.outage || speed() >= 4) return no('busy');
    const d = office.current.desks.find((q) => Math.hypot(q.seat.x - r.pos.x, q.seat.z - r.pos.z) < 0.4);
    if (!d?.screen || !r.char.seated || r.hidden || r.temp?.moment || r.path.length) return no('away from their desk');
    // Their way out, tried on a copy: nothing about them changes unless it is filmed.
    const { door } = office.current.zones, seat = { x: r.pos.x, z: r.pos.z }, nav = office.nav();
    const copy = { ...r, pos: r.pos.clone(), path: [] };
    walkTo(copy, { x: door.x, z: door.z });
    const others = [...recs.values()].filter((o) => o !== r && !o.hidden);
    const marks = [];
    for (let far = NEAR; far <= FAR; far += STEP) {
      const path = along(seat, copy.path, far), at = path?.at(-1);
      if (!at) break;
      if (Math.hypot(at.x - seat.x, at.z - seat.z) < NEAR * 0.8 || nav.isBlocked(at.x, at.z, BODY)) continue;
      if (others.some((o) => o.pos.distanceTo({ x: at.x, y: o.pos.y, z: at.z }) < APART)) continue;
      // Where they are on the way there while the camera comes in, and from then on.
      marks.push({ ...at, path, far, pass: ARRIVING.map((t) => along(seat, copy.path, (far * t) / T.stop).at(-1)) });
    }
    if (!marks.length) return no('nowhere to stop');
    const screen = new THREE.Box3().setFromObject(d.screen).getCenter(new THREE.Vector3());
    // Where everyone's head is, and where it will be for whoever is about to sit down.
    const heads = others.map((o) => o.char.head);
    for (const o of others) if (o.path.length && o.goal && !o.goal.hidden) heads.push({ x: o.goal.x, y: o.goal.seated ? 1 : EYES, z: o.goal.z });
    const shot = askSwoop('goodbye', { seat, screen, marks, head: EYES, heads });
    if (!shot) return no('no shot');
    const mark = marks[shot.mark];
    r.temp = null;
    walkTo(r, { x: door.x, z: door.z });
    r.path = mark.path.map((q) => ({ ...q }));
    r.speed = mark.far / T.stop;
    r.char.setEmote(null);
    r.char.packBox();
    run = { r, d, screen, mark, lens: shot.lens, seat, t: 0, off: false, dark: false, stopped: false, face: e.reason === 'burnout' ? 'sad' : 'ok' };
    run.key = spotlights.begin('goodbye', finish, T.seconds, () => r.pos, () => !!run, false, goodbyeLine(r.staff, state.week, e.reason));
    return true;
  }

  const drives = (r) => run?.r === r && !run.off;
  function drive(r, dt) {
    if (r.path.length) { stepWalker(r, dt, 'carry'); return; }
    if (!run.stopped) {
      run.stopped = true;
      r.char.lookAt(run.screen, { hold: T.go - run.t });
      r.char.express(run.face, { hold: T.go - run.t });
    }
    r.yaw += turn(r.yaw, Math.atan2(run.seat.x - r.pos.x, run.seat.z - r.pos.z)) * (1 - Math.exp(-dt * 7));
    r.char.setMoveSpeed(0);
    r.char.setAnim('carryhold');
  }
  function setOff() {
    if (run.off) return;
    run.off = true;
    const { r } = run, { door } = office.current.zones;
    walkTo(r, { x: door.x, z: door.z }, false, run.stopped ? null : r.goal);
    r.speed = OUT_SPEED;
    r.exitPath = true;
  }
  function darken() {
    if (run.dark) return;
    run.dark = true;
    office.setDeskScreen(run.d.id, 'off');
  }

  function keepsOut(r) {
    if (!run || r === run.r || !r.path.length) return false;
    const next = r.path[0], d = Math.hypot(next.x - r.pos.x, next.z - r.pos.z) || 1, k = Math.min(1, 0.5 / d);
    const to = { x: r.pos.x + (next.x - r.pos.x) * k, z: r.pos.z + (next.z - r.pos.z) * k };
    const now = offLine(r.pos, run.lens, run.mark), then = offLine(to, run.lens, run.mark);
    // Someone already in the way walks on out of it.
    return now > CLEAR * 0.7 && then < CLEAR && then < now;
  }

  function finish() {
    if (!run) return;
    setOff();
    darken();
    const { key } = run;
    run = null;
    spotlights.end(key);
  }
  function forget() { const key = run?.key; run = null; spotlights.end(key); }

  function update(dt) {
    if (!run) return;
    run.t += dt;
    if (run.t >= T.go) setOff();
    if (run.t >= T.dark) darken();
    if (run.t > T.seconds + 1) finish();
  }

  return {
    meet, start, drives, drive, keepsOut, update, finish, forget,
    get deskId() { return run?.d.id ?? null; }, get active() { return !!run; },
    // Who is being filmed and what they are doing, for the staging probe (moments.js extras).
    get goer() {
      if (!run) return null;
      return { id: `leaver:${run.r.id}`, char: run.r.char, stage: { moment: 'goodbye', beat: run.off ? 'go' : run.stopped ? 'look' : 'walk', role: 'leaver', target: run.d.screen, held: null, source: null } };
    },
    // Checks: why the last veteran to leave was not filmed.
    get refused() { return refused; },
    get debug() { return run ? { t: run.t, who: run.r.id, desk: run.d.id, stopped: run.stopped, off: run.off, dark: run.dark, mark: { x: run.mark.x, z: run.mark.z }, lens: run.lens } : null; },
  };
}
