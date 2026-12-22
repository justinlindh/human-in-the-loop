import { KIND, mix } from './outdoors-bake.js';
import { createLayout, footprint, rounded, blobby, ALL_TURNS, CLOTH, ROAD } from './outdoors-layout.js';

// Where everything outside the office stands, per stage: the garage on a suburban street, the Office
// Floor over a city block, and HQ on its campus. Distances run from the office's outer walls (hw, hd).
//
// layOutdoors({ stage, L, hw, hd, up, gy, plot, life, sign, lite }) -> the layout, with
//   ext: the board's edges; streets: the main road, [{ z0, width }];
//   rentalFront: where the rental shop's sign hangs, in the eras that have one.
// plot: the data centre's floor rectangle, or null; sign: whether a billboard stands on the front lawn.

const { PI } = Math;
const AUTUMN = mix('fabric_mustard', 'out_leaf_c', 0.25), CREAM = 'pot_cream';
// Cloth out in the sun beside the office is softer than the shops' awnings, so it doesn't outshine the staff.
const awning = (i) => ({ cloth: i % CLOTH.length ? CLOTH[i % CLOTH.length] : 'out_coral', cloth2: CREAM });

export function layOutdoors(options) {
  const A = createLayout(options), { hw, hd } = A;
  // The billboard and the payphone (surroundings.js) stand on the front lawn.
  if (options.sign) A.keep.push(footprint(-hw - 1.7, hd + 1.2, 3, 1), footprint(-hw - 0.85, hd + 0.2, 0.8, 0.8));
  Object.assign(A, [garage, city, campus][options.stage](A, options));
  // Light from the office's own windows falls on the ground outside.
  if (!A.up) for (const o of A.L.openings) {
    if (o.kind !== 'window') continue;
    const across = o.wall === 'z' || o.wall === 'pz', side = o.wall[0] === 'p' ? 1 : -1;
    A.pools.add(across ? o.at : side * (hw + 0.9), A.gy + 0.07, across ? side * (hd + 0.9) : o.at, across ? o.width : 1.4, across ? 1.4 : o.width, 'lamp_warm', 0.5);
  }
  return A;
}

// Pavement along a road that runs in x.
const pavements = (A, ext, strips) => { for (const [a, b] of strips) A.patch(ext.x0, ext.x1, a, b, 'out_walk', KIND.paving); };

function garage(A, { sign, life, plot }) {
  const { hw, hd, L, gy, lite, roll, keep, put, tree, conifer, shrub, flowers, lamp, parked, patch, bed, border, island, run, house, walk } = A;
  const z0 = hd + 3.2, width = 3.4, z1 = z0 + width, ext = { x0: -hw - 17, x1: hw + 17, z0: -hd - 15, z1: z1 + 10.5 };
  if (life?.scooters) keep.push(footprint(-hw + 1, z0 - 0.9, 2.2, 0.9));
  A.road('x', z0, width);
  A.baseGround(ext, 'out_grass', KIND.grass);
  A.drive(z0 + width * 0.75, 1, 3.0, [7, 14]);
  A.drive(z0 + width * 0.25, -1, 2.7, [9, 17]);
  pavements(A, ext, [[z0 - 1.25, z0], [z1, z1 + 1.1]]);
  patch(-hw - 6.6, hw + 6.2, -hd - 2.2, z0 - 1.35, 'out_lawn', KIND.mown);

  // The drive runs from the garage door and turns down to the street.
  const door = L.openings.find((o) => o.kind === 'garage'), gz = door?.at ?? 0, gw = (door?.width ?? 2.6) + 0.7;
  patch(-hw - 6.4, -hw, gz - gw / 2, gz + gw / 2, 'floor_concrete', KIND.concrete, 3);
  patch(-hw - 6.4, -hw - 3.2, gz + gw / 2, z0, 'floor_concrete', KIND.concrete, 3);
  parked(-hw - 2.6, gz, 0, { name: 'car_hatch' });
  parked(-hw - 4.8, 3.4, PI / 2, { name: 'car_van' });
  put('bins', -hw - 0.95, gz + gw / 2 + 0.5, { id: 'bin' });
  put('mailbox', -hw - 2.8, z0 - 1.55, { slots: { door: 'out_red' } });
  // Beside the drive: planting in the corner by the street, and a bed and a hoop past its far edge.
  if (!sign) island(-hw - 1.55, hd + 1.15, 1.05, 1.9, 'out_blossom');
  border(-hw - 3.1, -hw - 2.75, gz + gw / 2 + 0.2, z0 - 2);
  border(-hw - 4.2, -hw - 0.5, gz - gw / 2 - 0.75, gz - gw / 2 - 0.2);
  put('hoop', -hw - 5.4, gz - gw / 2 - 0.4);
  put('vegbed', -hw - 2.6, -hd - 0.3);

  // Round the garage itself: beds along the walls and a path to the pavement.
  patch(hw - 1.4, hw - 0.5, hd, z0 - 1.25, 'wall_trim', KIND.paving, 3);
  border(-hw + 0.35, hw - 1.7, hd + 0.42, hd + 1.12);
  border(hw + 0.35, hw + 1.05, -hd + 0.3, hd - 0.3);
  border(-hw + 0.3, hw - 0.3, -hd - 1.0, -hd - 0.42);

  // The garden on the right: a deck, a vegetable plot, a swing and a tree to sit under.
  bed(rounded(hw + 1.7, hw + 5, -hd + 0.2, -hd + 3, 0.35), 'out_deck', KIND.boards, { edge: 'out_clay', h: 0.1 });
  put('parasol', hw + 3.2, -hd + 1.6, { y: 0.1, slots: awning(0) });
  put('bbq', hw + 4.5, -hd + 0.7, { y: 0.1, small: true });
  put('vegbed', hw + 2.8, 0.7); put('vegbed', hw + 2.8, 1.9);
  put('swing', hw + 4.8, 3.4, { ry: PI / 2 });
  tree(hw + 5.2, 1.2, 3);
  put('doghouse', hw + 1.6, 3.9, { small: true });
  run(hw + 6.3, -hd - 2.3, hw + 6.3, z0 - 1.5, 'boards');
  run(-hw - 6.8, -hd - 2.3, -hw - 6.8, z0 - 1.5, 'hedge');
  run(hw + 1.2, z0 - 1.5, hw + 6.2, z0 - 1.5, 'picket');
  run(-hw - 6.6, -hd - 2.3, hw + 6.2, -hd - 2.3, 'picket');
  put('shed', -hw - 5, -hd - 1.1, { id: 'shed', slots: { wall: 'fabric_sage', trim: CREAM, roof: 'slab_edge', door: 'wood_honey', leaf: 'out_leaf_a' } });
  tree(-hw - 1.5, -hd - 1.35, 3);
  tree(hw + 1.6, -hd - 1.5, 2.7, { hue: 'out_blossom' });
  put('washing', hw + 4, -hd - 1.3, { small: true, slots: { cloth: 'laminate' } });

  // Behind: a footpath, then the neighbours, with a garden lot between them.
  patch(ext.x0, ext.x1, -hd - 3.3, -hd - 2.45, 'wall_trim', KIND.gravel);
  const bz = -hd - 7.6;
  const frontPath = (x, from, to) => patch(x - 0.4, x + 0.4, from, to, 'wall_trim', KIND.paving, 2);
  [['house_a', -hw - 1.6, 0], ['house_b', hw + 5.2, 1], ['house_c', -hw - 10.8, 2], ['house_a', hw + 13, 3]].forEach(([name, x, look], i) => {
    house(name, x, bz - (i % 2 ? 0 : 0.2), 0, look);
    frontPath(x, bz + 2, -hd - 3.3);
    border(x - 2.6, x - 0.7, -hd - 4.1, -hd - 3.6);
    border(x + 0.7, x + 2.6, -hd - 4.1, -hd - 3.6);
  });
  patch(-1.4, 6.2, bz - 2, -hd - 3.5, 'out_lawn_dark', KIND.mown);
  put('pool', 0.2, -hd - 6, { y: 0.03, slots: { cloth: 'out_orange' } });
  put('parasol', 2.4, -hd - 7.4, { slots: awning(1) });
  put('vegbed', 3.6, -hd - 4.6);
  tree(4.3, -hd - 7.2, 3.3); tree(-1.5, -hd - 8.8, 3.6); tree(1.6, -hd - 9.6, 3.2, { hue: AUTUMN });
  tree(-hw - 6.2, -hd - 5.2, 3.2);
  conifer(hw + 9, -hd - 5.2, 3.4);

  // Next door on both sides, facing the street.
  for (const [name, x, z, look] of [['house_c', -hw - 11.2, 0, 4], ['house_b', hw + 11, 0.4, 2]]) {
    house(name, x, z, 0, look);
    frontPath(x, 2.8, z0 - 1.25);
    patch(x - 3.6, x + 3.6, -2.6, z0 - 1.45, 'out_lawn_dark', KIND.mown);
    border(x - 3, x - 0.8, 3.2, 3.7);
    border(x + 0.8, x + 3, 3.2, 3.7);
    island(x + 2.4, 5, 0.75, 2.2);
  }
  tree(-hw - 7.9, 3.8, 3); tree(hw + 7.6, 4.1, 3.1, { hue: AUTUMN }); tree(hw + 15.6, 3.6, 3.2); tree(hw + 7.5, -4.6, 3.4);
  conifer(-hw - 15.6, 3.4, 3.4);

  // Across the street: front gardens that always show, and the houses behind them in the turns they may.
  [[-hw - 11, 'house_b', 3], [-hw - 1.8, 'house_c', 1], [hw + 1.6, 'house_a', 4], [hw + 10.8, 'house_c', 0]].forEach(([x, name, look], i) => {
    house(name, x, z1 + 6.6, PI, look);
    frontPath(x, z1 + 1.1, z1 + 4.4);
    const dx = x + 4.3, style = i % 2 ? 'hedge' : 'picket';
    patch(dx - 0.9, dx + 0.9, z1, z1 + 6.5, 'floor_concrete', KIND.concrete, 2);
    if (i % 2 === 0) parked(dx, z1 + 3.4, PI / 2);
    put('mailbox', x + 0.9, z1 + 1.4, { ry: PI, slots: { door: CLOTH[i] } });
    run(x - 3.2, z1 + 1.35, x - 0.6, z1 + 1.35, style);
    run(x + 0.6, z1 + 1.35, x + 3.2, z1 + 1.35, style);
    flowers(x - 1.6, z1 + 2.2); shrub(x + 1.8, z1 + 2.4); shrub(x - 2.9, z1 + 3);
    tree(x - 3.6, z1 + 2.9, 2.6, { hue: i === 1 ? 'out_blossom' : null });
    island(x + 2, z1 + 3.4, 0.7, 2);
  });
  for (const x of [-hw - 9, -hw + 2.6, hw + 3.4, hw + 13]) lamp(x, z0 - 0.35);
  for (const x of [-hw - 4.5, hw + 8]) lamp(x, z1 + 0.35, PI);
  // Low lights along the drive, the front path and the deck.
  for (const [x, z] of [[-hw - 2.6, z0 - 2.3], [-hw - 3, gz - gw / 2 - 0.25], [hw - 0.2, hd + 1.3], [hw - 1.65, hd + 1.5], [hw + 1.5, -hd + 3.1], [hw + 5.2, -hd + 3.1], [hw + 1.4, 2.6]]) lamp(x, z, 0, 'lamp_bollard');
  put('hydrant', hw + 0.4, z0 - 0.4, { small: true });
  put('postbox', -hw - 8, z0 - 0.4);
  put('bench', hw + 9.6, z1 + 0.75, { ry: PI, small: true });

  // The far edge is wooded.
  for (let x = ext.x0 + 1.2; x < ext.x1 - 1; x += lite ? 3 : 1.9) (roll() < 0.5 ? conifer : (a, b, c) => tree(a, b, c, { far: true }))(x + roll() - 0.5, ext.z0 + 1.1 + roll() * 1.3, 3.2 + roll());
  for (let z = ext.z0 + 3; z < ext.z1 - 1; z += lite ? 5 : 3.1) if (z < z0 - 3 || z > z1 + 3) { tree(ext.x0 + 1.2, z, 3.2, { far: true }); tree(ext.x1 - 1.2, z + 0.7, 3.2, { far: true }); }
  walk([[ext.x0 + 1, z1 + 0.6], [ext.x1 - 1, z1 + 0.6]], 1, true);
  if (!life) walk([[ext.x1 - 1, z0 - 0.75], [ext.x0 + 1, z0 - 0.75]]);
  if (!plot) walk([[ext.x0 + 1, -hd - 2.9], [ext.x1 - 1, -hd - 2.9]]);
  return { ext, streets: [{ z0, width }], rentalFront: { x: hw + 4.2, y: gy + 1.7, z: bz + 2.6 } };
}

function city(A, { life, plot }) {
  const { hw, hd, gy, keep, put, tree, shrub, flowers, lamp, parked, patch, bed, building, walk } = A;
  const z0 = hd + 4.5, width = 4, z1 = z0 + width, x0 = hw + 4, x1 = x0 + 4, ext = { x0: -hw - 20, x1: hw + 19, z0: -hd - 20, z1: z1 + 12 };
  if (life?.scooters) keep.push(footprint(1.8, z0 - 0.9, 2.4, 0.9));
  A.road('x', z0, width);
  A.road('z', x0, 4);
  A.baseGround(ext, 'out_walk', KIND.paving);
  A.drive(z0 + 3, 1, 3.4, [4, 9]);
  A.drive(z0 + 1, -1, 3.1, [5, 10]);
  building(0, 0, 2 * hw + 0.3, 2 * hd + 0.3, { own: true, style: 'brick', wall: 'out_brick_tan', gh: 2.35, sh: 1.6, seed: 21 });

  // The pavement round this building: street trees, lamps and somewhere to sit.
  const streetTree = (x, z, h) => { put('pit', x, z, { small: true }); tree(x, z, h); };
  for (let x = -hw + 1; x < x0 - 1; x += 4.2) { streetTree(x, z0 - 0.75, 2.9); lamp(x + 2.1, z0 - 0.4); }
  for (let z = -hd - 3; z < z0 - 3; z += 4.4) { streetTree(x0 - 0.75, z, 2.8); lamp(x0 - 0.4, z + 2.2, PI / 2); }
  put('bench', hw + 1.2, -2, { ry: PI / 2 }); put('bench', hw + 1.2, 3, { ry: PI / 2 });
  put('bikerack', -3.5, z0 - 0.9, { small: true });
  put('bin', x0 - 0.5, 4.4, { small: true, slots: { door: 'out_green_dark' } });
  for (const [x, z, ry] of [[x0 - 0.45, z0 - 0.45, 0], [x1 + 0.45, z1 + 0.45, PI], [x1 + 0.45, z0 - 0.45, -PI / 2], [x0 - 0.45, z1 + 0.45, PI / 2]]) put('signal', x, z, { ry });

  // The pocket square on the left: trees in beds, a kiosk, cafe tables and a fountain.
  const px0 = -hw - 9.6, px1 = -hw - 1.6;
  patch(px0, px1, -hd - 2, z0 - 1.4, 'out_plaza', KIND.plaza);
  for (let i = 0; i < 4; i++) patch(px0, px1, -hd + 0.4 + i * 3, -hd + 0.62 + i * 3, 'out_plaza_dark', 0, 2);
  bed(rounded(px0 + 0.5, px0 + 2.7, -hd - 1.4, hd - 1.2, 0.8), 'out_lawn', KIND.mown);
  bed(rounded(px1 - 2, px1 - 0.2, -hd - 1.4, -hd + 2.6, 0.7), 'out_lawn', KIND.mown);
  for (const z of [-hd, -hd + 3.4, 0.6, hd - 2.6]) { tree(px0 + 1.6, z, 3.1); shrub(px0 + 1.4, z + 1.6); flowers(px0 + 2, z - 1.4); }
  tree(px1 - 1.1, -hd + 0.4, 3);
  flowers(px1 - 1, -hd + 1.9);
  put('fountain', (px0 + px1) / 2 + 0.4, -0.4, { id: 'fountain' });
  put('kiosk', px0 + 4.8, hd - 1.5, { id: 'kiosk', slots: { door: 'fabric_teal', trim: CREAM, roof: 'slab_edge', flower: 'out_pink', ...awning(0) } });
  for (const [x, z, k] of [[px1 - 1.3, -1.4, 0], [px1 - 1.4, 1.4, 2], [px0 + 4.3, -hd + 0.4, 1]]) put('parasol', x, z, { slots: awning(k) });
  for (const z of [-2.6, 2.4]) put('bench', px0 + 3.2, z, { ry: PI / 2 });
  lamp(px0 + 3.6, -hd + 2.2, 0, 'lamp_globe');
  lamp(px1 - 0.8, 3.4, 0, 'lamp_globe');

  // The lane behind, and the row of buildings beyond it.
  patch(ext.x0, x0, -hd - 3.9, -hd - 2.2, 'glass_frame', KIND.asphalt);
  for (const x of [-4.6, 3.4]) put('bins', x, -hd - 1.7);
  parked(-1, -hd - 3, 0, { name: 'car_van' });
  parked(hw - 1, -hd - 3.05, PI, { name: 'car_pickup' });
  const bz = -hd - 4.5, row = (x, w, d, look) => building(x, bz - d / 2, w, d, look);
  row(-hw - 10.6, 5.4, 6, { floors: 4, style: 'brick', wall: 'out_brick_red' });
  row(-hw - 4.4, 6, 6.5, { floors: 3, style: 'stucco', wall: 'wall_sage', roof: 'garden' });
  const front = row(-hw + 1.85, 5, 6, { floors: 4, style: 'brick', wall: 'out_brick_tan', roof: 'terrace' });
  building(hw - 7.5, -hd - 8.9, 5.2, 5.2, { floors: 3, style: 'stucco', wall: 'out_stucco', roof: 'garden' });
  // Low enough beside a data centre to leave it in view.
  row(hw - 1.6, 5.2, 6.4, { floors: plot ? 2 : 4, style: 'ribbon', wall: 'out_plaza', roof: 'terrace' });
  // Towers further back, fading into the air.
  for (const [x, z, w, d, floors, haze, style] of [
    [-hw - 13, -hd - 15.6, 6, 5.4, 8, 0.3, 'tower'], [-hw - 5, -hd - 16.4, 6, 5, 9, 0.38, 'ribbon'], [-hw + 3.4, -hd - 16.2, 6.4, 5, 10, 0.32, 'tower'],
    [hw - 5, -hd - 16.6, 6, 4.6, 8, 0.4, 'tower'], [hw + 0.6, -hd - 16.2, 4.6, 5, 11, 0.34, 'ribbon'],
  ]) building(x, z, w, d, { floors, style, haze });

  // Left of the square, over the cross street and over the main street. Turned views look down on
  // these roofs, so each says what its roof is for.
  for (const [z, d, floors, style, wall, roof] of [[-hd + 1.4, 6, 4, 'ribbon', 'wall_sage', 'works'], [2.7, 5.6, 3, 'brick', 'out_brick_dark', 'garden'], [z0 - 2.85, 4.6, 2, 'stucco', 'wall_warm', 'terrace']]) building(px0 - 3.6, z, 5.8, d, { floors, style, wall, roof });
  building(px0 - 8.4, -3, 3.2, 8, { floors: 7, style: 'tower', haze: 0.3 });
  for (const [z, d, floors, style, wall, roof] of [
    [-hd - 13, 6, 5, 'ribbon', 'out_walk', 'works'], [-hd - 6.4, 6, 3, 'brick', 'out_brick', 'garden'], [-hd - 0.2, 5.6, 2, 'stucco', 'out_wall_blue', 'terrace'],
    [0.7, 6, 3, 'brick', 'out_brick_red', 'garden'], [6.4, 4.8, 2, 'stucco', 'out_stucco', 'terrace'],
  ]) building(x1 + 4.6, z, 6, d, { floors, style, wall, roof });
  for (const [x, w, floors, style, wall, roof] of [
    [-hw - 15, 7, 3, 'brick', 'out_brick_dark', 'terrace'], [-hw - 7.6, 6.6, 2, 'stucco', 'wall_sage', 'garden'], [-hw - 0.4, 6.6, 3, 'brick', 'out_brick', 'terrace'],
    [hw - 7.6, 6.2, 2, 'ribbon', 'floor_tile_alt', 'garden'], [hw - 1, 6, 3, 'stucco', 'wall_warm', 'terrace'], [x1 + 5, 7, 4, 'tower', 'out_window', 'works'],
  ]) building(x, z1 + 5, w, 6.4, { floors, style, wall, roof });
  for (let x = ext.x0 + 3; x < ext.x1 - 2; x += 4.6) if (Math.abs(x - x0 - 2) > 3.6) { streetTree(x, z1 + 0.75, 2.7); lamp(x + 2.3, z1 + 0.4, PI); }
  for (let x = ext.x0 + 2; x < -hw - 2; x += 4.4) streetTree(x, z0 - 0.75, 2.7);

  // Cars left along the cross street, and what stands on the corners.
  for (const [x, z] of [[x0 + 0.65, -hd - 8], [x0 + 0.65, -hd - 1], [x0 + 0.65, 1.6], [x1 - 0.65, -hd - 4.6], [x1 - 0.65, -1.2], [x1 - 0.65, 4.4], [x0 + 0.65, z1 + 5], [x1 - 0.65, z1 + 8]]) parked(x, z, x < x0 + 2 ? PI / 2 : -PI / 2, { y: -ROAD });
  put('shelter', -hw + 0.4, z1 + 1.1, { ry: PI, slots: { cloth: 'out_green_dark' } });
  put('foodcart', x0 - 1.4, -4.6, { ry: PI / 2, slots: awning(2) });
  put('postbox', x1 + 0.5, 4);
  put('hydrant', x1 + 0.4, -3, { small: true });
  walk([[ext.x0 + 1, z0 - 1.9], [x0 - 1.6, z0 - 1.9], [x0 - 1.6, ext.z0 + 1]], 3);
  walk([[ext.x1 - 1, z1 + 1.6], [ext.x0 + 1, z1 + 1.6]], 2, true);
  walk([[x1 + 0.9, ext.z0 + 1], [x1 + 0.9, z0 - 1]], 2);
  walk([[px0 + 3.4, -hd - 1.6], [px0 + 3.9, z0 - 1.9]]);
  return { ext, streets: [{ z0, width }], rentalFront: { x: front?.x ?? -hw + 1.85, y: gy + 3, z: bz + 0.08 } };
}

const TOWN = ['brick', 'ribbon', 'stucco', 'tower', 'brick', 'ribbon', 'tower', 'stucco'];
function campus(A, { life, plot }) {
  const { hw, hd, gy, lite, ground, roll, keep, put, tree, conifer, shrub, flowers, lamp, parked, patch, bed, border, island, run, building, walk } = A;
  const z0 = hd + 9.5, width = 3.6, z1 = z0 + width, back = -hd - 11.4, ext = { x0: -hw - 21, x1: hw + 20, z0: -hd - 22, z1: z1 + 9 };
  if (life?.scooters) keep.push(footprint(1.8, z0 - 0.9, 2.4, 0.9));
  A.road('x', z0, width);
  A.road('x', back, 3);
  A.baseGround(ext, 'out_meadow', KIND.grass);
  A.drive(z0 + 2.7, 1, 3.2, [5, 11]);
  A.drive(z0 + 0.9, -1, 3, [7, 13]);
  A.drive(back + 2.2, 1, 2.8, [8, 15]);
  pavements(A, ext, [[z0 - 1.5, z0], [z1, z1 + 1.4], [back - 1.4, back], [back + 3, back + 4.1]]);

  // The entrance plaza: large flags with darker bands, and beds that frame the way in.
  patch(-hw - 1.6, hw + 1.6, -hd - 1.6, z0 - 1.4, 'out_plaza', KIND.plaza, 2);
  for (let i = 0; i < 5; i++) patch(-hw - 1.6, hw + 1.6, hd + 1.2 + i * 1.55, hd + 1.42 + i * 1.55, 'out_plaza_dark', 0, 3);
  for (const x of [-hw - 1.6, hw + 1.35]) patch(x, x + 0.25, -hd - 1.6, z0 - 1.4, 'out_plaza_dark', 0, 3);
  patch(-1.7, 1.7, hd, z0 - 1.4, 'floor_tile_alt', KIND.paving, 4);
  ground.disc(0, hd + 4.7, 2, gy + 0.06, 'out_plaza_dark', KIND.plaza);
  put('loop', 0, hd + 4.7, { id: 'sculpture' });
  for (const e of [-1, 1]) {
    bed(rounded(e * 4.3 - 1.9, e * 4.3 + 1.9, hd + 1.3, hd + 3.1, 0.5), 'out_lawn', KIND.mown);
    flowers(e * 3.3, hd + 2.1); shrub(e * 4.4, hd + 2.2); flowers(e * 5.4, hd + 2.2);
    bed(rounded(e * 4.3 - 1.9, e * 4.3 + 1.9, hd + 5.6, hd + 7.4, 0.5), 'out_lawn', KIND.mown);
    tree(e * 3.4, hd + 6.5, 2.5); tree(e * 5.4, hd + 6.4, 2.7); flowers(e * 4.4, hd + 6.6);
    put('bench', e * 4.3, hd + 4.3);
    lamp(e * 2.2, hd + 1, 0, 'lamp_bollard'); lamp(e * 2.2, hd + 7.6, 0, 'lamp_bollard'); lamp(e * 7.2, z0 - 1.1, 0, 'lamp_globe');
    put('flag', e * 2.6, z0 - 2.2, { slots: { cloth: e < 0 ? 'out_coral' : 'fabric_teal' } });
  }

  // Lunch on the left of the plaza, a half court on the right.
  const lx = -hw + 1.7;
  put('foodtruck', lx - 0.6, hd + 7, { id: 'foodtruck', slots: { trim: CREAM, ...awning(2) } });
  for (const [x, z, k] of [[lx - 1.4, hd + 3.6, 0], [lx + 1.2, hd + 4.8, 1], [lx - 1, hd + 1.4, 3]]) put('parasol', x, z, { slots: awning(k) });
  put('picnic', lx + 1.4, hd + 2.2);
  put('bikerack', lx + 2.7, z0 - 2, { small: true });
  const cx = hw - 1.4, court = 'fabric_teal', key = mix('fabric_teal', 'paper', 0.2);
  patch(cx - 2.2, cx + 2.8, hd + 1.4, hd + 6.6, 'out_brick_red', 0, 4);
  patch(cx - 2, cx + 2.6, hd + 1.6, hd + 6.4, mix(court, 'out_steel', 0.2), 0, 5);
  ground.disc(cx + 0.3, hd + 2.2, 0.8, gy + 0.072, key);
  patch(cx - 0.5, cx + 1.1, hd + 1.6, hd + 3.4, mix(key, 'paper', 0.1), 0, 7);
  patch(cx - 2, cx + 2.6, hd + 6.32, hd + 6.4, CREAM, 0, 7);
  patch(cx - 0.5, cx + 1.1, hd + 3.36, hd + 3.44, CREAM, 0, 8);
  put('hoop', cx + 0.3, hd + 1.7);

  // The pond on the right, with a path over it.
  const wx = hw + 8.6, wz = -0.6;
  bed(blobby(wx, wz, 4.1, 4.9, 1.7), 'out_pond', KIND.water, { rim: 0.32, h: 0.07, edge: 'floor_concrete_dark', fill: 0.03 });
  patch(hw + 1.6, wx - 2.9, wz - 0.55, wz + 0.55, 'wall_trim', KIND.gravel, 2);
  patch(wx + 2.9, ext.x1, wz - 0.55, wz + 0.55, 'wall_trim', KIND.gravel, 2);
  put('bridge', wx, wz, { s: 2, sy: 1.3, id: 'bridge' });
  for (let i = 0; i < 11; i++) {
    const t = (i / 11) * 2 * PI + 0.4, c = Math.cos(t), s = Math.sin(t);
    if (Math.abs(s) < 0.2) continue;   // where the path crosses
    if (i % 3 === 0) tree(wx + c * 6, wz + s * 6.4, 3 + roll());
    else if (i % 3 === 1) shrub(wx + c * 6, wz + s * 6.4, 1.2);
    else put('rock', wx + c * 5.2, wz + s * 5.6, { ry: roll() * 6, s: 1.1 });
  }
  if (!lite) for (let i = 0; i < 7; i++) ground.disc(wx - 2.6 + roll() * 1.6, wz + 1.6 + roll() * 2.2, 0.16 + roll() * 0.12, gy + 0.045, 'out_leaf_a', 0, 9);
  put('bench', wx - 4.2, wz + 2.6, { ry: -PI / 2 }); put('bench', wx - 4.2, wz - 3, { ry: -PI / 2 });
  lamp(hw + 2.4, wz + 1.1, 0, 'lamp_globe'); lamp(wx + 5.6, wz + 1.1, 0, 'lamp_globe');
  for (const [x, z] of [[hw + 3, -hd + 0.6], [hw + 2.8, hd - 1], [hw + 5, hd + 2.4], [hw + 9.6, hd + 3.4], [hw + 14.5, hd + 1], [hw + 15.4, -hd + 1], [hw + 9, -hd - 3]]) tree(x, z, 3 + roll() * 0.8);
  patch(hw + 1.7, hw + 4.2, 1, hd + 8, 'out_lawn', KIND.mown, 1);
  for (const [x, z] of [[hw + 4.4, hd - 2.2], [hw + 6, hd + 0.4], [hw + 3.4, hd + 5.4], [hw + 5, -hd - 4], [hw + 13, hd + 4]]) { flowers(x, z, 1.2); shrub(x + 1, z + 0.7); }
  island(hw + 3.2, -4.4, 1.05, 2.4, 'out_blossom');
  island(hw + 3.3, 3.1, 0.95, 2.1);
  for (const [x, r, hue] of [[-hw + 4.5, 1.1, 'out_blossom'], [1.6, 1, null], [hw - 1.2, 1.2, AUTUMN]]) island(x, -hd - 8.4, r, 2.5, hue);
  put('picnic', hw + 6.6, hd + 4.2, { ry: 0.5 });
  put('parasol', hw + 12, hd - 0.6, { slots: awning(4) });
  border(-hw + 0.5, hw - 0.5, -hd - 1.05, -hd - 0.45);
  border(-hw - 1.1, -hw - 0.45, -hd + 0.5, hd - 0.5);
  border(hw + 0.45, hw + 1.1, -hd + 0.5, -2);
  border(hw + 0.45, hw + 1.1, 1, hd - 0.5);

  // Behind: a lawn walk under trees.
  patch(-hw - 1.8, hw + 2.2, -hd - 5.5, -hd - 1.6, 'out_lawn', KIND.mown, 2);
  patch(-hw - 12, hw + 12, -hd - 6.4, -hd - 5.6, 'wall_trim', KIND.gravel, 2);
  for (let i = 0; i < 9; i++) {
    const x = -hw + 0.4 + (i / 8) * (2 * hw - 0.8);
    tree(x, -hd - 3.2 + (roll() - 0.5), 2.9 + roll() * 0.9, { hue: i % 4 === 2 ? AUTUMN : null });
    if (i % 2) shrub(x + 1.1, -hd - 2.3); else flowers(x + 1.2, -hd - 4.6, 1.2);
  }
  for (const x of [-hw + 3, 0, hw - 3]) { put('bench', x, -hd - 6.9); lamp(x + 2.6, -hd - 6.8, 0, 'lamp_globe'); }

  // The car park on the left, under solar roofs, with gardens at both of its ends.
  const kx = -hw - 7.6, tarmac = mix('out_asphalt', 'floor_concrete', 0.18);
  patch(kx - 5.2, kx + 5.2, -6.4, 6.4, tarmac, KIND.asphalt, 2);
  patch(kx - 1.4, kx + 1.4, 6.4, z0, tarmac, KIND.asphalt, 2);
  for (let i = 0; i <= 5; i++) for (const e of [-1, 1]) patch(kx + e * 2.2, kx + e * 4.9, -6.03 + i * 2.4, -5.97 + i * 2.4, CREAM, 0, 3);
  for (let i = 0; i < 5; i++) for (const e of [-1, 1]) {
    const z = -4.8 + i * 2.4;
    if (roll() < 0.78) parked(kx + e * 3.55, z, e < 0 ? PI : 0);
    if (i % 2 === 0) put('carport', kx + e * 3.55, z + (i === 4 ? -0.2 : 1.2), { ry: PI / 2, over: true });
  }
  run(kx + 5.5, -6.6, kx + 5.5, 6.6, 'hedge');
  run(kx - 5.5, -6.6, kx - 5.5, 6.6, 'hedge');
  for (const z of [-5, -1.6, 1.8, 5.2]) tree(-hw - 1.6, z, 2.9);
  // Toward the street: the staff's vegetable beds on one side of the way in, a small orchard on the other.
  patch(kx + 2, kx + 5.6, 7.2, z0 - 1.8, 'out_lawn', KIND.mown);
  patch(kx + 2.2, kx + 5.4, 9.5, 10.1, 'wall_trim', KIND.gravel, 2);
  for (const [x, z] of [[2.9, 8.2], [4.7, 8.2], [2.9, 11.4], [4.7, 11.4]]) put('vegbed', kx + x, z);
  put('greenhouse', kx + 3.8, 13.4, { slots: { trim: CREAM } });
  patch(kx - 6, kx - 2, 7.2, z0 - 1.8, 'out_lawn', KIND.mown);
  for (const [x, z, h] of [[-3.2, 8.4, 2.3], [-5.2, 9.6, 2.5], [-3.3, 11.2, 2.4], [-5.1, 12.8, 2.3], [-3.2, 14, 2.4]]) island(kx + x, z, 0.8, h, roll() < 0.4 ? 'out_blossom' : null);
  put('picnic', kx - 7.2, 10.6, { ry: PI / 2 });
  // And behind it, a meadow with a path through to the lawn walk.
  patch(kx - 0.45, kx + 0.45, -hd - 5.6, -6.4, 'wall_trim', KIND.gravel, 2);
  for (const [x, z] of [[-3.4, -8.4], [3.2, -8.8], [-4.8, -11.4], [3.4, -11.8]]) island(kx + x, z, 1.1, 2.9);
  tree(kx - 7, -1, 3.4); tree(kx - 6.8, 6, 3.2);

  // The town: across the back road, down the left and over the front street. The ground under a row of
  // it is a park, whose trees stand in the turned views that leave the buildings out.
  const park = (z) => {
    patch(ext.x0, ext.x1, z - 2.6, z + 2.4, 'out_lawn', KIND.mown, 2);
    patch(ext.x0, ext.x1, z - 0.45, z + 0.45, 'wall_trim', KIND.gravel, 3);
  };
  const grove = (b, x, z, w, i) => {
    const only = ALL_TURNS & ~(b?.mask ?? 0);
    if (!only) return;
    tree(x - w * 0.24, z - 1.5, 2.5 + roll() * 0.8, { only, hue: i % 4 === 1 ? AUTUMN : i % 5 === 2 ? 'out_blossom' : null });
    if (i % 2) tree(x + w * 0.2, z + 1.4, 2.4 + roll() * 0.6, { only }); else put('bench', x + w * 0.12, z - 0.9, { only });
    for (const [u, v] of [[0.3, -1.7], [-0.32, 1.3], [0.02, 1.8]]) if ((i + v > 0) || u > 0) put('flowers', x + u * w, z + v, { s: 1.2, ry: i, only, small: true, slots: { leaf: 'out_leaf_a', flower: i % 2 ? 'out_yellow' : 'paper' } });
  };
  patch(ext.x0, ext.x1, ext.z0, back - 1.4, 'out_plaza', KIND.plaza);
  park(back - 4.8);
  for (let x = ext.x0 + 1, i = 0; x < ext.x1 - 7; i++) {
    const w = 5 + roll() * 1.8;
    const b = building(x + w / 2, back - 4.8, w, 5.6, { floors: 3 + Math.floor(roll() * 4), style: TOWN[i % 8] });
    grove(b, x + w / 2, back - 4.8, w, i);
    x += w + (i % 3 === 2 ? 1.6 : 0.35);
  }
  for (const [z, d, floors, style] of [[-hd - 4, 6.4, 5, 'ribbon'], [-3.6, 6, 4, 'brick'], [3, 6, 6, 'tower'], [9.4, 5.6, 3, 'stucco']]) building(ext.x0 + 3.4, z, 5.6, d, { floors, style });
  patch(ext.x0, ext.x1, z1 + 1.4, ext.z1, 'out_plaza', KIND.plaza);
  park(z1 + 5.2);
  for (let i = 0, x = ext.x0 + 4; x < ext.x1 - 3; i++, x += 7.4) {
    grove(building(x, z1 + 5.2, 6.4, 5.6, { floors: 2 + ((i * 7) % 3), style: TOWN[(i * 3 + 1) % 8], roof: i % 2 ? 'garden' : 'terrace' }), x, z1 + 5.2, 6.4, i);
  }
  for (let x = ext.x0 + 2.4; x < ext.x1 - 2; x += 4.8) {
    put('pit', x, z1 + 0.7, { small: true }); tree(x, z1 + 0.7, 2.7);
    lamp(x + 2.4, z1 + 0.35, PI);
    lamp(x + 2.4, back + 3.4, PI);
    if (Math.abs(x) > hw + 1 && Math.abs(x + 1 - kx) > 7) tree(x + 1, z0 - 2.4, 2.8);
  }
  put('shelter', hw + 3, z0 - 0.85, { slots: { cloth: 'fabric_teal' } });
  put('kiosk', hw + 6.6, z0 - 2.4, { slots: { door: 'out_red', trim: CREAM, roof: 'slab_edge', flower: 'out_yellow', ...awning(1) } });
  for (let i = 0; i < 10; i++) conifer(ext.x1 - 1.3 - roll(), -hd - 5 + i * 2.4, 3.4);
  walk([[ext.x0 + 1, z0 - 0.7], [ext.x1 - 1, z0 - 0.7]], 2);
  walk([[ext.x1 - 1, z1 + 1.1], [ext.x0 + 1, z1 + 1.1]], 1, true);
  walk([[1, z0 - 1.2], [1, hd + 0.9], [hw + 1.2, hd + 0.9], [hw + 1.2, wz]], 2);
  walk([[-hw - 11.5, -hd - 6], [hw + 11.5, -hd - 6]], plot ? 0 : 2);
  walk([[ext.x0 + 1, back + 3.6], [ext.x1 - 1, back + 3.6]], 2);
  return { ext, streets: [{ z0, width }], rentalFront: { x: ext.x0 + 3.4, y: gy + 3, z: -3.6 + 3.08 } };
}
