// Everything placed in the office. effects[level - 1] maps a bonus key to its value; systems read them
// through itemBonus(state, key). Percent keys are fractions (0.15 = +15%); flat keys are added as-is.
// kind: 'furniture' (one level, bought once per copy; effects[0] is a small global effect, often empty) or
// 'shop' (three upgrade levels).
// footprint: tiles at rot 0. adjacency: { radius, key, value } adds value to every desk whose seat is within
// radius tiles of the item; with `to`, it adds value for each item of that id within radius instead.
import { B } from '../sim/balance.js';
const FURNITURE = [
  ['desk', 'Desk Set', 'A desk, a chair, and a screen. One person each. No desk, no hire.', [800], { w: 1, h: 2 }, null],
  ['meeting_table', 'Meeting Table', 'Standups and arguments happen here. Mostly arguments.', [3000], { w: 3, h: 2 }, null],
  ['whiteboard', 'Whiteboard', 'Nearby desks get a little more inventive. The markers are always dry.', [400], { w: 2, h: 1 },
    { radius: 2, key: 'novelty', value: 0.04 }],
  ['water_cooler', 'Water Cooler', 'Where the team trades what the code actually does. People near it learn a little from whoever knows the most.', [B.cooler.price], { w: 2, h: 1 },
    { radius: B.cooler.radius, key: 'knowledgeShare', value: B.cooler.share }],
  ['plant', 'Potted Plant', 'Green and quietly judgmental. People nearby recover a little faster.', [150], { w: 1, h: 1 },
    { radius: 2, key: 'meaningRecovery', value: 0.04 }],
  ['bookshelf', 'Bookshelf', 'Old manuals, one good novel. People nearby learn a little faster.', [500], { w: 2, h: 1 },
    { radius: 2, key: 'knowledgeGain', value: 0.05 }],
  ['couch', 'Couch', 'Somewhere to collapse that is not the floor. A little faster recovery for everyone.', [600], { w: 2, h: 1 },
    null, { meaningRecovery: 0.03, staminaRecovery: 0.05 }],
  ['foosball', 'Foosball Table', 'Two minutes of spinning rods and yelling. Morale up, output barely down.', [900], { w: 1, h: 1 },
    null, { meaningRecovery: 0.04, output: -0.01 }],
  ['ping_pong_table', 'Ping Pong Table', 'The official conflict resolution tool of the software industry.', [1500], { w: 2, h: 1 },
    null, { meaningRecovery: 0.06, output: -0.015 }, 1],
  ['fridge', 'Office Fridge', 'Dinner for whoever stays late. Crunch Mode tires people a third less. Please label your food.', [B.fridge.price], { w: 1, h: 1 },
    null, { crunchStrain: B.fridge.crunchStrain }],
];

const SHOP_SHAPE = {
  espresso: [{ w: 2, h: 1 }, null], plant_wall: [{ w: 2, h: 1 }, null], nap_pod: [{ w: 1, h: 2 }, null], arcade: [{ w: 1, h: 1 }, null],
  standing_desk: [{ w: 2, h: 1 }, null], whiteboard_wall: [{ w: 3, h: 1 }, null], library: [{ w: 2, h: 2 }, null],
  monitoring_wall: [{ w: 3, h: 1 }, null], server_rack: [{ w: 2, h: 1 }, { radius: 1, key: 'uptimeFloor', value: 0.01, to: 'server_rack' }],
  trophy_case: [{ w: 2, h: 1 }, null], noc: [{ w: 3, h: 1 }, null], office_robot: [{ w: 1, h: 1 }, null],
};

// Items about AI work arrive with that era.
const SHOP_ERA = { monitoring_wall: 'agents', office_robot: 'agents' };

// Items that grow with the office: level N needs officeStage >= levelStage[N - 1].
const LEVEL_STAGE = { noc: [0, 1, 2] };
// Items an office has only one of.
const UNIQUE = new Set(['noc', 'office_robot', 'fridge']);

const rows = [
  ['espresso', 'Espresso Machine', 'Proper coffee, for the whole office. Everyone\'s energy comes back faster.', 0, [3000, 9000, 27000],
    [{ staminaRecovery: 0.15 }, { staminaRecovery: 0.3 }, { staminaRecovery: 0.45 }], null],
  ['plant_wall', 'Plant Wall', 'A wall of green. Everyone recovers a little faster.', 0, [2500, 7500, 22000],
    [{ meaningRecovery: 0.1 }, { meaningRecovery: 0.2 }, { meaningRecovery: 0.3 }], null],
  ['nap_pod', 'Nap Pod', 'A place to lie down before quitting. Burnt-out people are less likely to resign.', 1, [6000, 18000, 50000],
    [{ burnoutResign: -0.15 }, { burnoutResign: -0.3 }, { burnoutResign: -0.45 }], null],
  ['arcade', 'Arcade Cabinet', 'Fun at work, officially. Faster recovery, slightly less work.', 1, [8000, 24000, 70000],
    [{ meaningRecovery: 0.15, output: -0.02 }, { meaningRecovery: 0.25, output: -0.03 }, { meaningRecovery: 0.35, output: -0.04 }], null],
  ['standing_desk', 'Standing Desks', 'Raised once, for a photo. Now a shelf for hoodies. Somehow everyone\'s energy lasts longer. Not a seat.', 0, [4000, 12000, 36000],
    [{ staminaDrain: -0.1 }, { staminaDrain: -0.2 }, { staminaDrain: -0.3 }], null],
  ['whiteboard_wall', 'Whiteboard Wall', 'Floor-to-ceiling whiteboards. Ideas get weirder, in a good way.', 0, [3500, 10000, 30000],
    [{ novelty: 0.05 }, { novelty: 0.1 }, { novelty: 0.15 }], null],
  ['library', 'Library Nook', 'Books, a lamp, a comfy chair. Everyone learns a little faster.', 1, [6000, 18000, 54000],
    [{ knowledgeGain: 0.05 }, { knowledgeGain: 0.1 }, { knowledgeGain: 0.15 }], null],
  ['monitoring_wall', 'Monitoring Wall', 'Big screens full of agent logs. People checking the agents cover more ground.', 1, [7000, 21000, 60000],
    [{ oversight: 0.15 }, { oversight: 0.3 }, { oversight: 0.45 }], null],
  ['server_rack', 'Server Racks', 'Your own hardware. Less to maintain, fewer bad days.', 0, [5000, 15000, 45000],
    [{ maintenanceNeed: -0.05, uptimeFloor: 0.03 }, { maintenanceNeed: -0.1, uptimeFloor: 0.06 }, { maintenanceNeed: -0.15, uptimeFloor: 0.1 }], null],
  ['noc', 'Network Operations Center', 'Starts as a TV on a cart and a pager nobody wants. Trouble gets caught sooner and outages end faster. Grows with the office.', 0, [8000, 30000, 90000],
    [{ nocCatch: 0.08, outageFix: 0.1 }, { nocCatch: 0.15, outageFix: 0.2 }, { nocCatch: 0.25, outageFix: 0.35 }], 'ops'],
  // The dock; the robot roams. It pays nothing while broken (src/sim/robot.js), and level 2 also waters the plants.
  ['office_robot', 'Office Robot', 'Brings coffee, waters the plants, and says "Excuse me" to chairs. Mostly harmless.', 0, [15000, 45000, 120000],
    [{ staminaRecovery: 0.08, meaningRecovery: 0.03 }, { staminaRecovery: 0.12, meaningRecovery: 0.05 }, { staminaRecovery: 0.16, meaningRecovery: 0.07 }], null],
  ['trophy_case', 'Trophy Case', 'Show off the Saasies. People remember you longer.', 0, [3000, 9000, 27000],
    [{ brandDecay: -0.15 }, { brandDecay: -0.3 }, { brandDecay: -0.45 }], 'award'],
];

// Items with a front zone, keyed to the level it starts at: a use spot people stand at, or stools, a mat or a
// grate in front. The tile row in front of the footprint stays clear of other items (see frontCells).
const FRONT_FROM = { noc: 2, espresso: 1, water_cooler: 1, plant_wall: 1, bookshelf: 1, library: 1, arcade: 1, standing_desk: 2, server_rack: 3, fridge: 1 };
// Items whose front zone is deeper than one row: the NOC's chairs fill the first row, and the crew stands in
// the second.
export const FRONT_ROWS = { noc: 2 };

// Items that can go on the roof terrace.
const OUTDOOR = new Set(['plant', 'couch', 'water_cooler', 'ping_pong_table', 'plant_wall']);

export const ITEMS = Object.fromEntries([
  ...[
    ['disk_duplicator', 'Disk Duplicator', 'The progress bar has a motor.', B.preinternet.duplicatorCosts, 'batchRelief', B.preinternet.duplicatorRelief],
    ['retail_shelf', 'Retail Display', 'The box has more features than the back of the box can explain.', B.preinternet.shelfCosts, 'retailDemand', B.preinternet.shelfDemand],
  ].map(([id, name, desc, costs, key, values]) => [id, { id, name, desc, kind: 'shop', minStage: 0, costs,
    effects: values.map((v) => ({ [key]: v })), requires: null, footprint: { w: 2, h: 1 }, adjacency: null,
    era: 'preinternet', onlyEras: ['preinternet', 'dotcom', 'web2'], standIn: 'crate', outdoor: false, frontFrom: null, levelStage: null, unique: false }]),
  ['dotcom_banner', { id: 'dotcom_banner', name: 'Banner Rotation Server', desc: 'The ad has loaded. The page is considering it. Adds new-customer acquisition during the dot-com chapter.', kind: 'shop',
    minStage: 0, costs: B.dotcom.bannerCosts, effects: B.dotcom.bannerAcquisition.map((bannerAcquisition) => ({ bannerAcquisition })),
    requires: null, footprint: { w: 2, h: 1 }, adjacency: null, era: 'dotcom', onlyEras: ['dotcom'], outdoor: false, frontFrom: null, levelStage: null, unique: true }],
  ...FURNITURE.map(([id, name, desc, costs, footprint, adjacency, effect = {}, minStage = 0]) => [
    id, { id, name, desc, kind: 'furniture', minStage, costs, effects: [effect], requires: null, footprint, adjacency, era: null, outdoor: OUTDOOR.has(id), frontFrom: FRONT_FROM[id] ?? null, levelStage: null, unique: UNIQUE.has(id) },
  ]),
  ...rows.map(([id, name, desc, minStage, costs, effects, requires]) => [
    id, { id, name, desc, kind: 'shop', minStage, costs, effects, requires, footprint: SHOP_SHAPE[id][0], adjacency: SHOP_SHAPE[id][1], era: SHOP_ERA[id] ?? null, outdoor: OUTDOOR.has(id), frontFrom: FRONT_FROM[id] ?? null,
      levelStage: LEVEL_STAGE[id] ?? null, unique: UNIQUE.has(id) },
  ]),
  ['boombox', boomboxItem()],
  // Comes with the first step of what the company is for (src/sim/ambition.js); never bought, upgraded or sold.
  ['ambition_piece', { id: 'ambition_piece', name: 'What We Are For', desc: 'What this company is for, as a thing you can walk around. It can move. It cannot leave.', kind: 'ambition',
    minStage: 0, costs: [0], effects: [{}], requires: null, footprint: { w: 2, h: 2 }, adjacency: null, era: null, onlyEras: [], outdoor: false, frontFrom: null, levelStage: null, unique: true }],
]);

// The boombox: its adjacency pays only while the radio is on (src/sim/bonus.js). The item always exists, so a
// placed one still loads if B.boombox.enabled is ever turned off; then onlyEras is empty, which keeps it out
// of the shop and refuses a new one.
export function boomboxItem() {
  return { id: 'boombox', name: 'Boombox', desc: 'One working tape deck, a bent antenna and strong opinions. People nearby recover a little faster while it plays.',
    kind: 'furniture', minStage: 0, costs: [B.boombox.cost], effects: [{}], requires: null, footprint: { w: 1, h: 1 },
    adjacency: { radius: B.boombox.radius, key: 'meaningRecovery', value: B.boombox.meaning }, era: null, outdoor: true, frontFrom: null, levelStage: null, unique: true,
    get onlyEras() { return B.boombox.enabled ? null : []; } };
}
