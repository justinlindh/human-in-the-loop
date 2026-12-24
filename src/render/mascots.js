// The Waffle Party's other guests: now and then a giant waffle, a syrup bottle and a pat of butter walk
// in with everyone else, stand in the crowd, dance along a little, and leave when the crowd does.
//
// wayIn(door, nav, people) is where they come in: { x, z }.
// guestSpot(who, ...) finds one's place: { who, x, z, yaw, way }, or null where there is no room.
// createGuests({ spots, ... }) -> { cast, update(dt, t), leave(), done, dispose() }
//   t is the seconds since the party began; done is true once the last one is out of the door.
//
// Every dance pose is a function of the time alone, so a dropped frame changes nothing.
import * as THREE from 'three';
import { getModel } from './models.js';
import { pickSpot, spotRing } from './spots.js';

const { sin, cos, PI, min, max, hypot, atan2, abs, floor } = Math;
const TAU = PI * 2;

export const MODEL = 'mascots';
export const CAST = ['waffle', 'syrup', 'butter'];
export const SHARE = 0.5;         // of the Waffle Parties, the ones they come to
export const BEAT = 60 / 111;     // seconds a beat, as in the party's music (stinger.waffle)

// Where each one's parts sit on its body (metres; mascots.py): the eyes, the hat, a shoulder, half the
// distance between the hips. HIP is the height of the hips with the legs straight.
const BUILD = {
  waffle: { eyes: [0, 0.56, 0.118], hat: [0.06, 0.83, 0], arm: [0.415, 0.5], hip: 0.15 },
  syrup: { eyes: [0, 0.545, 0.188], hat: [0, 0.87, 0], arm: [0.27, 0.5], hip: 0.12 },
  butter: { eyes: [0, 0.335, 0.2], hat: [0.04, 0.455, 0], arm: [0.325, 0.25], hip: 0.13 },
};
const ARM = 0.15, THIGH = 0.13, HIP = 0.3;

const ROOM = 0.45;                // floor each needs round its place
const PERSON_M = 0.85;            // how far a place is from anyone else's
const WINNER_M = 1.1;             // and from the winner's
const VEIL_M = 1.7;               // anything this much nearer the camera would cover someone
const FACE_MAX = 0.8;             // radians off the camera they turn, at most, to face the winner
const SIGHT_M = 20;               // how far toward the overhead camera the view of them has to be free
const SIDE_M = 0.3;               // and this far to each side of their middle
const WAY_R = 0.3, PASS_M = 0.7, SEATED_M = 0.45;  // how far their way keeps from furniture, from people standing, and from people seated
const FIRST_S = 3.6, NEXT_S = 0.6, ARRIVE_S = 2.6;   // the first sets off once the crowd stands, then each one after it, and how long they take
const LINGER_S = 1;               // they start back this long after the crowd
const WALK = 1.5, WALK_MAX = 4;   // metres a second
const STOP_M = 0.7, MATE_M = 0.85, REROUTE_S = 0.4;   // they wait for anyone this near ahead (or each other), then look for a way round
const GIVE_UP_S = 4;              // held up this long on the way in, one turns back; on the way out, it squeezes by
const DOOR_S = 0.3;               // stepping in or out of the doorway
const DOORWAY_M = 0.9;            // floor nobody stands on where they come in

const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const ease = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
const mix = (a, b, k) => a + (b - a) * k;
const wrap = (a) => atan2(sin(a), cos(a));
const bump = (x) => (x > 0 && x < 1 ? sin(x * PI) : 0);

// Whether p stands before q as a camera at `yaw` sees them, up to VEIL_M nearer it.
function covers(p, q, yaw, wide) {
  const x = p.x - q.x, z = p.z - q.z, d = x * sin(yaw) + z * cos(yaw);
  return d > 0 && d < VEIL_M && abs(x * cos(yaw) - z * sin(yaw)) < wide + (p.r ?? 0);
}
const VIEWS = [0, 1, 2, 3].map((k) => k * PI / 2);

// Where they come in: the door, or beside it on the office's open front edge when someone at the party
// stands in the doorway.
export function wayIn(door, nav, people) {
  const free = (q) => !nav.isBlocked(q.x, q.z, WAY_R) && !people.some((p) => hypot(p.x - q.x, p.z - q.z) < DOORWAY_M);
  return [0, -0.9, 0.9, -1.4, 1.4].map((d) => ({ x: door.x + d, z: door.z })).find(free) ?? door;
}

// The place of `who` in the crowd round a party:
//   center, seat, plate   the cart or table, the winner and the waffles; yaw: the camera's
//   people  everyone else's place, [{ x, z, seated }]; props [{ x, z, r }] on the floor that the walk grid lacks
//   door    where they come in; nav: the office's walk grid; sees(from, to) -> a free sight line
// It is before neither the winner nor the waffles in any of the four views.
export function guestSpot(who, { center, seat, plate, yaw, people, props = [], door, nav, sees = null, debug = undefined }) {
  const cam = [sin(yaw), cos(yaw)];
  const cost = (q) => hypot(q.x - center.x, q.z - center.z)
    + 1.5 * max(0, abs(wrap(atan2(seat.x - q.x, seat.z - q.z) - yaw)) - FACE_MAX)
    + (people.some((p) => covers(q, p, yaw, 0.45)) ? 3 : 0);
  // The best first: the sight lines and the way there are slow to work out, and the first to pass is taken.
  const candidates = [...spotRing(center, { radii: [1.5, 1.8, 2.1, 2.4, 2.8, 3.2, 3.6], count: 24 })].map((q) => ({ ...q, cost: cost(q) })).sort((a, b) => a.cost - b.cost);
  const spot = pickSpot(center, {
    candidates, needs: ['room', 'apart', 'winner', 'props', 'inView', 'seen', 'way'],
    checks: {
      room: (q) => !nav.isBlocked(q.x, q.z, ROOM),
      apart: (q) => !people.some((p) => hypot(p.x - q.x, p.z - q.z) < PERSON_M) && hypot(seat.x - q.x, seat.z - q.z) > WINNER_M && hypot(door.x - q.x, door.z - q.z) > ROOM,
      winner: (q) => !VIEWS.some((v) => covers(q, seat, yaw + v, 0.65) || covers(q, plate, yaw + v, 0.75)),
      props: (q) => !props.some((p) => hypot(p.x - q.x, p.z - q.z) < p.r + ROOM),
      inView: (q) => ![...people, ...props, seat].some((p) => covers(p, q, yaw, 0.4)),
      // Both sides of the body, so that a pillar doesn't hide half of one.
      seen: (q) => !sees || [[0, 0.3], [0, 1], [-SIDE_M, 0.7], [SIDE_M, 0.7]].every(([s, y]) => {
        const x = q.x + cam[1] * s, z = q.z - cam[0] * s;
        return sees([x, y, z], [x + cam[0] * SIGHT_M, y + SIGHT_M / Math.SQRT2, z + cam[1] * SIGHT_M]);
      }),
      way: (q) => {
        q.way = nav.path(door, q, WAY_R, { avoid: [...[...people, seat].map((p) => ({ x: p.x, z: p.z, r: p.seated ? SEATED_M : PASS_M })), ...props.map((p) => ({ ...p, r: p.r + WAY_R }))] });
        return !!q.way;
      },
    },
    debug, moment: 'waffle_party', search: `guest:${who}`,
  });
  return spot && { who, x: spot.x, z: spot.z, way: spot.way, yaw: yaw + clamp(wrap(atan2(seat.x - spot.x, seat.z - spot.z) - yaw), -FACE_MAX, FACE_MAX) };
}

// A pose: x metres off the spot to the side; y the hips' height off the floor's rest; turn, lean and tip
// radians (round, sideways, forward); squash the body's height; armL and armR [out, forward, elbow];
// kickL and kickR a leg out to the side, stepL and stepR forward; eyes how far open. L is the -x side.
const rest = () => ({ x: 0, y: 0, turn: 0, lean: 0, tip: 0, squash: 1, armL: [0.35, 0, 0.3], armR: [0.35, 0, 0.3], kickL: 0, kickR: 0, stepL: 0, stepR: 0, eyes: 1 });

// Four-beat moves, b beats in. Each begins and ends standing on its spot.
const MOVES = {
  // From side to side, one way a beat.
  sway(b) {
    const p = rest(), s = sin(b * PI);
    p.x = 0.04 * s; p.lean = 0.1 * s; p.y = -0.03 * abs(s); p.squash = 1 - 0.04 * abs(s);
    p.armL = [0.5 + 0.25 * s, 0.35 * s, 0.3]; p.armR = [0.5 - 0.25 * s, -0.35 * s, 0.3];
    return p;
  },
  // A small hop aside on each beat, and back.
  step(b) {
    const p = rest(), i = min(3, floor(b)), u = b - i, side = [0, -0.1, 0, 0.1, 0], dir = [-1, 1, 1, -1][i], air = clamp((u - 0.4) / 0.6);
    p.x = mix(side[i], side[i + 1], ease(air));
    p.y = air ? 0.05 * 4 * air * (1 - air) : -0.04 * sin(u / 0.4 * PI);
    p.squash = air ? 1 + 0.06 * bump(air) : 1 - 0.09 * sin(u / 0.4 * PI);
    p.lean = -0.09 * dir * bump(u);
    p.armL = [0.6 - 0.4 * dir * bump(u), 0.1, 0.4]; p.armR = [0.6 + 0.4 * dir * bump(u), 0.1, 0.4];
    p[dir < 0 ? 'kickL' : 'kickR'] = 0.4 * bump(air);
    return p;
  },
  // What each one's food does: the waffle basks, the bottle pours, the butter twirls its skirt.
  waffle(b) {
    const p = rest(), up = ease(b * 2) * (1 - ease((b - 3.4) * 1.7)), s = sin(b * TAU);
    p.x = 0.03 * s; p.lean = 0.1 * s * up; p.y = -0.03 * abs(s);
    p.armL = [mix(0.35, 2.2 + 0.25 * s, up), 0.2 * up, 0.5]; p.armR = [mix(0.35, 2.2 - 0.25 * s, up), 0.2 * up, 0.5];
    p.eyes = 1 - 0.4 * up;
    return p;
  },
  syrup(b) {
    const p = rest(), pour = ease(b / 1.4) * (1 - ease((b - 2.6) / 1.3));
    p.lean = -0.5 * pour; p.x = -0.06 * pour; p.kickL = 0.4 * pour;
    p.armL = [mix(0.35, 1.5, pour), 0, 0.2]; p.armR = [mix(0.35, 0.8, pour), 0.3 * pour, mix(0.3, -1.4, pour)];
    return p;
  },
  butter(b) {
    const p = rest(), up = ease(b * 2) * (1 - ease((b - 3.2) * 1.4));
    p.turn = TAU * ease((b - 0.4) / 2.8);
    p.y = 0.03 * abs(sin(b * PI)); p.squash = 1 + 0.05 * up;
    p.armL = [mix(0.35, 2.5, up), 0, 0.4]; p.armR = [...p.armL];
    return p;
  },
};
const ROUTINES = { waffle: ['sway', 'step', 'waffle', 'step'], syrup: ['step', 'syrup', 'step', 'sway'], butter: ['butter', 'sway', 'step', 'sway'] };

const blend = (a, b, k) => {
  if (k >= 1) return b;
  const out = {};
  for (const n of Object.keys(b)) out[n] = Array.isArray(b[n]) ? b[n].map((v, i) => mix(a[n][i], v, k)) : mix(a[n], b[n], k);
  return out;
};

// How `who` dances at its place, t seconds into the party. Half a beat eases out of the move before.
export function danceAt(who, t) {
  const b = t / BEAT, list = ROUTINES[who], i = floor(b / 4), u = b - i * 4;
  const pose = (k, beats) => { const p = MOVES[list[k % 4]](beats); p.turn = wrap(p.turn); return p; };
  return u < 0.5 ? blend(pose(i + 3, 4), pose(i, u), ease(u * 2)) : pose(i, u);
}

// Walking on short legs: a waddle, `m` metres along the way.
function waddle(m) {
  const p = rest(), s = sin(m * TAU / 0.62);
  p.lean = 0.13 * s; p.y = 0.03 * abs(s); p.turn = 0.12 * s; p.tip = 0.06;
  p.stepL = 0.75 * cos(m * TAU / 0.62); p.stepR = -p.stepL;
  p.armL = [0.6, -0.5 * p.stepL, 0.3]; p.armR = [0.6, -0.5 * p.stepR, 0.3];
  return p;
}

const lengthOf = (way, from) => { let n = 0, a = from; for (const b of way) { n += hypot(b.x - a.x, b.z - a.z); a = b; } return n; };

//   spots   guestSpot's answers; door as for it; nav() the walk grid as it is now
//   others()  [{ x, z }]: where everyone on their feet is now
export function createGuests({ spots, door, nav, others, low = false }) {
  const group = new THREE.Group();
  group.name = 'waffle_guests';
  const kit = getModel(MODEL);
  const part = (name, shadow) => {
    const o = kit.getObjectByName(name).clone();
    o.position.set(0, 0, 0);
    o.traverse((q) => { if (q.isMesh) q.castShadow = shadow && !low; });
    return o;
  };
  const at = (o, parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); g.add(o); parent.add(g); return g; };
  const cast = spots.map((spot, i) => {
    const { who } = spot, B = BUILD[who], root = new THREE.Group(), hips = new THREE.Group(), body = new THREE.Group();
    root.name = `guest_${who}`;
    root.visible = false;
    group.add(root); root.add(hips); hips.add(body);
    body.add(part(`${who}_body`, true));
    const eyes = at(part(`${who}_eyes`, false), body, ...B.eyes), hat = at(part(`${who}_hat`, true), body, ...B.hat);
    const arms = [-1, 1].map((s) => {
      const arm = at(part(`${who}_arm`, false), body, s * B.arm[0], B.arm[1], 0);
      return { s, arm, hand: at(part(`${who}_hand`, false), arm, 0, -ARM, 0) };
    });
    const legs = [-1, 1].map((s) => {
      const leg = new THREE.Group(), thigh = part(`${who}_leg`, false);
      leg.position.set(s * B.hip, 0, 0);
      leg.add(thigh); hips.add(leg);
      return { s, leg, thigh, foot: at(part(`${who}_foot`, true), leg, 0, -THIGH, 0) };
    });
    const way = spot.way.slice(1);
    // state: 'wait' outside, 'in' on the way to its place, 'stay' there, 'out' on the way back, 'gone'.
    return { who, i, spot, root, hips, body, eyes, hat, arms, legs, state: 'wait', since: 0, x: door.x, z: door.z, yaw: 0, walked: 0, held: 0, look: 0,
      way, order: 0, speed: WALK, gone: 0, pose: rest(), sway: 0 };
  });
  // The order they set off in, so nobody has to pass another: the farthest place first on the way in, the
  // nearest to the door on the way out. They walk at one pace.
  function lineUp(back) {
    const long = (m) => lengthOf(m.way, m);
    [...cast].sort((a, b) => (long(a) - long(b)) * (back ? 1 : -1)).forEach((m, k) => { m.order = k; });
    const speed = clamp(max(...cast.map(long)) / ARRIVE_S, WALK, WALK_MAX);
    for (const m of cast) m.speed = speed;
  }
  lineUp(false);
  const home = (m) => nav().path({ x: m.x, z: m.z }, door, WAY_R, { soft: true }).slice(1);
  let time = 0, came = null, left = null;

  // Whether the doorway is free for the next one to step in.
  const clear = (m) => ![...others(), ...cast.filter((o) => o !== m && o.root.visible)].some((p) => hypot(p.x - door.x, p.z - door.z) < (p.state === 'stay' ? ROOM : STOP_M));

  // One frame along the way, or a wait for whoever is just ahead; true once there.
  function walk(m, dt) {
    const next = m.way[0];
    if (!next) return true;
    const x = next.x - m.x, z = next.z - m.z, d = hypot(x, z), step = m.speed * dt;
    // Two of them on the move: the one that set off first has the right of way.
    const mates = cast.filter((o) => o !== m && o.root.visible && (o.order < m.order || o.state === 'stay')), people = others();
    const ahead = (list, near) => list.some((p) => { const a = p.x - m.x, b = p.z - m.z, r = hypot(a, b); return r < near && a * x + b * z > 0.35 * r * d; });
    if (m.held < GIVE_UP_S && (ahead(people, STOP_M) || ahead(mates, MATE_M))) {
      m.held += dt;
      if ((m.look += dt) > REROUTE_S) {
        const end = m.way.at(-1), round = nav().path({ x: m.x, z: m.z }, end, WAY_R, { avoid: [...people, ...mates].filter((p) => hypot(p.x - m.x, p.z - m.z) < 3).map((p) => ({ x: p.x, z: p.z, r: PASS_M })) });
        if (round) m.way = round.slice(1);
        m.look = 0;
      }
      return false;
    }
    m.held = max(0, m.held - dt / 2);
    if (d <= step) { m.x = next.x; m.z = next.z; m.way.shift(); } else { m.x += x / d * step; m.z += z / d * step; }
    if (d > 1e-3) m.yaw += wrap(atan2(x, z) - m.yaw) * (1 - Math.exp(-dt * 9));
    m.walked += min(d, step);
    return !m.way.length;
  }

  function apply(m, p, size) {
    m.root.scale.setScalar(size);
    m.root.position.set(m.x + cos(m.yaw) * p.x, 0, m.z - sin(m.yaw) * p.x);
    m.root.rotation.y = m.yaw + p.turn;
    m.hips.position.y = HIP + p.y;
    m.body.rotation.set(p.tip, 0, p.lean);
    const wide = 1 / Math.sqrt(p.squash);
    m.body.scale.set(wide, p.squash, wide);
    m.eyes.scale.y = max(0.06, p.eyes * (1 - 0.94 * bump(((time + m.i * 0.7) % 2.6) / 0.13)));
    m.hat.rotation.z = m.sway;
    for (const { s, arm, hand } of m.arms) {
      const [outward, forward, elbow] = s < 0 ? p.armL : p.armR;
      arm.rotation.set(-forward, 0, s * outward);
      hand.rotation.set(-0.25, 0, s * elbow);
    }
    for (const { s, leg, thigh, foot } of m.legs) {
      leg.rotation.set(-(s < 0 ? p.stepL : p.stepR), 0, s * (s < 0 ? p.kickL : p.kickR));
      // The legs shorten under a sinking body, so the soles stay on the floor.
      const k = clamp(1 + min(0, p.y) / THIGH, 0.15, 1);
      thigh.scale.y = k;
      foot.position.y = -THIGH * k;
    }
  }

  function update(dt, t) {
    time = t;
    came ??= max(FIRST_S, t);
    for (const m of cast) {
      const go = (state) => { m.state = state; m.since = 0; };
      m.since += dt;
      if (m.state === 'wait' && left !== null) go('gone');
      if (m.state === 'wait' && t >= came + m.order * NEXT_S && clear(m)) { go('in'); m.root.visible = true; }
      if (left !== null && (m.state === 'in' || m.state === 'stay') && t >= left + m.order * NEXT_S) go('out');
      if (m.state === 'wait' || m.state === 'gone') continue;
      if (m.state === 'in' && m.held >= GIVE_UP_S) { m.way = home(m); m.held = 0; go('out'); }
      const was = m.walked, there = m.state !== 'stay' && walk(m, dt);
      if (there && m.state === 'in') go('stay');
      if (there && m.state === 'out' && (m.gone += dt) >= DOOR_S) { go('gone'); m.root.visible = false; continue; }
      if (m.state === 'stay') m.yaw += wrap(m.spot.yaw - m.yaw) * (1 - Math.exp(-dt * 7));
      const p = m.state === 'stay' ? danceAt(m.who, t) : m.walked > was ? waddle(m.walked) : rest();
      // From one thing to the next without a jump; the full turn of a twirl isn't blended backward.
      const turn = p.turn, k = m.state === 'stay' ? ease(m.since / 0.4) : 1 - Math.exp(-dt * 14);
      m.pose = blend(m.pose, p, k);
      m.pose.turn = m.state === 'stay' ? turn * k : m.pose.turn;
      // The hat follows a moment late.
      if (!low) m.sway += (clamp(-m.pose.lean * 1.1, -0.3, 0.3) - m.sway) * (1 - Math.exp(-dt * 7));
      apply(m, m.pose, m.state === 'in' ? mix(0.2, 1, ease(m.since / DOOR_S)) : m.gone ? mix(1, 0.2, ease(m.gone / DOOR_S)) : 1);
    }
  }

  return {
    group, cast, update,
    leave() {
      left = time + LINGER_S;
      for (const m of cast) if (m.state !== 'out') m.way = m.state === 'in' || m.state === 'stay' ? home(m) : [];
      lineUp(true);
    },
    get done() { return left !== null && cast.every((m) => m.state === 'gone'); },
    dispose() { group.removeFromParent(); },
  };
}
