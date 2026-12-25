// A step of what the company is for is reached, and it isn't the last (`ambitionStep`): the piece in the office has
// just grown (index.js pops it), and the nearest few people turn to it and cheer. The clock keeps running and the
// camera stays where it is. While something else has the floor it waits a little, and is dropped if that takes long.
// UI and audio hear `hitl:ambitionStep` { id, stage, seconds } as the cheer starts, and nothing when there is none.
// near: metres from the piece; look: seconds they look at it before they cheer; turn: how far round somebody who
// stays in their chair can look, and show: how far from the camera a cheer is turned, radians.
export const STEP = { most: 3, lowMost: 2, near: 9, after: 0.25, apart: 0.14, look: 0.5, cheer: 2, turn: 1.75, show: 0.6, waits: 12 };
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

// free(r): whether somebody can stop and cheer where they are. cheer(crowd, how): sync.js cheerThere. clear():
// whether nothing else has the floor.
export function createAmbitionSteps({ office, recs, free, cheer, clear, getYaw = () => Math.PI / 4, low = () => false, burst = () => {} }) {
  let due = null;
  function start({ id, stage }) {
    const piece = office.current?.ambition?.group;
    if (!piece) return;
    const at = { x: piece.position.x, z: piece.position.z };
    const cast = cheerers([...recs.values()], at, { free, most: low() ? STEP.lowMost : STEP.most });
    cheer(cast, (r, k) => ({
      t: STEP.look + STEP.cheer, delay: STEP.after + k * STEP.apart, yaw: (spot) => toward(spot, at), moment: 'ambition_step', stage: { beat: 'look', target: piece },
      tick: (rr, dt, part) => {
        const looks = part.t > STEP.cheer, yaw = looks ? facing(rr, at) : shown(rr, at, getYaw());
        part.stage.beat = looks ? 'look' : 'cheer';
        if (part.goal) part.goal.yaw = yaw; else rr.yaw += between(yaw, rr.yaw) * (1 - exp(-dt * 8));
        if (looks) rr.char.setAnim(rr.char.seated ? 'sit' : 'idle');
        return looks;
      },
    }));
    for (const r of cast) r.char.express('delighted', { hold: STEP.look + STEP.cheer + 1 });
    burst(at);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hitl:ambitionStep', { detail: { id, stage, seconds: STEP.after + STEP.look + STEP.cheer } }));
  }
  return {
    // Two steps in one week are one cheer, for the later of them; the last step has a scene of its own.
    land(events) {
      for (const e of events ?? []) {
        if (e.type === 'ambitionStep') due = { id: e.id, stage: e.stage, t: 0 };
        else if (e.type === 'ambitionDone') due = null;
      }
    },
    update(dt) {
      if (!due) return;
      due.t += dt;
      if (clear()) { const d = due; due = null; start(d); } else if (due.t > STEP.waits) due = null;
    },
    reset() { due = null; },
  };
}
