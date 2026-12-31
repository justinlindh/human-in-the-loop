import { B } from '../sim/balance.js';

export const PREINTERNET_CHAT = { id: 'pre_patch_by_post', text: 'The patch is in the post. The bug arrived by courier.' };

const chapter = { random: false, subject: null, kind: 'misc', eras: ['preinternet'], cooldownWeeks: B.preinternet.weeks, when: () => true };

// The 1990 chapter's own market events, askable while the company is still just its founders, where a later
// start has its shared market events. Each skip choice costs nothing.
const market = { random: true, kind: 'market', weight: 2, eras: ['preinternet'] };
const FOUNDER_EVENTS = [
  { ...market, id: 'pre_trade_show', subject: null, cooldownWeeks: 26, when: (s, h) => h.live.length > 0,
    title: 'One booth left',
    text: 'The fall computer show has one booth left, between a mouse-mat vendor and a man demonstrating a typing tutor at speed.',
    choices: [
      { label: 'Book the booth', hint: '-{$6000|$6,000}; brand +2, hype +10 on your newest product', effects: { cash: -6000, brand: 2, hype: 10 },
        outcome: 'Three days of handshakes, one carrier bag of business cards. Two of them are real leads.' },
      { label: 'Walk the floor', hint: 'No cost', effects: {},
        outcome: 'You collect every free pen in the hall and one good idea, written on the back of a brochure.' },
    ] },
  { ...market, id: 'pre_magazine_review', subject: 'randomProduct', cooldownWeeks: 28, when: (s, h) => h.live.length > 0,
    title: 'A review copy by Friday',
    text: 'A very thick computer magazine will review {product} in its next issue, if a copy reaches the editor by Friday.',
    choices: [
      { label: 'Send the current build', hint: 'Brand +2 for the coverage. Then, if your best product scores 7+: brand +4, hype +10. If not: brand -3, hype -6',
        effects: { brand: 2, cond: { test: 'bestScore7', then: { brand: 4, hype: 10 }, else: { brand: -3, hype: -6 } } },
        outcome: 'The review runs with a screenshot printed slightly too dark. Everyone reads the score first.' },
      { label: 'Wait for the next issue', hint: 'No cost', effects: {},
        outcome: 'This issue goes to print with a cover story about screensavers.' },
    ] },
  { ...market, id: 'pre_distributor_exclusive', subject: 'boxedProduct', cooldownWeeks: 30, when: () => true,
    title: 'An end cap, exclusively',
    text: 'A software distributor offers {product} the end cap in every store it supplies, as long as nobody else gets to sell it.',
    choices: [
      { label: 'Sign the exclusive', hint: '-{$4000|$4,000} in co-op fees; box sales +30% for 26 weeks', effects: { cash: -4000, modifier: [{ key: 'boxDemand', value: 0.3, weeks: 26, label: 'End-cap exclusive' }] },
        outcome: 'The box now greets everyone who walks in. Some of them pick it up on purpose.' },
      { label: 'Keep every channel', hint: 'No cost', effects: {},
        outcome: 'The end cap goes to a flight simulator. It deserves it, honestly.' },
    ] },
  { ...market, id: 'pre_shareware_bbs', subject: null, cooldownWeeks: 26, when: (s, h) => h.live.length > 0,
    title: 'Shareware, please',
    text: 'A bulletin board sysop wants to post a shareware cut of your product. "Pay if you like it," says the readme. Some people will.',
    choices: [
      { label: 'Let them post it', hint: 'Brand +3, hype +8 on your newest product; box sales -15% for 13 weeks', effects: { brand: 3, hype: 8, modifier: [{ key: 'boxDemand', value: -0.15, weeks: 13, label: 'Shareware copies' }] },
        outcome: 'It downloads at 2400 baud. Three people mail in a check, and one of them includes a drawing.' },
      { label: 'Keep it in the box', hint: 'No cost', effects: {},
        outcome: 'The sysop calls you a suit. It is the nicest thing anyone has called you this week.' },
    ] },
];
export const clearanceText = (cleared, product, buyback) =>
  `The retailer cleared ${cleared.toLocaleString('en-US')} unsold ${product} boxes. Buyback $${Math.round(buyback).toLocaleString('en-US')}.`;

// A boxed launch asks for no card: its first order is on the launch card, a sell-out is in NEEDS YOU, and the
// gold master follows the verify_masters policy (src/sim/boxed.js).
export const PREINTERNET_EVENTS = [
  { ...chapter, id: 'pre_retail_returns', title: 'The boxes came back',
    // The toast itself is clearanceText, with the copies and the bill.
    text: 'The retailer cleared the unsold {product} boxes it does not expect to sell.',
    auto: { preinternet: 'returns' } },
  { ...chapter, id: 'pre_cd_rom', size: 'ordinary', title: 'More room, same deadline', noExpire: true,
    text: 'A CD can fit the product and the manual. Marketing has asked how much of that space could be the logo.',
    choices: [
      { label: 'Master a CD release', hint: `-$${B.preinternet.cdCost}; the next batch holds ${B.preinternet.cdCapacity * 100}% more copies, each still costs money`, effects: { preinternet: 'cd' }, outcome: 'The next order has more capacity. The cardboard box remains the same size.' },
      { label: 'Keep the disks', hint: 'No cost', effects: { preinternet: 'disks' }, outcome: 'Please insert disk two. Please keep disk one nearby.' },
    ] },
  ...FOUNDER_EVENTS,
];

// The events a boxed launch or sell-out used to raise. A save holding one as an open card or a queued ask drops it.
export const RETIRED_BOXED_EVENTS = ['pre_master_disk', 'pre_first_order', 'pre_sold_out'];

export const PREINTERNET_GOALS = [
  { id: 'pre_first_batch', startEras: ['preinternet'], requiredChapter: 'preinternet', group: 'Pre-internet', name: 'A physical release', trophy: true,
    desc: 'Duplicate and receive the first paid batch of a boxed product.', reward: B.preinternet.launchReward,
    done: (s) => s.products.some((p) => p.boxed?.delivered > 0) },
];
