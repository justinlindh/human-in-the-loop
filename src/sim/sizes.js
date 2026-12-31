// How big a decision is (#2248).
import { B } from './balance.js';
import { sum } from './util.js';
import { choiceEffects } from './choice-effects.js';
import { EQUITY_FLAGS } from './value.js';
import { isEmergency, mustAsk } from './asks.js';
import { choiceBlocker, hasStakes } from './events.js';
import { EVENTS } from '../data/events.js';

// Effects that sell, merge or buy a company, or set what this one is.
const COMPANY_KEYS = ['win', 'openOffer', 'rivalMerge', 'acquireBest', 'pivot', 'mission', 'moonshot', 'lastBet', 'workPolicy',
  'teamSalaryPct', 'efficiencyCuts', 'dotcom', 'preinternet'];

// Whether effects change the company: one of those keys, equity given away, or a modifier that lasts for years.
function companyEffects(fx, depth = 0) {
  if (!fx || depth > 3) return false;
  if (COMPANY_KEYS.some((k) => fx[k]) || EQUITY_FLAGS.includes(fx.flag?.name)) return true;
  if ([fx.modifier].flat().some((m) => m && m.weeks >= B.decisionSize.modifierWeeks)) return true;
  return [fx.cond?.then, fx.cond?.else, fx.gamble?.effects, fx.gamble?.else, ...(fx.later ?? []).map((l) => l.effects)]
    .some((n) => companyEffects(n, depth + 1));
}

// Which of a decision's choices change the company by what they do.
export const companyChoices = (d) => EVENTS[d.eventId].choices.map((c) => companyEffects(c.effects));

// The certain cash amounts each choice moves, now or later. One that can't be picked moves none.
const cashAmounts = (state, d) => choiceEffects(state, d).map((parts, i) => (choiceBlocker(state, EVENTS[d.eventId].choices[i], d.subjectId, d.vars?.priceScale) ? []
  : parts.filter((x) => x.key === 'cash' && x.amount).map((x) => x.amount)));
const shareOfCash = (state, share) => Math.max(0, state.cash) * share;

// Which of them have a certain cost, now or later, over B.decisionSize.cashShare of the cash in hand.
export const costlyChoices = (state, d) => cashAmounts(state, d)
  .map((list) => -sum(list.filter((n) => n < 0), (n) => n) > shareOfCash(state, B.decisionSize.cashShare));

// Whether a choice moves enough cash, in or out, that the player should see it on a card.
const movesCash = (state, d) => cashAmounts(state, d).flat()
  .some((n) => Math.abs(n) > shareOfCash(state, B.decisionSize.smallCashShare));

// A prompt holds two or three replies, so a longer decision always stays a card.
const PROMPT_CHOICES = 3;

// How big a decision is as it opens ('company', 'ordinary' or 'small'), and which of its choices change the company
// (`agree`): none unless the size is 'company'. A costly choice makes the size 'company' too, but never sets `agree`.
// `size` in the event's data overrides what the choices do, never the cash they move; an event set to 'company' marks
// its choices with `agree`.
export function decisionSize(state, d) {
  const ev = EVENTS[d.eventId];
  const none = ev.choices.map(() => false);
  if (ev.size === 'company') return { size: 'company', agree: ev.choices.map((c) => !!c.agree) };
  const agree = ev.size ? none : companyChoices(d);
  if (agree.some(Boolean) || costlyChoices(state, d).some(Boolean)) return { size: 'company', agree };
  if (ev.size === 'ordinary') return { size: 'ordinary', agree: none };
  const fits = ev.choices.length <= PROMPT_CHOICES && !movesCash(state, d);
  if (ev.size === 'small') return { size: fits ? 'small' : 'ordinary', agree: none };
  return { size: fits && !isEmergency(ev) && !mustAsk(ev) && !ev.happensUnseen && !hasStakes(state, ev) ? 'small' : 'ordinary', agree: none };
}
