import { weeklyCosts, weeklyRevenue } from '../sim/economy.js';

export const liveProducts = (s) => s.products.filter((p) => !p.killed);
export const totalMrr = (s) => liveProducts(s).reduce((a, p) => a + (Number.isFinite(p.mrr) ? p.mrr : 0), 0);
export const totalCustomers = (s) => liveProducts(s).reduce((a, p) => a + (Number.isFinite(p.customers) ? p.customers : 0), 0);

// Weekly cash change from the sim's own revenue and cost functions.
export function weeklyNet(s) {
  try {
    const costs = Object.values(weeklyCosts(s)).reduce((a, v) => a + v, 0);
    const net = weeklyRevenue(s) - costs;
    if (Number.isFinite(net)) return net;
  } catch {
    // Fall through to the history estimate for states the economy module cannot read.
  }
  return historyNet(s);
}

function historyNet(s) {
  const hist = s.history ?? [];
  if (hist.length < 2) return null;
  const k = Math.min(4, hist.length - 1);
  const past = hist[hist.length - 1 - k];
  const net = (s.cash - past.cash) / Math.max(1, s.week - past.week);
  return Number.isFinite(net) ? net : null;
}
