// Products that go long without an update lose extra customers. Also the parts of B.falling.enabled that the sums in
// other systems need.
import { B } from './balance.js';

export const fallingOn = () => B.falling.enabled;

// The fields a product and a project have for these rules, for whoever makes one.
export const fallingFields = () => (fallingOn() ? { falling: null, recent: [] } : {});
export const fixField = () => (fallingOn() ? { fix: null } : {});

// Weeks since a product's last launch or update, or since it was bought. In a save from before these rules, nothing
// counts as older than half a year in the week they came on.
export function weeksOld(state, p) {
  const released = state.flags.releasedWeek?.[p.id] ?? p.launchedWeek ?? 0;
  return state.week - Math.max(released, (state.flags.fadeFrom ?? -Infinity) - B.falling.savedAge);
}

// How many steps of the fade a product is in. renewed: asks what it would be with a new version out.
export function fadeSteps(state, p) {
  if (!fallingOn() || p.renewed) return 0;
  const { from, every } = B.falling.fade;
  const past = weeksOld(state, p) - from;
  return past < 0 ? 0 : 1 + Math.floor(past / every);
}

// The extra share of its customers an online product loses in a week, and the share of its sales a boxed one loses.
export const fadeChurn = (state, p) => Math.min(B.falling.fade.churnMost, fadeSteps(state, p) * B.falling.fade.churn);
export const fadeSales = (state, p) => Math.min(B.falling.fade.salesMost, fadeSteps(state, p) * B.falling.fade.sales);
