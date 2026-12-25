// The calmer pace of the whole game: what the rules behind B.pace.enabled change in sums other systems make.
import { B } from './balance.js';
import { clamp } from './util.js';

export const paceOn = () => B.pace.enabled;

// The attention clock's settings as this game plays them.
export const attentionSizes = () => (paceOn() ? { ...B.attention, ...B.pace.attention } : { ...B.attention });

// The maintenance a product with this many customers needs a week.
export const upkeepOf = (customers) => (paceOn() ? B.maintenancePerProduct * B.pace.upkeep.product + customers * B.maintenancePerCustomer * B.pace.upkeep.customer
  : B.maintenancePerProduct + customers * B.maintenancePerCustomer);

// How much freshness a product loses in a week, by the share of maintenance that is missing.
export const ageing = (shortfall) => (paceOn() ? B.noveltyDecay * (1 - B.pace.upkeep.keepsFresh * (1 - shortfall)) : B.noveltyDecay);

// What is left of a renewal's second launch: 1 as it comes out, 0 once its weeks are over.
export const relaunchLeft = (state, product) => (product.relaunch ? clamp((product.relaunch.until - state.week) / B.pace.renewal.launchWeeks, 0, 1) : 0);
