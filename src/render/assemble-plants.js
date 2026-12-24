import { drop, isOf, mid, slide } from './assemble-levels.js';

// How plants go up: a pot lands and its plant grows out of it, past its size and back. Same form as the
// kits in assemble-levels.js.

const grow = (at, s = 0.56) => ({ at, s, from: [0, 0, 0], grows: true });
const potted = (o) => isOf(o, 'pot_terracotta', 'pot_cream', 'soil');

export const PLANT_KIT = {
  steps: { pot: drop(0, 0.6), plant: grow(0.27, 0.66) },
  part: (o) => (potted(o) ? 'pot' : 'plant'),
  lands: 'pot', dust: 0.4,
};

// The plant ladder, in metres: the undersides of its shelves, where the pots stand along each, and where
// the ladder ends and the big pot on the floor beside it begins.
const SHELVES = [0.28, 0.73, 1.18], POTS = [[-0.67, -0.3, 0.09], [-0.67, -0.29, 0.09], [-0.48, -0.1]], LADDER_END = 0.42;
const EDGE = -0.15, TRAILS = 0.3;   // leaves past a shelf's front edge hang from it, this far down
function ladderPart(o, box) {
  const x = mid(box, 'x'), y = mid(box, 'y');
  if (isOf(o, 'wood_honey')) return 'ladder';
  if (x > LADDER_END) return potted(o) ? 'big' : 'plant';
  let row = SHELVES.filter((s) => y > s).length - 1;
  if (mid(box, 'z') > EDGE && y > (SHELVES[row + 1] ?? Infinity) - TRAILS) row++;
  row = Math.max(0, row);
  const pots = POTS[row], near = pots.reduce((a, p, i) => (Math.abs(p - x) < Math.abs(pots[a] - x) ? i : a), 0);
  return `pot${row}${near}`;
}
const ladderPots = Object.fromEntries(POTS.flatMap((r, i) => r.map((_, k) => `pot${i}${k}`)).map((name, i) => [name, slide(0.26 + i * 0.085, [0, 0.08, 0.5], 0.24)]));

// The living wall: its board, the trough along its foot, the greenery up it in three stretches, the lamp.
const stretch = (x) => (x < -0.3 ? 0 : x > 0.32 ? 2 : 1);

export const PLANT_WALLS = {
  plant_wall_l1: {
    steps: { pot0: drop(0, 0.6), pot1: drop(0.16, 0.6), plant0: grow(0.28), plant1: grow(0.44) },
    part: (o, box) => `${potted(o) ? 'pot' : 'plant'}${mid(box, 'x') < 0.09 ? 0 : 1}`,
    lands: 'pot0', dust: 0.5,
  },
  plant_wall_l2: {
    steps: { ladder: drop(0, 0.8, 0.26), big: drop(0.2, 0.6), ...ladderPots, plant: grow(0.48) },
    part: ladderPart, lands: 'ladder', dust: 0.6,
  },
  plant_wall_l3: {
    steps: { board: drop(0, 0.9, 0.26), trough: slide(0.24, [0, 0, 0.6], 0.24), green0: grow(0.42, 0.62), green1: grow(0.52, 0.62), green2: grow(0.62, 0.62), lamp: drop(0.9, 0.4, 0.2) },
    part(o, box) {
      if (isOf(o, 'wood_walnut')) return 'board';
      if (isOf(o, 'wood_honey', 'soil')) return 'trough';
      return isOf(o, 'metal_dark', 'lamp_warm') ? 'lamp' : `green${stretch(mid(box, 'x'))}`;
    },
    lands: 'board', dust: 0.8,
  },
};
