// unlock(state): the trigger. with: opens alongside that unlock key, without a card of its own.
// era: arrives with that era. Otherwise policies unlock one at a time (see checkUnlocks).
import { ERA_IDS } from './eras.js';
import { B } from '../sim/balance.js';
export const POLICIES = {
  daily_standups: {
    id: 'daily_standups', with: 'standups', lockText: 'Unlocks at 5 people', name: 'Daily Standups', weeklyCost: 0, unlock: (s) => s.staff.length >= 5, excludes: 'async_standups',
    desc: 'Everyone gathers at the whiteboard for quick updates. A little less output, better knowledge sharing, and a small meaning lift.',
  },
  async_standups: {
    id: 'async_standups', with: 'standups', lockText: 'Unlocks at 5 people', name: 'Async Standups', weeklyCost: 0, unlock: (s) => s.staff.length >= 5, excludes: 'daily_standups',
    desc: 'Updates go to the #standup channel instead. No output cost, a smaller knowledge boost, and the quiet ones stop posting.',
  },
  pair: {
    id: 'pair', era: 'chatgbt', lockText: 'Arrives with the ChatGBT moment', name: 'AI as Pair, Not Replacement', weeklyCost: 0, unlock: (s) => ERA_IDS.indexOf(s.era.id) > 0,
    desc: 'Automation works alongside people, not in place of them. Much less meaning drain, smaller automation output.',
  },
  craft_fridays: {
    id: 'craft_fridays', lockText: 'Unlocks at 4 people', name: 'Craft Fridays', weeklyCost: 0, unlock: (s) => s.staff.length >= 4,
    desc: 'Fridays are for making things nice. 10% less output, steady meaning recovery.',
  },
  blameless: {
    id: 'blameless', lockText: 'Unlocks after your first incident', name: 'Blameless Postmortems', weeklyCost: 200, unlock: (s) => s.stats.incidents >= 1,
    desc: 'Incidents teach instead of scar. Engineers learn something every time an outage clears. Costs meeting time.',
  },
  comprehension_reviews: {
    id: 'comprehension_reviews', lockText: 'Unlocks when messy code reaches 20, or on the Office Floor', name: 'Code Comprehension Reviews', weeklyCost: 0,
    unlock: (s) => s.comprehensionDebt >= 20 || s.officeStage >= 1,
    desc: 'Someone must understand every change before it ships. Slower projects, and the code gets cleaner every week.',
  },
  apprenticeship: {
    id: 'apprenticeship', lockText: 'Needs the Office Floor', name: 'Apprenticeship Program', weeklyCost: 1500, unlock: (s) => s.officeStage >= 1,
    desc: 'Structured growth for juniors. Better junior candidates. Costs money every week.',
  },
  sabbatical: {
    id: 'sabbatical', lockText: 'Needs the Office Floor', name: 'Sabbatical Program', weeklyCost: 500, unlock: (s) => s.officeStage >= 1,
    desc: 'Lets tired people step away for a month and come back whole. They are paid while gone.',
  },
  no_crunch: {
    id: 'no_crunch', lockText: 'Unlocks when someone is running on empty', name: 'No Crunch', weeklyCost: 0, excludes: 'crunch',
    unlock: (s) => s.staff.some((p) => (p.strain ?? 0) >= 60),
    desc: 'Nobody works nights to hit a date. Exhaustion builds half as fast; a little less output.',
  },
  crunch: {
    id: 'crunch', lockText: 'Unlocks after your first launch', name: 'Crunch Mode', weeklyCost: 0, excludes: 'no_crunch',
    unlock: (s) => s.stats.launches >= 1,
    get desc() {
      return `Nights and weekends until it ships. More output now. Everyone is tired later${B.pace.enabled ? ', and nobody gets time off for being tired until they burn out' : ''}.`;
    },
  },
  top_pay: {
    id: 'top_pay', lockText: 'Needs the HQ Building', name: 'Top-of-Market Pay', weeklyCost: 0, costPayrollShare: 0.15,
    unlock: (s) => s.officeStage >= 2,
    desc: 'Everyone is paid a little more than anyone else would pay them. Recruiters stop calling, mostly. Costs 15% of payroll.',
  },
  office_upkeep: {
    id: 'office_upkeep', lockText: 'Needs the HQ Building', name: 'Office Upkeep', weeklyCost: 0, costPerHead: 150,
    unlock: (s) => s.officeStage >= 2,
    desc: 'Fresh flowers, a real barista, chairs that do not squeak. People recover faster and stay longer. $150 a head each week.',
  },
  incentives: {
    id: 'incentives', lockText: 'Unlocks with a team of 8 and three launches', name: 'Incentives Program', weeklyCost: 300,
    unlock: (s) => s.staff.length >= 8 && s.stats.launches >= 3,
    desc: 'Every couple of months the top performer gets a reward. More output for a while, a happy winner, a slightly envious team. It wears thin.',
  },
  ai_interviews: {
    id: 'ai_interviews', era: 'agents', lockText: 'Arrives with the Agents era', name: 'AI Video Interviews', weeklyCost: 0,
    unlock: (s) => B.aiInterviews.enabled && ERA_IDS.indexOf(s.era.id) >= ERA_IDS.indexOf('agents'),
    desc: 'Candidates sit alone with a screen that interviews them. Half the hiring fee and a faster pool, but candidates are harder to read, some had their own AI do the talking, and people hear about it.',
  },
  // Opens silently with Marketing at a pre-internet company's first launch; off, every boxed launch ships on the deadline.
  verify_masters: {
    id: 'verify_masters', with: 'marketing', lockText: 'Opens with your first boxed launch', name: 'Verify every gold master', weeklyCost: 0,
    unlock: (s) => s.era.id === 'preinternet',
    desc: `Every boxed release is checked before duplication: $${B.preinternet.verifyCost.toLocaleString('en-US')} a launch for +${B.preinternet.verifyReliability} reliability. Off, it ships on the deadline: +$${B.preinternet.rushCash.toLocaleString('en-US')} from the distributor and +${B.preinternet.rushDebt} messy code.`,
  },
};
