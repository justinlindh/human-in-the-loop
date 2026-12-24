// How the pieces that come in three levels go up: bought at the first, put up again in their new shape at
// each upgrade. Keyed by model. Each has its steps (assemble.js says what a step holds), which part a loose
// shell belongs to (o: its mesh; box: in the piece's frame, its front toward +z), the part whose landing
// raises dust, and how much of it. `wall` marks a part that hangs on the wall behind, or stands as tall as
// one: it shows only while the real piece's own does.

export const mid = (box, k) => (box.min[k] + box.max[k]) / 2;
const wide = (box) => box.max.x - box.min.x;
export const isOf = (o, ...names) => names.some((n) => o.material.name.endsWith(n));
// The outermost thing of that name a mesh is part of, or null.
const within = (o, name) => { let found = null; for (let p = o; p; p = p.parent) if (p.name === name) found = p; return found; };
export const drop = (at, height = 0.6, s = 0.24, more = {}) => ({ at, s, from: [0, height, 0], ...more });
export const slide = (at, from, s = 0.24, more = {}) => ({ at, s, from, rolls: true, ...more });
const roll = (at, z, turn = 0, s = 0.4) => ({ at, s, from: [0, 0, z], turn, rolls: true });

// A coffee cart is wheeled in and loaded.
const COFFEE_CART = {
  steps: { cart: roll(0, 1, 0, 0.44), crate: drop(0.4, 0.5), machine: drop(0.56, 0.7, 0.26), cups: drop(0.86, 0.4, 0.2) },
  part(o, box) {
    if (isOf(o, 'cardboard') || (isOf(o, 'paper_sheet') && box.min.y < 0.5)) return 'crate';
    if (isOf(o, 'wood_honey', 'metal_dark') || box.max.y < 0.2) return 'cart';
    return box.min.x < -0.02 ? 'machine' : 'cups';
  },
  lands: 'crate', dust: 0.4,
};
// The coffee counters: cabinets, their top, the machine, the grinder, the cups. The bar adds stools and a
// shelf on the wall.
const COUNTER = {
  base: drop(0, 0.6), top: drop(0.2, 0.6, 0.24, { tilt: 0.12 }), machine: drop(0.42, 0.7, 0.26),
  grinder: drop(0.6, 0.5, 0.22), cups: drop(0.82, 0.4, 0.2),
};
function counterPart(o, box) {
  if (within(o, 'espresso_l3_hung')) return 'shelf';
  if (box.min.z > 0.35) return mid(box, 'x') < 0 ? 'stool0' : 'stool1';
  if (wide(box) > 1.1 && box.max.y - box.min.y < 0.06 && box.min.y > 0.5) return 'top';
  if (box.min.y < 0.7) return 'base';
  if (isOf(o, 'mug', 'fabric_teal') && (box.min.y > 1.2 || box.max.x > 0.3)) return 'cups';
  return box.max.x < 0.05 ? 'machine' : 'grinder';
}

// A trophy case stands empty, then fills from the bottom shelf up, one side after the other.
const row = (y) => (y < 0.66 ? 0 : y < 1.2 ? 1 : 2);
const prize = (box) => `cup${row(box.min.y)}${mid(box, 'x') < 0 ? 'l' : 'r'}`;
const prizes = (from, gap) => Object.fromEntries([0, 1, 2].flatMap((r) => ['l', 'r'].map((side, k) => [`cup${r}${side}`, slide(from + (r * 2 + k) * gap, [0, 0.08, 0.5], 0.22)])));
const cased = (o) => isOf(o, 'wood_walnut', 'case_teal', 'glass_frame', 'lamp_warm');

// The operations center: the desk and the wall land, the screens go up on it, then the chairs roll in.
const third = (x) => (x < -0.2 ? 0 : x > 0.2 ? 2 : 1);
const nocSteps = (chairs) => ({
  floor: { at: 0, s: 0.3, from: [0, 0, 0], spreads: true, rolls: true },
  wall: drop(0, 1, 0.28, { wall: true }),
  desk: drop(0.18, 0.7, 0.26),
  screens0: slide(0.4, [-0.3, 0.1, 0.5], 0.22, { wall: true }),
  screens1: slide(0.5, [0, 0.1, 0.5], 0.22, { wall: true }),
  screens2: slide(0.6, [0.3, 0.1, 0.5], 0.22, { wall: true }),
  sets: drop(0.62, 0.5, 0.22),
  sign: drop(0.86, 0.6, 0.24, { wall: true }),
  ...Object.fromEntries(chairs.map((c, i) => [`chair${c}`, roll(0.66 + i * 0.09, 0.8, i % 2 ? -2 : 2)])),
});
// top: metres, the underside of what stands on the front desk.
const nocPart = (model, top) => (o, box) => {
  if (box.max.y < 0.02) return 'floor';
  const chair = within(o, 'chair');
  if (chair) return `chair${third(chair.position.x)}`;
  if (within(o, `${model}_tall`)) {
    if (box.min.y > 1.7) return 'sign';
    return wide(box) > 0.3 && box.min.y > 0.5 ? `screens${third(mid(box, 'x') / 2.5)}` : 'wall';
  }
  return box.min.y > top && wide(box) < 1.5 ? 'sets' : 'desk';
};

// The library: shelves that fill from the bottom up, then what one sits on and reads by in front of them.
// tops: metres, the undersides of the loose shelves.
const FRONT = -0.58;             // metres: whatever reaches past this stands in front of the shelves
const shelfSteps = (rows, from, gap) => ({
  frame: drop(0, 0.6, 0.26), shelves: slide(0.22, [0, 0, 0.45]),
  ...Object.fromEntries(Array.from({ length: rows }, (_, i) => [`row${i}`, slide(from + i * gap, [0, 0.05, 0.5])])),
});
// end: metres, where the shelves end on the right.
const libraryPart = (tops, inFront = null, end = Infinity) => (o, box) => {
  if (box.max.z > FRONT || box.min.x > end) return inFront(o, box);
  if (box.min.y < 0.12 || box.max.y - box.min.y > 1.2 || (wide(box) > 0.6 && box.min.y > tops.at(-1) + 0.2)) return 'frame';
  return wide(box) > 0.6 ? 'shelves' : `row${tops.filter((y) => mid(box, 'y') > y).length}`;
};
const tableL2 = (box) => box.min.x > -0.12 && box.max.x < 0.26 && box.min.z > -0.205 && box.max.z < 0.17;
function besideL3(o, box) {
  if (box.max.y < 0.025) return box.min.x > 0.6 ? 'lamp' : 'rug';
  if (box.min.x > 0.55 && (isOf(o, 'metal_dark') || box.min.y > 1)) return 'lamp';
  if (box.max.x < -0.18) return 'table';
  return box.min.z > 0.2 && box.max.x < 0.37 ? 'stool' : 'chair';
}

// An arcade cabinet: its body lands, its painted sides clap on, then the door, the controls, the screen and
// the lit sign on top. x: where the middle of it stands. tall: metres. n: which of two it is.
const cabinetSteps = (from, gap, n = '') => ({
  [`body${n}`]: drop(from, 0.6),
  [`left${n}`]: slide(from + 0.24, [-0.4, 0, 0], 0.2), [`right${n}`]: slide(from + 0.24, [0.4, 0, 0], 0.2),
  [`door${n}`]: slide(from + 0.24 + gap, [0, 0, 0.45], 0.2), [`deck${n}`]: slide(from + 0.24 + gap * 2, [0, 0.05, 0.45], 0.2),
  [`screen${n}`]: slide(from + 0.24 + gap * 3, [0, 0.1, 0.45], 0.2), [`sign${n}`]: drop(from + 0.24 + gap * 4, 0.4, 0.2),
});
function cabinetPart(box, x, tall, n = '') {
  const h = box.max.y - box.min.y;
  if (wide(box) < 0.08 && h > 0.6 * tall) return (mid(box, 'x') < x ? 'left' : 'right') + n;
  if (box.min.y > 0.87 * tall) return `sign${n}`;
  if (box.min.y < 0.01) return `body${n}`;
  if (box.max.y < 0.45 * tall) return `door${n}`;
  return (h > 0.15 * tall ? 'screen' : 'deck') + n;
}
const STOOL_Z = 0.025;           // metres: nothing of a cabinet begins further forward

export const LOUNGE = {
  library_l1: { steps: shelfSteps(4, 0.42, 0.14), part: libraryPart([0.47, 0.83, 1.2]), lands: 'frame', dust: 0.6 },
  library_l2: {
    steps: { ...shelfSteps(4, 0.38, 0.11), chair: roll(0.56, 0.8, 2.4, 0.5), table: drop(0.88, 0.5) },
    part: libraryPart([0.47, 0.83, 1.2], (o, box) => (tableL2(box) ? 'table' : 'chair'), 0.02), lands: 'frame', dust: 0.7,
  },
  library_l3: {
    steps: {
      ...shelfSteps(5, 0.36, 0.09), rug: { at: 0.1, s: 0.34, from: [0, 0, 0], spreads: true, rolls: true },
      chair: roll(0.5, 0.8, 2.4, 0.5), table: drop(0.66, 0.5), lamp: drop(0.8, 0.7), stool: roll(0.82, 0.5, 0, 0.32),
    },
    part: libraryPart([0.42, 0.74, 1.06, 1.38], besideL3), lands: 'frame', dust: 0.9,
  },
  arcade_l1: { steps: cabinetSteps(0, 0.13), part: (o, box) => cabinetPart(box, 0, 1.4), lands: 'body', dust: 0.5 },
  arcade_l2: {
    steps: { ...cabinetSteps(0, 0.13), stool: roll(0.72, 0.6, 3) },
    part: (o, box) => (box.min.z > STOOL_Z ? 'stool' : cabinetPart(box, -0.175, 1.52)), lands: 'body', dust: 0.6,
  },
  arcade_l3: {
    steps: { ...cabinetSteps(0, 0.1, 0), ...cabinetSteps(0.14, 0.1, 1), stool: roll(0.7, 0.6, 3), neon: slide(0.9, [0, 0, 0.5], 0.24) },
    part(o, box) {
      if (box.min.y > 1.1) return 'neon';
      if (box.min.z > STOOL_Z) return 'stool';
      const n = mid(box, 'x') < 0 ? 0 : 1;
      return cabinetPart(box, n ? 0.27 : -0.27, 1.03, n);
    },
    lands: 'body0', dust: 0.7,
  },
};

export const LEVELS = {
  espresso_l1: COFFEE_CART,
  espresso_l2: { steps: COUNTER, part: counterPart, lands: 'base', dust: 0.6 },
  espresso_l3: {
    steps: { ...COUNTER, stool0: roll(0.68, 0.7, 2), stool1: roll(0.78, 0.7, -2), shelf: slide(0.6, [0, 0.12, 0.4], 0.24, { wall: true }) },
    part: counterPart, lands: 'base', dust: 0.8,
  },
  trophy_case_l1: {
    steps: { table: drop(0, 0.55), books: slide(0.3, [0, 0.03, 0.5]), photo: drop(0.5, 0.4, 0.2), trophy: drop(0.72, 0.7, 0.28) },
    part(o, box) {
      if (isOf(o, 'wood_walnut')) return 'table';
      if (box.max.y < 0.4) return 'books';
      return mid(box, 'x') > 0.1 ? 'photo' : 'trophy';
    },
    lands: 'table', dust: 0.5,
  },
  trophy_case_l2: {
    steps: { case: drop(0, 0.8, 0.26), ...prizes(0.28, 0.1), glass: slide(0.98, [0, 0, 0.45], 0.22) },
    part: (o, box) => (o.name.startsWith('tc_glass') ? 'glass' : cased(o) ? 'case' : prize(box)),
    lands: 'case', dust: 0.6,
  },
  trophy_case_l3: {
    steps: { case: drop(0, 0.8, 0.26), plinth: drop(0.26, 0.4, 0.2), ...prizes(0.28, 0.08), big: slide(0.84, [0, 0.2, 0.8], 0.34) },
    part(o, box) {
      if (box.min.x > -0.33 && box.max.x < 0.33 && box.max.y < 1.1) return box.max.y < 0.38 ? 'plinth' : 'big';
      return cased(o) ? 'case' : prize(box);
    },
    lands: 'case', dust: 0.8,
  },
  noc_l1: {
    steps: { cart: roll(0, 1, 0, 0.44), tv: drop(0.42, 0.7, 0.26), sign: slide(0.72, [0, 0.1, 0.4], 0.22), chair: roll(0.62, 0.8, 2) },
    part: (o, box) => (box.min.x > 0.35 ? 'chair' : box.min.z > 0.045 ? 'sign' : box.min.y > 0.98 ? 'tv' : 'cart'),
    lands: 'tv', dust: 0.4,
  },
  noc_l2: { steps: nocSteps([0, 2]), part: nocPart('noc_l2', 0.72), lands: 'desk', dust: 1 },
  noc_l3: { steps: nocSteps([0, 1, 2]), part: nocPart('noc_l3', 0.69), lands: 'desk', dust: 1 },
};
