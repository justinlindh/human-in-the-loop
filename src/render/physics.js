import * as THREE from 'three';

// A small rigid-body world for loose things in the office: thrown, knocked or dropped props.
// Bodies are oriented boxes. They collide with fixed boxes (furniture, walls), the floor, and each
// other, with friction, bounce and spin, and fall asleep once they settle, which costs nothing.
// Visual only: the simulation never reads it.

const GRAVITY = -9.8;
const STEP = 1 / 120;            // seconds a step, small enough that a thrown pen never tunnels
const MAX_STEPS = 6;             // steps a frame at most: a slow frame slows the fall, not the game
const ITERATIONS = 8;            // passes over all contacts a step, so opposite corners agree
const SLEEP_V = 0.06, SLEEP_W = 0.6, SLEEP_S = 0.3;
const SLOW_V = 0.25, SLOW_S = 2.5;   // something still rocking in place after this long is put to rest
const SLOP = 0.001;             // penetration left alone, so resting contacts stay in touch
const NEAR = 0.002;              // contacts start this far off the surface
const BOUNCE_V = 0.5;            // slower landings than this do not bounce

const _r = new THREE.Vector3(), _v = new THREE.Vector3(), _t = new THREE.Vector3(), _n = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _j = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();

const WORLD = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

const newContact = () => ({ b: null, o: null, r: new THREE.Vector3(), ro: new THREE.Vector3(), n: new THREE.Vector3(), t1: new THREE.Vector3(), t2: new THREE.Vector3(), kn: 0, k1: 0, k2: 0, want: 0, jn: 0, j1: 0, j2: 0, mu: 0 });

export function createPhysics({ floorY = 0 } = {}) {
  const bodies = [], pool = [];
  let used = 0;
  let fixed = [];                // { min, max } boxes, world space, y up
  let floor = null;              // { x, z, ground }: the floor's half sizes, and the height of what is round it
  const solids = [], tethers = [];
  let left = 0;
  const stats = { steps: 0, contacts: 0, awake: 0 };

  // Fixed boxes the bodies land on and bounce off.
  function setFixed(list) {
    fixed = list.map(({ min, max }) => ({ min, max, pos: min.clone().add(max).multiplyScalar(0.5), axes: WORLD, h: [(max.x - min.x) / 2, (max.y - min.y) / 2, (max.z - min.z) / 2] }));
    for (const b of bodies) wake(b);
  }
  // One more fixed box, at any turn, that setFixed leaves alone: the shell parts break off. Returns what
  // removeSolid takes and what a body's `inside` can name.
  function addSolid({ pos, q, half }) {
    const s = { pos: new THREE.Vector3(), axes: WORLD.map((a) => a.clone()), h: [...half], r: Math.hypot(...half), min: new THREE.Vector3(), max: new THREE.Vector3() };
    solids.push(s);
    moveSolid(s, pos, q);
    return s;
  }
  function moveSolid(s, pos, q) {
    s.pos.copy(pos);
    s.axes.forEach((a, i) => a.copy(WORLD[i]).applyQuaternion(q));
    s.min.copy(pos).subScalar(s.r); s.max.copy(pos).addScalar(s.r);
    for (const b of bodies) wake(b);
  }
  function removeSolid(s) {
    const i = solids.indexOf(s);
    if (i < 0) return;
    solids.splice(i, 1);
    for (const b of bodies) wake(b);
  }
  // Holds a point of body b (in its object's own frame) within `length` of a fixed point in the world.
  // Two of these at length 0 are a hinge along the line between them; one with a length is a cable.
  function tether(b, point, anchor, length = 0) {
    const t = { b, point: point.clone().sub(b.centre), anchor: anchor.clone(), length, r: new THREE.Vector3(), n: WORLD.map((a) => a.clone()), want: [0, 0, 0], k: [0, 0, 0], j: [0, 0, 0], rows: 0 };
    tethers.push(t);
    wake(b);
    return t;
  }
  function untie(b) { for (let i = tethers.length; i--;) if (tethers[i].b === b) tethers.splice(i, 1); }
  // Without this the floor goes on for ever. With it, a body past the edge falls to the ground.
  function setFloor(f) { floor = f; }
  const UNDER = 0.05;            // a body this far below the floor has gone over its edge

  // half: the box's half sizes in the object's own frame; centre: that box's centre in the same frame.
  // inside: bodies and solids this one starts in, and passes through until it is out of them. What is put
  // in the returned body's `misses` it never touches.
  function add(object, { half, centre = [0, 0, 0], mass = 1, bounce = 0.3, friction = 0.5, vel = [0, 0, 0], spin = [0, 0, 0], drag = 0.05, onHit = null, inside = [] } = {}) {
    const [hx, hy, hz] = half;
    // A thin body turns too easily to solve stably, so its inertia is that of a slightly fatter box.
    const [ix, iy, iz] = [hx, hy, hz].map((h) => Math.max(h, 0.3 * Math.max(hx, hy, hz)));
    const k = mass / 3;
    const b = {
      object, half: new THREE.Vector3(hx, hy, hz), centre: new THREE.Vector3(...centre),
      pos: new THREE.Vector3(), q: object.quaternion.clone(), v: new THREE.Vector3(...vel), w: new THREE.Vector3(...spin),
      im: 1 / mass, ii: new THREE.Vector3(1 / (k * (iy * iy + iz * iz)), 1 / (k * (ix * ix + iz * iz)), 1 / (k * (ix * ix + iy * iy))),
      bounce, friction, drag, onHit, still: 0, slow: 0, asleep: false, h: half, axes: [0, 1, 2].map(() => new THREE.Vector3()), r: Math.hypot(hx, hy, hz), age: 0, corners: [], touching: 0, inside: new Set(inside), misses: new Set(),
    };
    for (let i = 0; i < 8; i++) b.corners.push(new THREE.Vector3(i & 1 ? hx : -hx, i & 2 ? hy : -hy, i & 4 ? hz : -hz));
    b.pos.copy(b.centre).applyQuaternion(b.q).add(object.position);
    setAxes(b);
    bodies.push(b);
    return b;
  }
  function setAxes(b) { for (let i = 0; i < 3; i++) b.axes[i].copy(WORLD[i]).applyQuaternion(b.q); }
  function remove(b) { const i = bodies.indexOf(b); if (i >= 0) bodies.splice(i, 1); untie(b); }
  // Whether a still passes through o, having started inside it.
  const through = (a, o) => a.inside.has(o) || !!o.inside?.has(a);
  function parted(a, o) { a.inside.delete(o); o.inside?.delete(a); }
  function wake(b) { b.asleep = false; b.still = b.slow = 0; }

  // World-space inverse inertia applied to a vector, in place.
  function invInertia(b, v) {
    _qi.copy(b.q).invert();
    return v.applyQuaternion(_qi).multiply(b.ii).applyQuaternion(b.q);
  }
  function impulse(b, r, j, s) {
    b.v.addScaledVector(j, b.im * s);
    b.w.addScaledVector(invInertia(b, _c.crossVectors(r, j)), s);
  }
  function massAlong(b, r, n) {
    invInertia(b, _a.crossVectors(r, n));
    return b.im + _b.crossVectors(_a, r).dot(n);
  }
  function relVel(c, out) {
    out.crossVectors(c.b.w, c.r).add(c.b.v);
    if (c.o) out.sub(_t.crossVectors(c.o.w, c.ro)).sub(c.o.v);
    return out;
  }

  // Body b touches the world, or body o, at world offset r from its centre; n points out of the other
  // surface and `deep` is how far in the point is (negative: just off it).
  function touch(b, r, n, deep, o = null, ro = null) {
    const c = pool[used] ?? (pool[used] = newContact());
    used++;
    c.b = b; c.o = o; c.r.copy(r); c.n.copy(n); if (o) c.ro.copy(ro);
    c.t1.set(Math.abs(n.x) > 0.7 ? 0 : 1, Math.abs(n.x) > 0.7 ? 1 : 0, 0).cross(n).normalize();
    c.t2.crossVectors(n, c.t1);
    const m = (d) => massAlong(b, r, d) + (o ? massAlong(o, ro, d) : 0);
    c.kn = m(c.n); c.k1 = m(c.t1); c.k2 = m(c.t2);
    c.mu = o ? (b.friction + o.friction) / 2 : b.friction;
    c.jn = c.j1 = c.j2 = 0;
    const vn = relVel(c, _v).dot(n);
    const e = vn < -BOUNCE_V ? Math.max(b.bounce, o?.bounce ?? 0) : 0;
    // Push out gently when in; when just off the surface, only stop what would cross it this step.
    c.want = deep > SLOP ? Math.min(1.5, (deep - SLOP) * 0.15 / STEP) : Math.min(0, deep / STEP);
    c.want = Math.max(c.want, -e * vn);
    b.touching++;
    if (o) o.touching++;
    if (vn < -0.6) b.onHit?.(-vn, b);
  }

  // Sets a tether up for this step: three rows while it holds a point in place, one along itself while a
  // cable is taut, none while it is slack.
  const PULL = 0.2, REST = 0.004;    // the share of the gap closed a step, and the gap a hanging thing may rest with
  const SWING = 1.5;                 // the share of its speed a hanging thing loses a second
  function haul(t) {
    const { b } = t;
    t.r.copy(t.point).applyQuaternion(b.q);
    const gap = _v.copy(t.anchor).sub(b.pos).sub(t.r), d = gap.length();
    t.rows = 0;
    t.j.fill(0);
    if (t.length) {
      // Just short of taut, it only stops what would pull past its length this step.
      if (d > t.length - NEAR) { t.rows = 1; t.n[0].copy(gap).multiplyScalar(1 / d); t.want[0] = (d - t.length) * (d > t.length ? PULL : 1) / STEP; }
    } else {
      t.rows = 3;
      for (let i = 0; i < 3; i++) { t.n[i].copy(WORLD[i]); t.want[i] = gap.getComponent(i) * PULL / STEP; }
    }
    for (let i = 0; i < t.rows; i++) t.k[i] = massAlong(b, t.r, t.n[i]);
    // What hangs swings out, and hanging still is at rest, as what lies still is.
    if (!t.rows) return;
    b.v.multiplyScalar(1 - SWING * STEP);
    if (d - t.length < REST) b.touching++;
  }
  function pull(t) {
    for (let i = 0; i < t.rows; i++) {
      const vn = _v.crossVectors(t.b.w, t.r).add(t.b.v).dot(t.n[i]), dj = (t.want[i] - vn) / t.k[i];
      const j = t.length ? Math.max(0, t.j[i] + dj) : t.j[i] + dj, add = j - t.j[i];
      t.j[i] = j;
      if (add) impulse(t.b, t.r, _j.copy(t.n[i]).multiplyScalar(add), 1);
    }
  }

  function solve() {
    for (let i = 0; i < ITERATIONS; i++) {
      for (const t of tethers) if (!t.b.asleep) pull(t);
      for (let k = 0; k < used; k++) {
        const c = pool[k];
        const go = (dir, dj) => { _j.copy(dir).multiplyScalar(dj); impulse(c.b, c.r, _j, 1); if (c.o) impulse(c.o, c.ro, _j, -1); };
        const jn = Math.max(0, c.jn + (c.want - relVel(c, _v).dot(c.n)) / c.kn);
        const dn = jn - c.jn; c.jn = jn;
        if (dn) go(c.n, dn);
        const lim = c.mu * c.jn;
        const j1 = Math.max(-lim, Math.min(lim, c.j1 - relVel(c, _v).dot(c.t1) / c.k1));
        const d1 = j1 - c.j1; c.j1 = j1;
        if (d1) go(c.t1, d1);
        const j2 = Math.max(-lim, Math.min(lim, c.j2 - relVel(c, _v).dot(c.t2) / c.k2));
        const d2 = j2 - c.j2; c.j2 = j2;
        if (d2) go(c.t2, d2);
      }
    }
  }

  // Two boxes, a against o (a body or a fixed box): the shallowest separating axis gives one normal for
  // the whole contact, so the points of a contact never push against each other. Points are the corners
  // of each box inside the other, or where two edges cross.
  function boxes(a, o) {
    if (a.misses.has(o)) return;
    const A = a.axes, B = o.axes, ha = a.h, hb = o.h;
    const dx = a.pos.x - o.pos.x, dy = a.pos.y - o.pos.y, dz = a.pos.z - o.pos.z;
    let best = Infinity, bx = 0, by = 0, bz = 0, edge = false, shallow = Infinity;
    const test = (x, y, z, isEdge) => {
      const l = Math.hypot(x, y, z);
      if (l < 1e-4) return true;
      x /= l; y /= l; z /= l;
      let ra = 0, rb = 0;
      for (let i = 0; i < 3; i++) { ra += ha[i] * Math.abs(A[i].x * x + A[i].y * y + A[i].z * z); rb += hb[i] * Math.abs(B[i].x * x + B[i].y * y + B[i].z * z); }
      const d = dx * x + dy * y + dz * z, deep = ra + rb - Math.abs(d);
      if (deep < -NEAR) { parted(a, o); return false; }
      shallow = Math.min(shallow, deep);
      // Faces beat edges near a tie, and up beats sideways, so things settle flat and on top.
      const cost = Math.max(deep, 0) * (isEdge ? 1.15 : 1) * (y * Math.sign(d) > 0.9 ? 0.6 : 1) + (isEdge ? 0.0005 : 0);
      if (cost < best) { const k = d < 0 ? -1 : 1; best = cost; bx = x * k; by = y * k; bz = z * k; edge = isEdge; }
      return true;
    };
    for (let i = 0; i < 3; i++) if (!test(A[i].x, A[i].y, A[i].z, false) || !test(B[i].x, B[i].y, B[i].z, false)) return;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { _v.crossVectors(A[i], B[j]); if (!test(_v.x, _v.y, _v.z, true)) return; }
    if (through(a, o)) { if (shallow > NEAR) return; parted(a, o); }
    _n.set(bx, by, bz);
    const n = _n.clone(), other = o.v ? o : null;
    const top = (h, X, pos, k) => { let r = 0; for (let i = 0; i < 3; i++) r += h[i] * Math.abs(X[i].dot(n)); return pos.dot(n) + k * r; };
    const planeO = top(hb, B, o.pos, 1), planeA = top(ha, A, a.pos, -1);
    const inside = (p, X, h, pos) => { for (let i = 0; i < 3; i++) if (Math.abs(_b.copy(p).sub(pos).dot(X[i])) > h[i] + NEAR) return false; return true; };
    let found = 0;
    const p = new THREE.Vector3();
    const hit = (deep) => { found++; touch(a, _r.copy(p).sub(a.pos), n, deep, other, other ? _t.copy(p).sub(o.pos).clone() : null); };
    for (let s = 0; s < 8 && !edge; s++) {
      const u = s & 1 ? 1 : -1, v = s & 2 ? 1 : -1, w = s & 4 ? 1 : -1;
      p.copy(a.pos).addScaledVector(A[0], ha[0] * u).addScaledVector(A[1], ha[1] * v).addScaledVector(A[2], ha[2] * w);
      if (inside(p, B, hb, o.pos)) hit(planeO - p.dot(n));
      p.copy(o.pos).addScaledVector(B[0], hb[0] * u).addScaledVector(B[1], hb[1] * v).addScaledVector(B[2], hb[2] * w);
      if (inside(p, A, ha, a.pos)) hit(p.dot(n) - planeA);
    }
    if (found) return;
    // Faces that cross with no corner inside: points along a's edges where they enter and leave o.
    let lo = null, hi = null, dl = 0, dh = 0;
    for (let i = 0; i < 3; i++) for (let s = 0; s < 4; s++) {
      const j = (i + 1) % 3, k = (i + 2) % 3;
      p.copy(a.pos).addScaledVector(A[j], ha[j] * (s & 1 ? 1 : -1)).addScaledVector(A[k], ha[k] * (s & 2 ? 1 : -1));
      let t0 = -ha[i], t1 = ha[i];
      _b.copy(p).sub(o.pos);
      for (let q = 0; q < 3 && t0 <= t1; q++) {
        const e = _b.dot(B[q]), f = A[i].dot(B[q]), h = hb[q] + NEAR;
        if (Math.abs(f) < 1e-6) { if (Math.abs(e) > h) t1 = -Infinity; continue; }
        const x0 = (-h - e) / f, x1 = (h - e) / f;
        t0 = Math.max(t0, Math.min(x0, x1)); t1 = Math.min(t1, Math.max(x0, x1));
      }
      if (t0 > t1) continue;
      for (const t of [t0, t1]) {
        _j.copy(p).addScaledVector(A[i], t);
        const deep = planeO - _j.dot(n), along = _j.x * 0.31 + _j.y * 0.17 + _j.z * 0.93;
        if (deep < -NEAR) continue;
        if (!lo || along < dl) { lo = (lo ?? new THREE.Vector3()).copy(_j); dl = along; }
        if (!hi || along > dh) { hi = (hi ?? new THREE.Vector3()).copy(_j); dh = along; }
      }
    }
    for (const c of lo && hi && lo.distanceToSquared(hi) > 1e-6 ? [lo, hi] : lo ? [lo] : []) { p.copy(c); hit(Math.min(best, planeO - c.dot(n))); }
  }

  function findFixed(b) {
    for (const k of b.corners) {
      _r.copy(k).applyQuaternion(b.q);
      const y = b.pos.y + _r.y;
      const over = floor && (b.pos.y < floorY - UNDER || Math.abs(b.pos.x + _r.x) > floor.x || Math.abs(b.pos.z + _r.z) > floor.z), top = over ? floor.ground : floorY;
      if (y < top + NEAR) touch(b, _r, _n.set(0, 1, 0), top - y);
    }
    const R = b.r + NEAR;
    for (const list of [fixed, solids]) for (const f of list) {
      if (b.pos.x + R < f.min.x || b.pos.x - R > f.max.x || b.pos.y + R < f.min.y || b.pos.y - R > f.max.y || b.pos.z + R < f.min.z || b.pos.z - R > f.max.z) { parted(b, f); continue; }
      boxes(b, f);
    }
  }

  function findPair(a, b) {
    if (a.pos.distanceToSquared(b.pos) > (a.r + b.r) ** 2) { parted(a, b); return; }
    const before = used;
    boxes(a, b);
    if (used > before) for (const [s, u] of [[a, b], [b, a]]) if (s.asleep && !u.asleep && u.v.lengthSq() > 0.02) wake(s);
  }

  function step() {
    stats.steps++;
    used = 0;
    for (const b of bodies) {
      b.touching = 0;
      if (b.asleep) continue;
      b.v.y += GRAVITY * STEP;
      b.v.multiplyScalar(1 - b.drag * STEP);
      b.w.multiplyScalar(1 - (0.3 + b.drag) * STEP);
    }
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) if (!bodies[i].asleep || !bodies[j].asleep) findPair(bodies[i], bodies[j]);
    for (const b of bodies) if (!b.asleep) findFixed(b);
    for (const t of tethers) if (!t.b.asleep) haul(t);
    solve();
    stats.contacts = Math.max(stats.contacts, used);
    for (const b of bodies) {
      if (b.asleep) { b.v.set(0, 0, 0); b.w.set(0, 0, 0); continue; }
      // Rolling and spinning on a surface dies away.
      if (b.touching) b.w.multiplyScalar(1 - 3.5 * STEP);
      b.pos.addScaledVector(b.v, STEP);
      const w = b.w.length();
      if (w > 1e-6) b.q.premultiply(_q.setFromAxisAngle(_a.copy(b.w).multiplyScalar(1 / w), w * STEP)).normalize();
      setAxes(b);
      const v2 = b.v.lengthSq();
      b.still = b.touching && v2 < SLEEP_V ** 2 && w < SLEEP_W ? b.still + STEP : 0;
      b.slow = b.touching && v2 < SLOW_V ** 2 ? b.slow + STEP : 0;
      if (b.still > SLEEP_S || b.slow > SLOW_S) { b.asleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); }
    }
  }

  function update(dt) {
    stats.awake = 0; stats.contacts = 0;
    for (const b of bodies) { b.age += dt; if (!b.asleep) stats.awake++; }
    if (!stats.awake) { left = 0; return; }
    left = Math.min(left + dt, STEP * MAX_STEPS);
    while (left >= STEP) { step(); left -= STEP; }
    for (const b of bodies) {
      b.object.quaternion.copy(b.q);
      b.object.position.copy(b.pos).sub(_a.copy(b.centre).applyQuaternion(b.q));
    }
  }

  return { add, remove, wake, setFixed, addSolid, moveSolid, removeSolid, setFloor, tether, untie, update, bodies, tethers, stats };
}
