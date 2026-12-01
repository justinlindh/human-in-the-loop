import { B } from './balance.js';
import { weeklyRevenue, weeklyCosts } from './economy.js';
import { liveProducts } from './projects.js';

// What the NEEDS YOU tray warns about, read from state without changing it (ui never recomputes these):
// runwayWeeks: whole weeks of cash at this week's burn, or null while cash grows or is already below zero;
// lowRunway: runwayWeeks at B.needsYou.runwayWeeks or fewer;
// weakProducts: live products under B.needsYou.health health or B.needsYou.uptime uptime, lowest health first;
// noMaintenance: live products need upkeep that automation doesn't cover, and nobody present is on maintenance.
export function needsSignals(state) {
  const T = B.needsYou;
  const net = weeklyRevenue(state) - Object.values(weeklyCosts(state)).reduce((a, v) => a + v, 0);
  const runwayWeeks = state.cash >= 0 && net < 0 ? Math.floor(state.cash / -net) : null;
  const live = liveProducts(state);
  const weakProducts = live
    .map((p) => ({ productId: p.id, health: p.health, uptime: p.uptime, lowHealth: p.health < T.health, lowUptime: p.uptime < T.uptime }))
    .filter((w) => w.lowHealth || w.lowUptime)
    .sort((a, b) => a.health - b.health);
  const someoneOn = state.staff.some((p) => p.mood !== 'away' && p.assignment?.type === 'maintenance');
  const noMaintenance = live.length > 0 && state.ops.maintenanceShortfall > 0 && !someoneOn;
  return { runwayWeeks, lowRunway: runwayWeeks !== null && runwayWeeks <= T.runwayWeeks, weakProducts, noMaintenance };
}
