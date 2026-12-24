import { drop, isOf, mid, slide } from './assemble-levels.js';

// How the server racks, the disk duplicator, the retail display and the water cooler go up. Same form as
// the kits in assemble-levels.js.

const wide = (box) => box.max.x - box.min.x;
const tall = (box) => box.max.y - box.min.y;
const named = (o, name) => { for (let p = o; p; p = p.parent) if (p.name === name) return true; return false; };
// `names` one after the other, each made by step(when).
const inTurn = (names, from, gap, step) => Object.fromEntries(names.map((name, i) => [name, step(from + i * gap)]));

// ---- server racks: the cabinets land, their units slide in from the bottom up, then the cables ------

const unitsOf = (rack, rows) => Array.from({ length: rows }, (_, r) => `units${rack}${r}`);
const slotIn = (s) => (at) => slide(at, [0, 0, 0.55], s);
// rackAt(x): which cabinet stands there. rows: how many lots its six units come in. k: the model's scale
// in its footprint.
const rackPart = (rackAt, rows, k = 1) => (o, box) => {
  const x = rackAt(mid(box, 'x')), y = mid(box, 'y') / k;
  if (box.max.y > 1.6 * k && tall(box) < 0.5) return 'tray';
  if (box.min.z < 0.1 || y > 1.4) return `rack${x}`;
  if (isOf(o, 'marker_orange', 'marker_blue', 'marker_green') && tall(box) > 0.15 * k) return `cables${x}`;
  return `units${x}${Math.min(rows - 1, Math.floor(((y - 0.15) / 1.26) * rows))}`;
};
const SCALE_L3 = 0.885;          // the closed aisle is wider than its two tiles
const rowL3 = rackPart((x) => (x < -0.29 ? 0 : x > 0.29 ? 2 : 1), 3, SCALE_L3);
const AISLE_X = 0.86;            // metres: the aisle's side walls stand past this

// ---- disk duplicator: a table, a tower with its drives, piles of disks ----------------------------

const TABLE_TOP = 0.725;
const drives = (box, rows) => Math.min(rows - 1, Math.floor(((mid(box, 'y') - 0.76) / 0.5) * rows));
const towerPart = (o, box, n) => (isOf(o, 'wall_cream') || box.max.y < 0.76 || box.min.y > 1.28 ? `tower${n}` : `drives${n}${drives(box, 2)}`);

// ---- retail display -------------------------------------------------------------------------------

const ROWS = [0.5, 0.93];        // metres: a shelf's boxes are between these
// n: which of two shelf units stand side by side. sides: whether a row comes in two halves.
const gondolaPart = (n, sides) => (o, box) => {
  if (box.max.z > 0) return `pile${mid(box, 'x') < 0 ? 0 : 1}`;
  if (box.min.y > 1.5) return `sign${n}`;
  if (wide(box) > 0.6 || tall(box) > 1) return `shelves${n}`;
  return `boxes${n}${ROWS.filter((y) => mid(box, 'y') > y).length}${sides ? (mid(box, 'x') < 0 ? 'l' : 'r') : ''}`;
};
const stock = (n, sides) => [0, 1, 2].flatMap((r) => (sides ? ['l', 'r'] : ['']).map((s) => `boxes${n}${r}${s}`));
const shelve = (at) => slide(at, [0, 0.06, 0.5], 0.22);

// ---- water cooler: four models, one for each stretch of the timeline, that all have these parts -------

const COOLERS = {
  water_cooler(o, box) {
    if (box.min.y > 0.94 && box.max.x < -0.3) return 'bottle';
    if (box.max.x < -0.3) return 'stand';
    if (box.min.x > 0.43) return 'big';
    return box.min.y < 0.72 ? 'cabinet' : isOf(o, 'plastic_charcoal') ? 'big' : 'small';
  },
  water_cooler_jug(o, box) {
    if (mid(box, 'x') < -0.1) return box.min.y > 0.79 ? 'bottle' : 'stand';
    if (box.min.y < 0.76) return 'cabinet';
    return isOf(o, 'paper_sheet') ? 'big' : 'small';
  },
  water_cooler_web2(o, box) {
    if (box.max.y < 0.85) return isOf(o, 'fabric_slate', 'wood_dark') && box.max.z - box.min.z < 0.1 ? 'stand' : 'cabinet';
    if (box.max.x < -0.2) return 'bottle';
    return box.max.x < 0.135 && box.min.x > -0.13 ? 'small' : 'big';
  },
  water_cooler_agents(o, box) {
    if (box.max.x < 0.07) return isOf(o, 'plastic_white', 'metal_soft', 'metal_dark') ? 'stand' : 'bottle';
    if (isOf(o, 'plastic_white')) return 'cabinet';
    return box.max.y < 0.45 || box.min.y > 0.88 ? 'big' : 'small';
  },
};

export const GOODS = {
  server_rack_l1: {
    steps: { rack0: drop(0, 0.8, 0.26), ...inTurn(unitsOf(0, 6), 0.3, 0.1, slotIn(0.24)), cables0: slide(1, [0, 0.05, 0.4], 0.22) },
    part: rackPart(() => 0, 6), lands: 'rack0', dust: 0.6,
  },
  server_rack_l2: {
    steps: {
      rack0: drop(0, 0.8, 0.26), rack1: drop(0.12, 0.8, 0.26), ...inTurn(unitsOf(0, 3), 0.32, 0.12, slotIn(0.24)), ...inTurn(unitsOf(1, 3), 0.4, 0.12, slotIn(0.24)),
      tray: drop(0.78, 0.6), cables0: slide(0.92, [0, 0.05, 0.4], 0.22), cables1: slide(1, [0, 0.05, 0.4], 0.22),
    },
    part: rackPart((x) => (x < 0 ? 0 : 1), 3), lands: 'rack1', dust: 0.8,
  },
  server_rack_l3: {
    steps: {
      floor: { at: 0, s: 0.3, from: [0, 0, 0], spreads: true, rolls: true },
      rack0: drop(0, 0.8, 0.24), rack1: drop(0.08, 0.8, 0.24), rack2: drop(0.16, 0.8, 0.24),
      ...inTurn(unitsOf(0, 3), 0.28, 0.1, slotIn(0.22)), ...inTurn(unitsOf(1, 3), 0.34, 0.1, slotIn(0.22)), ...inTurn(unitsOf(2, 3), 0.4, 0.1, slotIn(0.22)),
      aisle: drop(0.7, 0.8, 0.24), tray: drop(0.86, 0.5, 0.22), ...inTurn(['door0', 'door1', 'door2'], 0.84, 0.07, slotIn(0.22)),
    },
    part(o, box) {
      if (box.max.z > 0.4 && box.max.y < 0.1) return 'floor';
      if (named(o, 'server_rack_aisle_glow')) return 'floor';
      if (named(o, 'server_rack_roof_glow') || (wide(box) > 1.6 && box.max.y < 1.58)) return 'aisle';
      if (tall(box) > 1.3 && Math.abs(mid(box, 'x')) > AISLE_X) return 'aisle';
      if (isOf(o, 'glass') || (isOf(o, 'metal_soft') && tall(box) > 0.25 && box.min.z > 0.1)) return `door${mid(box, 'x') < -0.29 ? 0 : mid(box, 'x') > 0.29 ? 2 : 1}`;
      return rowL3(o, box);
    },
    lands: 'rack2', dust: 1,
  },
  water_cooler: {
    steps: { cabinet: drop(0, 0.6), stand: slide(0.2, [0, 0, 0.7], 0.3), small: slide(0.48, [0, 0.06, 0.5], 0.24), big: slide(0.6, [0, 0.06, 0.5], 0.24), bottle: drop(0.8, 0.7, 0.26) },
    part: (o, box) => COOLERS[Object.keys(COOLERS).find((name) => named(o, name))](o, box),
    lands: 'cabinet', dust: 0.5,
  },
  // Made ready last: these two are sold only before Classic.
  disk_duplicator_l1: {
    steps: { table: drop(0, 0.6), tower0: drop(0.24, 0.6), ...inTurn(['drives00', 'drives01'], 0.48, 0.12, slotIn(0.22)), pile0: drop(0.76, 0.5, 0.2), pile1: drop(0.88, 0.5, 0.2) },
    part: (o, box) => (box.max.y < TABLE_TOP ? 'table' : box.max.x < 0 ? towerPart(o, box, 0) : box.max.x < 0.27 && box.max.z > -0.1 ? 'pile0' : 'pile1'),
    lands: 'table', dust: 0.5,
  },
  disk_duplicator_l2: {
    steps: {
      table: drop(0, 0.6), tower0: drop(0.22, 0.6), tower1: drop(0.32, 0.6),
      ...inTurn(['drives00', 'drives01'], 0.46, 0.12, slotIn(0.22)), ...inTurn(['drives10', 'drives11'], 0.54, 0.12, slotIn(0.22)),
      pile0: drop(0.76, 0.5, 0.2), pile1: drop(0.85, 0.5, 0.2), pile2: drop(0.94, 0.5, 0.2),
    },
    part(o, box) {
      if (box.max.y < TABLE_TOP) return 'table';
      if (box.max.x < 0.03) return towerPart(o, box, mid(box, 'x') < -0.37 ? 0 : 1);
      return `pile${mid(box, 'x') < 0.32 ? 0 : mid(box, 'x') < 0.51 ? 1 : 2}`;
    },
    lands: 'table', dust: 0.6,
  },
  disk_duplicator_l3: {
    steps: {
      tower: drop(0, 0.7, 0.26), table: drop(0.14, 0.6), ...inTurn(['drives0', 'drives1', 'drives2', 'drives3'], 0.3, 0.1, slotIn(0.22)),
      crate: slide(0.44, [0, 0, 0.6]), pile0: drop(0.6, 0.5, 0.2), pile1: drop(0.68, 0.5, 0.2), boxes: drop(0.76, 0.5, 0.2),
      hoppers: drop(0.74, 0.5, 0.2), arm: drop(0.94, 0.6, 0.22),
    },
    part(o, box) {
      const x = mid(box, 'x');
      if (x < -0.2) {
        if (box.min.y > 1.17) return isOf(o, 'metal_dark', 'wall_cream') ? 'arm' : 'hoppers';
        return isOf(o, 'wall_cream') || box.max.y < 0.05 ? 'tower' : `drives${Math.min(3, Math.floor(mid(box, 'y') / 0.262))}`;
      }
      if (box.max.y < 0.35 && box.min.x > 0.05 && box.max.x < 0.7) return 'crate';
      if (box.max.y < TABLE_TOP) return 'table';
      return x > 0.4 ? 'boxes' : x < 0.165 ? 'pile0' : 'pile1';
    },
    lands: 'tower', dust: 0.8,
  },
  retail_shelf_l1: {
    steps: { table: drop(0, 0.6), riser: drop(0.24, 0.4, 0.2), ...inTurn(['box0', 'box1', 'box2'], 0.42, 0.11, (at) => drop(at, 0.5, 0.2)), stack0: drop(0.78, 0.4, 0.2), stack1: drop(0.9, 0.4, 0.2) },
    part(o, box) {
      const x = mid(box, 'x');
      if (box.max.y < TABLE_TOP) return 'table';
      if (mid(box, 'z') > -0.1) return x < 0 ? 'stack0' : 'stack1';
      return wide(box) > 0.6 ? 'riser' : `box${x < -0.15 ? 0 : x > 0.15 ? 2 : 1}`;
    },
    lands: 'table', dust: 0.5,
  },
  retail_shelf_l2: {
    steps: { shelves0: drop(0, 0.8, 0.26), ...inTurn(stock(0, true), 0.28, 0.08, shelve), sign0: drop(0.8, 0.5), pile0: drop(0.82, 0.5, 0.2), pile1: drop(0.92, 0.5, 0.2) },
    part: gondolaPart(0, true), lands: 'shelves0', dust: 0.7,
  },
  retail_shelf_l3: {
    steps: {
      shelves0: drop(0, 0.8, 0.26), shelves1: drop(0.1, 0.8, 0.26), ...inTurn(stock(0), 0.3, 0.1, shelve), ...inTurn(stock(1), 0.38, 0.1, shelve),
      sign0: drop(0.7, 0.5), sign1: drop(0.78, 0.5), pile0: drop(0.82, 0.5, 0.2), pile1: drop(0.9, 0.5, 0.2), lamp: drop(0.94, 0.4, 0.2),
    },
    part: (o, box) => (box.min.y > 1.85 ? 'lamp' : gondolaPart(mid(box, 'x') < 0 ? 0 : 1)(o, box)), lands: 'shelves1', dust: 0.9,
  },
};
