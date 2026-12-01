import { B } from '../sim/balance.js';

export const PREINTERNET_CHAT = { id: 'pre_patch_by_post', text: 'The patch is in the post. The bug arrived by courier.' };

const chapter = { random: false, subject: null, kind: 'misc', eras: ['preinternet'], cooldownWeeks: B.preinternet.weeks, when: () => true };
// A boxed launch asks for no card: its first order is on the launch card, a sell-out is in NEEDS YOU, and the
// gold master follows the verify_masters policy (src/sim/boxed.js).
export const PREINTERNET_EVENTS = [
  { ...chapter, id: 'pre_retail_returns', title: 'The boxes came back',
    text: 'The retailer is clearing the first batch from its shelves. Unsold copies are withdrawn. The buyback bill uses their remaining manufacturing cost; customer refunds are accounted for separately.',
    auto: { preinternet: 'returns' } },
  { ...chapter, id: 'pre_cd_rom', title: 'More room, same deadline',
    text: 'A CD can fit the product and the manual. Marketing has asked how much of that space could be the logo.',
    choices: [
      { label: 'Master a CD release', hint: `-$${B.preinternet.cdCost}; the next batch holds ${B.preinternet.cdCapacity * 100}% more copies, each still costs money`, effects: { preinternet: 'cd' }, outcome: 'The next order has more capacity. The cardboard box remains the same size.' },
      { label: 'Keep the disks', hint: 'No cost', effects: { preinternet: 'disks' }, outcome: 'Please insert disk two. Please keep disk one nearby.' },
    ] },
];

// The events a boxed launch or sell-out used to raise. A save holding one as an open card or a queued ask drops it.
export const RETIRED_BOXED_EVENTS = ['pre_master_disk', 'pre_first_order', 'pre_sold_out'];

export const PREINTERNET_GOALS = [
  { id: 'pre_first_batch', startEras: ['preinternet'], requiredChapter: 'preinternet', group: 'Pre-internet', name: 'A physical release', trophy: true,
    desc: 'Duplicate and receive the first paid batch of a boxed product.', reward: B.preinternet.launchReward,
    done: (s) => s.products.some((p) => p.boxed?.delivered > 0) },
];
