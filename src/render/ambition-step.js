// A step of what the company is for is reached, and it isn't the last (`ambitionStep`): the piece in the office has
// just grown (index.js pops it), and the nearest few people turn to it and cheer. The clock keeps running and the
// camera stays where it is. While something else has the floor, or the piece's model is still loading, it waits a
// little, and is dropped if that takes long.
// A standup holds it back only when everybody near is in it, and not when the player asks to see it.
// UI and audio hear `hitl:ambitionStep` { id, stage, seconds } on the frame the piece grows, every time it plays, and
// `hitl:ambitionCheer` { staffId, seconds } as each person's arms go up. Nothing cuts it short.
// For a player who missed it, again() plays it once more (index.js showAmbitionPiece).
// near: metres from the piece; look: seconds they look at it before they cheer; turn: how far round somebody who
// stays in their chair can look, and show: how far from the camera a cheer is turned, radians; arrive: seconds the
// camera takes to the piece when it is played again.
export const STEP = { most: 3, lowMost: 2, near: 9, after: 0.25, apart: 0.14, look: 0.5, cheer: 2, turn: 1.75, show: 0.6, waits: 12, arrive: 0.6 };
const { atan2, sin, cos, hypot, max, min, exp } = Math;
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

const tell = (name, detail) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(name, { detail })); };

// free(r): whether somebody can stop and cheer where they are. cheer(crowd, how): sync.js cheerThere. clear(ready):
// whether nothing else has the floor; ready: somebody near can cheer, or the player asked. grow(piece): pops it,
// unless it is growing already.
export function createAmbitionSteps({ office, recs, free, cheer, clear, getYaw = () => Math.PI / 4, low = () => false, burst = () => {}, grow = () => {} }) {
  let due = null, playing = 0;   // playing: seconds until the last cheer is over
  const crowd = (at) => cheerers([...recs.values()], at, { free, most: low() ? STEP.lowMost : STEP.most });
  function start({ id, stage }, piece) {
    grow(piece);
    playing = STEP.after + STEP.most * STEP.apart + STEP.look + STEP.cheer;
    const at = { x: piece.position.x, z: piece.position.z };
    const cast = crowd(at);
    cheer(cast, (r, k) => ({
      t: STEP.look + STEP.cheer, delay: STEP.after + k * STEP.apart, yaw: (spot) => toward(spot, at), moment: 'ambition_step', stage: { beat: 'look', target: piece },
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
    for (const r of cast) r.char.express('delighted', { hold: STEP.look + STEP.cheer + 1 });
    burst(at);
    tell('hitl:ambitionStep', { id, stage, seconds: STEP.after + STEP.look + STEP.cheer });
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
      if (!due) return;
      due.t += dt;
      const piece = office.current?.ambition?.group;
      if (piece && due.t >= 0 && !playing && clear(due.asked || crowd(piece.position).length > 0)) { const d = due; due = null; start(d, piece); }
      else if (due.t > STEP.waits) due = null;
    },
    reset() { due = null; playing = 0; },
  };
}
