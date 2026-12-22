// How well people keep out of each other, and how smoothly they walk, measured on the live renderer
// (checks only). Overlap and smoothness are judged together: keeping people apart by jerking them
// sideways reads as badly as letting them touch.
//
//   const m = crowdMeasure(R, S, { ids });    // everyone in the office when `ids` is left out
//   m.sample(dt);                             // once a frame, after the step
//   m.result();
//
//   pairS     seconds pairs of people spent with their middles nearer than NEED_M, added up
//   nearest   the closest any pair came: { d, who, t }
//   flips     times a walker's sideways drift changed direction, both ways faster than FLIP_V
//   jerks     frames where a walker's sideways speed changed by more than JERK_V
//   walkS     seconds of walking the last two are counted over
//   fastest   the highest walking speed anyone was given, and who
export const NEED_M = 0.44;
const LEVEL_M = 0.6;       // people this far apart in height (one up on a couch or a pod) don't touch
const FLIP_V = 0.3, JERK_V = 0.5;
const TURN_M = 0.1;        // this near a turn in their route, the line to it says nothing about drifting

// How fast a walker moved across the line to the next turn of their route, or null when they weren't
// walking both this frame and the last.
function sideways(was, p, dt) {
  if (!was?.to || !p.to) return null;
  const dx = p.to.x - p.at.x, dz = p.to.z - p.at.z, d = Math.hypot(dx, dz);
  return d < TURN_M ? null : ((p.z - was.z) * dx - (p.x - was.x) * dz) / d / dt;
}

export function crowdMeasure(R, S, { ids = null } = {}) {
  const roots = new Map(), prev = new Map();
  const out = { pairS: 0, nearest: null, flips: 0, jerks: 0, walkS: 0, fastest: { v: 0, who: null } };
  let t = 0;
  const rootOf = (id) => {
    let root = roots.get(id);
    if (!root?.parent) {
      R.scene.traverse((o) => { if (o.userData.staffId !== undefined) roots.set(o.userData.staffId, o.parent); });
      root = roots.get(id);
    }
    return root;
  };
  function sample(dt) {
    t += dt;
    const here = [];
    for (const id of ids ?? S.staff.map((p) => p.id)) {
      const root = rootOf(id), w = R.walkOf(id);
      if (!root?.parent || !root.visible || !w || w.hidden) { prev.delete(id); continue; }
      here.push({ id, x: root.position.x, y: root.position.y, z: root.position.z, at: w.at, to: R.isSeated(id) ? null : w.path[0] ?? null, speed: w.speed });
    }
    for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
      const a = here[i], b = here[j], d = Math.hypot(a.x - b.x, a.z - b.z);
      if (Math.abs(a.y - b.y) > LEVEL_M) continue;
      if (d < NEED_M) out.pairS += dt;
      if (!out.nearest || d < out.nearest.d) out.nearest = { d, who: [a.id, b.id], t };
    }
    for (const p of here) {
      const side = sideways(prev.get(p.id), p, dt);
      if (side !== null) {
        out.walkS += dt;
        if (p.speed > out.fastest.v) out.fastest = { v: p.speed, who: p.id };
        const was = prev.get(p.id).side ?? 0;
        if (was * side < 0 && Math.abs(was) > FLIP_V && Math.abs(side) > FLIP_V) out.flips++;
        if (Math.abs(side - was) > JERK_V) out.jerks++;
      }
      prev.set(p.id, { ...p, side: side ?? 0 });
    }
  }
  function result() {
    const n = (v, k = 2) => +v.toFixed(k);
    return { ...out, pairS: n(out.pairS), walkS: n(out.walkS, 1), nearest: out.nearest && { ...out.nearest, d: n(out.nearest.d), t: n(out.nearest.t, 1) }, fastest: { ...out.fastest, v: n(out.fastest.v) } };
  }
  return { sample, result };
}
