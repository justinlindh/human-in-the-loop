// How big a decision is (#2248).
import { B } from './balance.js';
import { sum } from './util.js';
import { choiceEffects } from './choice-effects.js';
import { EQUITY_FLAGS } from './value.js';
import { EVENTS } from '../data/events.js';

// Effects that sell, merge or buy a company, or set what this one is.
const COMPANY_KEYS = ['win', 'openOffer', 'rivalMerge', 'acquireBest', 'pivot', 'mission', 'moonshot', 'lastBet', 'workPolicy',
  'expandNow', 'efficiencyCuts', 'dotcom', 'preinternet'];

// Whether effects change the company: one of those keys, equity given away, or a modifier that lasts a year.
function companyEffects(fx, depth = 0) {
  if (!fx || depth > 3) return false;
  if (COMPANY_KEYS.some((k) => fx[k]) || EQUITY_FLAGS.includes(fx.flag?.name)) return true;
  if ([fx.modifier].flat().some((m) => m && m.weeks >= B.decisionSize.modifierWeeks)) return true;
  return [fx.cond?.then, fx.cond?.else, fx.gamble?.effects, fx.gamble?.else, ...(fx.later ?? []).map((l) => l.effects)]
    .some((n) => companyEffects(n, depth + 1));
}

// Which of an open decision's choices change the company: by what they do, or by a certain cost, now or later, over
// B.decisionSize.cashShare of the cash in hand.
export function companyChoices(state, d) {
  const parts = choiceEffects(state, d);
  const cost = (i) => -sum(parts[i].filter((x) => x.key === 'cash' && x.amount < 0), (x) => x.amount);
  return EVENTS[d.eventId].choices.map((c, i) => companyEffects(c.effects) || cost(i) > Math.max(0, state.cash) * B.decisionSize.cashShare);
}
