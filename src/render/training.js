// Training as a moment (#2252): they wave and go with a bag, come back in a graduate's cap, and what
// they learned goes up beside them, one number at a time, the biggest last.
//
// createTraining({ recs, office, walkTo, parent, spotlights, momentCam, getYaw, aspect, spotNear, standNear, burst, sinceStaged }) ->
//   (leftOn(deskId) is what somebody who left has left on that desk, as an object, or null: props.js)
//   leaving(r, from, go)  off to a course or a conference, from their place `from`: they wave with the
//                       bag, then go() sends them to the door.
//   turnBack(r)         back before they were out of the door: they go out, and come in again.
//   enters(r)           back through the door: the bag in hand and the cap on.
//   keepsOut(r)         whether someone walking is about to step between the camera and the scene, or
//                       somebody waving goodbye.
//   hushes(r)           whether someone is too close to a small card to start a line now.
//   land(events, state) takes this tick's trainingLanded events, and returns the events the rest of the
//                       office still reacts to: a person's landing covers their separate growth events.
//   covers(id, week)    whether a card of their own tells that person's growth that week. Anyone else on a
//                       card has only their numbers there.
//   atDesk(staff)       whether they are at their desk for a workshop, or for the card at the end of it.
//   keeps(staff)        whether they are at a workshop or their card is still to come: nothing calls them away.
//   filmed(skipped)     the camera move ended, by itself or because the player pressed something.
//   update(dt), setSpeed(k)
//   reset({ moved })    ends what is under way; moved: into a new office, where the rest still plays.
//
// Nothing here opens while another moment is being filmed (swoops.js): it waits its turn, and the
// biggest news goes first. For a while after one the camera stays out: a breakthrough or a legend waits
// for it, at their desk with the cap on and the bag beside them, and smaller news shows its card
// meanwhile. An ordinary small card opens only a while after the last card, and never while something
// waits: anyone back then just walks in, and their growth is told the usual way.
//
// A workshop is a week at their own desk (#2580): a book in both hands, more on the desk and a mark over
// their head. At the end they get up, face the camera and cheer beside the small card. It is never filmed.
//
// The scene owns the beats and ui owns the card: window event hitl:trainingCard { phase, size, ... }
// (open, stat, breakthrough, idea, others, means, skip, close). As they land, phase 'due' { ids } names
// who the card is about, whose ordinary notices it stands in for: anyone else on it has only their numbers
// there, or is only counted, and keeps theirs. Its sounds are hitl:training events.

import { Euler, Quaternion, Vector3 } from 'three';
import { WEEK_SECONDS } from '../pacing.js';
import { askSwoop } from './swoop.js';
import { swoopsOn } from './swoops.js';
import { CARD_GAP_S, MEDIUM, mustSee, news, pickLeads, sceneBeats, sceneSize } from './training-beats.js';
import { bagLowest, openBook, putOnCap, travelBag, turnPages } from './training-props.js';

const { sin, cos, hypot, atan2 } = Math;
const WAVE_S = 1.4;                         // the goodbye itself, between setting the bag down and lifting it
const REACH_S = 0.28, SLIDE_S = 0.2;        // bending down to the bag, and from there to its place or their hand
const RISE_S = 0.2;                         // upright again with it before they go
const BAG_AT = { across: 0.33, ahead: 0.06, up: 0.3 };   // where it stands beside them
const FLOOR_Y = 0.016;                      // where it stands: on top of a desk's mat, if there is one
const lifted = new Vector3();
const PUSH = { from: 2.85, to: 2.25 };       // metres from the camera to them, before and after the pause
const ASIDE = 0.54;                         // they stand this far left of the middle; the card has the right
const WAY_IN = [1.5, 5, 14];                // metres back along the camera's way in that are checked
const LENS = 38;
const TOSS_V = 2.75, TOSS_G = 6.4;          // the cap goes up and comes down
const HURRY_S = 9;                          // away for less than this many seconds of real time: no wave, straight out
const OUTSIDE_S = 0.7;                      // out of the door, before they are back
const ASIDE_M = 0.85;                       // people keep this far from the line the camera looks along
const WIDE = 0.62;                          // half the picture's width, per metre from the camera
const BEHIND_M = 1.7;                       // and nobody walks in this close behind them
const WAVE_FRONT_M = 2.2, WAVE_SIDE_M = 0.6;   // walkers wait outside this strip, toward the camera from someone waving goodbye
const WAVE_EDGE_M = 0.4;                    // someone this far off the strip's middle hardly hides them, so they can wait there
const WAVE_ROOM_M = 0.65;                   // and nobody walks this close to them, from any side
const GATHER_S = 9;                        // nobody waits longer than this for someone to reach their place
const LAST_CALL_S = 120;                    // a breakthrough that never gets the camera plays small after this
const COMING_S = 2;                         // someone who has just landed is through the door by now
const READ_S = 0.7;                        // a small card's last line has been up this long: it was read
const COVERED = new Set(['levelUp', 'promoted', 'traitEarned', 'skillTrained']);
const HUSH_M = 5, HUSH_S = 3;               // nobody this close starts a line beside a small card, which waits this long for one under way
const SWIVEL = 1.1;                        // radians a chair turns to the camera for the cheer after a workshop

export function createTraining({ recs, office, walkTo, parent, spotlights = null, momentCam = null, getYaw, aspect = () => 16 / 9, spotNear = () => null, standNear = () => null, burst = () => {}, sinceStaged = () => Infinity, speaking = () => false, busy = () => false, leftOn = () => null }) {
  let run = null;                 // the reveal under way
  let speed = 1;
  let asked = null;               // how the last scene's size was settled, for checks
  // Landings nobody has seen yet: { lead, others, more, firstSenior, t, desk: a workshop, cut: its card came down unread }
  const waiting = [];
  let sinceCard = Infinity;       // seconds of play since the last card closed
  const books = new Map();        // person id -> { r, book, t }: at a workshop, reading
  const props = new Map();        // person id -> { bag, cap }
  const covered = new Map();      // person id -> their last landing: { week, program, card: the card is about them }
  const goers = new Map();        // person id -> { r, p, go, t, waited, yaw }
  const turning = new Map();      // person id -> { r, t }, seconds outside so far

  const send = (name, detail) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(name, { detail })); };
  const sound = (s, name, more = {}) => send('hitl:training', { sound: name, ...more, ...(s.size === 'full' ? { full: true } : {}) });
  const card = (s, phase, more = {}) => {
    if (phase === 'close' || phase === 'skip') sinceCard = 0;
    send('hitl:trainingCard', { phase, size: s.size, ...more });
  };

  function takeProps(r) {
    const p = props.get(r.id);
    if (!p) return;
    r.char.setHeld(null);
    p.bag.removeFromParent();
    p.cap?.removeFromParent();
    props.delete(r.id);
  }

  // Somewhere close to face the camera, seen as well as the furniture allows (moments.js wavingSpot).
  const near = (r) => spotNear(r) ?? office.nav().freePoint(r.pos.x, r.pos.z);
  // The bag goes between the hand and the floor by their feet, on the side of the hand that
  // carries it: the camera's right. It is let go or taken where it is, and slides the rest of the way in SLIDE_S.
  function moveBag(p, change, to, turn) {
    const { bag, r } = p;
    r.char.root.updateWorldMatrix(true, true);
    bag.updateWorldMatrix(true, false);
    const was = bag.parent ? bag.matrixWorld.clone() : null;
    change();
    if (was) {
      bag.parent.updateWorldMatrix(true, false);
      was.premultiply(bag.parent.matrixWorld.clone().invert()).decompose(bag.position, bag.quaternion, bag.scale);
      bag.scale.setScalar(1);
    }
    p.slide = { t: was ? 0 : SLIDE_S, from: bag.position.clone(), turned: bag.quaternion.clone(), to, turn: new Quaternion().setFromEuler(new Euler(0, turn, 0)) };
    slideBag(p, 0);
  }
  function slideBag(p, dt) {
    const s = p.slide;
    if (!s) return;
    s.t += dt;
    const k = Math.min(1, s.t / SLIDE_S), e = k * k * (3 - 2 * k);
    p.bag.position.lerpVectors(s.from, s.to, e);
    p.at = p.bag.position.clone();
    p.bag.quaternion.slerpQuaternions(s.turned, s.turn, e);
    if (k === 1) p.slide = null;
  }
  // A hand that bends lower than the bag is tall doesn't push it into the floor: it stands there, and
  // hangs from the hand again once that is high enough. `at` is its place without that.
  function keepAboveFloor({ bag, at }) {
    if (!bag.parent) return;
    bag.position.copy(at);
    bag.updateWorldMatrix(true, false);
    const lift = FLOOR_Y - bagLowest(bag);
    if (lift <= 0) return;
    lifted.setFromMatrixPosition(bag.matrixWorld).y += lift;
    bag.position.copy(bag.parent.worldToLocal(lifted));
  }
  function placeBag(p, spot, yaw) {
    const d = [sin(yaw), cos(yaw)], rt = [cos(yaw), -sin(yaw)], { across, ahead, up } = BAG_AT;
    moveBag(p, () => { p.r.char.setHeld(null); parent.add(p.bag); },
      new Vector3(spot.x + rt[0] * across + d[0] * ahead, up, spot.z + rt[1] * across + d[1] * ahead), yaw - 0.3);
  }
  function pickUp(p) {
    moveBag(p, () => { p.bag.removeFromParent(); p.r.char.setHeld(p.bag); }, new Vector3(), 0);
  }
  // They bend for it: down to the floor or back up, then `done`. Someone called away meanwhile has it in hand.
  function bend(p, move, done) {
    const mine = p.r.temp;
    mine.anim = 'reachbag';
    p.bending = { t: 0, mine, move, done };
  }
  function stepBend(p, dt) {
    const b = p.bending;
    if (!b) return;
    if (p.r.temp !== b.mine) { p.bending = null; if (p.bag.parent === parent) pickUp(p); return; }
    b.t += dt;
    if (b.move && b.t >= REACH_S) { b.move(); b.move = null; }
    if (b.t < REACH_S + SLIDE_S) return;
    p.bending = null;
    b.mine.anim = 'idle';
    b.done?.();
  }
  const setDown = (p, spot, yaw, done) => bend(p, () => placeBag(p, spot, yaw), done);
  const lift = (p, done) => bend(p, () => pickUp(p), done);

  function leaving(r, from, go) {
    if (goers.has(r.id)) return;
    const { startWeek, landsWeek } = r.staff.training;
    const p = { r, bag: travelBag(), at: new Vector3(), cap: null };
    takeProps(r);
    props.set(r.id, p);
    if (((landsWeek - startWeek) * WEEK_SECONDS) / speed < HURRY_S) { r.char.setHeld(p.bag); go(); return; }
    const spot = near(r);
    const yaw = getYaw() - 0.15;
    r.char.setHeld(p.bag);
    r.temp = { anim: 'idle', t: 1e6, goal: { x: spot.x, z: spot.z, yaw }, moment: 'training', stage: { beat: 'leave', role: 'goer' } };
    goers.set(r.id, { r, p, go, t: 0, waited: 0, yaw, phase: 'walk' });
    walkTo(r, r.temp.goal, false, from);
  }
  function stepGoer(g, dt) {
    const { r, p } = g;
    const gone = () => { goers.delete(r.id); if (p.bag.parent === parent) pickUp(p); };
    if (r.temp?.moment !== 'training') { gone(); g.go(); return; }
    if (g.phase === 'walk') {
      if (r.path.length && (g.waited += dt) < GATHER_S) return;
      // Still on the way: they wave where they have got to.
      if (r.path.length) { r.path = []; Object.assign(r.temp.goal, { x: r.pos.x, z: r.pos.z }); }
      g.phase = 'bend';
      r.char.express('delighted', { hold: 4 });
      setDown(p, r.pos, g.yaw, () => { g.phase = 'wave'; r.temp.anim = 'wave'; });
    } else if (g.phase === 'wave' && (g.t += dt) >= WAVE_S) {
      g.phase = 'bend';
      lift(p, () => { g.phase = 'rise'; g.t = 0; });
    } else if (g.phase === 'rise' && (g.t += dt) >= RISE_S) { r.temp = null; gone(); g.go(); }
  }

  // A short course at speed, or a long way to the door: they are due back before they got out.
  function turnBack(r) {
    const p = props.get(r.id), g = goers.get(r.id), d = office.current.zones.door;
    goers.delete(r.id);
    if (g && p?.bag.parent === parent) pickUp(p);
    const at = office.nav().freePoint(d.x, d.z);
    r.temp = { anim: 'idle', t: 1e6, goal: { x: at.x, z: at.z, yaw: r.yaw }, moment: 'training' };
    turning.set(r.id, { r, t: 0, waited: 0 });
    walkTo(r, r.temp.goal, true);
  }
  function stepTurn(q, dt) {
    const { r } = q;
    if (!q.t && r.path.length && (q.waited += dt) < GATHER_S && r.temp?.moment === 'training') return;
    if (!q.t) { r.path = []; r.pos.set(office.current.zones.door.x, 0, office.current.zones.door.z); }
    q.t += dt;
    r.hidden = q.t < OUTSIDE_S;
    r.char.root.visible = !r.hidden;
    if (r.hidden) return;
    turning.delete(r.id);
    enters(r);
    if (r.temp?.moment === 'training') r.temp = null;
    if (r.goal) walkTo(r, r.goal);
  }

  function enters(r) {
    takeProps(r);
    const p = { r, bag: travelBag(), at: new Vector3(), cap: putOnCap(r.char) };
    props.set(r.id, p);
    r.char.setHeld(p.bag);
    r.char.express('delighted', { hold: 4 });
  }

  function land(events, state) {
    const landed = (events ?? []).filter((e) => e.type === 'trainingLanded');
    const week = state.week, senior = state.staff.filter((p) => p.seniority === 'senior').map((p) => p.id);
    const back = pickLeads(landed)
      .map((c) => ({ ...c, t: 0, firstSenior: c.lead.promoted === 'senior' && senior.every((id) => id === c.lead.staffId) }))
      .filter((c) => news(c.lead) || !tooSoon() || sizeOf(c) === 'full');
    // A workshop's numbers always show, however recent the last card.
    const [desk] = pickLeads(landed, { desk: true }).map((c) => ({ ...c, t: 0, desk: true }));
    for (const e of landed) {
      // A legend made at a desk is still celebrated: their card is a small one.
      if (back.length || e.program === 'workshop') covered.set(e.staffId, { week, program: e.program, card: back.some((c) => c.lead === e) || (e === desk?.lead && !e.legend) });
      else covered.delete(e.staffId);
    }
    const cards = desk ? [...back, desk] : back;
    if (cards.length) {
      send('hitl:trainingCard', { phase: 'due', ids: cards.map((c) => c.lead.staffId) });
      waiting.push(...cards);
      // They are still on their way to somewhere they can be seen: the bigger news goes first.
      if (run?.phase === 'gather' && !mustSee(run.lead) && back.some((c) => mustSee(c.lead))) putBack(run);
    }
    // Anyone beside another's workshop card shows their own gain over their head, as any skill gained does.
    const over = (e) => { const c = covered.get(e.staffId); return e.type === 'skillTrained' && c.program === 'workshop' && e.staffId !== desk?.lead.staffId; };
    return (events ?? []).filter((e) => !COVERED.has(e.type) || covered.get(e.staffId)?.week !== week || over(e));
  }
  const tooSoon = () => !!run || waiting.length > 0 || sinceCard < CARD_GAP_S;
  const sizeOf = (w) => sceneSize(w.lead, {
    sinceStaged: sinceStaged(), speed, camera: !!askSwoop('training', { plan: true }), films: swoopsOn(), firstSenior: w.firstSenior,
  });
  const atDesk = (p) => (p.training?.program === 'workshop' && p.mood !== 'away')
    || (run?.desk && run.r.id === p.id) || waiting.some((w) => w.desk && w.lead.staffId === p.id);
  const keeps = (p) => atDesk(p) || waiting.some((w) => w.lead.staffId === p.id);
  function covers(id, week) { const c = covered.get(id); return !!c?.card && c.week === week; }

  // Open floor near them that the camera sees them on, with room for a colleague either side.
  function pickSpot(r) {
    const nav = office.nav(), L = office.current.L, yaw = getYaw(), d = [sin(yaw), cos(yaw)], rt = [cos(yaw), -sin(yaw)];
    const sees = askSwoop('sight');
    if (!sees) return null;
    const home = r.goal ?? r.pos, side = aside();
    const at = (x, z, fwd, right) => ({ x: x + d[0] * fwd + rt[0] * right, z: z + d[1] * fwd + rt[1] * right });
    // Where everyone else stands, or is heading: nobody ends up between the camera and them.
    const others = [...recs.values()].filter((o) => o !== r && !o.hidden).map((o) => (o.path.length ? o.temp?.goal ?? o.goal : null) ?? o.pos);
    const free = [];
    for (let x = -L.W / 2 + 0.8; x < L.W / 2 - 0.8; x += 0.4) for (let z = -L.D / 2 + 0.8; z < L.D / 2 - 0.8; z += 0.4) {
      if (nav.isBlocked(x, z, 0.4)) continue;
      const mates = [at(x, z, -0.8, -0.92), at(x, z, -0.74, 0.7)];
      if (mates.some((m) => nav.isBlocked(m.x, m.z, 0.28))) continue;
      const lens = at(x, z, PUSH.from + 0.3, side);
      if (others.some((o) => offLine(o, lens, { x, z }) < ASIDE_M || mates.some((m) => hypot(o.x - m.x, o.z - m.z) < 0.45))) continue;
      free.push({ x, z, mates, cost: 0.7 * hypot(x - home.x, z - home.z) + hypot(x - r.pos.x, z - r.pos.z) });
    }
    const clear = (q) => [PUSH.from, PUSH.to].map((k) => at(q.x, q.z, k, side))
      .every((c) => sees([q.x, 0.75, q.z], [c.x, 0.85, c.z], 0.3) && sees([q.mates[0].x, 0.8, q.mates[0].z], [c.x, 0.85, c.z]));
    // And best nothing crosses the picture while the camera is on its way down from the overhead view.
    const wayIn = (q) => { const c = at(q.x, q.z, PUSH.from, side); return WAY_IN.every((m) => sees([q.x, 0.75, q.z], [c.x + d[0] * m, 0.85 + m * 0.7, c.z + d[1] * m])); };
    const near = free.sort((a, b) => a.cost - b.cost).slice(0, 80).filter(clear);
    const spot = near.find(wayIn) ?? near[0];
    return spot ? { ...spot, yaw, d, rt } : null;
  }
  // How far a point is from the stretch of floor between two others.
  function offLine(o, a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, k = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    return hypot(o.x - a.x - dx * k, o.z - a.z - dz * k);
  }
  // Whether a point of floor is in the picture: from the camera to a little behind the three of them.
  function inShot(p, { lens, spot: { d, rt } }) {
    const x = p.x - lens.x, z = p.z - lens.z, deep = -(x * d[0] + z * d[1]);
    return deep > 0 && deep < PUSH.from + 0.3 + BEHIND_M && Math.abs(x * rt[0] + z * rt[1]) < 0.3 + WIDE * deep;
  }
  // How far `p` is from the middle of the strip between the overhead camera and a person waving goodbye.
  // Infinity outside the strip.
  function offWave(g, p) {
    const yaw = getYaw(), x = p.x - g.r.pos.x, z = p.z - g.r.pos.z, along = x * sin(yaw) + z * cos(yaw);
    const side = Math.abs(x * cos(yaw) - z * sin(yaw));
    return along > 0.2 && along < WAVE_FRONT_M && side < WAVE_SIDE_M ? side : Infinity;
  }
  const crowdsWave = (g, p) => hypot(p.x - g.r.pos.x, p.z - g.r.pos.z) < WAVE_ROOM_M;
  // Whether a step from `from` to `to` has to wait for a goodbye. Someone who already hides them, or
  // stands against them, walks on: stopping there would be worse.
  function crossesWave(g, from, to) {
    const now = offWave(g, from);
    if (now < WAVE_EDGE_M || crowdsWave(g, from)) return false;
    return crowdsWave(g, to) || offWave(g, to) < now;
  }
  // Someone about to walk into the picture, or in front of a goodbye, waits outside it. Someone already
  // in it walks on out, but not across the front.
  function keepsOut(r) {
    if (!r.path.length || (!goers.size && run?.size !== 'full')) return false;
    const next = r.path[0], d = hypot(next.x - r.pos.x, next.z - r.pos.z) || 1, k = Math.min(1, 0.5 / d);
    const to = { x: r.pos.x + (next.x - r.pos.x) * k, z: r.pos.z + (next.z - r.pos.z) * k };
    for (const g of goers.values()) if (g.r !== r && g.phase !== 'walk' && crossesWave(g, r.pos, to)) return true;
    if (run?.size !== 'full' || !run.lens || r === run.r || run.mates.includes(r)) return false;
    if (inShot(to, run) && !inShot(r.pos, run)) return true;
    const now = offLine(r.pos, run.lens, run.spot), then = offLine(to, run.lens, run.spot);
    return now > ASIDE_M * 0.7 && then < ASIDE_M && then < now;
  }
  // Whether someone holds their tongue: a small card is up beside them, and a bubble would cover it.
  const hushes = (r) => run?.size === 'medium' && hypot(r.pos.x - run.r.pos.x, r.pos.z - run.r.pos.z) < HUSH_M;
  // On a phone held upright the card is below them, not beside them.
  const aside = () => (aspect() < 1 ? 0 : ASIDE);

  // Up from the desk to open floor where the camera sees all of them, clear of colleagues. With no such
  // place they cheer where they are, someone in a chair turned as far as it goes. Whoever reads standing
  // up already has a spot of their own.
  function beginAtDesk(w, r) {
    if (r.path.length && w.t < GATHER_S) return false;
    const seated = r.char.seated, spot = r.char.anim === 'studyup' ? null : standNear(r), sat = seated && !spot, limit = sat ? SWIVEL : Math.PI;
    const s = { ...w, r, since: w.t, t: 0, waited: 0, phase: 'gather', size: 'medium', mates: [], p: null, sat, yaw: r.yaw };
    const temp = r.temp = { anim: sat ? 'study' : r.char.anim === 'studyup' ? 'studyup' : 'idle', t: 1e6, moment: 'training', stage: { beat: 'gather', role: 'student' } };
    if (spot) {
      temp.goal = { x: spot.x, z: spot.z, yaw: getYaw() };
      temp.tick = () => { temp.goal.yaw = getYaw(); return false; };
      walkTo(r, temp.goal);
    } else {
      temp.keepPos = true;
      temp.tick = (o, dt) => {
        const off = Math.max(-limit, Math.min(limit, atan2(sin(getYaw() - s.yaw), cos(getYaw() - s.yaw)))), d = s.yaw + off - o.yaw;
        if (s.cheered || !sat) o.yaw += atan2(sin(d), cos(d)) * (1 - Math.exp(-dt * 9));
        return false;
      };
    }
    run = s;
    sound(s, 'greeting');
    return true;
  }
  function begin(w, r) {
    if (w.desk) return beginAtDesk(w, r);
    const size = sizeOf(w);
    if (size === 'wait' && w.t < LAST_CALL_S) return false;
    if (size === 'medium' && !news(w.lead) && !w.cut && sinceCard < CARD_GAP_S) return false;
    const spot = size === 'full' ? pickSpot(r) : null;
    asked = { camera: !!askSwoop('training', { plan: true }), size, spot: !!spot };
    const s = { ...w, r, since: w.t, t: 0, waited: 0, phase: 'gather', size: spot ? 'full' : 'medium', mates: [] };
    s.spot = spot ?? { ...near(r), yaw: getYaw() };
    if (!props.has(r.id)) enters(r);
    s.p = props.get(r.id);
    if (s.p.parked) { s.p.parked = false; pickUp(s.p); }
    const e = w.lead;
    s.beats = s.size === 'full' ? sceneBeats({ rows: e.stats.length, long: e.first || mustSee(e) || w.firstSenior, extra: !!(e.breakthrough || e.idea), others: w.others.length + w.more > 0 }) : null;
    r.temp = { anim: 'idle', t: 1e6, goal: { x: s.spot.x, z: s.spot.z, yaw: s.spot.yaw + (spot ? 0.12 : 0) }, moment: 'training', stage: { beat: 'gather', role: 'graduate' } };
    walkTo(r, r.temp.goal);
    if (spot) {
      const q = spot, side = aside(), k = PUSH.from + 0.3;
      s.lens = { x: q.x + q.d[0] * k + q.rt[0] * side, z: q.z + q.d[1] * k + q.rt[1] * side };
      gather(s);
    }
    run = s;
    sound(s, 'greeting');
    return true;
  }
  // Two people come over: whoever came back the same week, then the nearest with nothing to do.
  function gather(s) {
    const { spot, r } = s, theirs = new Set(s.others.map((e) => e.staffId));
    const ready = (o) => o !== r && !o.hidden && !o.temp && o.staff.mood === 'ok' && (theirs.has(o.id) || (o.mode === 'placed' && !o.path.length));
    const far = (o) => hypot(o.pos.x - spot.x, o.pos.z - spot.z) - (theirs.has(o.id) ? 100 : 0);
    s.mates = [...recs.values()].filter(ready).sort((a, b) => far(a) - far(b)).slice(0, 2);
    s.mates.forEach((m, i) => {
      // Half towards them, half towards the camera.
      const q = spot.mates[i], turn = atan2(spot.x - q.x, spot.z - q.z) - spot.yaw;
      m.temp = { anim: 'idle', t: 1e6, goal: { x: q.x, z: q.z, yaw: spot.yaw + atan2(sin(turn), cos(turn)) / 2 }, moment: 'training', stage: { beat: 'gather', role: 'colleague', target: r.char.root } };
      walkTo(m, m.temp.goal);
    });
    momentCam?.hold('training', () => r.pos, { zoom: 2.4 });
  }

  function camera(s) {
    const { x, z, d, rt } = s.spot, b = s.beats, side = aside(), low = side ? 0 : 0.42;
    const at = (k, y) => [x + d[0] * k + rt[0] * side, y - low, z + d[1] * k + rt[1] * side], look = [x + rt[0] * side, 0.72 - low, z + rt[1] * side];
    return askSwoop('training', { keys: [
      { t: 0, overhead: true },
      { t: Math.min(1.1, b.hush), pos: at(PUSH.from, 0.98), look, fov: LENS },
      { t: Math.max(1.12, b.hush + 0.02), pos: at(PUSH.from - 0.03, 0.97), look, fov: LENS },
      { t: b.stats[0], pos: at(PUSH.to, 0.88), look, fov: LENS },
      { t: b.close, pos: at(PUSH.to - 0.08, 0.86), look, fov: LENS },
      { t: b.end, overhead: true },
    ] });
  }

  const once = (s, key, at, fn) => { if (!s[`did_${key}`] && s.t >= at) { s[`did_${key}`] = true; fn(); } };
  // Which part this is, for the staging probe (moments.js staging()).
  const beat = (s, name) => { for (const m of [s.r, ...s.mates]) m.temp.stage.beat = name; };
  const cheer = (s) => {
    beat(s, 'cheer');
    s.r.char.express('delighted', { hold: 9 });
    s.r.temp.anim = 'celebrate';
    s.toss = 0;
    for (const m of s.mates) { m.temp.anim = 'growthclap'; m.char.express('delighted', { hold: 4 }); }
  };
  function reveal(s) {
    const e = s.lead;
    if (e.breakthrough) { card(s, 'breakthrough'); sound(s, 'breakthrough'); for (const m of s.mates) m.char.express('awed', { hold: 3 }); }
    if (e.idea) { card(s, 'idea'); if (!e.breakthrough) sound(s, 'idea'); }
  }
  const opened = (s) => card(s, 'open', { landed: s.lead, others: s.others, more: s.more });

  function scene(s) {
    const { r, beats: b, lead: e } = s, face = (n) => r.char.express(n, { hold: 9 }), last = b.stats.length - 1;
    // Nothing over anyone's head: an emote shows through whoever stands in front of it.
    for (const m of recs.values()) if (m.char.emote) m.char.setEmote(null);
    once(s, 'start', 0, () => {
      beat(s, 'reveal');
      setDown(s.p, s.spot, s.spot.yaw, () => { if (!s.did_card) r.temp.anim = 'wave'; });
      s.key = spotlights?.begin('training', () => finish(s, true), b.end) ?? null;
      face('delighted');
    });
    once(s, 'card', b.card, () => { opened(s); r.temp.anim = 'idle'; face('ok'); });
    once(s, 'hush', b.hush, () => { sound(s, 'held'); face('worried'); for (const m of s.mates) m.char.express('awed', { hold: 3 }); });
    b.stats.forEach((at, i) => {
      const st = e.stats[i], up = st && st.to > st.from;
      once(s, `stat${i}`, at, () => {
        if (st) card(s, 'stat', { i });
        if (i === last) { cheer(s); return; }
        face(up ? 'delighted' : 'ok');
        if (up && i > 0) r.temp.anim = 'growthpump';
      });
      once(s, `land${i}`, at + 0.25, () => { if (st) sound(s, !up ? 'zero' : i === last ? 'biggest' : 'stat', up && i !== last ? { step: Math.min(3, i + 1) } : {}); });
      if (i > 0 && i < last) once(s, `rest${i}`, at + 0.75, () => { r.temp.anim = 'idle'; face('awed'); });
    });
    if (b.extra != null) once(s, 'extra', b.extra, () => reveal(s));
    if (b.others != null) once(s, 'others', b.others, () => card(s, 'others'));
    once(s, 'means', b.means, () => { card(s, 'means'); sound(s, 'chord'); beat(s, 'after'); r.temp.anim = 'idle'; face('proud'); });
    once(s, 'close', b.close, () => { card(s, 'close'); momentCam?.release('training'); });
    if (s.t >= b.end) finish(s);
  }
  function small(s) {
    const { r, lead: e } = s, M = MEDIUM, up = e.stats.some((x) => x.to > x.from);
    once(s, 'open', M.open, () => {
      beat(s, 'small');
      opened(s);
      r.char.express('delighted', { hold: 4 });
      if (!s.desk) setDown(s.p, r.pos, s.spot.yaw, () => { r.temp.anim = 'wave'; });
    });
    once(s, 'stats', M.stats, () => { card(s, 'stat', { all: true }); s.cheered = true; r.temp.anim = s.sat ? 'growthpumpsit' : 'growthpump'; if (s.desk) { burst(r); r.char.setEmote('sparkle'); r.emoteT = M.close - M.stats; } });
    once(s, 'land', M.stats + 0.25, () => sound(s, up ? 'biggest' : 'zero'));
    if (e.breakthrough || e.idea) once(s, 'extra', M.extra, () => reveal(s));
    if (s.others.length || s.more) once(s, 'others', M.others, () => card(s, 'others'));
    once(s, 'means', M.means, () => { card(s, 'means'); sound(s, 'chord'); if (!s.desk) r.temp.anim = 'idle'; });
    if (s.t >= M.close) { card(s, 'close'); finish(s); }
  }
  // The cap goes up and comes down where it belongs, a little crooked.
  function tossCap(s, dt) {
    if (s.toss == null || !s.p?.cap) return;
    s.toss += dt;
    const { cap } = s.p, y = TOSS_V * s.toss - (TOSS_G * s.toss * s.toss) / 2, down = s.toss > 0.1 && y <= 0;
    cap.position.y = cap.rest + Math.max(0, y);
    cap.rotation.set(-0.07, down ? 0.25 : s.toss * 7.3, down ? 0.12 : 0);
    if (down) s.toss = null;
  }

  function finish(s, cut = false) {
    if (run !== s) return;
    run = null;
    // Cut short: every number at once, and the last chord.
    if (cut && s.did_start && !s.did_close) {
      if (!s.did_card) opened(s);
      card(s, 'skip');
      if (!s.did_means) sound(s, 'chord');
    }
    if (s.p?.cap) { s.p.cap.position.y = s.p.cap.rest; }
    momentCam?.release('training');
    spotlights?.end(s.key);
    const down = s.p?.bag.parent === parent, bends = down && !cut && s.r.temp?.moment === 'training';
    release(bends ? s.mates : [s.r, ...s.mates]);
    if (bends) lift(s.p, () => release([s.r]));
    else if (down) pickUp(s.p);
    if (s.size === 'full') askSwoop('training', { ended: true });
  }
  function filmed(skipped) { if (run?.size === 'full' && skipped) finish(run, true); }

  // Another moment has the camera (a launch, the printer, an office move, the end of the run), or a
  // promotion's card is up (`busy`). No card opens over it. One that is up comes down, and plays again from the start afterwards unless there
  // was time to read it.
  const filming = () => !!askSwoop('filming') || busy();
  const unread = (s) => !s.did_means || s.t < MEDIUM.means + READ_S;
  const again = (s) => waiting.unshift({ lead: s.lead, others: s.others, more: s.more, firstSenior: s.firstSenior, desk: s.desk, t: s.since, cut: s.cut || !!(s.did_open || s.did_card) });
  function putBack(s) {
    run = null;
    if (s.did_open) card(s, 'close');
    if (s.p?.bag.parent === parent) pickUp(s.p);
    momentCam?.release('training');
    release([s.r, ...s.mates]);
    if (unread(s)) again(s);
  }

  function step(s, dt) {
    const { r } = s;
    if (filming()) { putBack(s); return; }
    if (recs.get(r.id) !== r || r.temp?.moment !== 'training') { finish(s, true); return; }
    // A colleague called away, or who left the company, is no longer part of it.
    s.mates = s.mates.filter((m) => recs.get(m.id) === m && m.temp?.moment === 'training');
    if (s.phase === 'gather') {
      s.waited += dt;
      const late = s.waited > GATHER_S;
      if (r.path.length && !late) return;
      if (s.size === 'full') {
        if (s.mates.some((m) => m.path.length) && s.waited < GATHER_S / 2 && !late) return;
        // The player may have opened something while they walked over.
        if (late || !camera(s)) { s.size = 'medium'; s.mates = release(s.mates); momentCam?.release('training'); }
      }
      // A line somebody beside them is in the middle of is heard out first.
      if (s.size === 'medium' && s.waited < HUSH_S && [...recs.values()].some((o) => !o.hidden && hushes(o) && speaking(o))) return;
      s.phase = 'scene';
      s.t = 0;
    } else s.t += dt;
    if (s.size === 'full') scene(s); else small(s);
    if (run === s) tossCap(s, dt);
  }
  function release(people) {
    for (const m of people) if (m.temp?.moment === 'training') { m.temp = null; if (m.goal) walkTo(m, m.goal); }
    return [];
  }

  function update(dt) {
    for (const p of props.values()) { slideBag(p, dt); stepBend(p, dt); }
    for (const g of [...goers.values()]) stepGoer(g, dt);
    for (const q of [...turning.values()]) stepTurn(q, dt);
    if (run) step(run, dt);
    sinceCard += dt;
    for (const w of waiting) w.t += dt;
    if (!run && waiting.length && !filming()) {
      const queue = [...waiting].sort((a, b) => news(b.lead) - news(a.lead)), next = queue[0];
      // Nobody else's card waits for a breakthrough that only waits for the camera. Otherwise a workshop's
      // alone needn't wait for the biggest news, except when that is about to walk in.
      const others = sizeOf(next) === 'wait' ? queue.filter((w) => !mustSee(w.lead) || w.desk)
        : mustSee(next.lead) && next.t < COMING_S ? [] : queue.filter((w) => w.desk).slice(0, 1);
      for (const w of new Set([next, ...others])) if (show(w)) { waiting.splice(waiting.indexOf(w), 1); break; }
    }
    for (const r of recs.values()) study(r, dt);
    for (const [id, b] of books) if (recs.get(id) !== b.r) books.delete(id);
    // Home again: the bag goes under the desk and the cap comes off. Someone with a breakthrough still to
    // show keeps the cap on, and the bag stands beside them.
    for (const p of props.values()) {
      const { r } = p, busy = run?.r === r || goers.has(r.id) || turning.has(r.id);
      if (recs.get(r.id) !== r) { takeProps(r); continue; }
      const home = !(r.hidden || busy || r.temp || r.path.length || r.mode !== 'placed')
        && hypot(r.pos.x - (r.goal?.x ?? r.pos.x), r.pos.z - (r.goal?.z ?? r.pos.z)) < 0.3;
      if (!home) { if (p.parked) { p.parked = false; pickUp(p); } continue; }
      if (!waiting.some((w) => w.lead.staffId === r.id && mustSee(w.lead))) takeProps(r);
      else if (!p.parked && p.cap) { p.parked = true; placeBag(p, r.pos, r.yaw); }
    }
  }
  // Whether this landing is on show now, or never will be.
  function show(w) {
    const r = recs.get(w.lead.staffId);
    // They left the company while they waited: whoever came back with them still gets the card.
    if (!r) { const [lead, ...others] = w.others; if (lead) unseen({ ...w, lead, others }); return true; }
    // Their walk in from the door starts this frame or the next. Someone back at work from home is never seen.
    if (r.hidden) { if (w.t <= 1 || turning.has(r.id)) return false; unseen(w); return true; }
    return !r.temp && begin(w, r);
  }
  // Someone at a workshop: the book while they read, and the mark whenever nothing else is over their head.
  function study(r, dt) {
    const p = r.staff, on = p?.training?.program === 'workshop' && p.mood !== 'away' && !r.hidden && !speaking(r) && run?.size !== 'full';
    if (on && !r.char.emote) r.char.setEmote('study');
    else if (!on && r.char.emote === 'study') r.char.setEmote(null);
    const up = r.char.anim === 'studyup', reads = (up || r.char.anim === 'study') && !r.hidden && !r.path.length;
    let b = books.get(r.id);
    if (b && (!reads || b.up !== up)) { b.book.removeFromParent(); books.delete(r.id); b = null; }
    if (!reads) return;
    if (!b) {
      // The books keep off what somebody before them left on the desk.
      const otherSide = leftOn(r.seat)?.userData.follow.lx > 0;
      books.set(r.id, b = { r, book: openBook({ standing: up, otherSide }), up, t: 0 });
      r.char.root.add(b.book);
    }
    b.t += dt;
    turnPages(b.book, b.t);
  }
  // Nobody to stage: the card alone, at its small size.
  function unseen(w) {
    const s = { ...w, size: 'medium' };
    card(s, 'open', { landed: w.lead, others: w.others, more: w.more, alone: true });
    card(s, 'skip');
    sound(s, 'chord');
  }

  // moved: the same people in a new office, where what nobody has seen yet still plays.
  function reset({ moved = false } = {}) {
    if (!moved) waiting.length = 0;
    if (run) {
      const s = run;
      run = null;
      card(s, 'close');
      momentCam?.release('training');
      spotlights?.end(s.key);
      if (s.size === 'full') askSwoop('training', { ended: true });
      if (moved && !(s.size === 'full' && s.phase === 'scene') && unread(s)) again(s);
    }
    if (!moved) sinceCard = Infinity;
    goers.clear();
    turning.clear();
    for (const p of [...props.values()]) takeProps(p.r);
    for (const b of books.values()) b.book.removeFromParent();
    books.clear();
  }

  return {
    leaving, turnBack, enters, keepsOut, hushes, land, covers, atDesk, keeps, filmed, update, reset,
    setSpeed(k) { speed = k; },
    // Once everyone is in this frame's pose.
    posed() { for (const p of props.values()) keepAboveFloor(p); },
    // Checks: what is playing, at what size and how far in.
    get debug() { return run ? { id: run.r.id, size: run.size, phase: run.phase, t: +run.t.toFixed(3), beats: run.beats, cast: [run.r, ...run.mates].map((m) => m.id) } : null; },
    // Checks: someone's bag while it stands on the floor beside them, or null.
    bagDown(id) { const b = props.get(id)?.bag; return b?.parent === parent ? b : null; },
    // Checks: someone's bag, in the hand or on the floor.
    bagOf(id) { return props.get(id)?.bag ?? null; },
    get asked() { return asked; },
    get waiting() { return waiting.length; },
  };
}
