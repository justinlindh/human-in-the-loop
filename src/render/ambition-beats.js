// When everything in the closing scenes of what the company is for happens, in seconds from the first
// picture. The scene, its close camera and their tests all read it from here, so a scene is re-timed in
// this one place.

// The rocket: the founder is asked, presses, the count goes three, two, one, it fires, lifts, its cable
// pulls tight, the plug comes out, it lands, everybody cheers, and the player may answer.
export const ROCKET_BEATS = {
  me: 1.1, press: 2.2, three: 2.4, two: 2.95, one: 3.5, fire: 4.05, lift: 4.3, tight: 5, out: 5.75, land: 6.2, cheer: 6.8, settled: 8,
};

// Its camera. over, in: down from the overhead view to the two at the button; near, press: close on the
// button; low: at the rocket's foot, look: still there as it lifts; cable: on the cable as it pulls tight,
// land: still there as it drops; wide: everybody round it has the whole view; settle: the last picture,
// which drifts on for `seconds`; home: how long the way back takes.
const { press, two, fire, tight, land, cheer, settled } = ROCKET_BEATS;
export const ROCKET_SHOT = {
  over: 0.3, in: 0.95, near: press - 0.1, press: press + 0.3, low: two + 0.35, look: fire + 0.35, cable: tight + 0.1, land: land + 0.05, wide: cheer + 0.3, settle: settled,
  seconds: 48, home: 1.2,
};

// The treehouse: everybody at its foot looks up, a head comes out of a window, soon there are many, the
// house creaks and sags, nobody moves, the founder comes out on top, and everybody cheers.
export const TREE_BEATS = { look: 0.9, first: 1.55, many: 3.2, creak: 4.42, hush: 5.15, top: 5.95, cheer: 6.5, settled: 7.9 };
// When each head comes out, faster and faster.
export const TREE_POPS = [1.45, 2.2, 2.7, 3.1, 3.42, 3.68, 3.9, 4.08, 4.24];

// Its camera. over, in: down from the overhead view to behind the founder; near: up to the windows as they
// fill; cut: straight to the house alone as it creaks, so nobody sees the founder leave; up: on whoever comes
// out on top; wide: the house and everybody at its foot; settle, seconds, home as above.
export const TREE_SHOT = {
  over: 0.3, in: 0.95, near: TREE_POPS[2], cut: TREE_BEATS.creak, up: TREE_BEATS.top + 0.15, wide: TREE_BEATS.cheer + 0.65, settle: TREE_BEATS.settled, seconds: 48, home: 1.2,
};
