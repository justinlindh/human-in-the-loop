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
// Boxes and weights are read off each part's own shape.

const REACH = 0.5;                       // metres from a blow at which it does nothing any more
const TEAR = 2;                          // a part hanging by its hinge or cable comes off at this many times `hold`
const DENSITY = 180, MASS = [0.05, 2.5]; // kilos a cubic metre, and the least and most a part weighs
const INSET = 0.02;                      // the fixed part's box is this much smaller, so what sits against it is outside it
const HALF = 0.004;                      // the least half size of a part's box
const SIDE = { left: [0, -1], right: [0, 1], bottom: [1, -1], top: [1, 1], back: [2, -1], front: [2, 1] };

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _w = new THREE.Vector3();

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

// root: the model, placed where it stands, at one scale all round. boxes: part name -> its box in the
// model's own frame. world: createPhysics(). rnd: 0 to 1. A part's `matrix` is its place in the model's
// frame, which is what its bone wants.
export function createParts({ root, spec, boxes, world, rnd = Math.random }) {
  const parts = new Map();
  for (const [name, rule] of Object.entries(spec)) {
    if (!boxes[name]) throw new Error(`parts: no shape named ${name}`);
    parts.set(name, { name, rule, box: boxes[name], state: 'on', damage: 0, body: null, object: null, matrix: new THREE.Matrix4() });
  }
  for (const p of parts.values()) for (const k of ['on', 'behind']) if (p.rule[k] && !parts.has(p.rule[k])) throw new Error(`parts: ${p.name} is ${k} ${p.rule[k]}, which is not a part`);
  const core = [...parts.values()].find((p) => p.rule.fixed);
  if (!core) throw new Error('parts: none of them is fixed');
  const middle = core.box.getCenter(new THREE.Vector3());

  root.updateWorldMatrix(true, false);
  const toWorld = root.matrixWorld.clone(), toModel = toWorld.clone().invert();
  const pos0 = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3();
  toWorld.decompose(pos0, turn, scale);
  const k = scale.x;
  const halfOf = (box, less = 0) => box.getSize(new THREE.Vector3()).toArray().map((s) => Math.max(HALF, (s / 2 - less) * k));
  const shell = world.addSolid({ pos: middle.clone().applyMatrix4(toWorld), q: turn, half: halfOf(core.box, INSET) });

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
  function hang(p) {
    const { hinge, cable } = p.rule;
    const ends = hinge ? hingeEnds(p.box, hinge, middle) : [p.box.getCenter(new THREE.Vector3())];
    // A tether counts from the object's origin, which stays at the model's.
    for (const e of ends) world.tether(p.body, _v.copy(e).multiplyScalar(k), _w.copy(e).applyMatrix4(toWorld), cable ? cable * k : 0);
  }

  // A blow: where it lands, which way it goes (a unit vector) and how hard. Returns what it loosened, as
  // { name, state } with state 'hung' or 'loose'.
  function hit(at, dir, power = 1) {
    const local = at.clone().applyMatrix4(toModel), out = [];
    const open = new Set([...parts.values()].filter((p) => p.state !== 'on').map((p) => p.name));
    const near = [...parts.values()].filter((p) => !p.rule.fixed && (p.state === 'on' || p.state === 'hung') && !(p.rule.behind && !open.has(p.rule.behind)))
      .map((p) => ({ p, felt: power * Math.max(0, 1 - (p.box.distanceToPoint(local) * k) / REACH) }))
      .filter((h) => h.felt > 0).sort((a, b) => b.felt - a.felt);
    for (const { p, felt } of near) {
      if (p.state === 'carried') continue;          // it left with what it sat on, a moment ago
      p.damage += felt;
      const { hold, hinge, cable } = p.rule, was = p.state;
      if (p.damage < hold) continue;
      const hangs = (hinge || cable) && p.damage < hold * TEAR;
      // Away from the blow, out from the middle and up a little.
      const vel = p.box.getCenter(new THREE.Vector3()).sub(middle).applyQuaternion(turn).normalize().multiplyScalar(0.8).addScaledVector(dir, 1.4 * felt);
      vel.y += 1 + 1.2 * felt;
      const spin = [0, 1, 2].map(() => (rnd() - 0.5) * 10 * felt);
      if (was === 'on') free(p, vel.toArray(), hangs ? [0, 0, 0] : spin);
      else { world.wake(p.body); p.body.v.add(vel); if (!hangs) p.body.w.add(_v.set(...spin)); }
      if (hangs) { if (was === 'on') hang(p); } else world.untie(p.body);
      p.state = hangs ? 'hung' : 'loose';
      if (p.state !== was) out.push({ name: p.name, state: p.state });
    }
    return out;
  }

  // Reads each part's place back from the physics. Returns whether anything can still move.
  function update() {
    let moving = false;
    for (const p of parts.values()) {
      if (!p.body) continue;
      p.matrix.compose(_p.copy(p.object.position), _q.copy(p.object.quaternion), _s.copy(scale)).premultiply(_m.copy(toModel));
      for (const c of p.carries) c.matrix.copy(p.matrix);
      moving ||= !p.body.asleep;
    }
    return moving;
  }

  // Leaves every part where it lies, and the physics without them.
  function dispose() {
    for (const p of parts.values()) if (p.body) { world.remove(p.body); p.body = null; }
    world.removeSolid(shell);
  }

  return { parts, hit, update, dispose };
}
