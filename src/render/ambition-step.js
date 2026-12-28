// A step of what the company is for is reached, and it isn't the last (`ambitionStep`): the piece in the office has
// just grown (index.js pops it), and the nearest few people turn to it and cheer. The clock keeps running and the
// camera stays where it is. While something else has the floor, or the piece's model is still loading, it waits a
// little, and is dropped if that takes long.
// A standup holds it back only when everybody near is in it, and not when the player asks to see it.
// UI and audio hear `hitl:ambitionStep` { id, stage, seconds, inView } on the frame the piece grows, every time it
// plays, and `hitl:ambitionCheer` { staffId, seconds } as each person's arms go up. Nothing cuts it short.
// inView: the player asked to see it, or the piece is in the picture and under no panel.
// For a player who missed it, again() plays it once more (index.js showAmbitionPiece), and this time everybody who
// cheers can be seen doing it from where the camera ends up: some may have to run up to the piece for it, and
// anybody who passes close by stops and joins in.
import { askSwoop } from './swoop.js';
import { pickSpot, spotDebug, spotRing } from './spots.js';

// near: metres from the piece; look: seconds they look at it before they cheer; turn: how far round somebody who
// stays in their chair can look, and show: how far from the camera a cheer is turned, radians; arrive: seconds the
// camera takes to the piece when it is played again.
export const STEP = { most: 3, lowMost: 2, near: 9, after: 0.25, apart: 0.14, look: 0.5, cheer: 2, turn: 1.75, show: 0.6, waits: 12, arrive: 0.6 };
// Played again. least: how many are seen to cheer; ring: metres from the piece they run up to; walk: and no further
// than this; run: metres a second; glance: seconds somebody who ran up looks before they cheer. body: metres free
// round them. apart, wide, deep: metres between two people, on the floor and in the picture. join: metres from the
// piece at which somebody passing stops, while more than `late` seconds of the cheer are left.
const ASKED = { least: 2, ring: [1.6, 1.9, 2.2, 2.5, 2.8, 3.1, 3.4], walk: 6, run: 2.6, glance: 0.2, body: 0.27, apart: 0.6, wide: 0.45, deep: 1.3, join: 3.6, late: 1.2 };
// The parts of somebody cheering that have to show: metres to either side and up, from the knees to the raised hands.
const BODY = { across: [-0.32, 0, 0.32], up: [0.25, 0.5, 0.8, 1.05, 1.25] }, SIGHT_M = 20, CHAIR_R = 0.28;
const { abs, atan2, sin, cos, hypot, max, min, exp, SQRT2 } = Math;
const between = (a, b) => atan2(sin(a - b), cos(a - b));
const toward = (from, at) => atan2(at.x - from.x, at.z - from.z);

// Which way somebody faces to look at `at`: from a chair, no further round than the desk allows.
export const facing = (r, at) => {
  const to = toward(r.pos, at);
  return r.char.seated && r.goal ? r.goal.yaw + max(-STEP.turn, min(STEP.turn, between(to, r.goal.yaw))) : to;
};

// And as they cheer: standing, no further from the camera than their raised arms still show past the head.
export const shown = (r, at, camYaw) => (r.char.seated ? facing(r, at) : camYaw + max(-STEP.show, min(STEP.show, between(facing(r, at), camYaw))));

// Who cheers: the nearest who can stop what they do.
export function cheerers(all, at, { free, most = STEP.most }) {
  const far = (r) => hypot(r.pos.x - at.x, r.pos.z - at.z);
  return all.filter((r) => far(r) < STEP.near && free(r)).sort((a, b) => far(a) - far(b)).slice(0, most);
}

// Whether two people's bodies keep clear of each other, on the floor and in a picture taken from `yaw`: the
// nearer one stands neither against the other nor in front of them.
export function clearOfEach(p, q, yaw) {
  const dx = p.x - q.x, dz = p.z - q.z;
  return hypot(dx, dz) >= ASKED.apart && !(abs(dx * cos(yaw) - dz * sin(yaw)) < ASKED.wide && abs(dx * sin(yaw) + dz * cos(yaw)) < ASKED.deep);
}

// Who cheers when the player asked to see it, each with the place they do it: the nearest who are in full view
// where they get up or stand (stands(r)), and then, for fewer than ASKED.least, whoever has the shortest way to a
// place round the piece that is. seen(p): the player sees all of somebody there. room(p): a body fits there.
// others: { x, z } of people who stay where they are. way(r, p): metres they go, Infinity without a way.
// -> [{ r, at, to, far }]; to: they have to go there first, far metres.
export function audience(all, at, { free, stands, seen, room, way, others = [], yaw, most = STEP.most, debug }) {
  const far = (r) => hypot(r.pos.x - at.x, r.pos.z - at.z), out = [];
  const people = all.filter((r) => far(r) < STEP.near && free(r)).sort((a, b) => far(a) - far(b));
  const fits = (p) => [...others, ...out.map((o) => o.at)].every((q) => clearOfEach(p, q, yaw));
  for (const r of people) {
    const p = out.length < most && stands(r);
    if (p && seen(p) && fits(p)) out.push({ r, at: p, far: 0 });
  }
  while (out.length < ASKED.least) {
    const rest = people.filter((r) => !out.some((o) => o.r === r));
    if (!rest.length) break;
    // The nearest first, so that hardly any place is looked at once one is found: no way is shorter than the
    // straight line.
    const places = [...spotRing(at, { radii: ASKED.ring, count: 16, start: yaw })].map((p) => {
      const [r] = rest.map((r) => ({ r, line: hypot(r.pos.x - p.x, r.pos.z - p.z) })).sort((a, b) => a.line - b.line);
      return { ...p, ...r };
    }).sort((a, b) => a.line - b.line);
    let best = ASKED.walk;
    const spot = pickSpot(at, {
      candidates: places, needs: ['near', 'room', 'apart', 'seen', 'way'], debug, moment: 'ambition_step', search: `cheer${out.length}`,
      checks: { near: (p) => p.line < best, room, apart: fits, seen, way: (p) => { p.far = way(p.r, p); return p.far < best; } },
      score: (p) => (best = p.far),
    });
    if (!spot) break;
    const to = { x: spot.x, z: spot.z };
    out.push({ r: spot.r, at: to, to, far: spot.far });
  }
  return out;
}

const tell = (name, detail) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(name, { detail })); };

// free(r): whether somebody can stop and cheer where they are. cheer(crowd, how): sync.js cheerThere. clear(ready):
// whether nothing else has the floor; ready: somebody near can cheer, or the player asked. grow(piece): pops it,
// unless it is growing already. stands(r): where somebody gets up to from their chair, or null. inPicture(p): whether
// the view has all of somebody there once the camera has come to rest (camera.js shows).
export function createAmbitionSteps({ office, recs, free, cheer, clear, stands = () => null, inPicture = () => true, getYaw = () => Math.PI / 4, low = () => false, burst = () => {}, grow = () => {} }) {
  let due = null, playing = 0;   // playing: seconds until the last cheer is over
  let watched = null;            // while it plays again, for whoever comes by: { at, piece, seen, cast, left }, left: seconds they can still join
  const crowd = (at) => cheerers([...recs.values()], at, { free, most: low() ? STEP.lowMost : STEP.most });

  // Whether the player sees all of somebody who cheers at p: in the picture, and with no furniture in front.
  function sight() {
    const sees = askSwoop('sight'), yaw = getYaw(), d = [sin(yaw), cos(yaw)];
    return (p) => inPicture(p) && (!sees || BODY.up.every((y) => BODY.across.every((s) => {
      const x = p.x + d[1] * s, z = p.z - d[0] * s;
      return sees([x, y, z], [x + d[0] * SIGHT_M, y + SIGHT_M / SQRT2, z + d[1] * SIGHT_M]);
    })));
  }
  // Everybody who cheers when the player asked, with their places; the nearest few where nobody can be seen.
  function gather(at) {
    const all = [...recs.values()], nav = office.nav(), { L } = office.current, seen = watched.seen;
    const seats = [...office.placed.values()].flatMap((e) => (e.desk?.seat ? [e.desk.seat] : []));
    const cast = audience(all, at, {
      free, seen, yaw: getYaw(), most: low() ? STEP.lowMost : STEP.most, debug: spotDebug(office),
      stands: (r) => (r.char.seated ? r.goal.seated && stands(r) : { x: r.pos.x, z: r.pos.z }),
      room: (p) => abs(p.x) < L.W / 2 - ASKED.body && abs(p.z) < L.D / 2 - ASKED.body && !nav.isBlocked(p.x, p.z, ASKED.body) && seats.every((s) => hypot(s.x - p.x, s.z - p.z) > CHAIR_R + ASKED.body),
      way: (r, p) => { const way = nav.path(r.pos, p); return way?.length ? way.slice(1).reduce((m, q, i) => m + hypot(q.x - way[i].x, q.z - way[i].z), 0) : Infinity; },
      others: all.filter((r) => !r.hidden && !r.char.seated && !r.path.length && !free(r)).map((r) => r.pos),
    });
    return cast.length ? cast : crowd(at).map((r) => ({ r, far: 0 }));
  }

  function start({ id, stage, asked }, piece) {
    grow(piece);
    const at = { x: piece.position.x, z: piece.position.z };
    watched = asked ? { at, piece, seen: sight() } : null;
    const cast = asked ? gather(at) : crowd(at).map((r) => ({ r, far: 0 }));
    playing = STEP.after + STEP.most * STEP.apart + STEP.look + STEP.cheer + max(0, ...cast.map((c) => c.far / ASKED.run));
    if (watched) Object.assign(watched, { cast: new Set(cast.map((c) => c.r)), left: playing - ASKED.late });
    act(cast, at, piece);
    burst(at);
    tell('hitl:ambitionStep', { id, stage, seconds: STEP.after + STEP.look + STEP.cheer, inView: !!asked || inPicture(at) });
  }
  function act(cast, at, piece, after = STEP.after) {
    cheer(cast.map((c) => c.r), (r, k) => ({
      t: (cast[k].to ? ASKED.glance : STEP.look) + STEP.cheer, delay: after + k * STEP.apart, to: cast[k].to, yaw: (spot) => toward(spot, at), moment: 'ambition_step', stage: { beat: 'look', target: piece },
      tick: (rr, dt, part) => {
        const looks = part.t > STEP.cheer, yaw = looks ? facing(rr, at) : shown(rr, at, getYaw());
        const beat = looks ? 'look' : 'cheer';
        if (beat === 'cheer' && part.stage.beat !== beat) tell('hitl:ambitionCheer', { staffId: rr.id, seconds: STEP.cheer });
        part.stage.beat = beat;
        if (part.goal) part.goal.yaw = yaw; else rr.yaw += between(yaw, rr.yaw) * (1 - exp(-dt * 8));
        if (looks) rr.char.setAnim(rr.char.seated ? 'sit' : 'idle');
        return looks;
      },
    }));
    for (const { r, far } of cast) r.char.express('delighted', { hold: STEP.look + STEP.cheer + 1 + far / ASKED.run });
  }
  // Somebody on their way past the piece stops as soon as the player has them in full view, once each.
  function joins() {
    const { at, piece, seen, cast } = watched;
    for (const r of recs.values()) {
      if (cast.has(r) || !r.path.length || hypot(r.pos.x - at.x, r.pos.z - at.z) > ASKED.join || !free(r) || !seen(r.pos)) continue;
      cast.add(r);
      act([{ r, far: 0 }], at, piece, 0);
      playing = max(playing, STEP.look + STEP.cheer);
    }
  }
  return {
    // Two steps in one week are one cheer, for the later of them; the last step has a scene of its own.
    land(events) {
      for (const e of events ?? []) {
        if (e.type === 'ambitionStep') due = { id: e.id, stage: e.stage, t: 0 };
        else if (e.type === 'ambitionDone') due = null;
      }
    },
    // Plays it once more, when the camera is there and the last cheer is over. Returns where the piece stands, or
    // null without one.
    again() {
      const now = office.current?.ambition;
      if (!now) return null;
      due = { id: now.id, stage: now.stage, t: -STEP.arrive, asked: true };
      return { x: now.group.position.x, z: now.group.position.z };
    },
    update(dt) {
      playing = max(0, playing - dt);
      if (watched && (watched.left -= dt) > 0) joins(); else watched = null;
      if (!due) return;
      due.t += dt;
      const piece = office.current?.ambition?.group;
      if (piece && due.t >= 0 && !playing && clear(due.asked || crowd(piece.position).length > 0)) { const d = due; due = null; start(d, piece); }
      else if (due.t > STEP.waits) due = null;
    },
    reset() { due = null; playing = 0; watched = null; },
  };
}
