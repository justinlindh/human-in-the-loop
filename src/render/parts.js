import * as THREE from 'three';

// Models that come apart. A model has a parts list saying what each part hangs on and how much hitting
// it takes, and a blow loosens what it lands near. A loose part is a rigid body (physics.js); one still
// attached costs nothing. Only looks depend on it.
//
// The list, by part name:
//   fixed    the part everything else hangs on, which never comes off
//   on       the part this one sits on: when that one goes, this goes with it
//   hold     the damage at which it lets go
//   hinge    the edge it hangs by before it falls: 'left', 'right', 'front', 'back', 'top' or 'bottom'
//   cable    or the length of the lead it hangs on, in metres
//   behind   the part it is safe behind until that one has let go
//   toss     how fast it leaves, as x, y, z in the model's frame, when that should not depend on the blow
// Boxes and weights are read off each part's own shape.

const REACH = 0.5;                       // metres from a blow at which it does nothing any more
const TEAR = 2;                          // a part hanging by its hinge or cable comes off at this many times `hold`
const DENSITY = 180, MASS = [0.05, 2.5]; // kilos a cubic metre, and the least and most a part weighs
const INSET = 0.02;                      // the fixed part's box is this much smaller, so what sits against it is outside it
const HALF = 0.004;                      // the least half size of a part's box
export const LENS_CLEAR = 1.1;           // radians either side of a close camera that nothing is thrown into
const LENS_PAST = 0.9;                   // metres a second
const LEAN_S = 0.22;                   // seconds a model takes to sag
const SIDE = { left: [0, -1], right: [0, 1], bottom: [1, -1], top: [1, 1], back: [2, -1], front: [2, 1] };

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4();

// The two ends of the edge of `box` that a part turns on: along the longer way of the face on that side,
// on the side of it nearest `middle` (what it is attached to).
export function hingeEnds(box, side, middle) {
  const [axis, sign] = SIDE[side], size = box.getSize(new THREE.Vector3());
  const [u, w] = [0, 1, 2].filter((i) => i !== axis).sort((a, b) => size.getComponent(b) - size.getComponent(a));
  const at = new THREE.Vector3().setComponent(axis, sign < 0 ? box.min.getComponent(axis) : box.max.getComponent(axis));
  const lo = box.min.getComponent(w), hi = box.max.getComponent(w);
  at.setComponent(w, Math.abs(lo - middle.getComponent(w)) < Math.abs(hi - middle.getComponent(w)) ? lo : hi);
  return [box.min, box.max].map((e) => at.clone().setComponent(u, e.getComponent(u)));
}

// Turns a velocity that points within LENS_CLEAR of a camera at `lens`, seen from `from`, to the nearer
// side of it, as fast as it was and at least LENS_PAST.
export function pastLens(vel, from, lens) {
  const to = Math.atan2(lens[2] - from.z, lens[0] - from.x), off = Math.atan2(vel.z, vel.x) - to, d = Math.atan2(Math.sin(off), Math.cos(off));
  if (Math.abs(d) >= LENS_CLEAR) return vel;
  const a = to + (d < 0 ? -LENS_CLEAR : LENS_CLEAR), s = Math.max(LENS_PAST, Math.hypot(vel.x, vel.z));
  vel.x = Math.cos(a) * s; vel.z = Math.sin(a) * s;
  return vel;
}

// root: the model, placed where it stands, at one scale all round. boxes: part name -> its box in the
// model's own frame. world: createPhysics(). rnd: 0 to 1. A part's `matrix` is its place in the model's
// frame: where it has gone from its place on the whole model.
export function createParts({ root, spec, boxes, world, rnd = Math.random }) {
  const parts = new Map();
  for (const [name, rule] of Object.entries(spec)) {
    if (!boxes[name]) throw new Error(`parts: no shape named ${name}`);
    parts.set(name, { name, rule, box: boxes[name], state: 'on', damage: 0, body: null, object: null, carries: [], ties: [], matrix: new THREE.Matrix4() });
  }
  for (const p of parts.values()) for (const k of ['on', 'behind']) if (p.rule[k] && !parts.has(p.rule[k])) throw new Error(`parts: ${p.name} is ${k} ${p.rule[k]}, which is not a part`);
  const core = [...parts.values()].find((p) => p.rule.fixed);
  if (!core) throw new Error('parts: none of them is fixed');
  const middle = core.box.getCenter(new THREE.Vector3());

  root.updateWorldMatrix(true, false);
  const toWorld = root.matrixWorld.clone(), toModel = toWorld.clone().invert(), scale = new THREE.Vector3().setFromMatrixScale(toWorld), k = scale.x;
  // How far what is still attached has sagged, in the model's frame, and the same in the world.
  const base = new THREE.Matrix4(), stand = new THREE.Matrix4(), pos0 = new THREE.Vector3(), turn = new THREE.Quaternion();
  let sag = null;
  const halfOf = (box, less = 0) => box.getSize(new THREE.Vector3()).toArray().map((s) => Math.max(HALF, (s / 2 - less) * k));
  const placeOf = () => { stand.multiplyMatrices(toWorld, base).decompose(pos0, turn, _s); };
  placeOf();
  const shell = world.addSolid({ pos: _v.copy(middle).applyMatrix4(stand), q: turn, half: halfOf(core.box, INSET) });

  // The parts that go when this one does: those on it, and on those.
  const riders = (p) => [...parts.values()].filter((c) => c.state === 'on' && c.rule.on === p.name).flatMap((c) => [c, ...riders(c)]);

  // Hands a part, and whatever sits on it, to the physics where it is.
  function free(p, vel, spin) {
    p.carries = riders(p);
    for (const c of p.carries) c.state = 'carried';
    const box = p.carries.reduce((b, c) => b.union(c.box), p.box.clone()), half = halfOf(box), centre = box.getCenter(new THREE.Vector3()).multiplyScalar(k).toArray();
    const mass = THREE.MathUtils.clamp(half[0] * half[1] * half[2] * 8 * DENSITY, ...MASS);
    p.object = { position: pos0.clone(), quaternion: turn.clone() };
    p.body = world.add(p.object, { half, centre, mass, bounce: 0.2, friction: 0.6, drag: 0.1, vel, spin, inside: [shell, ...world.bodies] });
  }
  function hang(p, hooks = null) {
    const { hinge, cable } = p.rule;
    const own = p.box.getCenter(new THREE.Vector3());
    // Caught by the edge of its top away from the middle: a part that lies tipped toward the middle then
    // hangs with its face out. It is drawn thinner than its box, which would lean off the fixed part.
    const ends = hooks ? hingeEnds(p.box, 'top', own.multiplyScalar(2).sub(middle)) : hinge ? hingeEnds(p.box, hinge, middle) : [own];
    if (hooks) p.body.misses.add(shell);
    // A tether counts from the object's origin, which stays at the model's.
    p.ties = ends.map((end, i) => {
      const hook = hooks ? new THREE.Vector3(...hooks[i]) : end;
      return { hook, tether: world.tether(p.body, _v.copy(end).multiplyScalar(k), _w.copy(hook).applyMatrix4(stand), cable ? cable * k : 0) };
    });
  }

  let gone = false;
  // A blow: where it lands, which way it goes (a unit vector) and how hard. `off` and `hang` name parts
  // that come off, or are left hanging, whatever the damage. `hooks` says where one that is left hanging
  // catches, if not where it sat: part name -> two points of the model, for the two ends of its top edge.
  // Returns what it loosened, as { name, state } with state 'hung' or 'loose'.
  // `lens` is where a camera close by stands, [x, y, z] in the world: what heads for it goes past instead.
  function hit(at, dir, power = 1, { off = [], hang: hung = [], hooks = {}, lens = null } = {}) {
    if (gone) return [];
    const local = at.clone().applyMatrix4(toModel), out = [];
    const open = new Set([...parts.values()].filter((p) => p.state !== 'on').map((p) => p.name));
    const sure = new Set([...off, ...hung]);
    const near = [...parts.values()].filter((p) => !p.rule.fixed && (p.state === 'on' || p.state === 'hung') && (sure.has(p.name) || !p.rule.behind || open.has(p.rule.behind)))
      .map((p) => ({ p, felt: power * Math.max(0, 1 - (p.box.distanceToPoint(local) * k) / REACH) }))
      .filter((h) => h.felt > 0 || sure.has(h.p.name)).sort((a, b) => b.felt - a.felt);
    for (const { p, felt } of near) {
      if (p.state === 'carried') continue;          // it left with what it sat on, a moment ago
      p.damage += felt;
      const { hold, hinge, cable } = p.rule, was = p.state, tied = !!(hinge || cable);
      if (p.damage < hold && !sure.has(p.name)) continue;
      const hangs = tied && !off.includes(p.name) && (hung.includes(p.name) || p.damage < hold * TEAR);
      // Away from the blow, out from the middle and up a little.
      const push = Math.max(felt, 0.5);
      const vel = p.box.getCenter(new THREE.Vector3()).sub(middle).applyQuaternion(turn).normalize().multiplyScalar(0.7).addScaledVector(dir, 0.9 * push);
      vel.y += 1 + push;
      const { toss } = p.rule;
      if (toss && !hangs) vel.set(...toss).applyQuaternion(turn);
      if (lens && !hangs) pastLens(vel, where(p, _w), lens);
      const spin = [0, 1, 2].map(() => (rnd() - 0.5) * (toss ? 1 : 10 * push));
      if (was === 'on') free(p, vel.toArray(), hangs ? [0, 0, 0] : spin);
      else { world.wake(p.body); p.body.v.add(vel); if (!hangs) p.body.w.add(_v.set(...spin)); }
      if (!hangs || hooks[p.name]) { world.untie(p.body); p.ties = []; p.body.misses.clear(); }
      if (hangs && !p.ties.length) hang(p, hooks[p.name]);
      p.state = hangs ? 'hung' : 'loose';
      if (p.state !== was) out.push({ name: p.name, state: p.state });
    }
    return out;
  }

  // One foot gives way: what is still attached sags by `angle` toward the side (x, z) of the model, and
  // keeps `lift` metres of its height so its low corner stays out of the floor.
  function lean(x, z, angle, lift = 0) {
    const l = Math.hypot(x, z) || 1;
    sag = { axis: new THREE.Vector3(z / l, 0, -x / l), angle, lift, t: 0 };
  }
  function leanBy(a, lift) {
    _q.setFromAxisAngle(sag.axis, a);
    base.compose(_p.set(0, lift, 0), _q, _s.set(1, 1, 1));
    placeOf();
    world.moveSolid(shell, _v.copy(middle).applyMatrix4(stand), turn);
    for (const p of parts.values()) {
      if (p.state === 'on') p.matrix.copy(base);
      for (const { hook, tether } of p.ties) tether.anchor.copy(hook).applyMatrix4(stand);
    }
  }

  // Reads each part's place back from the physics. Returns whether anything can still move.
  function update(dt = 0) {
    let moving = false;
    if (sag && sag.t < LEAN_S) {
      sag.t = Math.min(LEAN_S, sag.t + dt);
      const e = (sag.t / LEAN_S) ** 2;       // it drops, and stops dead
      leanBy(sag.angle * e, sag.lift * e);
      moving = true;
    }
    for (const p of parts.values()) {
      if (!p.body) continue;
      p.matrix.compose(_p.copy(p.object.position), _q.copy(p.object.quaternion), _s.copy(scale)).premultiply(_m.copy(toModel));
      for (const c of p.carries) c.matrix.copy(p.matrix);
      moving ||= !p.body.asleep;
    }
    return moving;
  }

  // The middle of a part where it is now, in the world.
  const where = (p, out = new THREE.Vector3()) => p.box.getCenter(out).applyMatrix4(p.matrix).applyMatrix4(toWorld);

  // Leaves every part where it lies, and the physics without them: no blow does anything after this.
  function dispose() {
    gone = true;
    for (const p of parts.values()) if (p.body) { world.remove(p.body); p.body = null; }
    world.removeSolid(shell);
  }

  return { parts, hit, lean, update, where, dispose };
}
