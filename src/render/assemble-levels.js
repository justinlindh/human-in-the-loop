// How the pieces that come in three levels go up: bought at the first, put up again in their new shape at
// each upgrade. Keyed by model. Each has its steps (assemble.js says what a step holds), which part a loose
// shell belongs to (o: its mesh; box: in the piece's frame, its front toward +z), the part whose landing
// raises dust, and how much of it. `wall` marks a part that hangs on the wall behind, or stands as tall as
// one: it shows only while the real piece's own does.

const mid = (box, k) => (box.min[k] + box.max[k]) / 2;
const wide = (box) => box.max.x - box.min.x;
const isOf = (o, ...names) => names.some((n) => o.material.name.endsWith(n));
// The outermost thing of that name a mesh is part of, or null.
const within = (o, name) => { let found = null; for (let p = o; p; p = p.parent) if (p.name === name) found = p; return found; };
const drop = (at, height = 0.6, s = 0.24, more = {}) => ({ at, s, from: [0, height, 0], ...more });
const slide = (at, from, s = 0.24, more = {}) => ({ at, s, from, rolls: true, ...more });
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
