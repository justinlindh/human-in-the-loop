// Promotions and new legends as a scene (#2550), at the person's own desk. A promotion to senior gets a
// small card beside them. When the player picks their career path they stand up, hold out a nameplate and
// put it on the desk, and two colleagues come over. For a new legend the whole room turns to them, holds
// its breath, and then the gold halo comes on. growth-beats.js says when each is due.
//
// It never stops the clock by itself: the full scenes begin inside the call that ends a stop, before the
// clock runs again (window events hitl:pathPicked { staffId, pathId } and hitl:stopOver from ui).
//
// createGrowthScenes({ recs, office, walkTo, parent, spotlights, training, getYaw, aspect, burst, sinceStaged, stateOf, dropCheer }) ->
//   land(raw, events, state)  this tick's events, before (raw) and after training.land: returns those the
//                       rest of the office still reacts to.
//   legend(id)          someone has become a legend, whom no training card tells of.
//   awaits(id)          a new legend whose scene is still to come, or playing: they stay at their desk for it.
//   wanted              whether a new legend who is in the office still has their scene to come.
//   hidesHalo(id)       a new legend whose moment is still to come: no halo yet.
//   hidesPlate(id)      someone whose nameplate is not on their desk yet, or is in the way of the camera.
//   keepsOut(r)         whether someone walking waits where they are while a scene is filmed.
//   filmed(skipped)     the camera move ended, by itself or because the player pressed something.
//   posed()             once everyone is in this frame's pose.
//   update(dt), setSpeed(k), reset(), dispose(), active, debug
//
// The card is ui's: window event hitl:growthCard { phase, ... }, phases due, open, stat, means, skip, close.

import { Quaternion, Vector3 } from 'three';
import { askSwoop, lensHalf } from './swoop.js';
import { swoopsOn } from './swoops.js';
import { nameplate, plateAt } from './nameplates.js';
import { LAST_CALL_S, LEGEND, PUSH, SMALL, TOGETHER_S, pathBeats, pathFrames, pathScene, widerFrames } from './growth-beats.js';

const { sin, cos, hypot, atan2, max, min, PI } = Math;
const wrap = (a) => atan2(sin(a), cos(a));
// Which way is forward, right and up in the picture from `lens` toward `look`.
const basis = (lens, look) => {
  const n = (v) => { const l = hypot(...v); return v.map((c) => c / l); };
  const f = n(look.map((c, i) => c - lens[i])), right = n([-f[2], 0, f[0]]);
  return { f, right, up: [-f[1] * right[2], f[0] * right[2] - f[2] * right[0], f[1] * right[0]] };
};
const ease = (x) => { const k = max(0, min(1, x)); return k * k * (3 - 2 * k); };
const KIND = 'growth_scene';
const COVERED = new Set(['levelUp', 'promoted', 'traitEarned', 'celebrate']);
const LENS = 38, FAR = 3.1, NEAR = 2.45;      // metres from the camera to them, before and after the pause
const CUT_COST = 8, AWAY_COST = 0.8;          // for a plate the picture's edge cuts off, and for each metre further away to get it in
const ASIDE = 0.56;                       // they stand this far left of the middle; the card has the right
const ROOM_FAR = 4.6, ROOM_LENS = 50, ROOM_RISE = 0.66;   // the camera takes in a legend's room from here, over the screens
const OPEN_M = 6;                             // metres of its way in that are clear
const COLUMN_M = 0.8;                         // the camera keeps this far from the middle of a column
const GRID = [16, 4], COVER_COST = 14;         // sight lines across and down a picture; what one full of something near costs
const MOST_COVERED = 0.2;                    // no career path is filmed with more of the picture than this behind something near
const CORNER_COST = 2;                        // and what is left of that, a corner at most, costs this much for a full picture
const EDGE_ON = 0.45;                         // a plate on the desk can't be read when seen less squarely than this (1 is straight on)
const LETTERS = [-0.2, -0.1, 0, 0.1, 0.2];   // metres along that plate from its middle, all of which have to be in sight
const CARD = { x: 0.04, y: 0.32, aspect: 0.65 };   // the card has the picture right of and below this (the middle is 0, the edge 1), but a window narrower than `aspect` has it along the bottom
const HEAD_R = 0.28, HEAD_TOP = 0.45;         // metres round someone's head, and from their face to the top of their hair as they jump
const ROOM_WIDE = 0.8, FACE_WORTH = 0.15;    // half that picture's width, per metre from the camera; what a face in it is worth
const FULL_ROOM = 8;                          // more faces than this add nothing
const TURNS = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9];   // radians round from the overhead view's side
const ROUND = [1.25, -1.25, 1.6, -1.6];       // and for a legend, whose room is worth going further for
const PITCHES = [0.3, 0.42, 0.55];
const WAIST_Y = 0.45;                         // metres
const HEAD_Y = 1, PLATE_Y = 0.45, PLATE_Z = 0.3, HELD_HALF = 0.22;  // a person's face, standing or in a chair, and the plate in their hands
const PLATE_CLEAR_M = 0.9;                    // a colleague's plate this close to the line from the camera to them is put away
// Metres a chair rolls back as they get up (further when they turn round to it with the plate), and away
// from the camera; and what it keeps from the wall behind it.
const ROLL = 0.66, ROLL_FAR = 0.95, ROLL_ASIDE = 0.16, ROLL_CLEAR = 0.46, WALL_M = 0.34;
const STEP_BACK = 0.27, CHAIR_M = 0.5;         // metres they step back, so the plate turns clear of the desk; nobody walks this close to that chair
const SWIVEL = 1.1;                           // radians one turns
const GRIP = [-0.01, 0.045];                  // the plate's foot from the middle of their hands: up, ahead
const LIFT_S = 0.22, HOP = 0.28;              // seconds it goes up before they turn, and takes from their hands to its place
const CLEAR_M = 0.5;                          // nobody stands this close to the line from the camera to them
const PASS_M = 0.8;                           // someone walking this close to that line walks on out of it
const COME_M = 4,NEAR_M = 1.9;               // colleagues walk over from this near; anyone sitting this near joins in
const SEAT_M = 0.62, HIDES_M = 0.5;           // they stand this far from every chair, and off the line from the camera to one another

export function createGrowthScenes({ recs, office, walkTo, parent, spotlights, training, getYaw, aspect = () => 16 / 9, burst = () => {}, sinceStaged = () => Infinity, stateOf, dropCheer = () => {} }) {
  let run = null, speed = 1, clock = 0, asked = null;
  const waiting = [];              // small cards still to come: { kind, id, others, at }
  const legends = [];              // { id, t }: until the next stop
  const crowned = new Set();       // whose legend has been told, or is about to be
  const pays = new Map();          // person id -> the pay of their promotion, for the day the path is picked
  const told = new Set();          // whose promotion a training card told
  const firsts = new Set();        // the company's first senior
  const chairs = [];

  const card = (phase, more = {}) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hitl:growthCard', { detail: { phase, ...more } })); };
  const about = (id) => ({ staffId: id, pathId: recs.get(id)?.staff.path ?? null, salary: pays.get(id) ?? null });
  const open = (s) => card('open', { kind: s.kind, size: s.size, lead: about(s.id), others: s.others.map(about) });
  const here = (r) => !!r && !r.hidden && r.staff.mood !== 'away' && !r.staff.remote && !r.temp?.moment && !training.keeps(r.staff);
  // Right in the seat: someone still sliding onto it would be walked back out of the desk by sync.
  const deskOf = (r) => office.current.desks.find((d) => d.id === r.seat && hypot(d.seat.x - r.pos.x, d.seat.z - r.pos.z) < 0.1) ?? null;
  const onlySenior = (state, id) => state.staff.every((p) => p.id === id || p.seniority !== 'senior');

  function land(raw, events, state) {
    const left = new Set(events ?? []), up = [], due = new Set();
    for (const e of raw ?? []) {
      if (e.type !== 'promoted' || e.seniority !== 'senior') continue;
      pays.set(e.staffId, e.salary ?? null);
      if (onlySenior(state, e.staffId)) firsts.add(e.staffId);
      if (!left.has(e)) told.add(e.staffId);
      else if (here(recs.get(e.staffId))) { up.push(e.staffId); due.add(e.staffId); }
    }
    for (const e of left) {
      const p = e.type === 'celebrate' && state.staff.find((q) => q.id === e.staffId);
      if (!p?.legend || !p.growth?.some((g) => g.kind === 'legend' && g.week >= state.week - 1)) continue;
      legend(p.id);
      due.add(p.id);
    }
    if (due.size) card('due', { ids: [...due] });
    if (up.length) promote(up);
    return events?.filter((e) => !(COVERED.has(e.type) && due.has(e.staffId)));
  }
  // Promotions close together share a card: the first person leads, and it opens again with a line more.
  function promote(ids) {
    const s = run?.kind === 'promotion' ? run : waiting.find((w) => w.kind === 'promotion');
    if (!s || clock - s.at >= TOGETHER_S) { waiting.push({ kind: 'promotion', id: ids[0], others: ids.slice(1), at: clock }); return; }
    s.others.push(...ids);
    if (s === run && s.did_open) { s.did_open = s.did_stats = s.did_means = false; s.t = 0; }
  }
  // The growth entry and the event that comes seconds later both tell of the same legend.
  function legend(id) {
    if (crowned.has(id)) return;
    crowned.add(id);
    legends.push({ id, t: 0 });
  }

  // The clock is about to run again.
  function stopOver() {
    if (run?.size === 'full') return false;
    for (const w of legends) {
      const r = recs.get(w.id);
      if (here(r) && full('legend', r, LEGEND)) { legends.splice(legends.indexOf(w), 1); return true; }
    }
    return false;
  }
  function picked({ staffId, pathId } = {}) {
    const state = stateOf();
    if (!state || stopOver()) return;
    const r = recs.get(staffId);
    if (!here(r) || run?.size === 'full') return;
    const first = firsts.has(staffId) || onlySenior(state, staffId) || state.staff.every((q) => q.id === staffId || q.path !== pathId);
    const size = pathScene({ first, told: told.has(staffId), sinceStaged: sinceStaged(), speed, camera: !!askSwoop(KIND, { plan: true }), films: swoopsOn() });
    const pay = pays.get(staffId), raised = !!pay && pay.from !== pay.to;
    const played = size === 'full' && full('path', r, pathBeats({ long: first, pay: raised }));
    // No good place for the camera: the small card tells it instead.
    const small = size === 'small' || (size === 'full' && !played);
    asked = { size, first, played };
    if (small) waiting.push({ kind: 'path', id: staffId, others: [], at: clock });
    if (played || small) dropCheer(staffId);
  }

  // Where the camera stands: near the overhead view's side, high enough to see over the screen, with
  // them, the plate in their hands and its place on the desk in sight, and nobody in between.
  // A legend's is the one that shows the most faces: people beyond them, once they have turned round.
  // A path's goes as far round as a legend's only when no nearer side will do, and stands further off, from
  // any side, only when that fails too (`go`).
  function shot(kind, r, desk, go = 0) {
    const sees = askSwoop('sight'), all = [...TURNS, ...ROUND], turns = kind === 'path' ? [TURNS, ROUND, all][go] : all;
    if (!sees) return null;
    // Where they will stand: a step back from the seat.
    const { rotY } = desk.seat, x = r.pos.x - sin(rotY) * STEP_BACK, z = r.pos.z - cos(rotY) * STEP_BACK, stand = { x, z };
    const at = plateAt(desk.obj), upright = aspect() < 1, lookFrom = (rt, side) => [x + rt[0] * side, upright ? 0.45 : 0.86, z + rt[1] * side];
    const others = [...recs.values()].filter((o) => o !== r && !o.hidden), views = [];
    for (const pitch of PITCHES) for (const turn of turns) {
      const yaw = getYaw() + turn, d = [sin(yaw), cos(yaw)], rt = [cos(yaw), -sin(yaw)];
      // 1 straight behind their desk, where their own chair rolls to, -1 straight in front of it.
      const behind = d[0] * sin(at.turn) + d[1] * cos(at.turn);
      // The frames that have the plate on the desk in the picture.
      const dx = at.x - x, dz = at.z - z, usual = { side: upright ? 0 : ASIDE, near: NEAR, cut: 0 };
      const frames = kind !== 'path' ? [usual] : go === 2 ? widerFrames({ upright, near: NEAR })
        : pathFrames({ ...usual, across: dx * rt[0] + dz * rt[1], toward: dx * d[0] + dz * d[1], turn: at.turn - yaw, aspect: aspect(), high: lensHalf(LENS, aspect()) });
      for (const { side, near, cut } of frames) {
        const pos = (k, rise = Math.tan(pitch)) => [x + d[0] * k + rt[0] * side, 0.8 + k * rise, z + d[1] * k + rt[1] * side];
        // Where someone is from the lens k metres away: how deep into the picture, and how far across it.
        const from = (k, p) => { const [cx, , cz] = pos(k); return { deep: (cx - p.x) * d[0] + (cz - p.z) * d[1], across: (p.x - cx) * rt[0] + (p.z - cz) * rt[1] }; };
        // How square on that plate is seen: along the line to it, since it is close and off to one side.
        const [cx, , cz] = pos(near - PUSH), square = Math.abs((cx - at.x) * sin(at.turn) + (cz - at.z) * cos(at.turn)) / hypot(cx - at.x, cz - at.z);
        let cost = Math.abs(turn) * 0.5 + pitch + (kind === 'path' ? (1 - square) * 0.8 + cut * CUT_COST + (near - NEAR) * AWAY_COST : 0);
        // Whoever sits nearer the camera is seen from behind, the bigger the nearer.
        for (const o of others) {
          const { deep, across } = from(near, o.pos);
          if (deep > 0.2 && deep < near - 0.2 && Math.abs(across) < deep * 0.6) cost += (kind === 'path' ? 0.7 : 3) / max(0.6, deep);
        }
        const faces = kind === 'path' ? [] : others.filter((o) => {
          const { deep, across } = from(ROOM_FAR, o.pos);
          return deep > ROOM_FAR + 0.2 && Math.abs(across) < deep * ROOM_WIDE && cos(toward(o, r.pos) - yaw) > 0.3;
        });
        views.push({ yaw, d, rt, pos, near, look: lookFrom(rt, side), faces, behind, square, cost });
      }
    }
    // Whether the plate on the desk can be read where the camera stops: not edge-on, and every letter in the
    // picture, clear of the card, and past everyone's head and the furniture.
    const heads = [stand, ...others.map((o) => o.pos)];
    const legible = ({ pos, near, look, square }) => {
      if (square < EDGE_ON) return false;
      const lens = pos(near - PUSH), { f, right, up } = basis(lens, look), high = lensHalf(LENS, aspect());
      return LETTERS.every((s) => {
        const q = [at.x + cos(at.turn) * s, at.y + 0.1, at.z - sin(at.turn) * s], way = q.map((c, i) => c - lens[i]);
        const dot = (v) => v[0] * way[0] + v[1] * way[1] + v[2] * way[2], deep = dot(f) * high, a = dot(right) / (deep * aspect()), b = dot(up) / deep;
        if (deep <= 0 || Math.abs(a) > 1 || Math.abs(b) > 1 || (aspect() > CARD.aspect && a > CARD.x && b < CARD.y)) return false;
        const flat = way[0] ** 2 + way[2] ** 2;
        for (const h of heads) {
          const k = ((h.x - lens[0]) * way[0] + (h.z - lens[2]) * way[2]) / flat;
          if (k > 0 && k < 1 && hypot(lens[0] + way[0] * k - h.x, lens[2] + way[2] * k - h.z) < HEAD_R && lens[1] + way[1] * k < HEAD_Y + HEAD_TOP) return false;
        }
        return sees([q[0], at.y + 0.13, q[2]], lens);
      });
    };
    // What each place shows, by single sight lines first: a rating takes far more of them, so only the places
    // left are rated, the likeliest first, until none can be better.
    // At best the plate in their hands is in sight from end to end (3), nothing stands close beside them at the
    // edge of the picture (2), and the middle of what they hold is in sight (1). Their face, and the plate's
    // place, always are.
    const shows = (v) => {
      if (kind === 'path' && !legible(v)) return -1;
      const { d, rt, pos, near } = v, lens = pos(FAR), wide = kind === 'path' ? lens : pos(ROOM_FAR, ROOM_RISE), held = [x + d[0] * PLATE_Z, PLATE_Y, z + d[1] * PLATE_Z];
      if (others.some((o) => offLine(o.pos, lens, stand) < CLEAR_M)) return -1;
      // The way in curves down to the lens, so beside a column it would clip the top.
      if ((office.current.columns ?? []).some((c) => wide[1] < c.h + COLUMN_M && hypot(c.x - wide[0], c.z - wide[2]) < COLUMN_M)) return -1;
      const all = kind === 'path' ? [lens, pos(near)] : [lens, pos(near), wide];
      if (!all.every((c) => sees([x, HEAD_Y, z], c, 0.3) && (kind !== 'path' || sees([at.x, at.y + 0.13, at.z], c)))) return -1;
      // Nor do they fly through a wall on the way in from the overhead view, or on the way back.
      if (!all.every((c) => sees(held, c)) || !sees([wide[0] + sin(getYaw()) * OPEN_M, wide[1] + OPEN_M * 0.7, wide[2] + cos(getYaw()) * OPEN_M], wide)) return 0;
      if (![lens, pos(near)].every((c) => sees([x, WAIST_Y, z], c))) return 1;
      if (kind !== 'path') return 2;
      if (![-0.6, 0.9].every((s) => sees([x + rt[0] * s, HEAD_Y + 0.3, z + rt[1] * s], lens))) return 1;
      return [-HELD_HALF, HELD_HALF].every((s) => sees([held[0] + rt[0] * s, PLATE_Y, held[2] + rt[1] * s], lens)) ? 3 : 2;
    };
    const ranks = [];
    for (const v of views) {
      const n = shows(v);
      if (n >= (kind === 'path' ? 1 : 0)) (ranks[3 - n] ??= []).push(v);
    }
    // A pillar, a plant or a cooler standing large before the room, or before them in the close-up, counts
    // against a place, and only the faces no furniture hides count for it.
    const rooms = new Map();   // the wide picture is the same at every pitch
    const room = (v) => {
      if (rooms.has(v.yaw)) return rooms.get(v.yaw);
      const lens = v.pos(ROOM_FAR, ROOM_RISE);
      let faces = 0;
      for (const o of v.faces) if (faces < FULL_ROOM && sees([o.pos.x, HEAD_Y, o.pos.z], lens)) faces++;
      const q = { faces, cost: covered(sees, lens, v.look, ROOM_LENS, ROOM_FAR - 0.6) * COVER_COST - faces * FACE_WORTH };
      rooms.set(v.yaw, q);
      return q;
    };
    const most = kind === 'path' ? MOST_COVERED : 1, corner = kind === 'path' ? CORNER_COST : COVER_COST;
    for (const left of ranks) {
      if (kind !== 'path') for (const v of left ?? []) v.cost += room(v).cost;
      while (left?.length) {
        const v = left.reduce((a, b) => (b.cost < a.cost ? b : a));
        // What stands in the close-up only ever makes a place worse.
        if (v.cover === undefined) { v.cover = covered(sees, v.pos(v.near), v.look, LENS, v.near - 0.7, most); v.cost += v.cover * corner; continue; }
        left.splice(left.indexOf(v), 1);
        const { yaw, d, rt, pos, near, look, behind, square, cover } = v, lens = pos(FAR);
        if (kind === 'path' && (cover > most || covered(sees, lens, look, LENS, FAR - 0.7, most) > most)) continue;
        return { yaw, d, rt, pos, near, lens, at, behind, stand, faces: kind === 'path' ? 0 : min(v.faces.length, room(v).faces), look, square, cover };
      }
    }
    return kind === 'path' && go < 2 ? shot(kind, r, desk, go + 1) : null;
  }
  // The share of the picture from `lens` toward `look` that something fills nearer than `deep` metres. Once
  // it is more than `most` it counts as all of it, and nothing more is looked at. Of a picture taller than the
  // shot, only the middle: the rest is ceiling and floor, and the card.
  function covered(sees, lens, look, fov, deep, most = 1) {
    const { f, right, up } = basis(lens, look), high = Math.tan((fov * PI) / 360), wide = lensHalf(fov, aspect()) * aspect(), [across, down] = GRID;
    let hit = 0;
    for (let i = 0; i < across; i++) for (let k = 0; k < down; k++) {
      const a = ((2 * i + 1) / across - 1) * wide, b = ((2 * k + 1) / down - 1) * high;
      if (!sees(lens, lens.map((c, j) => c + (f[j] + right[j] * a + up[j] * b) * deep), 0, true) && ++hit > most * across * down) return 1;
    }
    return hit / (across * down);
  }
  // The way someone faces once they have turned to a place, someone in a chair as far as it goes.
  function toward(o, p) {
    const home = o.goal?.yaw ?? o.yaw, off = wrap(atan2(p.x - o.pos.x, p.z - o.pos.z) - home);
    return home + (o.char.seated ? max(-SWIVEL, min(SWIVEL, off)) : off);
  }
  // Nobody walks while someone is filmed but the two who come over. Whoever is right in front of the
  // camera as it starts walks on, out of the picture.
  function keepsOut(r) {
    if (run?.size !== 'full' || r === run.r || run.mates.includes(r)) return false;
    return offLine(r.pos, run.view.lens, run.r.pos) > PASS_M;
  }
  // Someone else's plate between the camera and them would be the biggest thing in the picture.
  function inFront(r) {
    if (!r) return false;
    const { d, lens, stand } = run.view, desk = office.current.desks.find((o) => o.id === r.seat), plate = desk && plateAt(desk.obj);
    const nearer = (p) => (p.x - stand.x) * d[0] + (p.z - stand.z) * d[1] > 0.3;
    return nearer(r.pos) || (!!plate && nearer(plate) && offLine(plate, lens, stand) < PLATE_CLEAR_M);
  }
  // How far someone is from the stretch of floor between the lens and a place.
  function offLine(o, [ax, , az], b) {
    const dx = b.x - ax, dz = b.z - az, k = max(0, min(1, ((o.x - ax) * dx + (o.z - az) * dz) / (dx * dx + dz * dz || 1)));
    return hypot(o.x - ax - dx * k, o.z - az - dz * k);
  }

  function full(kind, r, beats) {
    if (spotlights.current()) return false;   // another scene has the camera
    const desk = r.char.seated && !r.path.length && r.mode === 'placed' ? deskOf(r) : null;
    const view = desk && shot(kind, r, desk);
    if (!view || !askSwoop(KIND, { keys: keys(kind, view, beats) })) return false;
    if (run) finish(run, true);
    const s = run = { kind, size: 'full', id: r.id, r, view, beats, t: 0, at: clock, mates: [], room: [], others: [], home: r.yaw, turned: view.yaw };
    r.temp = {
      anim: 'idle', t: 1e6, keepPos: true, moment: KIND, stage: { beat: 'stand', role: kind === 'path' ? 'senior' : 'legend' },
      tick: (o, dt) => { o.yaw += wrap(s.turned - o.yaw) * (1 - Math.exp(-dt * 11)); return false; },
    };
    // The chair goes back and away from the camera, further when they turn round to where it rolls to.
    const turn = desk.obj.rotation.y, back = [sin(turn), cos(turn)], across = [cos(turn), -sin(turn)];
    const { L } = office.current, wall = min(...[[back[0], r.pos.x, L.W], [back[1], r.pos.z, L.D]].map(([b, p, w]) => (Math.abs(b) < 0.1 ? Infinity : w / 2 - p * Math.sign(b)))) - WALL_M;
    const off = view.behind > 0 ? ROLL_CLEAR : ROLL_ASIDE, aside = view.d[0] * across[0] + view.d[1] * across[1] > 0 ? -off : off, roll = min(wall, view.behind > 0 ? ROLL_FAR : ROLL);
    s.chairAt = { x: r.pos.x + back[0] * roll + across[0] * aside, z: r.pos.z + back[1] * roll + across[1] * aside };
    chairs.push({ r, deskId: desk.id, chair: office.freeChair(desk.id, true), k: 0, z: null, aside, roll, seat: { x: r.pos.x, z: r.pos.z }, back, sat: 0 });
    s.key = spotlights.begin(KIND, () => finish(s, true), beats.end, null, null, true);
    if (kind === 'path') {
      s.plate = nameplate(r.staff.path);
      s.plate.position.set(0, PLATE_Y, PLATE_Z);
      s.plate.visible = false;
      r.char.root.add(s.plate);
      gather(s);
    }
    return true;
  }
  function keys(kind, { pos, near, look }, b) {
    const key = (t, k) => ({ t, pos: pos(k), look, fov: LENS }), over = (t) => ({ t, overhead: true });
    const room = (t, k) => ({ t, pos: pos(k, ROOM_RISE), look, fov: ROOM_LENS });
    if (kind === 'legend') {
      // The room as it turns, in to them while it holds its breath, and out again as it cheers.
      return [over(0), room(1, ROOM_FAR), room(b.hush, ROOM_FAR - 0.2), key(b.halo - 0.15, NEAR), key(b.card, NEAR - 0.06), room(b.card + 1.1, ROOM_FAR - 0.5), room(b.close, ROOM_FAR - 0.3), over(b.end)];
    }
    return [over(0), key(min(1.05, b.put - 0.1), FAR), key(b.down, FAR - 0.05), key(b.stats[0], near), key(b.close, near - PUSH), over(b.end)];
  }

  // Two people come over to stand beside and behind them; anyone sitting close by joins in from the chair.
  function gather(s) {
    const { r, view: { d, rt, lens, yaw, stand } } = s, nav = office.nav(), sees = askSwoop('sight');
    // Nobody whose way there leads between the camera and them, or through the chair that has just rolled out.
    const clear = (o, q) => {
      const way = [o.pos, ...nav.path({ x: o.pos.x, z: o.pos.z }, q)];
      return way.slice(1).every((b, i) => offLine(s.chairAt, [way[i].x, 0, way[i].z], b) > CHAIR_M
        && [0.25, 0.5, 0.75, 1].every((k) => offLine({ x: way[i].x + (b.x - way[i].x) * k, z: way[i].z + (b.z - way[i].z) * k }, lens, stand) > CLEAR_M));
    };
    const free = [...recs.values()].filter((o) => o !== r && here(o) && o.mode === 'placed' && !o.path.length && !o.temp && o.staff.mood === 'ok');
    const seats = [...recs.values()].filter((o) => !o.hidden && o.char.seated);
    for (const deep of [-0.15, -0.45, -0.8, -1.15, -1.5]) for (const side of [-0.75, 0.75, -1.05, 1.05, -1.35, 1.35, -0.45, 0.45]) {
      if (s.mates.length === 2) break;
      const q = { x: stand.x + d[0] * deep + rt[0] * side, z: stand.z + d[1] * deep + rt[1] * side };
      const far = (o) => hypot(o.pos.x - q.x, o.pos.z - q.z);
      // Off every chair: their backs and arms reach past what the walk grid blocks.
      if (hypot(s.chairAt.x - q.x, s.chairAt.z - q.z) < SEAT_M || office.current.desks.some((k) => k.id !== r.seat && hypot(k.seat.x - q.x, k.seat.z - q.z) < SEAT_M)) continue;
      if (nav.isBlocked(q.x, q.z, 0.28) || [lens, s.view.pos(s.view.near)].some((c) => offLine(stand, c, q) < HIDES_M || offLine(q, c, s.view.at) < HIDES_M) || !sees([q.x, HEAD_Y, q.z], lens)) continue;
      if (s.mates.some(({ temp: { goal } }) => hypot(goal.x - q.x, goal.z - q.z) < 0.7 || offLine(goal, lens, q) < HIDES_M || offLine(q, lens, goal) < HIDES_M)) continue;
      const m = free.filter((o) => !o.temp && far(o) < COME_M).sort((a, b) => far(a) - far(b)).find((o) => clear(o, q));
      if (!m || seats.some((o) => o !== m && o !== r && far(o) < 0.55)) continue;
      // Half towards them, half towards the camera.
      m.temp = { anim: 'idle', t: 1e6, goal: { ...q, yaw: yaw + wrap(atan2(stand.x - q.x, stand.z - q.z) - yaw) / 2 }, moment: KIND, stage: { beat: 'gather', role: 'colleague', target: r.char.root } };
      walkTo(m, m.temp.goal, true);
      s.mates.push(m);
    }
    s.room = free.filter((o) => !o.temp && o.char.seated && hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) < NEAR_M);
    for (const o of s.room) watch(s, o, 0.35);
  }
  // They stop what they are doing and turn to whoever it is about, someone in a chair as far as it goes.
  function watch(s, o, delay) {
    const yaw = toward(o, s.r.pos);
    o.path = [];
    o.temp = {
      anim: o.char.seated ? 'sit' : 'idle', t: 1e6, delay, keepPos: true, back: true, moment: KIND, stage: { beat: 'watch', role: 'coworker', target: s.r.char.root },
      tick: (p, dt) => { p.yaw += wrap(yaw - p.yaw) * (1 - Math.exp(-dt * 7)); return false; },
    };
    o.char.lookAt(new Vector3(s.r.pos.x, HEAD_Y, s.r.pos.z), { hold: s.beats.end - s.t });
  }

  const once = (s, key, at, fn) => { if (!s[`did_${key}`] && s.t >= at) { s[`did_${key}`] = true; fn(); } };
  const beat = (s, name) => { for (const m of [s.r, ...s.mates, ...s.room]) if (m.temp?.moment === KIND) m.temp.stage.beat = name; };
  function applaud(people, standing) {
    for (const m of people) {
      if (m.temp?.moment !== KIND || m.path.length) continue;
      m.temp.anim = m.char.seated ? 'growthclapsit' : standing;
      m.char.express('delighted', { hold: 4 });
    }
  }
  // Up behind them on both sides, so it frames their face and never crosses it.
  function confetti({ r, view: { d, rt } }) {
    for (const s of [-0.75, 0.75]) burst({ x: r.pos.x - d[0] * 1.1 + rt[0] * s, z: r.pos.z - d[1] * 1.1 + rt[1] * s }, { spread: 0.35, power: 0.62 });
  }
  // The plate reads from both sides: whichever turn is less far round.
  const nearest = (turn, from) => (Math.abs(wrap(turn - from)) > PI / 2 ? turn + PI : turn);

  function pathStep(s) {
    const { r, beats: b, view: { at, yaw } } = s, face = (n) => r.char.express(n, { hold: 9 }), last = b.stats.length - 1;
    once(s, 'up', b.up, () => { r.temp.anim = 'showplate'; s.plate.visible = true; face('delighted'); });
    if (!s.from) s.plate.scale.setScalar(max(0.001, ease((s.t - b.up) / 0.25)));
    once(s, 'card', b.card, () => open(s));
    // Round to the desk, and up it goes.
    once(s, 'put', b.put, () => { r.temp.anim = 'putplate'; face('ok'); beat(s, 'plate'); });
    once(s, 'round', b.put + LIFT_S, () => { s.turned = s.home; });
    once(s, 'hop', b.down - HOP, () => {
      r.char.root.updateMatrixWorld(true);
      parent.attach(s.plate);
      s.from = { p: s.plate.position.clone(), q: s.plate.quaternion.clone(), to: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), nearest(at.turn, s.home)) };
    });
    if (s.from && !s.placed) {
      const k = min(1, (s.t - (b.down - HOP)) / HOP), e = ease(k), { p, q, to } = s.from;
      s.plate.position.set(p.x + (at.x - p.x) * e, p.y + (at.y - p.y) * e + sin(PI * k) * 0.16, p.z + (at.z - p.z) * e);
      s.plate.quaternion.slerpQuaternions(q, to, e);
    }
    once(s, 'down', b.down, () => { s.plate.removeFromParent(); s.placed = true; });
    once(s, 'back', b.down + 0.15, () => { s.turned = yaw; r.temp.anim = 'idle'; face('awed'); });
    b.stats.forEach((t, i) => once(s, `stat${i}`, t, () => {
      card('stat', { i });
      face('delighted');
      r.temp.anim = i < last ? 'growthpump' : 'celebrate';
      if (i === last) { beat(s, 'cheer'); confetti(s); applaud([...s.mates, ...s.room], 'growthclap'); }
    }));
    if (last) once(s, 'rest', b.stats[0] + 0.5, () => { r.temp.anim = 'idle'; });
    once(s, 'means', b.means, () => { card('means'); beat(s, 'after'); r.temp.anim = 'idle'; face('proud'); });
  }
  // The plate stands on their hands, wherever their arms have it this frame.
  function posed() {
    const s = run;
    if (!s?.plate?.visible || s.from) return;
    const { root } = s.r.char, [a, b] = s.r.char.probe().hands;
    root.worldToLocal(a.add(b).multiplyScalar(0.5));
    s.plate.position.set(0, a.y + GRIP[0], a.z + GRIP[1]);
  }
  function legendStep(s) {
    const { r, beats: b } = s, face = (n) => r.char.express(n, { hold: 9 });
    once(s, 'turn', b.turn, () => {
      face('ok');
      const all = [...recs.values()].filter((o) => o !== r && here(o) && (!o.temp || o.temp.perkKey) && o.staff.mood !== 'burnout');
      s.room = all.filter((o) => !o.temp);
      s.room.forEach((o, i) => watch(s, o, (i % 5) * 0.07));
      // Someone on the couch or at the arcade only looks up from it.
      for (const o of all) if (o.temp?.perkKey) o.char.lookAt(new Vector3(r.pos.x, HEAD_Y, r.pos.z), { hold: b.close - s.t });
    });
    once(s, 'hush', b.hush, () => { beat(s, 'hush'); face('worried'); for (const o of s.room) o.char.express('awed', { hold: b.halo - b.hush + 0.4 }); });
    once(s, 'halo', b.halo, () => { beat(s, 'halo'); face('awed'); s.lit = b.halo; });
    once(s, 'cheer', b.halo + 0.5, () => { beat(s, 'cheer'); confetti(s); r.temp.anim = 'celebrate'; face('delighted'); applaud(s.room, 'celebrate'); });
    once(s, 'card', b.card, () => open(s));
    once(s, 'means', b.means, () => card('means'));
    once(s, 'calm', b.means + 1.2, () => { r.temp.anim = 'growthpump'; face('proud'); });
  }
  // How big the halo is as it comes on: past its size and back.
  const halo = (t) => (t < 0.22 ? 1.35 * ease(t / 0.22) : 1 + 0.35 * (1 - ease((t - 0.22) / 0.25)));

  function begin(w) {
    const r = recs.get(w.id);
    // Nobody to stage any more: the card alone.
    if (!here(r)) { open({ ...w, size: 'small' }); card('skip'); return; }
    const home = r.yaw, seated = r.char.seated;
    run = { ...w, r, size: 'small', beats: SMALL, t: 0, mates: [], room: [] };
    r.path = [];
    r.temp = {
      anim: seated ? 'sit' : 'idle', t: 1e6, keepPos: true, back: true, moment: KIND, stage: { beat: 'small', role: 'senior' },
      tick: (o, dt) => {
        const off = wrap(getYaw() - home), yaw = home + (seated ? max(-SWIVEL, min(SWIVEL, off)) : off);
        o.yaw += wrap(yaw - o.yaw) * (1 - Math.exp(-dt * 9));
        return false;
      },
    };
    r.char.express('delighted', { hold: 4 });
  }
  function smallStep(s) {
    const { r, beats: b } = s;
    once(s, 'open', 0, () => open(s));
    once(s, 'stats', b.stats, () => {
      card('stat', { all: true });
      r.temp.anim = r.char.seated ? 'growthpumpsit' : 'growthpump';
      r.char.setEmote('sparkle');
      r.emoteT = b.close - b.stats;
      if (s.kind === 'legend') s.lit = b.stats;
    });
    once(s, 'means', b.means, () => card('means'));
  }

  function finish(s, cut = false) {
    if (run !== s) return;
    run = null;
    if (cut && !s.did_close) {
      if (!s.did_card && !s.did_open) open(s);
      card('skip');
    } else if (!s.did_close) card('close');
    s.plate?.removeFromParent();
    if (s.kind === 'legend') s.r.char.setLegend(true);
    spotlights.end(s.key);
    for (const m of [s.r, ...s.mates, ...s.room]) {
      if (m.temp?.moment !== KIND) continue;
      m.temp = null;
      // Whoever it was about sits straight down again (rollChairs).
      if (m.goal && !(m === s.r && s.chairAt) && hypot(m.goal.x - m.pos.x, m.goal.z - m.pos.z) > 0.05) walkTo(m, m.goal);
    }
    if (s.size === 'full') askSwoop(KIND, { ended: true });
  }

  // A chair rolls out behind them as they stand up, and in once they sit again.
  function rollChairs(dt) {
    for (const q of [...chairs]) {
      const { r } = q, up = r.temp?.moment === KIND;
      if (q.chair) {
        q.z ??= q.chair.position.z;
        q.k += ((up ? 1 : 0) - q.k) * (1 - Math.exp(-dt * 10));
        q.chair.position.z = q.z + q.k * q.roll;
        q.chair.position.x = q.k * q.aside;
        // They stand a step back from the desk's edge.
        if (up || (r.char.seated && !r.temp && !r.path.length && q.k > 0.001)) { r.pos.x = q.seat.x + q.back[0] * q.k * STEP_BACK; r.pos.z = q.seat.z + q.back[1] * q.k * STEP_BACK; }
      }
      if (recs.get(r.id) === r && q.chair && (up || q.k > 0.02 || (q.sat += dt) < 0.4)) continue;
      office.freeChair(q.deskId, false);
      chairs.splice(chairs.indexOf(q), 1);
    }
  }

  function update(dt) {
    clock += dt;
    rollChairs(dt);
    if (run) {
      const s = run, { r } = s;
      s.t += dt;
      if (recs.get(r.id) !== r || r.temp?.moment !== KIND) finish(s, true);
      else {
        // Nothing over anyone's head while they are filmed: it would show through whoever is in front.
        if (s.size === 'full') for (const m of recs.values()) if (m.char.emote) m.char.setEmote(null);
        if (s.size === 'small') smallStep(s); else if (s.kind === 'path') pathStep(s); else legendStep(s);
        if (s.lit !== undefined) r.char.setLegend(true, halo(s.t - s.lit));
        once(s, 'close', s.beats.close, () => card('close'));
        if (s.t >= (s.beats.end ?? s.beats.close)) finish(s);
      }
    }
    for (const w of [...legends]) {
      if ((w.t += dt) < LAST_CALL_S && swoopsOn() && recs.has(w.id)) continue;
      legends.splice(legends.indexOf(w), 1);
      if (recs.has(w.id)) waiting.push({ kind: 'legend', id: w.id, others: [], at: clock });
    }
    if (!run && waiting.length && !training.debug && !askSwoop('filming') && !spotlights.current()) begin(waiting.shift());
  }
  function filmed(skipped) { if (run?.size === 'full' && skipped) finish(run, true); }
  function reset() {
    if (run) finish(run, true);
    waiting.length = legends.length = 0;
    crowned.clear();
    for (const q of chairs.splice(0)) office.freeChair(q.deskId, false);
  }

  const onPick = (e) => picked(e.detail), onStop = () => stopOver();
  if (typeof window !== 'undefined') {
    window.addEventListener('hitl:pathPicked', onPick);
    window.addEventListener('hitl:stopOver', onStop);
  }
  return {
    land, legend, keepsOut, filmed, update, posed, reset,
    awaits: (id) => legends.some((w) => w.id === id) || (run?.kind === 'legend' && run.id === id),
    get wanted() { return legends.some((w) => { const r = recs.get(w.id); return r && !r.hidden && !r.goal?.hidden; }); },
    hidesHalo: (id) => legends.some((w) => w.id === id) || waiting.some((w) => w.kind === 'legend' && w.id === id) || (run?.kind === 'legend' && run.id === id && run.lit === undefined),
    hidesPlate: (id) => run?.size === 'full' && (run.id === id ? run.kind === 'path' && !run.placed : inFront(recs.get(id))),
    setSpeed(k) { speed = k; },
    get active() { return !!run; },
    // Checks: what is playing and how far in, and how the last path's scene was settled.
    get debug() { return run ? { id: run.id, kind: run.kind, size: run.size, t: +run.t.toFixed(3), beats: run.beats, cast: [run.r, ...run.mates, ...run.room].map((m) => m.id), placed: !!run.placed, cover: run.view?.cover, square: run.view?.square } : null; },
    get asked() { return asked; },
    dispose() {
      if (typeof window === 'undefined') return;
      window.removeEventListener('hitl:pathPicked', onPick);
      window.removeEventListener('hitl:stopOver', onStop);
    },
  };
}
