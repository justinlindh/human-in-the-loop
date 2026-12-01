import { B } from './balance.js';
import { weeklyRevenue, weeklyCosts } from './economy.js';
import { liveProducts } from './projects.js';
import { totalMrr } from './products.js';
import { boxAnnualSales, boxProductAnnualSales, outOfStock } from './boxed.js';

// What the NEEDS YOU tray warns about, read from state without changing it (ui never recomputes these):
// runwayWeeks: whole weeks of cash at this week's burn, or null while cash grows or is already below zero;
// lowRunway: runwayWeeks at B.needsYou.runwayWeeks or fewer;
// redWeeksLeft: while cash is below zero, the losing weeks left before the run ends; otherwise null;
// weakProducts: live products under B.needsYou.health health that hold at least B.needsYou.revenueShare of
//   revenue, lowest health first, so a sick side product nobody pays for stays off the tray. A subscription
//   product's share is its MRR over total MRR; a boxed product's (its mrr is 0) is its trailing-year net sales
//   over every live boxed product's. With no revenue of its kind at all, every sick product counts;
// noMaintenance: live products need upkeep that automation doesn't cover, and nobody present is on maintenance;
// outOfStock: ids of live boxed products sold out with buyers still asking and no batch on the way.
export function needsSignals(state) {
  const T = B.needsYou;
  const net = weeklyRevenue(state) - Object.values(weeklyCosts(state)).reduce((a, v) => a + v, 0);
  const runwayWeeks = state.cash >= 0 && net < 0 ? Math.floor(state.cash / -net) : null;
  const redWeeksLeft = state.cash < 0 ? Math.max(0, B.runwayLoseWeeks - state.lowCashWeeks) : null;
  const live = liveProducts(state);
  const mrr = totalMrr(state);
  const boxSales = boxAnnualSales(state);
  const share = (p) => {
    const [own, total] = p.boxed ? [boxProductAnnualSales(state, p), boxSales] : [p.mrr, mrr];
    return total > 0 ? own / total : 1;
  };
  const weakProducts = live
    .filter((p) => p.health < T.health)
    .map((p) => ({ productId: p.id, health: p.health, uptime: p.uptime, share: share(p) }))
    .filter((w) => w.share >= T.revenueShare)
    .sort((a, b) => a.health - b.health);
  const someoneOn = state.staff.some((p) => p.mood !== 'away' && p.assignment?.type === 'maintenance');
  const noMaintenance = live.length > 0 && state.ops.maintenanceShortfall > 0 && !someoneOn;
  return { runwayWeeks, lowRunway: runwayWeeks !== null && runwayWeeks <= T.runwayWeeks, redWeeksLeft, weakProducts, noMaintenance, outOfStock: outOfStock(state) };
}
