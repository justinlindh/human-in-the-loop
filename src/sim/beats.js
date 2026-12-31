import { B } from './balance.js';
import { registerSystem } from './registry.js';
import { raiseDecision } from './events.js';
import { eraAtLeast } from './eras.js';
import { nextExpansion } from './office.js';
import { officeGateReason } from './products.js';
import { earlyWeeks } from './util.js';
import { bestDeal } from './acquire.js';
import { bigOf, held } from './big-questions.js';
import { EVENTS } from '../data/events.js';

// Mid-era beats: one-time decisions that fill the long stretches between eras. Each fires once, at a set
// number of weeks into its era, when its conditions hold.
const BEATS = [
  { id: 'agent_bill', ready: (s, since) => eraAtLeast(s, 'agents') && s.week >= since.agents + B.beatAgentBillAfter },
  { id: 'rival_megaround', ready: (s, since) => eraAtLeast(s, 'agents') && s.week >= since.agents + B.beatMegaroundAfter
    && (s.rival?.status === 'rising' || s.rival?.status === 'stalled') },
  { id: 'floor_next_door', ready: (s, since) => eraAtLeast(s, 'agents') && s.week >= since.agents + B.beatFloorNextDoorAfter
    && nextExpansion(s)?.step === 1 && !officeGateReason(s, nextExpansion(s)) && s.cash >= nextExpansion(s).upgradeCost },
  { id: 'deals_open', ready: (s) => eraAtLeast(s, 'consolidation') && (s.market.forSale ?? []).length > 0 },
  { id: 'moonshot_pitch', ready: (s, since) => eraAtLeast(s, 'consolidation') && s.week >= since.consolidation + B.moonshotAfterConsolidation && s.officeStage >= 2 },
  { id: 'last_bet', ready: (s) => s.week >= B.lastBetWeek + earlyWeeks(s) },
];

export function beatsSystem(ctx) {
  const { state } = ctx;
  const done = (state.flags.beats ??= {});
  // As a big question, companies for sale comes back after its rest, while there is one the company can buy.
  const sales = bigOf(EVENTS.deals_open);
  if (sales && eraAtLeast(state, 'consolidation') && bestDeal(state) && !held(state, EVENTS.deals_open)) raiseDecision(ctx, 'deals_open', null, { queue: true });
  for (const beat of BEATS) {
    if (sales && beat.id === 'deals_open') continue;
    if (done[beat.id] !== undefined || !beat.ready(state, state.eraSchedule)) continue;
    done[beat.id] = state.week;
    raiseDecision(ctx, beat.id, null, { queue: true });
  }
}

registerSystem('beats', beatsSystem, 14);
