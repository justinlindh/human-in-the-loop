import { B } from './balance.js';
import { weeklyRevenue, weeklyCosts } from './economy.js';
import { liveProducts } from './projects.js';
import { totalMrr, upkeepHealth } from './products.js';
import { paceOn } from './pace.js';
import { boxAnnualSales, boxProductAnnualSales, outOfStock } from './boxed.js';

// What a scheduled cash change is called: its own note, or a plain payment or income.
export const scheduledLabel = (payload) => payload.note ?? ((payload.effects?.cash ?? 0) < 0 ? 'Scheduled payment' : 'Scheduled income');

// Scheduled 'effects' entries with a top-level cash change, soonest first.
export const committed = (state) => (state.scheduled ?? [])
  .filter((x) => x.kind === 'effects' && x.payload?.effects?.cash)
  .map((x) => ({ week: x.week, cash: x.payload.effects.cash, label: scheduledLabel(x.payload) }))
  .sort((a, b) => a.week - b.week);

// Committed cash as [the week of net it lands with, cash]. An entry due at state.week + d lands during the
// (d + 1)th tick, which runs while state.week still equals its week.
const committedCash = (state) => committed(state).map((c) => [Math.max(1, c.week - state.week + 1), c.cash]);

// Whole weeks before cash goes below zero at this week's net plus the cash already scheduled to land, or null when
// it never does (or is below zero already). `committed` says whether a scheduled change shortened it. change: dollars a
// week to add to the net, for what the player is thinking of starting or stopping.
export function runway(state, change = 0) {
  const net = weeklyRevenue(state) - Object.values(weeklyCosts(state)).reduce((a, v) => a + v, 0) + change;
  if (state.cash < 0) return { weeks: null, net, committed: false };
  const plain = net < 0 ? Math.floor(state.cash / -net) : null;
  let cash = state.cash, at = 0, weeks = null;
  for (const [due, amount] of committedCash(state)) {
    // The weekly net alone runs the cash out before this change lands.
    if (net < 0 && at + Math.floor(cash / -net) + 1 < due) break;
    cash += net * (due - at) + amount; at = due;
    if (cash < 0) { weeks = Math.max(0, due - 1); break; }
  }
  if (weeks === null && cash >= 0 && net < 0) weeks = at + Math.floor(cash / -net);
  return { weeks, net, committed: weeks !== plain };
}

const lowRunway = (weeks) => weeks !== null && weeks <= B.needsYou.runwayWeeks;
// Whether the tray shows a cash line: the runway is low, or cash is already below zero.
export const cashWarning = (state) => state.cash < 0 || lowRunway(runway(state).weeks);

// What the NEEDS YOU tray warns about, read from state without changing it (ui never recomputes these):
// runwayWeeks: whole weeks before cash goes below zero at this week's net, counting cash already scheduled to
//   land (a loan repayment, a delayed saving); null while it never does, or when cash is already below zero;
// lowRunway: runwayWeeks at B.needsYou.runwayWeeks or fewer;
// redWeeksLeft: while cash is below zero, the losing weeks left before the run ends; otherwise null;
// weakProducts: live products under B.needsYou.health health that hold at least B.needsYou.revenueShare of
//   revenue, lowest health first, so a sick side product nobody pays for stays off the tray. A subscription
//   product's share is its MRR over total MRR; a boxed product's (its mrr is 0) is its trailing-year net sales
//   over every live boxed product's. With no revenue of its kind at all, every sick product counts;
// noMaintenance: live products need upkeep that automation doesn't cover, and nobody present is on maintenance;
// upkeepLosing: so much maintenance is missing that online products lose health this week. With B.pace off that is
//   any shortage;
// upkeepShort: with B.pace on, there are enough weak products (enoughWeak) while upkeep is losing and nobody is free
//   to help, or there were until a few weeks ago;
// smallWeak: how many online products are under B.needsYou.health health without being in weakProducts or in an outage;
// outOfStock: ids of live boxed products sold out with buyers still asking and no batch on the way;
// committed: cash still scheduled to land, [{ week, cash, label }], soonest first.
export function needsSignals(state) {
  const runwayWeeks = runway(state).weeks;
  const redWeeksLeft = state.cash < 0 ? Math.max(0, B.runwayLoseWeeks - state.lowCashWeeks) : null;
  const live = liveProducts(state);
  const someoneOn = state.staff.some((p) => p.mood !== 'away' && p.assignment?.type === 'maintenance');
  const noMaintenance = live.length > 0 && state.ops.maintenanceShortfall > 0 && !someoneOn;
  const upkeepLosing = live.length > 0 && upkeepHealth(state, state.ops.maintenanceShortfall) < 0;
  return {
    runwayWeeks, lowRunway: lowRunway(runwayWeeks), redWeeksLeft, weakProducts: weakProducts(state),
    noMaintenance, upkeepLosing, upkeepShort: upkeepShort(state),
    smallWeak: sickOnline(state).filter((w) => w.share < B.needsYou.revenueShare).length,
    outOfStock: outOfStock(state), committed: committed(state),
  };
}

// Live products under B.needsYou.health health with their share of revenue, lowest health first.
function sickProducts(state) {
  const mrr = totalMrr(state);
  const boxSales = boxAnnualSales(state);
  const share = (p) => {
    const [own, total] = p.boxed ? [boxProductAnnualSales(state, p), boxSales] : [p.mrr, mrr];
    return total > 0 ? own / total : 1;
  };
  return liveProducts(state)
    .filter((p) => p.health < B.needsYou.health)
    .map((p) => ({ productId: p.id, health: p.health, uptime: p.uptime, share: share(p) }))
    .sort((a, b) => a.health - b.health);
}
const weakProducts = (state) => sickProducts(state).filter((w) => w.share >= B.needsYou.revenueShare);

// The sick online products. One in an outage has the outage's row.
const sickOnline = (state) => {
  const online = new Set(liveProducts(state).filter((p) => !p.boxed && p.id !== state.outage?.productId).map((p) => p.id));
  return sickProducts(state).filter((w) => online.has(w.productId));
};

// Whether weak products matter enough for the maintenance warning: one is big enough by itself, or the online ones
// are together, or there are many of them.
export function enoughWeak(state) {
  const { weakCount, weakShare } = B.pace.chores;
  const sick = sickOnline(state);
  return weakProducts(state).length > 0 || sick.reduce((a, w) => a + w.share, 0) >= B.needsYou.revenueShare
    || sick.length >= Math.max(weakCount, weakShare * liveProducts(state).length);
}

// Whether the office found upkeep short (choresSystem) within the last B.pace.chores.solvedWeeks.
const upkeepShort = (state) => paceOn() && liveProducts(state).length > 0
  && state.week - (state.flags.upkeepShortWeek ?? -Infinity) < B.pace.chores.solvedWeeks;
