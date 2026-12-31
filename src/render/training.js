// Training as a moment (#2252): they wave and go with a bag, come back in a graduate's cap, and what
// they learned goes up beside them, one number at a time, the biggest last.
//
// createTraining({ recs, office, walkTo, parent, spotlights, momentCam, getYaw, aspect, spotNear, standNear, burst, sinceStaged }) ->
//   (leftOn(deskId) is what somebody who left has left on that desk, as an object, or null: props.js)
//   leaving(r, from, go)  off to a course or a conference, from their place `from`: they wave with the
//                       bag, then go() sends them to the door.
//   turnBack(r)         back before they were out of the door: they go out, and come in again.
//   enters(r)           back through the door: the bag in hand and the cap on.
//   comesIn(r, week, was)  whether this scene lets them in at the door itself, once it is their turn: several
//                       are back from a big training together. was: they were away on a training until now.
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
// A big training (#3423) takes up to four people away together: they meet, wave together and leave one
// after the other. Their return is always one scene for all of them (training-group.js), as big as a
// breakthrough. One person back from one gets the scene above, holding up what they brought back.
//
// The scene owns the beats and ui owns the card: window event hitl:trainingCard { phase, size, ... }
// (open, stat, breakthrough, idea, others, means, skip, close). For a group, open also has { group: the
// trainingId, people: their landings, left to right, width: of their whole row in the close picture, in
// pixels }, and phase 'person' { i }, or { all }, comes for stat. As they land, phase 'due' { ids } names
// who the card is about, whose ordinary notices it stands in for: anyone else on it has only their numbers
// there, or is only counted, and keeps theirs. Its sounds are hitl:training events.

import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { BIG_TRAININGS } from '../data/big-trainings.js';
import { WEEK_SECONDS } from '../pacing.js';
import { pathGap } from './guest.js';
import { pathLength } from './layout.js';
import { askSwoop, offLine } from './swoop.js';
import { BIG_SOONER } from './swoop-rules.js';
import { swoopsOn } from './swoops.js';
import { CARD_GAP_S, MEDIUM, groupBeats, inOrder, mustSee, news, pickLeads, sceneBeats, sceneSize } from './training-beats.js';
import { FILM, extrasOf, filmGroup, groupKeys, hopAhead, leftToRight, lineUp, lineUpSteps, rowWidth, seeGroup } from './training-group.js';
import { prize } from './training-prizes.js';
import { CAP_LANDED, CAP_ON, bagLowest, openBook, putOnCap, travelBag, turnPages } from './training-props.js';
import { PUSH, SIDE_M, cutWay, inSlices, soloKeys, soloSteps } from './training-spot.js';

const { sin, cos, hypot, atan2 } = Math;
const OVER = { solo: 2.4, film: 2, above: 2.4 };   // how close the overhead view comes to where they gather
const WAVE_S = 1.4;                        // the goodbye itself, between setting the bag down and lifting it
const REACH_S = 0.28, SLIDE_S = 0.2;        // bending down to the bag, and from there to its place or their hand
const RISE_S = 0.2;                         // upright again with it before they go
const BAG_AT = { across: 0.33, ahead: 0.06, up: 0.3 };   // where it stands beside them
const FLOOR_Y = 0.016;                      // where it stands: on top of a desk's mat, if there is one
const lifted = new Vector3();
const inHand = new Matrix4(), undo = new Matrix4(), turned = new Quaternion(), tilt = new Euler(), scaled = new Vector3();
const ASIDE = 0.54;                         // they stand this far left of the middle; the card has the right
const TOSS_V = 2.75, TOSS_G = 6.4;          // the cap goes up and comes down
const HURRY_S = 9;                          // away for less than this many seconds of real time: no wave, straight out
const OUTSIDE_S = 0.7;                      // out of the door, before they are back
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
const MEET_S = 12;                          // a group waits this long for everybody to reach their place
const JOIN_S = 1.5;                         // somebody a little later than the others still gets a place among them
const FILE_S = 0.6;                         // between two people going out, or coming in, at the door
const HOLD_S = 3;
const STEP_IN_M = 0.6;                      // the last bit of the way to a place in a row is straight into it
const MATE_M = 0.62, ROUND_M = 0.48;        // and they keep this far apart on the way to it, and from whoever is there already
const ROUND_MORE_M = 3;                     // the longest detour round somebody who isn't one of the group
const INSIDE_M = 3;                        // a group lines up about this far in from the door; one that is leaving, halfway from there to its desks
const DOOR_S = 14;                          // people back from a big training wait outside this long for the camera to be free
const BREAK_S = 10;                        // after this long the scene calls people away from an ordinary break
const PRIZE = { ahead: 0.08, under: 0.03, lower: 0.13, grow: 0.25, ease: 12, big: 1.15 };   // how far in front of the hands what they brought back is, how far below them it starts, held low and held out, and how much bigger it looks then
const isBig = (program) => Object.hasOwn(BIG_TRAININGS, program ?? '');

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
  const bands = new Set();        // { key: training and week, goers, ids, t, phase, placed }: a group about to leave, or those of it who set off late
  const arriving = new Map();     // person id -> r: back with a group, waiting outside for their turn at the door
  let doorT = 0;                  // seconds until the next one of those
  const holding = new Map();      // person id -> seconds they have let somebody of their group go ahead
  let parting = [];               // after a group's scene: { r, t }, seconds until each goes back to work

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
    p.prize?.removeFromParent();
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
    p.prize = null;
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
  // The same bend, and up again with what they brought back from a big training.
  const unpack = (p, yaw, trainingId, done) => bend(p, () => {
    placeBag(p, p.r.pos, yaw);
    p.prize = prize(trainingId);
    Object.assign(p, { up: 0, out: 0.15 });
    p.r.char.setHeld(p.prize);
  }, done);
  function easePrize(p, dt) {
    if (!p.prize) return;
    p.up += ((p.r.char.anim === 'prizeup' ? 1 : 0) - p.up) * (1 - Math.exp(-dt * PRIZE.ease));
    // Small until they are upright again: bent over the bag, their head is right above it.
    if (p.r.char.anim !== 'reachbag') p.out = Math.min(1, p.out + dt / PRIZE.grow);
  }
  // Wherever their arms are this frame it stands upright, facing the way they do, in the middle between the
  // hands, or where the other one would be while it throws the cap. Held out it is taken lower down its sides,
  // so it stays under their chin.
  function placePrize({ r, prize: o, up = 0, out = 1 }) {
    if (!o?.parent) return;
    const [, right] = r.char.probe().hands, yaw = r.char.root.rotation.y, d = [sin(yaw), cos(yaw)], rt = [cos(yaw), -sin(yaw)];
    const body = r.char.root.position, side = (right.x - body.x) * rt[0] + (right.z - body.z) * rt[1];
    right.set(right.x - rt[0] * side + d[0] * PRIZE.ahead, right.y - PRIZE.under - (PRIZE.lower - PRIZE.under) * up, right.z - rt[1] * side + d[1] * PRIZE.ahead);
    inHand.compose(right, turned.setFromEuler(tilt.set(0, yaw, 0)), scaled.setScalar(Math.max(0.01, out * (1 + (PRIZE.big - 1) * up))));
    o.parent.updateWorldMatrix(true, false);
    inHand.premultiply(undo.copy(o.parent.matrixWorld).invert()).decompose(o.position, o.quaternion, o.scale);
  }

  function leaving(r, from, go) {
    if (goers.has(r.id)) return;
    const { startWeek, landsWeek, program } = r.staff.training;
    const p = { r, bag: travelBag(), at: new Vector3(), cap: null };
    takeProps(r);
    props.set(r.id, p);
    if (((landsWeek - startWeek) * WEEK_SECONDS) / speed < HURRY_S) { r.char.setHeld(p.bag); go(); return; }
    if (isBig(program)) { join(r, p, from, go, `${program}:${startWeek}`); return; }
    const spot = near(r);
    const yaw = getYaw() - 0.15;
    r.char.setHeld(p.bag);
    r.temp = { anim: 'idle', t: 1e6, goal: { x: spot.x, z: spot.z, yaw }, moment: 'training', stage: { beat: 'leave', role: 'goer' } };
    goers.set(r.id, { r, p, go, t: 0, waited: 0, yaw, phase: 'walk' });
    walkTo(r, r.temp.goal, false, from);
  }
  // Off with others: they go to a place of their own among them, once it is known who is coming.
  function join(r, p, from, go, key) {
    let b = [...bands].find((o) => o.key === key && o.phase === 'walk' && o.t <= JOIN_S);
    p.big = true;
    if (!b) bands.add(b = { key, goers: [], ids: new Set(), round: new Map(), t: 0, phase: 'walk', placed: 0 });
    r.char.setHeld(p.bag);
    r.temp = { anim: 'idle', t: 1e6, goal: { x: r.pos.x, z: r.pos.z, yaw: r.yaw }, moment: 'training', stage: { beat: 'gather', role: 'goer' } };
    const g = { r, p, go, from, t: 0, waited: 0, yaw: getYaw() - 0.15, phase: 'walk', band: b };
    b.goers.push(g);
    b.ids.add(r.id);
    goers.set(r.id, g);
  }
  // A little way in from the door, where a group meets.
  function inside() {
    const { x, z } = office.current.zones.door, d = hypot(x, z) || 1, k = Math.max(0, 1 - INSIDE_M / d);
    return { x: x * k, z: z * k };
  }
  const heading = (o) => (o.path.length ? o.temp?.goal ?? o.goal : null) ?? o.pos;
  const elsewhere = (cast) => [...recs.values()].filter((o) => !cast.includes(o) && !o.hidden).flatMap((o) => (o.path.length ? [heading(o), o.pos] : [o.pos]));
  function placeBand(b) {
    b.placed = b.goers.length;
    const people = b.goers.map((g) => g.r), door = inside(), n = people.length;
    const halfway = { x: people.reduce((k, r) => k + r.pos.x / n, door.x) / 2, z: people.reduce((k, r) => k + r.pos.z / n, door.z) / 2 };
    const spot = lineUp({ n, office, yaw: getYaw(), near: halfway, others: elsewhere(people), sees: askSwoop('sight') });
    const order = spot ? leftToRight(people, spot) : people;
    for (const g of b.goers) {
      const at = spot ? spot.slots[order.indexOf(g.r)] : near(g.r);
      g.r.temp.goal = { x: at.x, z: at.z, yaw: g.yaw };
      walkTo(g.r, g.r.temp.goal, true, g.from);
      g.from = g.r.pos;
    }
    b.at = spot ?? { x: people[0].temp.goal.x, z: people[0].temp.goal.z };
  }
  function stepBand(b, dt) {
    b.t += dt;
    b.goers = b.goers.filter((g) => goers.get(g.r.id) === g);
    if (!b.goers.length) { bands.delete(b); if (!bands.size) momentCam?.release('training_leave'); return; }
    if (b.phase !== 'walk') return;
    if (b.placed !== b.ids.size) placeBand(b);
    goRound(b.goers.map((g) => g.r), b.round);
    if (b.goers.some((g) => g.r.path.length) && b.t < MEET_S) return;
    b.phase = 'wave';
    for (const g of b.goers) g.r.temp.stage.beat = 'leave';
    // Whoever is nearest to the door goes first, and the others wave until it is their turn.
    const door = office.current.zones.door, far = (g) => hypot(g.r.pos.x - door.x, g.r.pos.z - door.z);
    [...b.goers].sort((g, h) => far(g) - far(h)).forEach((g, i) => { g.stay = WAVE_S + FILE_S * i; });
    momentCam?.hold('training_leave', b.at, { zoom: 2.4 });
  }
  function stepGoer(g, dt) {
    const { r, p } = g;
    const gone = () => { goers.delete(r.id); if (p.bag.parent === parent) pickUp(p); };
    if (r.temp?.moment !== 'training') { gone(); g.go(); return; }
    if (g.phase === 'walk') {
      if (g.band ? g.band.phase === 'walk' : r.path.length && (g.waited += dt) < GATHER_S) return;
      // Still on the way: they wave where they have got to.
      if (r.path.length) { r.path = []; Object.assign(r.temp.goal, { x: r.pos.x, z: r.pos.z }); }
      g.phase = 'bend';
      r.char.express('delighted', { hold: 4 });
      setDown(p, r.pos, g.yaw, () => { g.phase = 'wave'; r.temp.anim = 'wave'; });
    } else if (g.phase === 'wave' && (g.t += dt) >= (g.stay ?? WAVE_S)) {
      g.phase = 'bend';
      lift(p, () => { g.phase = 'rise'; g.t = 0; });
    } else if (g.phase === 'rise' && (g.t += dt) >= RISE_S) { r.temp = null; gone(); g.go(); if (g.band) goRound([r, ...g.band.goers.map((o) => o.r)], new Map()); }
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
    // With others back in the same moment: they come in one after the other.
    if (waiting.some((w) => w.people?.length > 1 && w.people.some((e) => e.staffId === r.id))) {
      r.hidden = true;
      r.char.root.visible = false;
      r.temp = null;
      arriving.set(r.id, r);
      return;
    }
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
  function comesIn(r, week, was) {
    if (arriving.has(r.id)) return true;
    if (!was || r.staff.bigTrainedWeek == null || r.staff.bigTrainedWeek !== week) return false;
    if (!arriving.size) doorT = 0.15;   // whose turn it is depends on where they are going (beginGroup)
    arriving.set(r.id, r);
    return true;
  }
  // One at a time through the door, whoever has the longest way first.
  function letIn(dt) {
    for (const [id, r] of arriving) if (recs.get(id) !== r || !r.hidden || r.goal?.hidden) arriving.delete(id);
    if (!arriving.size || (doorT -= dt) > 0) return;
    // Who goes first depends on where their places are.
    if (search?.w.people?.some((e) => arriving.has(e.staffId))) { doorT = 0; return; }
    // The camera is on something else for a moment: they aren't back until it can see them come in.
    if (waiting.some((w) => w.group && w.t < DOOR_S && sizeOf(w) === 'wait' && about(w).some((id) => arriving.has(id)))) { doorT = 0; return; }
    const { door } = office.current.zones;
    // Whoever came in before them is still in the doorway. Somebody who stays there doesn't keep them out for good.
    if (doorT > -HOLD_S && [...props.values()].some(({ r, big }) => big && !r.hidden && hypot(r.pos.x - door.x, r.pos.z - door.z) < MATE_M)) return;
    const goal = (r) => (r.temp?.moment === 'training' ? r.temp.goal : r.goal);
    const [r] = [...arriving.values()].sort((a, b) => hypot(goal(b).x - door.x, goal(b).z - door.z) - hypot(goal(a).x - door.x, goal(a).z - door.z));
    arriving.delete(r.id);
    doorT = FILE_S;
    r.pos.set(door.x, 0, door.z);
    r.hidden = false;
    r.char.root.visible = true;
    enters(r);
    props.get(r.id).big = true;
    walkTo(r, goal(r));
  }

  // Everybody back from a big training in one: the biggest news is about the last of them.
  function together(landed) {
    const people = inOrder(landed), [lead, ...rest] = [...people].reverse();
    return { lead, others: rest.slice(0, 2), more: Math.max(0, rest.length - 2), people, group: lead.group, t: 0 };
  }
  // Worth waiting for the camera.
  const must = (w) => !!w.group || mustSee(w.lead);
  const weight = (w) => (w.group ? 6 : news(w.lead));
  const about = (w) => (w.people ?? [w.lead]).map((e) => e.staffId);

  function land(events, state) {
    const landed = (events ?? []).filter((e) => e.type === 'trainingLanded'), group = landed.filter((e) => e.group);
    const week = state.week, senior = state.staff.filter((p) => p.seniority === 'senior').map((p) => p.id);
    const back = pickLeads(landed.filter((e) => !e.group))
      .map((c) => ({ ...c, t: 0, firstSenior: c.lead.promoted === 'senior' && senior.every((id) => id === c.lead.staffId) }))
      .filter((c) => news(c.lead) || !tooSoon() || sizeOf(c) === 'full');
    if (group.length) back.unshift(together(group));
    // A workshop's numbers always show, however recent the last card.
    const [desk] = pickLeads(landed, { desk: true }).map((c) => ({ ...c, t: 0, desk: true }));
    for (const e of landed) {
      // A legend made at a desk is still celebrated: their card is a small one.
      if (back.length || e.program === 'workshop') covered.set(e.staffId, { week, program: e.program, card: back.some((c) => about(c).includes(e.staffId)) || (e === desk?.lead && !e.legend) });
      else covered.delete(e.staffId);
    }
    const cards = desk ? [...back, desk] : back;
    if (cards.length) {
      send('hitl:trainingCard', { phase: 'due', ids: cards.flatMap(about) });
      waiting.push(...cards);
      // They are still on their way to somewhere they can be seen: the bigger news goes first.
      if (run?.phase === 'gather' && !must(run) && back.some(must)) putBack(run);
    }
    // Anyone beside another's workshop card shows their own gain over their head, as any skill gained does.
    const over = (e) => { const c = covered.get(e.staffId); return e.type === 'skillTrained' && c.program === 'workshop' && e.staffId !== desk?.lead.staffId; };
    return (events ?? []).filter((e) => !COVERED.has(e.type) || covered.get(e.staffId)?.week !== week || over(e));
  }
  const tooSoon = () => !!run || waiting.length > 0 || sinceCard < CARD_GAP_S;
  const camera = (w, ask) => !!askSwoop('training', { ...ask, sooner: w.group ? BIG_SOONER : null });
  const sizeOf = (w) => sceneSize(w.lead, {
    sinceStaged: sinceStaged(), speed, camera: camera(w, { plan: true }), films: swoopsOn(), firstSenior: w.firstSenior, must: must(w),
  });
  const atDesk = (p) => (p.training?.program === 'workshop' && p.mood !== 'away')
    || (run?.desk && run.r.id === p.id) || waiting.some((w) => w.desk && w.lead.staffId === p.id);
  const keeps = (p) => atDesk(p) || waiting.some((w) => about(w).includes(p.id));
  function covers(id, week) { const c = covered.get(id); return !!c?.card && c.week === week; }

  // The search for a place takes several frames, so that none of them is late. seek() says { done, value } of
  // the one for this landing: steps() begins it, again when the view or the size of the scene has changed since
  // or somebody else is in it.
  let search = null;
  function seek(w, people, size, steps) {
    const key = [people.map((r) => r.id).join(), size, Math.round(getYaw() * 20), aspect().toFixed(2)].join(' ');
    if (search?.w !== w || search.key !== key || search.office !== office.current) search = { w, key, office: office.current, go: inSlices(steps()) };
    search.asked = true;
    return search.go();
  }
  const copied = ({ x, z }) => ({ x, z });
  // Where they stand for the close camera, in steps.
  function* pickSpot(r) {
    const pos = copied(r.pos), home = copied(r.goal ?? r.pos), others = [...recs.values()].filter((o) => o !== r && !o.hidden).map(heading).map(copied);
    const sees = askSwoop('sight');
    if (!sees) return null;
    yield;
    return yield* soloSteps({ office, yaw: getYaw(), pos, home, others, sees, flies: wayFor((q) => soloKeys(q, sceneBeats({ rows: 3 }), aside()), OVER.solo, sees), side: aside(), aspect: aspect() });
  }
  // The same for a group, or where the overhead view sees them when the camera can't come in: { film, spot }.
  function* pickPlaces(w, here, close) {
    const ask = { n: here.length, office, yaw: getYaw(), near: copied(inside()), others: elsewhere(here).map(copied), sees: askSwoop('sight') };
    yield;
    const flies = wayFor((q) => groupKeys(q, groupBeats(w.people.length), aspect() < 1), OVER.film, ask.sees);
    const film = close ? yield* lineUpSteps({ ...ask, flies, film: true, aspect: aspect() }) : null;
    return { film, spot: film ?? (yield* lineUpSteps(ask)) };
  }
  // Whether the camera's way to a place, and back overhead from it, is clear: keysOf(place) is its shot, and
  // `zoom` how close the overhead view comes to the place while they gather there (momentCam.hold).
  function wayFor(keysOf, zoom, sees) {
    const flies = askSwoop('flight', { sees });
    return (q) => {
      if (!flies) return true;
      const rest = momentCam?.rests?.(q, { zoom }), keys = keysOf(q).map((k) => (k.overhead && rest ? { ...k, rest } : k));
      return flies(keys, 0, keys[1].t) && flies(keys, keys.at(-2).t);
    };
  }
  // Whether a point of floor is in the picture: from the camera to a little behind the three of them.
  function inShot(p, { lens, cast, spot: { d, rt } }) {
    const x = p.x - lens.x, z = p.z - lens.z, deep = -(x * d[0] + z * d[1]);
    return deep > 0 && deep < (cast ? FILM.from : PUSH.from + 0.3) + BEHIND_M && Math.abs(x * rt[0] + z * rt[1]) < 0.3 + WIDE * deep;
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
  // People of one group keep apart on their way, to the others and back to work: whoever is behind waits, and
  // of two about to meet, the one with further to go. Nobody waits longer than HOLD_S for the same meeting.
  function afterMate(r) {
    const left = (o) => { const g = o.temp?.goal ?? o.goal; return hypot(g.x - o.pos.x, g.z - o.pos.z); };
    const faces = (a, b) => (b.pos.x - a.pos.x) * (a.path[0].x - a.pos.x) + (b.pos.z - a.pos.z) * (a.path[0].z - a.pos.z) > 0;
    const held = holding.get(r.id), waits = [...props.values()].some(({ r: o, big }) => {
      if (!big || o === r || o.hidden || !o.path.length) return false;
      if (hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) > (held == null ? MATE_M : MATE_M + 0.25) || !faces(r, o)) return false;
      const mine = left(r), theirs = left(o);
      return !faces(o, r) || theirs < mine || (theirs === mine && o.id < r.id);
    });
    if (!waits) { holding.delete(r.id); return false; }
    if (held == null) holding.set(r.id, 0);
    return (held ?? 0) < HOLD_S;
  }
  // The point they step into the row from, straight in front of their place or behind it, on the side they come
  // from; null when they are as good as there.
  function beforePlace(r, nav, still) {
    const { x, z, yaw } = r.temp.goal, d = [sin(yaw), cos(yaw)], side = (r.pos.x - x) * d[0] + (r.pos.z - z) * d[1] < 0 ? -1 : 1;
    if (hypot(r.pos.x - x, r.pos.z - z) < STEP_IN_M * 1.3) return null;
    const free = (q) => !nav.isBlocked(q.x, q.z, 0.2) && !still.some((o) => hypot(o.pos.x - q.x, o.pos.z - q.z) < ROUND_M);
    return [side, -side].map((k) => ({ x: x + d[0] * k * STEP_IN_M, z: z + d[1] * k * STEP_IN_M })).find(free) ?? null;
  }
  // Their way, clear of the places of the others, of whoever lets them go ahead, and of anybody else who stands
  // about. They keep it until somebody stands in it: `round` remembers who that was, and where, for each of them.
  function goRound(people, round) {
    const nav = office.nav(), standing = [...recs.values()].filter((o) => !people.includes(o) && !o.hidden && !o.path.length && !nav.isBlocked(o.pos.x, o.pos.z));
    for (const r of people) {
      if (r.hidden || !r.path.length || holding.has(r.id)) continue;
      const still = [...people.filter((o) => o !== r && holding.has(o.id)), ...standing], way0 = [r.pos, ...r.path];
      const met = still.filter((o) => pathGap(way0, o.pos) < ROUND_M).map((o) => `${o.id}:${o.pos.x.toFixed(1)}:${o.pos.z.toFixed(1)}`).join();
      if (round.has(r.id) && (!met || round.get(r.id) === met) || nav.isBlocked(r.pos.x, r.pos.z)) continue;
      round.set(r.id, met);
      const places = people.filter((o) => o !== r && o.temp?.moment === 'training').map((o) => o.temp.goal), end = r.path.at(-1);
      const mates = [...places, ...still.filter((o) => people.includes(o)).map((o) => o.pos)], others = standing.map((o) => o.pos);
      const clearOf = (to, list) => nav.path(r.pos, to, 0.35, { soft: true, avoid: list.filter((q) => hypot(q.x - to.x, q.z - to.z) > ROUND_M).map((q) => ({ x: q.x, z: q.z, r: ROUND_M })) });
      // Somebody who fills an aisle is squeezed past when the way round them is much longer.
      const plan = (to) => {
        const near = clearOf(to, mates), far = clearOf(to, [...mates, ...others]);
        return !far || near && pathLength(r.pos, far) > pathLength(r.pos, near) + ROUND_MORE_M ? near : far;
      };
      let gate = r.temp?.moment === 'training' ? beforePlace(r, nav, still) : null, way = plan(gate ?? end);
      // A way that crosses their own place on the way to the far side stops there.
      if (gate && way && pathGap(way, end) < STEP_IN_M / 3) { gate = null; way = plan(end); }
      if (way?.length >= 2) r.path = gate ? [...way.slice(1), end] : [...way.slice(1, -1), end];
    }
  }
  // Someone about to walk into the picture, or in front of a goodbye, waits outside it. Someone already
  // in it walks on out, but not across the front.
  function keepsOut(r) {
    if (!r.path.length || !props.size) return false;
    if (props.get(r.id)?.big && afterMate(r)) return true;
    if (!goers.size && run?.size !== 'full') return false;
    const next = r.path[0], d = hypot(next.x - r.pos.x, next.z - r.pos.z) || 1, k = Math.min(1, 0.5 / d);
    const to = { x: r.pos.x + (next.x - r.pos.x) * k, z: r.pos.z + (next.z - r.pos.z) * k };
    for (const g of goers.values()) if (g.r !== r && !g.band?.ids.has(r.id) && g.phase !== 'walk' && crossesWave(g, r.pos, to)) return true;
    if (run?.size !== 'full' || !run.lens || r === run.r || run.mates.includes(r)) return false;
    if (inShot(to, run) && !inShot(r.pos, run)) return true;
    const now = offLine(r.pos, run.lens, run.spot), then = offLine(to, run.lens, run.spot);
    return now > SIDE_M * 0.7 && then < SIDE_M && then < now;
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
    const found = size === 'full' ? seek(w, [r], size, () => pickSpot(r)) : { done: true };
    if (!found.done) return false;
    const spot = found.value ?? null;
    asked = { camera: camera(w, { plan: true }), size, spot: !!spot };
    const s = { ...w, r, since: w.t, t: 0, waited: 0, phase: 'gather', size: spot ? 'full' : 'medium', mates: [] };
    s.spot = spot ?? { ...near(r), yaw: getYaw() };
    if (!props.has(r.id)) enters(r);
    s.p = props.get(r.id);
    if (s.p.parked) { s.p.parked = false; pickUp(s.p); }
    const e = w.lead;
    s.beats = s.size === 'full' ? sceneBeats({ rows: e.stats.length, long: e.first || must(w) || w.firstSenior, extra: !!(e.breakthrough || e.idea), others: w.others.length + w.more > 0 }) : null;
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
  // Everybody back from a big training takes their place, straight from the door or, when the camera was
  // busy, from their desks. Somebody working from home is only on the card.
  function beginGroup(w) {
    const cast = w.people.map((e, i) => ({ e, i, r: recs.get(e.staffId) })).filter(({ r }) => r && (!r.hidden || arriving.has(r.id) || turning.has(r.id)));
    if (!cast.length) { if (w.t <= 1) return false; unseen(w); return true; }
    const people = cast.map((c) => c.r), late = w.t >= LAST_CALL_S;
    const taken = ({ temp }) => temp && (temp.moment || temp.perkKey || w.t < BREAK_S);
    if (people.some((r) => turning.has(r.id)) || (people.some(taken) && !late)) return false;
    const size = sizeOf(w);
    if (size === 'wait' && !late) return false;
    for (const c of late ? cast.filter((x) => taken(x.r)) : []) cast.splice(cast.indexOf(c), 1);
    if (!cast.length) return false;
    const here = cast.map((c) => c.r), n = cast.length, found = seek(w, here, size, () => pickPlaces(w, here, size === 'full'));
    if (!found.done) return false;
    const { film, spot } = found.value;
    asked = { camera: camera(w, { plan: true }), size, spot: !!film };
    const s = { ...w, r: here[0], cast, mates: here.slice(1), since: w.t, t: 0, waited: 0, phase: 'gather', size: film ? 'full' : 'medium', spot: spot ?? { ...inside(), yaw: getYaw() }, extras: extrasOf(w.people) };
    if (film) Object.assign(s, { lens: film.lens, beats: groupBeats(w.people.length, s.extras.length) });
    cast.forEach((c, k) => {
      const at = spot?.slots[k] ?? near(c.r), inward = -0.1 * Math.sign(k - (n - 1) / 2);
      c.r.temp = { anim: 'idle', t: 1e6, goal: { x: at.x, z: at.z, yaw: s.spot.yaw + inward }, moment: 'training', stage: { beat: 'gather', role: 'returner' } };
      if (c.r.hidden) return;
      if (!props.has(c.r.id)) enters(c.r);
      const p = props.get(c.r.id);
      p.big = true;
      if (p.parked) { p.parked = false; pickUp(p); }
      walkTo(c.r, c.r.temp.goal);
    });
    momentCam?.hold('training', () => s.spot, { zoom: film ? OVER.film : OVER.above });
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
      // Round the graduate, the bag at their side and the other colleague's place, not through them.
      const { d, rt } = spot, bag = { x: spot.x + rt[0] * BAG_AT.across + d[0] * BAG_AT.ahead, z: spot.z + rt[1] * BAG_AT.across + d[1] * BAG_AT.ahead };
      const avoid = [spot, bag, spot.mates[1 - i]].map((p) => ({ x: p.x, z: p.z, r: ROUND_M }));
      const way = m.path.length && office.nav().path(m.pos, q, 0.35, { soft: true, avoid });
      if (way?.length >= 2) m.path = [...way.slice(1, -1), m.path.at(-1)];
    });
    momentCam?.hold('training', () => r.pos, { zoom: OVER.solo });
  }

  function film(s) {
    return camera(s, { keys: cutWay(soloKeys(s.spot, s.beats, aside()), askSwoop('flight')) });
  }

  const once = (s, key, at, fn) => { if (!s[`did_${key}`] && s.t >= at) { s[`did_${key}`] = true; fn(); } };
  // Which part this is, for the staging probe (moments.js staging()).
  const beat = (s, name) => { for (const m of [s.r, ...s.mates]) m.temp.stage.beat = name; };
  const cheer = (s) => {
    beat(s, 'cheer');
    s.r.char.express('delighted', { hold: 9 });
    s.r.temp.anim = s.group ? 'prizeup' : 'celebrate';
    s.p.toss = 0;
    for (const m of s.mates) { m.temp.anim = 'growthclap'; m.char.express('delighted', { hold: 4 }); }
  };
  function reveal(s) {
    const e = s.lead;
    if (e.breakthrough) { card(s, 'breakthrough'); sound(s, 'breakthrough'); for (const m of s.mates) m.char.express('awed', { hold: 3 }); }
    if (e.idea) { card(s, 'idea'); if (!e.breakthrough) sound(s, 'idea'); }
  }
  const opened = (s) => card(s, 'open', { landed: s.lead, others: s.others, more: s.more, ...(s.group ? { group: s.group, people: s.people } : {}), ...(s.cast && s.size === 'full' ? { width: rowWidth(aspect(), window.innerHeight) } : {}) });
  // What a group's scene needs of this one.
  const doing = (s) => ({
    card: (phase, more) => (phase === 'open' ? opened(s) : card(s, phase, more)),
    sound: (name, more) => sound(s, name, more),
    once: (key, at, fn) => once(s, key, at, fn),
    beat: (name) => beat(s, name),
    unpack: ({ r }) => unpack(props.get(r.id), s.spot.yaw, s.group, () => { r.temp.anim = 'prizehold'; }),
    toss: ({ r }) => { props.get(r.id).toss = 0; },
    // Behind them, so it comes down round them and not over their faces.
    confetti: () => { const { x, z, d, rt } = s.spot; if (d) for (const k of [-0.6, 0.6]) burst({ pos: { x: x - d[0] * 0.9 + rt[0] * k, z: z - d[1] * 0.9 + rt[1] * k } }); },
    begin: () => {
      for (const c of s.cast) Object.assign(c.r.temp, { keepPos: true, tick: (r, dt) => { hopAhead(c, s.spot, dt); return false; } });
      s.key =spotlights?.begin('training', () => finish(s, true), s.beats.end) ?? null;
    },
    finish: () => finish(s),
  });

  function scene(s) {
    // Nothing over anyone's head: an emote shows through whoever stands in front of it.
    for (const m of recs.values()) if (m.char.emote) m.char.setEmote(null);
    if (s.cast) { filmGroup(s, doing(s)); return; }
    const { r, beats: b, lead: e } = s, face = (n) => r.char.express(n, { hold: 9 }), last = b.stats.length - 1;
    const still = s.group ? 'prizehold' : 'idle';
    once(s, 'start', 0, () => {
      beat(s, 'reveal');
      if (s.group) unpack(s.p, s.spot.yaw, s.group, () => { r.temp.anim = still; });
      else setDown(s.p, s.spot, s.spot.yaw, () => { if (!s.did_card) r.temp.anim = 'wave'; });
      s.key = spotlights?.begin('training', () => finish(s, true), b.end) ?? null;
      face('delighted');
    });
    once(s, 'card', b.card, () => { opened(s); r.temp.anim = still; face('ok'); });
    once(s, 'hush', b.hush, () => { sound(s, 'held'); face('worried'); for (const m of s.mates) m.char.express('awed', { hold: 3 }); });
    b.stats.forEach((at, i) => {
      const st = e.stats[i], up = st && st.to > st.from;
      once(s, `stat${i}`, at, () => {
        if (st) card(s, 'stat', { i });
        if (i === last) { cheer(s); return; }
        face(up ? 'delighted' : 'ok');
        if (up && i > 0 && !s.group) r.temp.anim = 'growthpump';
      });
      once(s, `land${i}`, at + 0.25, () => { if (st) sound(s, !up ? 'zero' : i === last ? 'biggest' : 'stat', up && i !== last ? { step: Math.min(3, i + 1) } : {}); });
      if (i > 0 && i < last) once(s, `rest${i}`, at + 0.75, () => { r.temp.anim = still; face('awed'); });
    });
    if (b.extra != null) once(s, 'extra', b.extra, () => reveal(s));
    if (b.others != null) once(s, 'others', b.others, () => card(s, 'others'));
    once(s, 'means', b.means, () => { card(s, 'means'); sound(s, 'chord'); beat(s, 'after'); r.temp.anim = still; face('proud'); });
    once(s, 'close', b.close, () => { card(s, 'close'); momentCam?.release('training'); });
    if (s.t >= b.end) finish(s);
  }
  function small(s) {
    if (s.cast) { seeGroup(s, doing(s)); return; }
    const { r, lead: e } = s, M = MEDIUM, up = e.stats.some((x) => x.to > x.from);
    once(s, 'open', M.open, () => {
      beat(s, 'small');
      opened(s);
      r.char.express('delighted', { hold: 4 });
      if (s.group) unpack(s.p, s.spot.yaw, s.group, () => { r.temp.anim = 'prizehold'; });
      else if (!s.desk) setDown(s.p, r.pos, s.spot.yaw, () => { r.temp.anim = 'wave'; });
    });
    once(s, 'stats', M.stats, () => { card(s, 'stat', { all: true }); s.cheered = true; r.temp.anim = s.sat ? 'growthpumpsit' : s.group ? 'prizeup' : 'growthpump'; if (s.desk) { burst(r); r.char.setEmote('sparkle'); r.emoteT = M.close - M.stats; } });
    once(s, 'land', M.stats + 0.25, () => sound(s, up ? 'biggest' : 'zero'));
    if (e.breakthrough || e.idea) once(s, 'extra', M.extra, () => reveal(s));
    if (s.others.length || s.more) once(s, 'others', M.others, () => card(s, 'others'));
    once(s, 'means', M.means, () => { card(s, 'means'); sound(s, 'chord'); if (!s.desk) r.temp.anim = s.group ? 'prizehold' : 'idle'; });
    if (s.t >= M.close) { card(s, 'close'); finish(s); }
  }
  // The cap goes up and comes down where it belongs, a little crooked.
  function tossCap(p, dt) {
    if (p.toss == null || !p.cap) return;
    p.toss += dt;
    const { cap } = p, y = TOSS_V * p.toss - (TOSS_G * p.toss * p.toss) / 2, down = p.toss > 0.1 && y <= 0;
    cap.position.y = cap.rest + Math.max(0, y);
    cap.rotation.set(...(down ? CAP_LANDED : [CAP_ON[0], p.toss * 7.3, 0]));
    if (down) p.toss = null;
  }
  // The bags in this scene: of everybody who is just back.
  const bagsOf = (s) => (s.cast ? s.cast.map((c) => props.get(c.r.id)) : [s.p]).filter(Boolean);

  function finish(s, cut = false) {
    if (run !== s) return;
    run = null;
    // Cut short: every number at once, and the last chord.
    if (cut && (s.did_start || s.did_open) && !s.did_close) {
      if (!s.did_card && !s.did_open) opened(s);
      card(s, 'skip');
      if (!s.did_means) sound(s, 'chord');
    }
    momentCam?.release('training');
    spotlights?.end(s.key);
    if (s.cast) for (const { r } of s.cast) if (r.temp?.moment === 'training') r.temp.stage.beat = 'part';
    const bending = new Set();
    for (const p of bagsOf(s)) {
      p.toss = null;
      if (p.cap) p.cap.position.y = p.cap.rest;
      if (p.bag.parent !== parent) continue;
      if (!cut && p.r.temp?.moment === 'training') { bending.add(p.r); lift(p, () => (s.cast ? 0 : release([p.r]))); } else pickUp(p);
    }
    const rest = [s.r, ...s.mates].filter((m) => !bending.has(m));
    // A group doesn't set off all at once: whoever has the longest way first.
    if (s.cast) {
      const far = (m) => (m.goal ? hypot(m.goal.x - m.pos.x, m.goal.z - m.pos.z) : 0), first = bending.size ? REACH_S + SLIDE_S : 0;
      parting = [s.r, ...s.mates].sort((a, b) => far(b) - far(a)).map((r, i) => ({ r, mine: r.temp, t: first + FILE_S * i }));
    } else release(rest);
    if (s.size === 'full') askSwoop('training', { ended: true });
  }
  function filmed(skipped) { if (run?.size === 'full' && skipped) finish(run, true); }

  // Another moment has the camera (a launch, the printer, an office move, the end of the run), or a
  // promotion's card is up (`busy`). No card opens over it. One that is up comes down, and plays again from the start afterwards unless there
  // was time to read it.
  const filming = () => !!askSwoop('filming') || busy();
  const unread = (s) => !s.did_means || s.t < MEDIUM.means + READ_S;
  const again = (s) => waiting.unshift({ lead: s.lead, others: s.others, more: s.more, people: s.people, group: s.group, firstSenior: s.firstSenior, desk: s.desk, t: s.since, cut: s.cut || !!(s.did_open || s.did_card) });
  function putBack(s) {
    run = null;
    if (s.did_open) card(s, 'close');
    for (const p of bagsOf(s)) if (p.bag.parent === parent) pickUp(p);
    momentCam?.release('training');
    release([s.r, ...s.mates]);
    if (unread(s)) again(s);
  }

  // The others of a group are let go, and the scene goes on without them. False when nobody is left for it:
  // then the card is up alone, or comes to its end.
  function keepOnly(s, stays) {
    const here = s.cast.filter(stays), gone = s.cast.filter((c) => !here.includes(c)).map((c) => c.r);
    for (const r of gone) {
      const p = props.get(r.id);
      if (!p) continue;
      p.toss = null;
      if (p.cap) p.cap.position.y = p.cap.rest;
      if (p.bag.parent === parent) pickUp(p);
    }
    s.cast = here;
    if (here.length) [s.r, ...s.mates] = here.map((c) => c.r);
    else { finish(s, true); if (s.phase === 'gather') unseen(s); }
    release(gone.filter((r) => recs.get(r.id) === r));
    return here.length > 0;
  }
  function step(s, dt) {
    // Of a group, whoever is called away, sent home or gone from the company is only on the card from then on.
    if (s.cast && !keepOnly(s, ({ r }) => recs.get(r.id) === r && r.temp?.moment === 'training' && !r.goal?.hidden && (!r.hidden || arriving.has(r.id)))) return;
    const { r } = s;
    if (filming()) { putBack(s); return; }
    if (recs.get(r.id) !== r || r.temp?.moment !== 'training') { finish(s, true); return; }
    // A colleague called away, or who left the company, is no longer part of it.
    s.mates = s.mates.filter((m) => recs.get(m.id) === m && m.temp?.moment === 'training');
    if (s.phase === 'gather') {
      s.waited += dt;
      const late = s.waited > (s.cast ? MEET_S + (s.since > DOOR_S ? 4 : 0) : GATHER_S);
      if (s.cast) goRound(s.cast.map((c) => c.r), (s.round ??= new Map()));
      if (s.cast?.some((c) => c.r.hidden || c.r.path.length) && !late) return;
      if (r.path.length && !late) return;
      if (s.size === 'full' && s.cast) {
        if (late || !camera(s, { keys: cutWay(groupKeys(s.spot, s.beats, aspect() < 1), askSwoop('flight')) })) s.size = 'medium';
      } else if (s.size === 'full') {
        if (s.mates.some((m) => m.path.length) && s.waited < GATHER_S / 2 && !late) return;
        // The player may have opened something while they walked over.
        if (late || !film(s)) { s.size = 'medium'; s.mates = release(s.mates); momentCam?.release('training'); }
      }
      // A line somebody beside them is in the middle of is heard out first.
      if (s.size === 'medium' && s.waited < HUSH_S && [...recs.values()].some((o) => !o.hidden && hushes(o) && speaking(o))) return;
      // Whoever is still outside has no bag to unpack yet: they come in while it plays.
      if (s.cast && !keepOnly(s, (c) => !c.r.hidden && props.has(c.r.id))) return;
      s.phase = 'scene';
      s.t = 0;
    } else s.t += dt;
    if (s.size === 'full') scene(s); else small(s);
    if (run === s) for (const p of bagsOf(s)) tossCap(p, dt);
  }
  function release(people) {
    for (const m of people) if (m.temp?.moment === 'training') { m.temp = null; if (m.goal && !m.hidden) walkTo(m, m.goal); }
    return [];
  }

  function update(dt) {
    for (const p of props.values()) { slideBag(p, dt); stepBend(p, dt); easePrize(p, dt); }
    for (const [id, t] of holding) holding.set(id, t + dt);
    for (const q of parting) if ((q.t -= dt) <= 0 && q.r.temp === q.mine) { release([q.r]); goRound(parting.map((o) => o.r), new Map()); }
    parting = parting.filter((q) => q.t > 0);
    for (const b of [...bands]) stepBand(b, dt);
    for (const g of [...goers.values()]) stepGoer(g, dt);
    for (const q of [...turning.values()]) stepTurn(q, dt);
    if (run) step(run, dt);
    sinceCard += dt;
    for (const w of waiting) w.t += dt;
    if (search) search.asked = false;
    if (!run && waiting.length && !filming()) {
      const queue = [...waiting].sort((a, b) => weight(b) - weight(a)), next = queue[0];
      // Nobody else's card waits for a breakthrough that only waits for the camera. Otherwise a workshop's
      // alone needn't wait for the biggest news, except when that is about to walk in.
      const others = sizeOf(next) === 'wait' ? queue.filter((w) => !must(w) || w.desk)
        : must(next) && next.t < COMING_S ? [] : queue.filter((w) => w.desk).slice(0, 1);
      for (const w of new Set([next, ...others])) {
        if (show(w)) { waiting.splice(waiting.indexOf(w), 1); break; }
        // It has its turn, and is only still looking for its place.
        if (search?.asked) break;
      }
    }
    if (run || !search?.asked) search = null;
    letIn(dt);
    for (const r of recs.values()) study(r, dt);
    for (const [id, b] of books) if (recs.get(id) !== b.r) books.delete(id);
    // Home again: the bag goes under the desk and the cap comes off. Someone with a breakthrough still to
    // show keeps the cap on, and the bag stands beside them.
    for (const p of props.values()) {
      const { r } = p, busy = run?.r === r || run?.cast?.some((c) => c.r === r) || goers.has(r.id) || turning.has(r.id);
      if (recs.get(r.id) !== r) { takeProps(r); continue; }
      const home = !(r.hidden || busy || r.temp || r.path.length || r.mode !== 'placed')
        && hypot(r.pos.x - (r.goal?.x ?? r.pos.x), r.pos.z - (r.goal?.z ?? r.pos.z)) < 0.3;
      if (!home) { if (p.parked) { p.parked = false; pickUp(p); } continue; }
      if (!waiting.some((w) => must(w) && about(w).includes(r.id))) takeProps(r);
      else if (!p.parked && p.cap) { p.parked = true; placeBag(p, r.pos, r.yaw); }
    }
  }
  // Whether this landing is on show now, or never will be.
  function show(w) {
    if (w.people?.length > 1) return beginGroup(w);
    const r = recs.get(w.lead.staffId);
    // They left the company while they waited: whoever came back with them still gets the card.
    if (!r) { const [lead, ...others] = w.others; if (lead) unseen({ ...w, lead, others }); return true; }
    // Their walk in from the door starts this frame or the next. Someone back at work from home is never seen.
    if (r.hidden) { if (w.t <= 1 || turning.has(r.id) || arriving.has(r.id)) return false; unseen(w); return true; }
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
    card(s, 'open', { landed: w.lead, others: w.others, more: w.more, ...(w.group ? { group: w.group, people: w.people } : {}), alone: true });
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
    if (bands.size) momentCam?.release('training_leave');
    goers.clear();
    turning.clear();
    bands.clear();
    arriving.clear();
    holding.clear();
    release(parting.map((q) => q.r));
    parting = [];
    for (const p of [...props.values()]) takeProps(p.r);
    for (const b of books.values()) b.book.removeFromParent();
    books.clear();
  }

  return {
    leaving, turnBack, enters, comesIn, keepsOut, hushes, land, covers, atDesk, keeps, filmed, update, reset,
    setSpeed(k) { speed = k; },
    // Once everyone is in this frame's pose.
    posed() { for (const p of props.values()) { keepAboveFloor(p); placePrize(p); } },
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
