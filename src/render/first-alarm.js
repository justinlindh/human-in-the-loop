// The first of a company's worst incidents that can be filmed, seen from beside whoever sees it first: they
// are at work, their screen turns red, they start back from it, and as the camera leaves the red spreads
// from desk to desk. Then the incident plays as every other one does (incident-scene.js).
//
// The alarm sounds as the screen turns: window hears `hitl:firstAlarm` { phase: 'start' } while the incident's
// events are being drawn, before the sound sees them, and { phase: 'red' } once for each start.
//
// createFirstAlarm({ office, recs, spotlights, calmKind, low, speed }) ->
//   { meet(state), start(state, e, land), update(dt), finish(), forget(), holdsDesk(id), active, calm, at, debug }
//   meet       a game begins or is loaded: one that has had an incident this bad already films none, since it
//              may have been filmed. From then on one that can't be filmed leaves it to the next. One that
//              is filmed is the only one, however soon the player skips it.
//   start      an incident event: true when it is filmed. `land` starts the incident itself: it runs once,
//              as the camera leaves, or at once when the player skips.
//   calmKind   what a desk's screen shows with nothing wrong.
//   holdsDesk  a desk whose screen this scene sets: theirs to the end, the others until they turn.
//   calm       true until the first screen has turned.
//   at         where the red light goes, { x, z }, from then until the incident lands; else null.

import * as THREE from 'three';
import { askSwoop, ALARM as T } from './swoop.js';

export const WORST = 5;            // severity
const HEAD_Y = 1.02;               // metres: a seated person's eyes
const TRIES = 8;                   // people whose desk it tries for a clear shot
const tell = (phase) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hitl:firstAlarm', { detail: { phase } })); };

// Whether an incident this bad has reached the company.
export const hadWorst = (state) => (state?.incidentLog ?? []).some((i) => i.severity >= WORST && !i.caught);

export function createFirstAlarm({ office, recs, spotlights, calmKind, low = () => false, speed = () => 1 }) {
  let run = null, refused = null, hadOne = false;

  function meet(state) { hadOne = hadWorst(state); }

  // Those at their own desk with nothing else on: whoever the outage names first, then the others.
  function watchers(state) {
    const named = state.outage?.responderIds ?? [];
    const free = [];
    for (const r of recs.values()) {
      if (!r.char.seated || r.hidden || r.temp || r.path.length) continue;
      const d = office.current.desks.find((q) => Math.hypot(q.seat.x - r.pos.x, q.seat.z - r.pos.z) < 0.4);
      if (d?.screen && !['off', 'gray'].includes(calmKind(d.id))) free.push({ r, d });
    }
    const rank = ({ r }) => { const k = named.indexOf(r.id); return k < 0 ? named.length : k; };
    return free.sort((a, b) => rank(a) - rank(b)).slice(0, TRIES);
  }

  function start(state, e, land) {
    refused = null;
    const no = (why) => { refused = why; return false; };
    if (run || e.caught || e.severity < WORST) return false;
    if (low()) return no('low quality');
    if (hadOne) return no('not the first');
    if (spotlights.current() || speed() >= 4) return no('busy');
    const people = watchers(state);
    if (!people.length) return no('nobody at a desk');
    const heads = [...recs.values()].filter((o) => !o.hidden).map((o) => ({ who: o, at: o.char.head.getWorldPosition(new THREE.Vector3()) }));
    const stars = people.map(({ r, d }) => ({
      seat: { x: r.pos.x, z: r.pos.z }, screen: new THREE.Box3().setFromObject(d.screen).getCenter(new THREE.Vector3()),
      head: HEAD_Y, facing: r.yaw, heads: heads.filter((h) => h.who !== r).map((h) => h.at),
    }));
    const shot = askSwoop('first_alarm', { stars });
    if (!shot) return no(askSwoop('why', { of: 'first_alarm' }) ?? 'no shot');
    hadOne = true;
    const { r, d } = people[shot.who];
    // The product is down already, so every screen is held as it was until its turn.
    const far = (q) => Math.hypot(q.seat.x - d.seat.x, q.seat.z - d.seat.z);
    const rest = state.outage ? office.current.desks.filter((q) => q !== d && q.screen).sort((a, b) => far(a) - far(b)) : [];
    const most = Math.max(1, ...rest.map(far));
    const reds = new Map([[d.id, T.red], ...rest.map((q) => [q.id, T.spread[0] + (T.spread[1] - T.spread[0]) * (far(q) / most)])]);
    for (const id of reds.keys()) office.setDeskScreen(id, calmKind(id));
    run = { r, d, land, reds, t: 0, landed: false };
    r.temp = { anim: 'typing', t: 60, keepPos: true, moment: 'first_alarm', stage: { beat: 'work', role: 'watcher', target: d.screen } };
    run.key = spotlights.begin('first_alarm', finish, T.seconds, null, () => !!run, true);
    tell('start');
    return true;
  }

  function turnRed(id) {
    run.reds.delete(id);
    office.setDeskScreen(id, 'red');
    if (id === run.d.id) {
      tell('red');
      const { r } = run;
      r.temp.anim = 'recoil';
      r.temp.stage.beat = 'shock';
      r.char.express('shocked', { hold: T.dread - T.red });
      return;
    }
    for (const r of recs.values()) if (r.seat === id && r.char.seated && !r.hidden && !r.temp) r.char.express('shocked', { hold: 1.5 });
  }

  function finish() {
    if (!run) return;
    const { r, key, land, reds } = run;
    for (const id of [...reds.keys()]) turnRed(id);
    if (r.temp?.moment === 'first_alarm') r.temp = null;
    run = null;
    spotlights.end(key);
    land();
  }
  function forget() {
    const key = run?.key;
    if (run?.reds.has(run.d.id)) tell('red');   // nothing goes on waiting for it
    run = null;
    spotlights.end(key);
  }

  function update(dt) {
    if (!run) return;
    run.t += dt;
    for (const [id, at] of [...run.reds]) if (run.t >= at) turnRed(id);
    if (!run.dread && run.t >= T.dread) { run.dread = true; run.r.temp.stage.beat = 'dread'; run.r.char.express('panicked', { hold: 3 }); }
    if (run.t >= T.land) finish();
  }

  return {
    meet, start, update, finish, forget,
    holdsDesk: (id) => !!run && (id === run.d.id || run.reds.has(id)),
    get active() { return !!run; },
    get calm() { return !!run && run.t < T.red; },
    get at() { return run && run.t >= T.red ? { x: run.r.pos.x, z: run.r.pos.z } : null; },
    // Checks: why the last one was not filmed, and who is.
    get refused() { return refused; },
    get debug() { return run ? { t: run.t, who: run.r.id, desk: run.d.id, left: run.reds.size } : null; },
  };
}
