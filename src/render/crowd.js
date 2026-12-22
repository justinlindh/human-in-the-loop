// Keeps people out of each other. Each person is a disc on the floor. After everyone has moved, this
// works out a small offset for each, added only where they are drawn: walks, seats and staged scenes
// keep their own positions and never need to know about it.
//
// For each pair it finds where they will pass closest if both keep going, and eases them apart by
// whatever is missing there, beforehand and back afterwards. A walker who can't get that far aside in
// time without darting is told to slow down (`slow`). Anyone still overlapping is then pushed apart.
// `give` says who moves: 0 stays put (seated, holding something), 1 moves freely; a pair shares the
// move by it, and two who both stay put are left as they are.

const PERSON_R = 0.26;           // half the room a person is given, metres: a little over what they need
const AIM = PERSON_R * 2 + 0.02; // the room aimed for between two centres
const AHEAD_S = 0.8;             // how long before and after a pass the offset eases in and out
const FAR = 4;                   // pairs further apart than this are skipped, metres
const SETTLE_S = 0.09;          // how long an offset takes to follow where it should be
const SIDE_V = 1.1;             // metres a second an offset may change
const BACK_V = 2;                // and how fast it eases back out of furniture
const OFF_M = 0.6;               // the furthest anyone is drawn from their walk
const SLOW_MIN = 0.4;           // the least share of their speed a walker is slowed to
const SLOW_RATE = 3;             // how fast that share changes, per second
const KEEP = 3;                  // how fast a push fades once it is not needed, per second
const PASSES = 6;
const SIDE_HOLD_S = 0.8;         // a pair keeps the side it chose for this long after parting
const SIDE_TURN_M = 0.08;       // unless they would miss by this much on the other side
const HEAD_ON = -0.5;           // two walkers whose headings' cosine is under this are meeting head-on
const VEL_S = 0.12;             // smoothing of the measured velocities
const JUMP_M = 0.6;              // a longer move than this in one frame is a placement, not a walk

const ease = (k) => { const c = Math.cos(Math.min(1, Math.max(0, k)) * Math.PI / 2); return c * c; };

export function createCrowd({ isBlocked = () => false } = {}) {
  const state = new Map();       // id -> offset, its velocity, the push it carries, and the side kept from others
  const fresh = () => ({ x: 0, z: 0, vx: 0, vz: 0, px: 0, pz: 0, ux: 0, uz: 0, bx: 0, bz: 0, slow: 1, fresh: true, sides: new Map() });
  const of = (id) => { let s = state.get(id); if (!s) state.set(id, s = fresh()); return s; };

  // bodies: [{ id, x, z, give, ahead }], ahead the seconds until they next turn or stop. Sets ox, oz
  // (the offset), v (how fast it moved) and slow (the share of their speed to walk at next frame) on each.
  function step(bodies, dt) {
    if (!dt) { for (const b of bodies) { const s = of(b.id); b.ox = s.x; b.oz = s.z; b.v = 0; b.slow = s.slow; } return bodies; }
    const n = bodies.length, vk = 1 - Math.exp(-dt / VEL_S), keep = Math.exp(-KEEP * dt);
    for (const b of bodies) {
      const s = b.s = of(b.id);
      // Measured, not taken from the walk: staged scenes move people without one.
      const dx = b.x - s.bx, dz = b.z - s.bz, jump = s.fresh || Math.hypot(dx, dz) > JUMP_M;
      s.ux = jump ? 0 : s.ux + (dx / dt - s.ux) * vk; s.uz = jump ? 0 : s.uz + (dz / dt - s.uz) * vk;
      s.bx = b.x; s.bz = b.z; s.fresh = jump;
      b.wx = 0; b.wz = 0; b.want = 1; b.free = !isBlocked(b.x, b.z);
      for (const [k, v] of s.sides) if ((v.t -= dt) <= 0) s.sides.delete(k);
    }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) lookAhead(bodies[i], bodies[j]);
    for (const b of bodies) {
      const l = Math.hypot(b.wx, b.wz);
      if (l > AIM) { b.wx *= AIM / l; b.wz *= AIM / l; }
      place(b, b.s.px * keep, b.s.pz * keep) || place(b, 0, 0) || (b.ox = b.oz = 0);
    }
    for (let it = 0; it < PASSES && pushApart(bodies); it++);
    for (const b of bodies) settle(b, dt);
    return bodies;
  }

  // Where the pair passes closest, and the room missing there, shared out by give.
  function lookAhead(a, b) {
    const sum = a.give + b.give, dx = b.x - a.x, dz = b.z - a.z;
    if (!sum || Math.abs(dx) > FAR || Math.abs(dz) > FAR) return;
    const vx = b.s.ux - a.s.ux, vz = b.s.uz - a.s.uz, vv = vx * vx + vz * vz;
    if (vv < 0.04) return;                                       // moving together: pushApart handles it
    const v = Math.sqrt(vv), t = -(dx * vx + dz * vz) / vv, near = AIM / v;
    if (Math.abs(t) > near + AHEAD_S || t > Math.min(a.ahead, b.ahead)) return;
    const m = (dx * vz - dz * vx) / v;                           // signed miss distance, across their closing line
    if (Math.abs(m) >= AIM) return;
    let side = a.s.sides.get(b.id);
    // Head-on, each goes to their own right, as people passing in a corridor do; otherwise whichever
    // side they would already pass on.
    const facing = a.s.ux * b.s.ux + a.s.uz * b.s.uz < HEAD_ON * Math.hypot(a.s.ux, a.s.uz) * Math.hypot(b.s.ux, b.s.uz) - 0.01;
    if (!side) a.s.sides.set(b.id, side = { s: facing || Math.abs(m) < 0.03 ? -1 : Math.sign(m), t: 0 });
    // Now clearly passing on the other side: keeping to this one would push them through each other,
    // as would changing over once they are already beside each other.
    if (side.s * m < -SIDE_TURN_M && Math.hypot(dx, dz) > AIM) side.s = -side.s;
    side.t = SIDE_HOLD_S;
    const nx = vz / v * side.s, nz = -vx / v * side.s, full = AIM - side.s * m;
    const need = full * ease((Math.abs(t) - near) / AHEAD_S);
    for (const [p, k] of [[a, -a.give / sum], [b, b.give / sum]]) {
      p.wx += nx * need * k; p.wz += nz * need * k;
      // Sidestepping still to do against the time left to do it in.
      const left = Math.abs(full * k) - (p.s.x * nx + p.s.z * nz) * Math.sign(k), time = t - near;
      if (k && time > 0 && left > SIDE_V * time) p.want = Math.min(p.want, SIDE_V * time / left);
    }
  }

  function place(b, px, pz) {
    const x = b.wx + px, z = b.wz + pz;
    if (b.free && isBlocked(b.x + x, b.z + z)) return false;
    b.ox = x; b.oz = z;
    return true;
  }

  // One round of pushing apart whoever would still overlap, never into furniture.
  function pushApart(bodies) {
    let any = false;
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j], sum = a.give + b.give;
      if (!sum) continue;
      let dx = b.x + b.ox - a.x - a.ox, dz = b.z + b.oz - a.z - a.oz, d = Math.hypot(dx, dz);
      if (d >= AIM - 1e-4) continue;
      any = true;
      const push = AIM - d;
      if (d < 1e-3) { const t = (i * 2.4 + j) % 6.283; dx = Math.cos(t); dz = Math.sin(t); d = 1; }
      const ux = dx / d, uz = dz / d;
      const move = (p, k) => {
        const x = p.ox + ux * k, z = p.oz + uz * k;
        if (Math.hypot(x, z) > OFF_M) return false;
        if (p.free && isBlocked(p.x + x, p.z + z)) return false;
        p.ox = x; p.oz = z;
        return true;
      };
      const ka = push * a.give / sum, kb = push * b.give / sum;
      const okA = !ka || move(a, -ka), okB = !kb || move(b, kb);
      // Someone against furniture can't give way, so the other takes all of it.
      if (!okA && okB && b.give) move(b, ka); else if (!okB && okA && a.give) move(a, -kb);
    }
    return any;
  }

  // The drawn offset follows its place as a critically damped spring, at SIDE_V at most and never
  // into furniture, so it speeds up and slows down instead of jerking.
  function settle(b, dt) {
    const s = b.s, w = 2 / SETTLE_S, k = w * dt, decay = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    b.ox0 = s.fresh ? b.ox : s.x; b.oz0 = s.fresh ? b.oz : s.z;
    s.px = b.ox - b.wx; s.pz = b.oz - b.wz;
    if (s.fresh) { s.fresh = false; s.x = b.ox; s.z = b.oz; s.vx = s.vz = 0; } else {
      let ex = s.x - b.ox, ez = s.z - b.oz;
      const e = Math.hypot(ex, ez), far = SIDE_V * SETTLE_S;
      if (e > far) { ex *= far / e; ez *= far / e; }
      const x0 = s.x, z0 = s.z, jx = (s.vx + w * ex) * dt, jz = (s.vz + w * ez) * dt;
      s.x = s.x - ex + (ex + jx) * decay; s.z = s.z - ez + (ez + jz) * decay;
      s.vx = (s.vx - w * jx) * decay; s.vz = (s.vz - w * jz) * decay;
      if (b.free && isBlocked(b.x + s.x, b.z + s.z)) {
        // Slide along the furniture, or hold; where the walk itself has brought the last offset up
        // against it, ease back to the walk rather than pop there.
        const slide = [[s.x, z0], [x0, s.z], [x0, z0]].find(([x, z]) => !isBlocked(b.x + x, b.z + z));
        const back = Math.max(0, 1 - BACK_V * dt / Math.max(1e-6, Math.hypot(x0, z0)));
        [s.x, s.z] = slide ?? [x0 * back, z0 * back];
        s.vx = s.vz = 0;
      }
    }
    const want = Math.max(SLOW_MIN, b.want);
    s.slow += Math.max(-SLOW_RATE * dt, Math.min(SLOW_RATE * dt, want - s.slow));
    b.v = Math.hypot(s.x - b.ox0, s.z - b.oz0) / dt;
    b.ox = s.x; b.oz = s.z; b.slow = s.slow;
  }

  function forget(id) { state.delete(id); for (const s of state.values()) s.sides.delete(id); }
  return { step, forget };
}
