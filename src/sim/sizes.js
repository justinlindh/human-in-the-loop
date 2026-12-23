// How big a decision is (#2248).
import { B } from './balance.js';
import { sum } from './util.js';
import { choiceEffects } from './choice-effects.js';
import { EQUITY_FLAGS } from './value.js';
import { isEmergency, mustAsk } from './asks.js';
import { hasStakes } from './events.js';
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

// A prompt holds two or three replies, so a longer decision always stays a card.
const PROMPT_CHOICES = 3;

// How big a decision is as it opens ('company', 'ordinary' or 'small'), and which of its choices ask for a second
// press: the ones that change the company, and none unless the size is 'company'. `size` in the event's data
// overrides the rule; an event set to 'company' marks its asking choices with `agree`.
export function decisionSize(state, d) {
  const ev = EVENTS[d.eventId];
  const none = ev.choices.map(() => false);
  if (ev.size === 'company') return { size: 'company', agree: ev.choices.map((c) => !!c.agree) };
  if (ev.size === 'ordinary') return { size: 'ordinary', agree: none };
  const fits = ev.choices.length <= PROMPT_CHOICES;
  if (ev.size === 'small') return { size: fits ? 'small' : 'ordinary', agree: none };
  const agree = companyChoices(state, d);
  if (agree.some(Boolean)) return { size: 'company', agree };
  return { size: fits && !isEmergency(ev) && !mustAsk(ev) && !ev.happensUnseen &&!hasStakes(state, ev) ? 'small' : 'ordinary', agree: none };
}
