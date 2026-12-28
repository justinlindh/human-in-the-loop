// When everything in the closing scenes of what the company is for happens, in seconds from the first
// picture. The scene, its close camera and their tests all read it from here, so a scene is re-timed in
// this one place.

// The rocket: the founder is asked, presses, the count goes three, two, one, it fires, lifts, its cable
// pulls tight, the plug comes out, it lands, everybody cheers, and the player may answer.
export const ROCKET_BEATS = {
  me: 1.1, press: 2.2, three: 2.4, two: 2.95, one: 3.5, fire: 4.05, lift: 4.3, tight: 5, out: 5.75, land: 6.2, cheer: 6.8, settled: 8,
};

// The heart: the star walks up with the last pixel (step), bends their knees (dip), jumps and knocks it
// against the heart (bump), jumps again and nearly has it (near), gives up (sag). A colleague comes over
// (come), takes hold (hold) and lifts them until they reach (up), and it clicks in. Nothing for a moment;
// then it lights up from the bottom (rows to lit) and beats twice, they go back to their places (back) and
// everybody cheers.
export const HEART_BEATS = {
  step: 0.55, there: 1.1, dip: 1.2, hop: 1.42, bump: 1.6, dip2: 2.05, hop2: 2.3, near: 2.5, sag: 2.9, come: 2.75, hold: 3.35, up: 4, click: 4.4,
  rows: 4.95, lit: 5.5, back: 5.35, beat: 5.7, again: 6.1, cheer: 6.4, settled: 7.8,
};
// Where that is, in metres from the heart's middle (`side` and `deep` as in ambition-scene.js): the gap, and
// where the star and the colleague stand under it. leanIn: how much nearer they come as it goes in.
export const HEART_SPOTS = { gap: { side: 0.62, deep: 0, y: 1.06 }, star: { side: 1.2, deep: -0.05 }, helper: { side: 1.67, deep: -0.2 }, leanIn: 0.15 };

// The lighthouse: the star claps twice, and half of the lights go out with each of them (clap, dark). Its lamp comes on, the star looks out
// into the dark (look), and the beam goes round (sweep): over the faces, over the star (pass) and on (over). There
// it stops, turns round (turn) and is back on the star (back): a note on their head. The others see it (gasp), the
// star looks round (round), the lights come on, the note is in their hands (show), and everybody cheers.
export const TRUST_BEATS = {
  clap: 1.15, dark: 1.65, lamp: 2, look: 2.1, sweep: 2.15, pass: 3.5, over: 3.85, turn: 4.15, back: 4.5, gasp: 4.7, round: 5.9, lights: 6.3, show: 6.55, cheer: 7.05, settled: 8.4,
};

// Its camera. over, in: down to the star beside the tower, held: still there as it goes dark; round: back for the
// whole of the beam's way; follow: still there when it has gone past; close: on the note as the beam comes back,
// stay: until the star looks round; proud: near them and the note in their hands, read: until it has been read;
// the rest as below.
const T = TRUST_BEATS;
export const TRUST_SHOT = {
  over: 0.3, in: 0.95, held: T.dark + 0.1, round: T.sweep + 0.5, follow: T.over + 0.1, close: T.back + 0.1, stay: T.round + 0.1, proud: T.show + 0.2, read: T.show + 0.8, wide: T.settled - 0.45, settle: T.settled,
  seconds: 48, home: 1.2,
};

// The rocket's camera. over, in: down from the overhead view to the two at the button; near, press: close on the
// button; low: at the rocket's foot, look: still there as it lifts; cable: on the cable as it pulls tight,
// land: still there as it drops; wide: everybody round it has the whole view; settle: the last picture,
// which drifts on for `seconds`; home: how long the way back takes.
const { press, two, fire, tight, land, cheer, settled } = ROCKET_BEATS;
export const ROCKET_SHOT = {
  over: 0.3, in: 0.95, near: press - 0.1, press: press + 0.3, low: two + 0.35, look: fire + 0.35, cable: tight + 0.1, land: land + 0.05, wide: cheer + 0.3, settle: settled,
  seconds: 48, home: 1.2,
};
// The heart's camera. over, in: down to the star and the gap; hops: still there, a little nearer; hold: back a
// little for the two of them; close: on the gap as the pixel goes in, stay: until the lights start; the rest
// as above.
const H = HEART_BEATS;
export const HEART_SHOT = {
  over: 0.3, in: 1, hops: H.near, hold: H.hold + 0.3, close: H.click - 0.1, stay: H.click + 0.35, wide: H.lit + 0.15, settle: H.settled,
  seconds: 48, home: 1.2,
};

// The treehouse: everybody at its foot looks up, a head comes out of a window, soon there are many, the
// house creaks and sags, nobody moves, the founder comes out on top, and everybody cheers. leap: seen from
// overhead, where nothing hides how they got there, the founder jumps in over the roof, and that makes it creak.
export const TREE_BEATS = { look: 0.9, first: 1.55, many: 3.2, leap: 3.76, creak: 4.42, hush: 5.15, top: 5.95, cheer: 6.5, settled: 7.9 };
// When each head comes out, faster and faster.
export const TREE_POPS = [1.45, 2.2, 2.7, 3.1, 3.42, 3.68, 3.9, 4.08, 4.24];

// Its camera. over, in: down from the overhead view to behind the founder; near: up to the windows as they
// fill; cut: straight to the house alone as it creaks, so nobody sees the founder leave; up: on whoever comes
// out on top; wide: the house and everybody at its foot; settle, seconds, home as above.
export const TREE_SHOT = {
  over: 0.3, in: 0.95, near: TREE_POPS[2], cut: TREE_BEATS.creak, up: TREE_BEATS.top + 0.15, wide: TREE_BEATS.cheer + 0.65, settle: TREE_BEATS.settled, seconds: 48, home: 1.2,
};
