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

// Seconds from the start of a career path's scene: up from the desk with the plate held out, then onto
// the desk with it (`put`), a pause, and the two numbers.
export function pathBeats({ long = true } = {}) {
  const b = sceneBeats({ rows: 2, long });
  return { ...b, up: 0.15, put: long ? 1.75 : 1.0, down: long ? 2.15 : 1.35 };
}
// A legend's: everyone turns, nobody moves from `hush` to `halo`, and then the whole room cheers.
export const LEGEND = { up: 0.15, turn: 0.45, hush: 1.6, halo: 3.5, card: 4.1, means: 5.3, close: 7.8, end: 8.6 };
export const SMALL = { stats: 0.7, means: 1.6, close: 3 };
