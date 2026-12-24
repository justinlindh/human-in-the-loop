import { drop, isOf, mid, slide } from './assemble-levels.js';

// How the standing desk, the boombox, the whiteboard wall and the monitoring wall go up. Same form as the
// kits in assemble-levels.js.

const wide = (box) => box.max.x - box.min.x;
const within = (o, name) => { for (let p = o; p; p = p.parent) if (p.name === name) return true; return false; };

// ---- standing desk: a laptop on a box at first, then one that raises itself once it is set up --------

function boxedDesk(o, box) {
  if (isOf(o, 'mug')) return 'mug';
  if (isOf(o, 'cardboard', 'wood_light')) return 'box';
  if (box.min.y > 0.85) return 'laptop';
  if (wide(box) > 1) return 'top';
  return mid(box, 'x') > 0.28 ? 'drawers' : 'legs';
}
// The feet and the outer tubes stay down; whatever the motor carries is put on `by` metres lower and goes up.
const raised = (by) => {
  const lift = { at: 0.74, s: 0.4, by };
  return {
    feet: drop(0, 0.5), top: drop(0.18, 0.6, 0.24, { lift }), screen: drop(0.4, 0.5, 0.22, { lift }), plant: drop(0.52, 0.4, 0.2, { lift }),
  };
};
function raisedDesk(o, box) {
  if (isOf(o, 'fabric_slate')) return 'mat';
  if (isOf(o, 'metal_dark') && box.min.y < 0.1) return 'feet';
  if (box.max.y < 0.2) return 'mill';
  if (isOf(o, 'pot_cream', 'soil', 'leaf', 'leaf_light', 'leaf_dark')) return 'plant';
  return Math.abs(mid(box, 'x')) < 0.1 && box.max.z < -0.2 ? 'screen' : 'top';
}

// ---- boombox: what it stands on, the player, its aerial pulled out, its tapes ------------------------
// One look per office stage, so the number is the stage's and not a level.

const aerial = (o, box) => isOf(o, 'metal_soft') && box.max.y - box.min.y > 0.2 && wide(box) < 0.25;
const aerialTip = (box) => wide(box) < 0.05 && box.max.y - box.min.y < 0.05 && box.min.y > 0.9;
const AERIAL = (at) => slide(at, [-0.17, -0.34, 0], 0.28);

// ---- whiteboard wall: up it goes, then it is drawn on and filled with notes --------------------------

const NOTES = ['rug_mustard', 'fabric_sage', 'fabric_rose', 'fabric_teal'];
const note = (at) => slide(at, [0.08, 0.1, 0.4], 0.2);
const wiped = (at, s = 0.26) => ({ at, s, from: [0, 0, 0], spreads: true, rolls: true });
// `stands`: shows only where no wall holds the board up.
const board = (more) => ({ legs: drop(0, 0.55, 0.24, { stands: true }), board: drop(0.1, 0.8, 0.28, { tilt: 0.14 }), ...more });
// foot: metres, the top of the pens' tray. flow: the underside of the diagram. notesAt(x, y): which lot a note is in.
const boardPart = (foot, flow, notesAt) => (o, box) => {
  if (within(o, 'whiteboard_wall_l2_legs') || within(o, 'whiteboard_wall_l3_legs')) return 'legs';
  if (isOf(o, 'whiteboard', 'wood_honey')) return 'board';
  if (isOf(o, 'wood_dark') || box.max.y < 0.1) return 'legs';
  if (box.max.y < foot) return 'pens';
  if (isOf(o, ...NOTES)) return `notes${notesAt(mid(box, 'x'), mid(box, 'y'))}`;
  if (mid(box, 'x') > 0.35) return 'lanes';
  return box.min.y > flow ? 'flow' : 'chart';
};
const grown = (at, s = 0.28) => ({ at, s, from: [0, 0, 0], grows: true });

// ---- monitoring wall ---------------------------------------------------------------------------------

function easelPart(o, box) {
  if (box.max.z < -0.18) return within(o, 'wall_screen') || isOf(o, 'plastic_charcoal') ? 'tv' : 'easel';
  if (box.min.y > 0.565) return 'laptop';
  if (wide(box) > 0.9) return 'top';
  return mid(box, 'x') > 0.16 ? 'drawers' : 'legs';
}
const consoleSteps = {
  posts: drop(0, 0.9, 0.26, { wall: true }), base: drop(0.06, 0.6), top: drop(0.24, 0.6, 0.24, { tilt: 0.1 }),
  tv: drop(0.4, 0.8, 0.28, { wall: true }),
  ...Object.fromEntries([0, 1, 2, 3].map((i) => [`front${i}`, slide(0.46 + i * 0.08, [0, 0, 0.5], 0.22)])),
};
const consolePart = (model) => (o, box) => {
  if (within(o, `${model}_tall`)) return box.min.y > 2.01 ? 'beacon' : isOf(o, 'wood_honey') ? 'posts' : 'tv';
  if (box.min.y > 0.615) {
    if (isOf(o, 'mug') || (isOf(o, 'metal_soft') && box.max.y < 0.7)) return 'keys';
    return mid(box, 'x') < 0 ? 'side0' : 'side1';
  }
  if (wide(box) > 1.8) return box.min.y > 0.5 ? 'top' : 'base';
  if (box.min.y < 0.16) return 'base';
  const x = mid(box, 'x');
  return `front${x < -0.45 ? 0 : x < 0 ? 1 : x < 0.45 ? 2 : 3}`;
};

export const STATIONS = {
  standing_desk_l1: {
    steps: {
      legs: drop(0, 0.55), drawers: slide(0.16, [0, 0, 0.6], 0.26), top: drop(0.3, 0.7, 0.26, { tilt: 0.18 }),
      box: drop(0.56, 0.5, 0.22), laptop: drop(0.78, 0.5, 0.2), mug: drop(0.92, 0.4, 0.2),
    },
    part: boxedDesk, lands: 'legs', dust: 0.6,
  },
  standing_desk_l2: { steps: { ...raised(0.26), mat: { at: 0.1, s: 0.34, from: [0, 0, 0], spreads: true, rolls: true } }, part: raisedDesk, lands: 'feet', dust: 0.6 },
  standing_desk_l3: { steps: { ...raised(0.24), mill: slide(0.5, [0, 0, 0.9], 0.4) }, part: raisedDesk, lands: 'feet', dust: 0.7 },
  boombox_l1: {
    steps: { stand: drop(0, 0.6), tapes: slide(0.3, [0, 0.04, 0.45]), player: drop(0.36, 0.7, 0.26), aerial: AERIAL(0.76) },
    part(o, box) {
      if (isOf(o, 'summons_red')) return 'stand';
      if (box.max.y < 0.3) return 'tapes';
      return aerial(o, box) || aerialTip(box) ? 'aerial' : 'player';
    },
    lands: 'stand', dust: 0.4,
  },
  boombox_l2: {
    steps: {
      stand: drop(0, 0.6), drawer0: slide(0.24, [0, 0, 0.45]), drawer1: slide(0.34, [0, 0, 0.45]),
      player: drop(0.48, 0.7, 0.26), tapes: drop(0.76, 0.4, 0.2), aerial: AERIAL(0.82),
    },
    part(o, box) {
      if (box.min.z > -0.02 && box.max.y < 0.45) return mid(box, 'y') < 0.24 ? 'drawer0' : 'drawer1';
      if (box.max.y < 0.485) return 'stand';
      if (box.min.x > 0.24 && box.max.y < 0.56) return 'tapes';
      return aerial(o, box) || aerialTip(box) ? 'aerial' : 'player';
    },
    lands: 'stand', dust: 0.5,
  },
  boombox_l3: {
    steps: {
      stand: drop(0, 0.6), front0: slide(0.26, [0, 0, 0.45]), front1: slide(0.36, [0, 0, 0.45]), knobs: slide(0.46, [0, 0, 0.45]),
      deck: drop(0.52, 0.6), record: drop(0.78, 0.6, 0.26), sleeves: drop(0.9, 0.45, 0.22),
    },
    part(o, box) {
      if (within(o, 'boombox_record')) return 'record';
      if (box.min.y > 0.57) return mid(box, 'x') > 0.12 ? 'sleeves' : 'deck';
      if (mid(box, 'z') < -0.01) return 'stand';
      return mid(box, 'x') < -0.07 ? 'front0' : mid(box, 'x') > 0.07 ? 'front1' : 'knobs';
    },
    lands: 'stand', dust: 0.6,
  },
  whiteboard_wall_l1: {
    steps: board({ pens: drop(0.4, 0.4, 0.2), flow: wiped(0.5), chart: grown(0.62), notes0: note(0.8), notes1: note(0.92) }),
    part: boardPart(0.65, 1.04, (x) => (x < 0.25 ? 0 : 1)), lands: 'legs', dust: 0.5,
  },
  whiteboard_wall_l2: {
    steps: board({ flow: wiped(0.44), chart: grown(0.56), notes0: note(0.72), notes1: note(0.81), notes2: note(0.9), notes3: note(0.99) }),
    part: boardPart(0.8, 1.38, (x) => (x < 0.3 ? 0 : x < 0.57 ? 1 : x < 0.77 ? 2 : 3)), lands: 'legs', dust: 0.6,
  },
  whiteboard_wall_l3: {
    steps: board({ pens: drop(0.4, 0.4, 0.2), flow: wiped(0.44), chart: grown(0.54), lanes: wiped(0.5, 0.3), notes0: note(0.7), notes1: note(0.8), notes2: note(0.89), notes3: note(0.98) }),
    part: boardPart(0.26, 1.31, (x) => (x < 0.3 ? 0 : x < 0.6 ? 1 : x < 0.9 ? 2 : 3)), lands: 'legs', dust: 0.7,
  },
  monitoring_wall_l1: {
    steps: {
      easel: drop(0, 0.7), legs: drop(0.08, 0.55), drawers: slide(0.24, [0, 0, 0.6], 0.26), top: drop(0.38, 0.6, 0.24, { tilt: 0.16 }),
      tv: drop(0.5, 0.8, 0.28), laptop: drop(0.84, 0.5, 0.22),
    },
    part: easelPart, lands: 'legs', dust: 0.6,
  },
  monitoring_wall_l2: { steps: { ...consoleSteps, keys: drop(0.92, 0.4, 0.2) }, part: consolePart('monitoring_wall_l2'), lands: 'base', dust: 0.9 },
  monitoring_wall_l3: {
    steps: { ...consoleSteps, beacon: drop(0.78, 0.5, 0.22, { wall: true }), side0: drop(0.76, 0.5, 0.22), side1: drop(0.84, 0.5, 0.22), keys: drop(0.96, 0.4, 0.2) },
    part: consolePart('monitoring_wall_l3'), lands: 'base', dust: 1,
  },
};
