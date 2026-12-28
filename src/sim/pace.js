// The calmer pace of the whole game: what the rules behind B.pace.enabled change in sums other systems make.
import { B } from './balance.js';
import { clamp } from './util.js';
import { CATEGORIES } from '../data/categories.js';

export const paceOn = () => B.pace.enabled;

// What a customer in this category pays a month before the company's size and its salespeople change it.
export const categoryPrice = (category) => (paceOn() ? CATEGORIES[category].price * B.pace.prices : CATEGORIES[category].price);

// What an exit bar is multiplied by for a company founded in this start.
export function exitBar(startEra) {
  const { exitMrrMult } = B.eraStarts[startEra] ?? B.eraStarts.classic;
  return paceOn() ? B.pace.exitMrrMult[startEra] ?? exitMrrMult : exitMrrMult;
}

// The quarter of 1999 in which the question about who stays by the phone comes up.
export const onCallQuarter = () => (paceOn() ? B.pace.onCallQuarter : B.y2k.onCallQuarter);

// The attention clock's settings as this game plays them.
export const attentionSizes = () => (paceOn() ? { ...B.attention, ...B.pace.attention } : { ...B.attention });

// The maintenance a product with this many customers needs a week.
export const upkeepOf = (customers) => (paceOn() ? B.maintenancePerProduct * B.pace.upkeep.product + customers * B.maintenancePerCustomer * B.pace.upkeep.customer
  : B.maintenancePerProduct + customers * B.maintenancePerCustomer);

// How much freshness a product loses in a week, by the share of maintenance that is missing.
export const ageing = (shortfall) => (paceOn() ? B.noveltyDecay * (1 - B.pace.upkeep.keepsFresh * (1 - shortfall)) : B.noveltyDecay);

// Who talks as if they were coasting, or tired. At the calmer pace it starts a little before the office sends them home.
export const soundsCoasting = (p) => p.mood === 'coasting' || (paceOn() && p.mood === 'ok' && p.meaning < B.pace.chores.soundsCoastingBelow);
export const soundsTired = (p) => (p.strain ?? 0) > (paceOn() ? B.pace.chores.soundsTiredOver : B.strainWarn);

// What is left of a renewal's second launch: 1 as it comes out, 0 once its weeks are over.
export const relaunchLeft = (state, product) => (product.relaunch ? clamp((product.relaunch.until - state.week) / B.pace.renewal.launchWeeks, 0, 1) : 0);
