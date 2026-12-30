// Which clip groups run where, so a group can never be skipped without a word (used by clip.mjs and
// scripts/studio/clip.mjs).
import { OWN_PAGES, ERA_SEATS, CUTAWAYS, LAUNCH_ERAS, GOODBYES, LEFT_ON, ALARMS, ENDINGS } from './clip-pages.js';

// Each group of checks and the names of its cases (the fixed part; desk, head and use cases add ids).
export const GROUPS = {
  pets: ['moment:pet:'],
  robot: ['moment:robot:'],
  seats: ['desks:all-seated', 'desk:', 'head:'],
  tired: ['tired:'],
  perks: ['couch:sit', 'couch:nap', 'beanbag:sprawl', 'napPod:lie', 'arcade:stool', 'library:armchair', 'bed:nap_pod-'],
  dance: ['dance:motivational_polka', 'dance:corporate_synthwave', 'dance:aggressive_bossa_nova', 'dance:sad_lofi', 'dance:trackLength'],
  walk: ['walk:dropOnWalk', 'walk:dropOnStand', 'walk:walkers', 'walk:chat-from-chair', 'walk:chat-stroll', 'walk:board-room', 'walk:board-bulb', 'walk:board-keep', 'walk:board-plant', 'walk:party-room', 'walk:doze-'],
  props: ['prop:dropOnWalk', 'prop:dropOnStand', 'moment:pizza', 'prop:groupOnMovedTable', 'moment:hammer', 'moment:letter', 'moment:printer', 'moment:visitor:flinch', 'moment:visitor:explain', 'moment:usertest:', 'moment:behind-card', 'moment:prompt-stage', 'prop:stageStaff', 'prop:pivotBoard', 'moment:letter-claim', 'moment:letter-lifecycle', 'moment:letter-wall', 'moment:cooler'],
  y2k: ['moment:y2k', 'prop:y2k-printer-isolation'],
  y2k_clock: ['dotcom:moment:y2k_clock:'],
  pairs: ['pairs:floor'],
  use: ['use:espresso', 'use:water_cooler', 'use:plant_wall', 'use:bookshelf'],
  party: ['waffle:crowd'],
  dim: ['dim:room'],
  sky: ['sky:trailing'],
  garage: ['pairs:garage'],
  celebrations: ['moment:growth', 'moment:company_party', 'moment:deal', 'moment:ambition_step','moment:click', 'moment:ai_interview', 'moment:game', 'moment:farewell', 'moment:fired'],
  respond: ['moment:respond:rack', 'moment:respond:desk', 'moment:respond:stuck', 'moment:respond:through', 'moment:respond:caught'],
  training: ['moment:training:'],
  big_training: ['moment:big_training:'],
  'big_training-hq': ['hq:moment:big_training:'],
  launch: ['moment:launch:'],
  fridge: ['moment:fridge:'],
  million: ['moment:million:'],
  'million-hq': ['hq:moment:million:'],
  ambition: ['moment:ambition:growth-'],
  'ambition-hq': ['hq:moment:ambition:growth-'],
  'ambition-heart': ['moment:ambition:craft-'],
  'ambition-heart-hq': ['hq:moment:ambition:craft-'],
  'ambition-light': ['moment:ambition:trust-'],
  'ambition-light-hq': ['hq:moment:ambition:trust-'],
  'ambition-tree': ['tree:moment:ambition:'],
  'ambition-tree-hq': ['tree-hq:moment:ambition:'],
  'cart-garage': ['garage:moment:cart:'],
  cart: ['moment:cart:'],
  'cart-hq': ['hq:moment:cart:'],
  'cart-table': ['table:moment:cart:'],
  'cart-plants': ['plants:moment:cart:'],
  'cart-doorway': ['doorway:moment:cart:'],
  'cart-shut': ['shut:moment:cart:'],
  'cart-shut-hq': ['hq-shut:moment:cart:'],
  growth_scene: ['moment:growth_scene:'],
  'growth_scene-hq': ['hq:moment:growth_scene:'],
  'growth_scene-dotcom': ['dotcom:moment:growth_scene:'],
  ...Object.fromEntries(LAUNCH_ERAS.map(([id]) => [`launch-${id}`, [`${id}:moment:launch:`]])),
  ...Object.fromEntries(GOODBYES.map((id) => [`goodbye-${id}`, [`${id}:moment:goodbye:`]])),
  ...Object.fromEntries(LEFT_ON.map(([id]) => [`left_behind-${id}`, [`${id}:moment:left_behind:`]])),
  ...Object.fromEntries(ALARMS.map((id) => [`first_alarm-${id}`, [`${id}:moment:first_alarm:`]])),
  ...Object.fromEntries(ENDINGS.map((id) => [`ending-${id}`, [`${id}:moment:ending:`]])),
  control: ['control:head-through-slab'],
  ...Object.fromEntries(CUTAWAYS.map(([id]) => [`cutaway-${id}`, [`${id}:cutaway:`]])),
  // The seated checks in each founded era's office.
  ...Object.fromEntries(ERA_SEATS.map(([era]) => [`era-${era}`, [`era:${era}:`]])),
};

// Groups that open their own scene; every other registered group runs on a fresh floor-office page.
export const OWN_PAGE = Object.keys(OWN_PAGES);

// Groups whose page never takes ?rig=1, so both variants play them identically.
export const SHARED = OWN_PAGE.filter((g) => !OWN_PAGES[g].rig);
// The shared groups a --split run of one variant leaves to the other: they alternate between the two.
export const leftToOther = (rig) => SHARED.filter((_, i) => i % 2 === (rig ? 0 : 1));

export const mainGroups = (groups) =>Object.keys(groups).filter((g) => !OWN_PAGE.includes(g));

// The groups that were wanted but produced no case at all: a group registered without a runner, or a
// runner that returned nothing. `resultsBy` maps a group to the cases it returned.
export const emptyGroups = (wanted, resultsBy) => wanted.filter((g) => !(resultsBy[g]?.length));

// Which groups an --only filter reaches: a pattern reaches a group when it is part of one of the
// group's case names, or starts with one (`desk:f3` reaches seats through `desk:`).
export const groupsFor = (only) => Object.fromEntries(Object.entries(GROUPS).map(([g, names]) => [g, !only || only.some((p) => names.some((n) => n.includes(p) || p.startsWith(n)))]));
