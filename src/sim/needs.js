import { B } from './balance.js';
import { weeklyRevenue, weeklyCosts } from './economy.js';
import { liveProducts } from './projects.js';
import { totalMrr } from './products.js';

// What the NEEDS YOU tray warns about, read from state without changing it (ui never recomputes these):
// runwayWeeks: whole weeks of cash at this week's burn, or null while cash grows or is already below zero;
// lowRunway: runwayWeeks at B.needsYou.runwayWeeks or fewer;
// weakProducts: live products under B.needsYou.health health that carry at least B.needsYou.mrrShare of
//   current MRR, lowest health first, so a sick side product nobody pays for stays off the tray;
// noMaintenance: live products need upkeep that automation doesn't cover, and nobody present is on maintenance.
export function needsSignals(state) {
  const T = B.needsYou;
  const net = weeklyRevenue(state) - Object.values(weeklyCosts(state)).reduce((a, v) => a + v, 0);
  const runwayWeeks = state.cash >= 0 && net < 0 ? Math.floor(state.cash / -net) : null;
  const live = liveProducts(state);
  const mrr = totalMrr(state);
  const weakProducts = live
    .filter((p) => p.health < T.health && p.mrr >= T.mrrShare * mrr)
    .map((p) => ({ productId: p.id, health: p.health, mrr: p.mrr }))
    .sort((a, b) => a.health - b.health);
  const someoneOn = state.staff.some((p) => p.mood !== 'away' && p.assignment?.type === 'maintenance');
  const noMaintenance = live.length > 0 && state.ops.maintenanceShortfall > 0 && !someoneOn;
  return { runwayWeeks, lowRunway: runwayWeeks !== null && runwayWeeks <= T.runwayWeeks, weakProducts, noMaintenance };
}
