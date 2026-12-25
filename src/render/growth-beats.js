// When a promotion, a career path or a new legend gets a scene, and when everything in it happens.
// growth-scene.js stages it.
import { FULL_GAP_S, sceneBeats } from './training-beats.js';

export const LAST_CALL_S = 120;   // a legend that finds no stop in this much play gets the small card
export const TOGETHER_S = 5;      // promotions this close together share one card

// 'full' (the camera moves in while the clock is stopped anyway), 'small' (a card beside them) or
// 'cheer' (colleagues, no card), for a career path the player has just picked.
//   first        the company's first senior, or its first person on that path
//   told         a training return already told the promotion
//   sinceStaged  seconds of play since the last staged scene
//   camera       whether the camera is free to move in now
//   films        whether it ever moves in: the player can turn that off
export function pathScene({ first = false, told = false, sinceStaged = Infinity, speed = 1, camera = true, films = true }) {
  if (told || speed >= 4 || !(first || sinceStaged >= FULL_GAP_S)) return 'cheer';
  return camera ? 'full' : films ? 'cheer' : 'small';
}

export const PUSH = 0.08;          // metres the camera still comes closer while the numbers show
const PLATE_HALF = 0.27, EDGE = 0.95, CUT_MAX = 0.4;   // metres; the picture's edge is 1
const FRAMES = [[1, 0], [0.8, 0.15], [0.6, 0.3], [0.45, 0.45]];   // share of `side`, metres further away

// The frames a career path's close-up can have: how far left of the middle they stand (`side`) and how near
// the camera comes (`near`), both in metres, and how much of the plate on their screen the picture's edge cuts
// off (`cut`). First the usual one; the others have them nearer the middle and the camera further away, up to
// the first that shows all of the plate.
//   across, toward  the plate's place from theirs: to the right, and toward the camera
//   turn            radians it is turned from square on to the camera
//   high            half the height of what the lens shows a metre away
export function pathFrames({ across, toward, turn, aspect, high, side, near }) {
  const wide = high * aspect, frames = [];
  for (const [share, away] of aspect < 1 ? [[1, 0]] : FRAMES) {
    const f = { side: side * share, near: near + away };
    const [a, b] = [-PLATE_HALF, PLATE_HALF].map((s) => {
      const deep = f.near - PUSH - toward + s * Math.sin(turn);
      return deep > 0 ? Math.abs(across + s * Math.cos(turn) - f.side) / (deep * wide) : Infinity;
    });
    f.cut = Math.min(CUT_MAX, Math.max(0, Math.max(a, b) - EDGE));
    frames.push(f);
    if (!f.cut) break;
  }
  return frames;
}
// When none of those will do, from any side: further away, and with them nearer the picture's left edge, where
// the card leaves room for a plate on their right. An upright phone has the card along the bottom, so there they
// stand a little to either side instead. [metres left of the middle, metres further away]
const WIDER = [[0.75, 0.15], [0.95, 0.3], [1.15, 0.45]];
const WIDER_UPRIGHT = [[0, 0.25], [0, 0.5], [0.25, 0.3], [-0.25, 0.3], [0.35, 0.5], [-0.35, 0.5]];
export const widerFrames = ({ upright, near }) => (upright ? WIDER_UPRIGHT : WIDER).map(([side, away]) => ({ side, near: near + away, cut: 0 }));

// Seconds from the start of a career path's scene: up from the desk with the plate held out, then onto
// the desk with it (`put`), a pause, and the numbers: their work, and their pay when it is known.
export function pathBeats({ long = true, pay = true } = {}) {
  const b = sceneBeats({ rows: pay ? 2 : 1, long });
  return { ...b, up: 0.15, put: long ? 1.6 : 0.85, down: long ? 2.3 : 1.45 };
}
// A legend's: everyone turns, nobody moves from `hush` to `halo`, and then the whole room cheers.
export const LEGEND = { up: 0.15, turn: 0.45, hush: 1.6, halo: 3.5, card: 4.1, means: 5.3, close: 7.8, end: 8.6 };
export const SMALL = { stats: 0.7, means: 1.6, close: 3 };
