// Who turns to look at someone, and how far. No three.js here.
const KEEP = new Set(['facepalm', 'facepalmsit', 'lie', 'nap', 'sprawl', 'desknap']);

// What people do with their hands on something in front of them: a table's rods, a bat, an arcade
// cabinet, a shelf, a watering can. Their body stays with it, and only their eyes go to whoever talks.
export const HANDS_ON = new Set(['play', 'playsit', 'paddle', 'browse', 'water']);
export const handsOn = (r) => !!r.temp && !r.path.length && HANDS_ON.has(r.temp.anim);

// The way someone stands at `goal`: turned to what they look at, unless their hands are on something.
export const standYaw = (r, goal) => (handsOn(r) ? null : r.face?.yaw) ?? goal.yaw;

// Whether someone's chair is turned away from where `goal` has it.
const STRAIGHT = 0.03;   // radians that still count as facing it
export function turnedAway(r, goal) {
  const off = r.yaw - goal.yaw;
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > STRAIGHT;
}

// The yaw `a` turns to while looking at `b`, or null when `a` keeps facing as they are: a facepalmer
// keeps their camera-facing turn, and anyone asleep would spin on the couch or pod, or on their folded
// arms. A seated person (at a desk, or in a meeting chair) swivels at most `swivel` radians either way
// from the seat.
export function lookYaw(a, b, swivel) {
  if (KEEP.has(a.char.anim)) return null;
  let yaw = Math.atan2(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
  const seat = a.temp?.seat ? a.temp.goal : a.goal?.seated && !a.path.length && !a.temp ? a.goal : null;
  if (seat) {
    let d = ((yaw - seat.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (d < -Math.PI) d += Math.PI * 2;
    yaw = seat.yaw + Math.max(-swivel, Math.min(swivel, d));
  }
  return yaw;
}
