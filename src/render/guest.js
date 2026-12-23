// Someone from outside the company who comes in by the door, sits down, and later walks out again (the
// stranger of the first user test). They are on no staff list, so nothing else moves them.
//
// createGuest(char) -> { char, pos, state, walk(path, speed), sit(at, yaw, anim), leave(path, speed, pause), act(anim),
//                        mark(kind, seconds), update(dt) }
//   path     points { x, z }; the first one of walk is where they start.
//   leave    out along path, then gone. pause: { anim, seconds } they stop for at the path's first point.
//   mark     a mark over the head for a while (emotes.js).
//   state    'in', 'waiting' (at the end of the way in), 'seated', 'out' or 'gone'.
//   update   false once they are gone.

const TURN = 9;                // how quickly they come round to the way they walk
const RUN_FROM = 2.1;          // metres a second: from here on it is a run
const SIT_S = 0.4;             // from behind the chair onto it
const FADE_S = 0.4;            // at the door

const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
export const pathLength = (path) => path.reduce((n, q, i) => (i ? n + Math.hypot(q.x - path[i - 1].x, q.z - path[i - 1].z) : 0), 0);
// How close a way comes to c.
export const pathGap = (path, c) => Math.min(...path.map((q, i) => {
  const p = path[i - 1] ?? q, dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((c.x - p.x) * dx + (c.z - p.z) * dz) / l2));
  return Math.hypot(p.x + dx * t - c.x, p.z + dz * t - c.z);
}));

// The same way, but round somebody at c instead of through them: along the circle of radius R from where
// it enters to where it leaves, the short way, or the long way where blocked(x, z) closes the short one.
// Unchanged if it starts or ends inside the circle, or neither side is open.
export function goRound(points, c, R, blocked = () => false) {
  const far = (q) => Math.hypot(q.x - c.x, q.z - c.z), dense = [];
  points.forEach((q, i) => {
    const p = points[i - 1], n = p ? Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.05)) : 1;
    for (let k = p ? 1 : n; k <= n; k++) dense.push(k === n ? { q, corner: true } : { q: { x: p.x + (q.x - p.x) * k / n, z: p.z + (q.z - p.z) * k / n } });
  });
  const inside = dense.map((s) => far(s.q) < R), first = inside.indexOf(true), last = inside.lastIndexOf(true);
  if (first <= 0 || last === dense.length - 1) return points;
  const from = dense[first - 1].q, to = dense[last + 1].q;
  const a0 = Math.atan2(from.x - c.x, from.z - c.z), turn = Math.atan2(to.x - c.x, to.z - c.z) - a0;
  const short = Math.atan2(Math.sin(turn), Math.cos(turn));
  for (const da of [short, short - Math.sign(short || 1) * 2 * Math.PI]) {
    const n = Math.max(1, Math.ceil(Math.abs(da) / 0.35));
    const arc = Array.from({ length: n + 1 }, (_, k) => ({ x: c.x + Math.sin(a0 + da * k / n) * R, z: c.z + Math.cos(a0 + da * k / n) * R }));
    if (arc.some((q) => blocked(q.x, q.z))) continue;
    const corners = (list) => list.filter((s) => s.corner).map((s) => s.q);
    return [...corners(dense.slice(0, first)), ...arc, ...corners(dense.slice(last + 1))];
  }
  return points;
}

export function createGuest(char) {
  let state = 'in', path = [], speed = 1.4, stop = null, fade = 1, markT = 0, yaw = 0, down = null;
  const pos = { x: 0, z: 0 };

  function step(dt) {
    let left = speed * dt;
    while (path.length && left > 0) {
      const dx = path[0].x - pos.x, dz = path[0].z - pos.z, d = Math.hypot(dx, dz);
      if (d > 1e-4) yaw = lerpAngle(yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * TURN));
      if (d <= left) { pos.x = path[0].x; pos.z = path[0].z; path.shift(); left -= d; if (stop) break; } else { pos.x += dx / d * left; pos.z += dz / d * left; left = 0; }
    }
    char.setMoveSpeed(speed);
    char.setAnim(speed >= RUN_FROM ? 'run' : 'walk');
  }

  return {
    char, pos,
    get state() { return state; },
    get yaw() { return yaw; },
    walk(points, mps) {
      state = 'in'; path = points.slice(1); speed = mps;
      pos.x = points[0].x; pos.z = points[0].z;
      if (path[0]) yaw = Math.atan2(path[0].x - pos.x, path[0].z - pos.z);
    },
    sit(at, facing, anim) { state = 'seated'; path = []; down = { x: pos.x, z: pos.z, yaw, at, facing, k: 0 }; char.setAnim(anim); },
    leave(points, mps, pause = null) { state = 'out'; path = points.slice(); speed = mps; stop = pause && { ...pause }; },
    act(anim) { char.setAnim(anim); },
    mark(kind, seconds) { char.setEmote(kind); markT = seconds; },
    update(dt) {
      if (markT > 0 && (markT -= dt) <= 0) char.setEmote(null);
      if (state === 'in' && path.length) step(dt);
      else if (state === 'in') { state = 'waiting'; char.setAnim('idle'); }
      else if (state === 'seated' && down.k < 1) {
        // Into the chair, turning to the desk.
        down.k = Math.min(1, down.k + dt / SIT_S);
        const e = down.k * down.k * (3 - 2 * down.k);
        pos.x = down.x + (down.at.x - down.x) * e; pos.z = down.z + (down.at.z - down.z) * e; yaw = lerpAngle(down.yaw, down.facing, e);
      } else if (state === 'out') {
        // The stop comes at the first point of the way out: on their feet, clear of the chair.
        if (stop && path.length < (stop.from ??= path.length)) {
          char.setAnim(stop.anim);
          if ((stop.seconds -= dt) <= 0) stop = null;
        } else if (path.length) step(dt);
        else if ((fade -= dt / FADE_S) <= 0) { state = 'gone'; return false; }
      }
      char.root.position.set(pos.x, 0, pos.z);
      char.root.rotation.y = yaw;
      char.root.scale.setScalar(Math.max(0.001, fade));
      char.update(dt);
      return true;
    },
  };
}
