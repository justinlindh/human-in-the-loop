// Keeps people out of each other. Each person is a disc on the floor. After everyone has moved, this
// works out a small offset for each, added only where they are drawn: walks, seats and staged scenes
// keep their own positions and never need to know about it.
//
// For each pair it finds where they will pass closest if both keep going, and eases them apart by
// whatever is missing there, beforehand and back afterwards. A walker who can't get that far aside in
// time without darting is told to slow down (`slow`). Anyone still overlapping is then pushed apart.
// `give` says who moves: 0 stays put (seated, holding something), 1 moves freely; a pair shares the
// move by it, and two who both stay put are left as they are. A pet (`light`) out walking makes all
// the room for a person, and one that has settled is walked round. Only pets keep off the robot
// (`petsOnly`): people have their own rules for it.

const PERSON_R = 0.26;           // half the room a person is given, metres: a little over what they need
const AIM = PERSON_R * 2 + 0.02; // the room aimed for between two centres
const AHEAD_S = 0.8;             // how long before and after a pass the offset eases in and out
const STEP_S = 0.1, STEPS = 14;  // how finely and how far ahead routes are followed, seconds and steps
const ROOM_STEPS = 3;            // of those, how many an offset has to stay clear of furniture for
const PARTS = [1, 0.75, 0.5, 0.25];   // the shares of an offset tried when the whole of it doesn't fit
const HEAD_M = 0.3;             // room from furniture an offset leaves for a person's head, or what their walk has if less
const FAR = 4;                 // pairs further apart than this are skipped, metres
const SETTLE_S = 0.09;          // how long an offset takes to follow where it should be
const SIDE_V = 1.1;             // metres a second an offset may change
const BACK_V = 2;                // and how fast it eases back out of furniture
const OFF_M = 0.6;               // the furthest anyone is drawn from their walk
const SLOW_MIN = 0.4;           // the least share of their speed a walker is slowed to
const SLOW_RATE = 3;             // how fast that share changes, per second
const KEEP = 3;                  // how fast a push fades once it is not needed, per second
const TINY_M = 0.005;            // an offset this small is dropped once nothing asks for it
const PASSES = 6;
const SIDE_HOLD_S = 0.8;         // a pair keeps the side it chose for this long after parting
const SIDE_TURN_M = 0.08;       // unless they would miss by this much on the other side
const TURN_FULL_M = 0.3;        // short of room by this much, people turn a shoulder all the way
const TURN_S = 0.6;             // how long that eases in before they are level, and out after
const HEAD_ON = -0.5;          // two walkers whose headings' cosine is under this are meeting head-on
const VEL_S = 0.12;             // smoothing of the measured velocities
const STILL_V = 0.1;             // slower than this without a route is standing still, metres a second
const JUMP_M = 0.6;             // a longer move than this in one frame is a placement, not a walk
const PET_SHARE = 0.2;          // how much of the room a pet that has settled makes for a walker

// The room a pair aims for between their centres, and how much of it the first of them makes (null
// when neither moves for the other).
const aimOf = (a, b) => (a.r ?? PERSON_R) + (b.r ?? PERSON_R) + 0.02;
function shareOf(a, b) {
  if (a.up || b.up || (a.petsOnly && !b.light) || (b.petsOnly && !a.light) || !(a.give + b.give)) return null;
  if (a.light && !b.light && a.give) return a.still && !b.still && b.give ? PET_SHARE : 1;
  if (b.light && !a.light && b.give) return b.still && !a.still && a.give ? 1 - PET_SHARE : 0;
  return a.give / (a.give + b.give);
}

// How far a pair's bodies reach along the unit vector (x, z), beyond the circles at their middles.
const reachOf = (a, b, x, z) => Math.abs((a.hx ?? 0) * x + (a.hz ?? 0) * z) + Math.abs((b.hx ?? 0) * x + (b.hz ?? 0) * z);
// The shortest way between two bodies whose middles are (x, z) apart.
const gap = { x: 0, z: 0, d: 0 };
function gapOf(a, b, x, z) {
  for (const p of [a, b]) {
    const hh = p.hx * p.hx + p.hz * p.hz;
    if (!(hh > 0)) continue;
    const t = Math.max(-1, Math.min(1, -(x * p.hx + z * p.hz) / hh));
    x += t * p.hx; z += t * p.hz;
  }
  gap.x = x; gap.z = z; gap.d = Math.hypot(x, z);
  return gap;
}

const ease = (k) => { const c = Math.cos(Math.min(1, Math.max(0, k)) * Math.PI / 2); return c * c; };

// isBlocked(x, z): whether a point is in furniture; room(x, z): how far it is from the nearest.
export function createCrowd({ isBlocked = () => false, room = () => Infinity } = {}) {
  const passes = [];             // the pairs making room this frame
  const state = new Map();       // id -> offset, its velocity, the push it carries, and the side kept from others
  const fresh = () => ({ x: 0, z: 0, vx: 0, vz: 0, px: 0, pz: 0, ux: 0, uz: 0, bx: 0, bz: 0, slow: 1, fresh: true, sides: new Map() });
  const of = (id) => { let s = state.get(id); if (!s) state.set(id, s = fresh()); return s; };

  // bodies: [{ id, x, z, give, path, pace, r, hx, hz, light, petsOnly, up }]: path the turns of their
  // route and pace their speed along it (path empty when they are staying, missing when nobody knows),
  // r half the room they need, hx and hz how far a long body goes on either side of its middle, up
  // when they are off the floor and in nobody's way.
  // Sets ox, oz (the offset), v (how fast it moved) and slow (the share of their speed to walk at
  // next frame) on each, and tx, tz: toward whoever is squeezing past them, longer the tighter it is,
  // with fx, fz the same length toward where that person comes from.
  function step(bodies, dt) {
    if (!dt) { for (const b of bodies) { const s = of(b.id); b.ox = s.x; b.oz = s.z; b.v = 0; b.slow = s.slow; b.tx = b.tz = b.fx = b.fz = 0; } return bodies; }
    const n = bodies.length, vk = 1 - Math.exp(-dt / VEL_S), keep = Math.exp(-KEEP * dt);
    for (const b of bodies) {
      const s = b.s = of(b.id);
      // Measured, not taken from the walk: staged scenes move people without one.
      const dx = b.x - s.bx, dz = b.z - s.bz, jump = s.fresh || Math.hypot(dx, dz) > JUMP_M;
      s.ux = jump ? 0 : s.ux + (dx / dt - s.ux) * vk; s.uz = jump ? 0 : s.uz + (dz / dt - s.uz) * vk;
      s.bx = b.x; s.bz = b.z; s.fresh = jump;
      b.wx = 0; b.wz = 0; b.tx = b.tz = b.fx = b.fz = 0; b.want = 1; b.free = !isBlocked(b.x, b.z);
      for (const [k, v] of s.sides) if ((v.t -= dt) <= 0) s.sides.delete(k);
    }
    for (const b of bodies) lay(b);
    passes.length = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) lookAhead(bodies[i], bodies[j]);
    for (const b of bodies) {
      const l = Math.hypot(b.wx, b.wz);
      if (l > AIM) { b.wx *= AIM / l; b.wz *= AIM / l; }
      place(b, b.wx + b.s.px * keep, b.wz + b.s.pz * keep);
      b.mx = b.mz = 0;
    }
    for (const p of passes) handOver(p);
    for (const b of bodies) if (b.mx || b.mz) placeMore(b);
    // Two people through each other show more than a head at a shelf, so whoever still overlaps with
    // every head clear goes closer.
    let left = true;
    for (let it = 0; it < PASSES && left; it++) left = pushApart(bodies, false);
    for (let it = 0; it < PASSES && left; it++) left = pushApart(bodies, true);
    for (const b of bodies) settle(b, dt);
    return bodies;
  }

  // Where the pair passes closest, and the room missing there, shared out by give.
  function lookAhead(a, b) {
    let share = shareOf(a, b);
    const dx = b.x - a.x, dz = b.z - a.z;
    if (share === null || (a.still && b.still) || Math.abs(dx) > FAR || Math.abs(dz) > FAR) return;
    const aim = aimOf(a, b), p = a.track, q = b.track;
    // The step at which their routes bring them nearest: 0 when they are already past each other.
    const long = a.hx || a.hz || b.hx || b.hz;
    let k = 0, best = long ? gapOf(a, b, dx, dz).d ** 2 : dx * dx + dz * dz;
    for (let i = 1; i <= STEPS; i++) {
      const ex = q[2 * i] - p[2 * i], ez = q[2 * i + 1] - p[2 * i + 1], d = long ? gapOf(a, b, ex, ez).d ** 2 : ex * ex + ez * ez;
      if (d < best) { best = d; k = i; }
    }
    // Their speeds as they get there, and from those exactly when and by how much they miss.
    const [aux, auz, bux, buz] = k ? [...speedAt(p, k), ...speedAt(q, k)] : [a.s.ux, a.s.uz, b.s.ux, b.s.uz];
    const vx = bux - aux, vz = buz - auz, vv = vx * vx + vz * vz;
    if (vv < 0.04) return;                                       // moving together: pushApart handles it
    const ex = q[2 * k] - p[2 * k], ez = q[2 * k + 1] - p[2 * k + 1], v = Math.sqrt(vv);
    // The room across their closing line, and how long they are level: more of both for a long body.
    const wide = long ? aim + reachOf(a, b, vz / v, -vx / v) : aim, near = (long ? aim + reachOf(a, b, vx / v, vz / v) : aim) / v;
    const off = -(ex * vx + ez * vz) / vv, late = k ? Math.max(-STEP_S / 2, Math.min(STEP_S / 2, off)) : Math.min(0, off);
    const t = k * STEP_S + late;
    // No nearer than now, though they were closing in: one of them turns away or stops first.
    if (!k && off > STEP_S) return;
    if (Math.abs(t) > near + AHEAD_S || (k && (long ? gapOf(a, b, ex + vx * late, ez + vz * late).d : Math.hypot(ex + vx * late, ez + vz * late)) >= aim)) return;
    const m = (ex * vz - ez * vx) / v;                           // signed miss distance, across their closing line
    if (Math.abs(m) >= wide) return;
    let side = a.s.sides.get(b.id);
    // Head-on, each goes to their own right, as people passing in a corridor do; otherwise whichever
    // side they would already pass on.
    const facing = aux * bux + auz * buz < HEAD_ON * Math.hypot(aux, auz) * Math.hypot(bux, buz) - 0.01;
    if (!side) a.s.sides.set(b.id, side = { s: facing || Math.abs(m) < 0.03 ? -1 : Math.sign(m), t: 0 });
    // Now clearly passing on the other side: keeping to this one would push them through each other,
    // as would changing over once they are already beside each other.
    if (side.s * m < -SIDE_TURN_M && Math.hypot(dx, dz) > wide) side.s = -side.s;
    side.t = SIDE_HOLD_S;
    const nx = vz / v * side.s, nz = -vx / v * side.s, full = wide - side.s * m;
    // Whoever is walking goes round someone standing, who makes up only what the walker has no time for.
    if (a.still !== b.still && share > 0 && share < 1) {
      const w = a.still ? b : a, own = a.still ? 1 - share : share;
      const reach = (w.s.x * nx + w.s.z * nz) * (a.still ? 1 : -1) + SIDE_V * Math.max(0, t - near);
      const part = t < -near ? 1 : Math.max(own, Math.min(1, reach / full));
      share = a.still ? 1 - part : part;
    }
    const need = full * ease((Math.abs(t) - near) / AHEAD_S);
    // How much each turns a shoulder for it, toward the side the other passes on.
    if (!a.light && !b.light) {
      const turn = Math.min(1, full / TURN_FULL_M) * ease((t > 0 ? t - near : -t) / TURN_S);
      a.tx += nx * turn; a.tz += nz * turn; b.tx -= nx * turn; b.tz -= nz * turn;
      a.fx -= vx / v * turn; a.fz -= vz / v * turn; b.fx += vx / v * turn; b.fz += vz / v * turn;
    }
    for (const [w, part] of [[a, -share], [b, 1 - share]]) {
      w.wx += nx * need * part; w.wz += nz * need * part;
      // Sidestepping still to do against the time left to do it in.
      const left = Math.abs(full * part) - (w.s.x * nx + w.s.z * nz) * Math.sign(part), time = t - near;
      if (part && time > 0 && left > SIDE_V * time) w.want = Math.min(w.want, SIDE_V * time / left);
    }
    if (need > 0) passes.push({ a, b, nx, nz, need, full, share, time: t - near });
  }

  // What furniture keeps one of a pair from making of their room goes to the other while there is
  // still time to step over smoothly, and slows them when there is too little of it.
  function handOver({ a, b, nx, nz, need, full, share, time }) {
    const short = (w, part, sign) => Math.min(need * part, Math.max(0, need * part - (w.ox * nx + w.oz * nz) * sign));
    const lackA = short(a, share, -1), lackB = short(b, 1 - share, 1);
    for (const [w, lack, part, sign] of [[a, lackB, share, -1], [b, lackA, 1 - share, 1]]) {
      if (lack < TINY_M || !w.give) continue;
      w.mx += nx * lack * sign; w.mz += nz * lack * sign;
      const left = full * (part + lack / need) - (w.s.x * nx + w.s.z * nz) * sign;
      if (time > 0 && left > SIDE_V * time) w.want = Math.min(w.want, SIDE_V * time / left);
    }
  }

  // Where someone will be over the next STEPS steps: along their route to its end, where they are
  // when it is empty, or on in a straight line when it isn't known.
  function lay(b) {
    const out = b.track ??= new Float64Array(2 * STEPS + 2), path = b.path, step = (b.pace ?? 0) * b.s.slow * STEP_S;
    let x = b.x, z = b.z, i = 0;
    out[0] = x; out[1] = z;
    b.still = path ? !path.length : Math.hypot(b.s.ux, b.s.uz) < STILL_V;
    for (let k = 1; k <= STEPS; k++) {
      if (!path) { x += b.s.ux * STEP_S; z += b.s.uz * STEP_S; } else {
        for (let left = step; left > 0 && i < path.length;) {
          const dx = path[i].x - x, dz = path[i].z - z, d = Math.hypot(dx, dz);
          if (d <= left) { x = path[i].x; z = path[i].z; left -= d; i++; } else { x += dx * left / d; z += dz * left / d; left = 0; }
        }
      }
      out[2 * k] = x; out[2 * k + 1] = z;
    }
  }
  const speedAt = (track, k) => [(track[2 * k] - track[2 * k - 2]) / STEP_S, (track[2 * k + 1] - track[2 * k - 1]) / STEP_S];

  // Whether someone can be drawn (x, z) off their walk without going into furniture, now and over the
  // next ROOM_STEPS steps of it. Steps in furniture (their own seat) say nothing, and nobody getting
  // up from or into their seat is moved aside. A head is wider than the feet under it, so an offset
  // also leaves it HEAD_M, or as much as the walk itself has there, unless they may go `close`. A pet's
  // fits anywhere its feet do.
  function roomFor(b, x, z, close = false) {
    if (!b.free) return false;
    if (isBlocked(b.x + x, b.z + z)) return false;
    for (let k = 0; k <= ROOM_STEPS; k++) {
      const tx = b.track[2 * k], tz = b.track[2 * k + 1];
      if (k && isBlocked(tx, tz)) continue;
      if (k && isBlocked(tx + x, tz + z)) return false;
      if (!close && !b.light && room(tx + x, tz + z) < Math.min(HEAD_M, room(tx, tz)) - 1e-3) return false;
    }
    return true;
  }

  // The share of a lean that takes a head (dx, dz) from where someone is drawn that there is room for,
  // now and over the next ROOM_STEPS steps, by the same measure as roomFor.
  function leanRoom(b, dx, dz) {
    const fits = (f) => {
      for (let k = 0; k <= ROOM_STEPS; k++) {
        const x = b.track[2 * k] + b.ox, z = b.track[2 * k + 1] + b.oz;
        if (room(x + dx * f, z + dz * f) < Math.min(HEAD_M, room(x, z)) - 1e-3) return false;
      }
      return true;
    };
    return PARTS.find(fits) ?? 0;
  }

  // Sets where the offset should go: as much of it as there is room for.
  function place(b, x, z) {
    const part = PARTS.find((f) => roomFor(b, x * f, z * f)) ?? 0;
    b.ox = x * part; b.oz = z * part;
  }

  // Adds what was handed over (mx, mz) to an offset already placed: as much of it as there is room for.
  function placeMore(b) {
    const part = PARTS.find((f) => Math.hypot(b.ox + b.mx * f, b.oz + b.mz * f) <= OFF_M && roomFor(b, b.ox + b.mx * f, b.oz + b.mz * f)) ?? 0;
    b.ox += b.mx * part; b.oz += b.mz * part;
    b.wx += b.mx * part; b.wz += b.mz * part;
  }

  // One round of pushing apart whoever would still overlap, never into furniture.
  // `close` lets them nearer to it than a head has room for.
  function pushApart(bodies, close) {
    let any = false;
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j], aim = aimOf(a, b);
      let dx = b.x + b.ox - a.x - a.ox, dz = b.z + b.oz - a.z - a.oz, d = Math.hypot(dx, dz);
      if (d >= aim - 1e-4 && (a.hx || a.hz || b.hx || b.hz)) ({ x: dx, z: dz, d } = gapOf(a, b, dx, dz));
      if (d >= aim - 1e-4) continue;
      const share = shareOf(a, b);
      if (share === null) continue;
      any = true;
      const push = aim - d;
      if (d < 1e-3) { const t = (i * 2.4 + j) % 6.283; dx = Math.cos(t); dz = Math.sin(t); d = 1; }
      const ux = dx / d, uz = dz / d;
      const move = (p, k) => {
        const x = p.ox + ux * k, z = p.oz + uz * k;
        if (Math.hypot(x, z) > OFF_M) return false;
        if (!roomFor(p, x, z, close)) return false;
        p.ox = x; p.oz = z;
        return true;
      };
      const ka = push * share, kb = push * (1 - share);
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
    // The last few millimetres of an offset nobody needs any more.
    if (!b.wx && !b.wz && Math.hypot(b.ox, b.oz) < TINY_M && Math.hypot(s.x, s.z) < TINY_M) s.x = s.z = s.vx = s.vz = s.px = s.pz = 0;
    const want = Math.max(SLOW_MIN, b.want);
    s.slow += Math.max(-SLOW_RATE * dt, Math.min(SLOW_RATE * dt, want - s.slow));
    b.v = Math.hypot(s.x - b.ox0, s.z - b.oz0) / dt;
    b.ox = s.x; b.oz = s.z; b.slow = s.slow;
  }

  function forget(id) { state.delete(id); for (const s of state.values()) s.sides.delete(id); }
  return { step, forget, leanRoom };
}
