// Who a product is for (#3131): how well it fits them, and the campaign that runs for them at every release.
import { B } from './balance.js';
import { clamp, newId, sum } from './util.js';
import { findProduct, liveProducts, updatedStats } from './projects.js';
import { totalMrr } from './products.js';
import { CHANNELS } from '../data/channels.js';
import { periodChannel } from '../data/early-eras.js';
import { AUDIENCE_DATA } from '../data/audiences.js';

export const AUDIENCES = Object.keys(AUDIENCE_DATA);
export const isAudience = (id) => AUDIENCES.includes(id);

// The three asks of an audience and how many the target meets, or null for no such audience. target is a project, a
// product, or { category, angle } for one that isn't started. An ask that can't be known yet is null. An update's
// project counts as its product with the update in it.
export function audienceFit(state, target, audience) {
  if (!isAudience(audience)) return null;
  const { want, categories, angles, stat } = AUDIENCE_DATA[audience];
  const { category, angle } = target;
  const updated = target.kind === 'update' ? findProduct(state, target.productId) : null;
  const stats = updated ? updatedStats(updated, target) : target.stats;
  const firstOfKind = () => !liveProducts(state).some((p) => p.category === category && p.id !== target.id && p.id !== target.productId);
  const work = stats ? sum(Object.values(stats)) : 0;
  const need = B.audience.need[audience];
  // The small addition keeps a share that isn't exact in floating point from rounding down a whole percent.
  const have = work > 0 ? Math.floor(100 * stats[stat] / work + 1e-9) : null;
  const asks = [
    { key: 'kind', want, met: category ? (categories ? categories.includes(category) : firstOfKind()) : null },
    { key: 'approach', met: angle ? angles.includes(angle) : null },
    { key: 'strength', stat, have, need, met: have === null ? null : have >= need },
  ];
  return { met: asks.filter((a) => a.met).length, asks };
}

// The audience a target fits best, the first of them when two fit the same.
export const bestAudience = (state, target) => AUDIENCES.reduce((best, id) =>
  (audienceFit(state, target, id).met > audienceFit(state, target, best).met ? id : best));

// What the launch campaign of a product started today would be. cost is agreed then, and the launch charges it. hype
// and brand are totals, before the product's fit and the marketers.
export function audienceCampaign(state, audience) {
  const { cost, incomeWeeks, hypeWeeks, brandWeeks, hype, brand } = B.audience;
  return {
    name: periodChannel(state.era.id, CHANNELS[AUDIENCE_DATA[audience].channel]).name,
    cost: Math.max(cost, Math.round(incomeWeeks * totalMrr(state) * 12 / 52)),
    hypeWeeks, brandWeeks, hype: hype[audience], brand: brand[audience],
  };
}

const longest = () => Math.max(B.audience.hypeWeeks, B.audience.brandWeeks);

// A campaign builds the company's name only as far as its product works: the share of its brand it brings, 0 to 1.
function brandShare(product) {
  const [none, all] = B.audience.brandHealth;
  return clamp((product.health - none) / (all - none), 0, 1);
}

// What a running audience campaign brings this week for its product, before the marketers.
export function campaignWeek(c, product) {
  const { hypeWeeks, brandWeeks, hype, brand } = B.audience;
  const gone = longest() - c.weeksLeft;
  return {
    hype: gone < hypeWeeks ? c.strength * hype[c.audience] / hypeWeeks : 0,
    brand: gone < brandWeeks ? c.strength * brand[c.audience] / brandWeeks * (product ? brandShare(product) : 1) : 0,
  };
}

// The share of its brand a product's launch campaign is building now, 0 to 1, or null while none is running. An
// update's campaign isn't one: the launch campaign is the one as old as the product.
export function campaignBrandShare(state, product) {
  const gone = state.week - product.launchedWeek;
  const running = gone < B.audience.brandWeeks
    && state.campaigns.some((c) => c.audience && c.productId === product.id && longest() - c.weeksLeft === gone);
  return running ? brandShare(product) : null;
}

// Counts a released product's fit, saves it and starts its campaign: paid at a first launch, smaller and free at an
// update. price is what the project agreed when it started (audienceCost); without one a first launch is free too,
// since nobody was told a price.
export function releaseToAudience(state, product, { first, price = null }) {
  if (!B.audience.enabled) return;
  product.audience ??= bestAudience(state, product);
  const { audience } = product;
  const { met, asks } = audienceFit(state, product, audience);
  const { name } = audienceCampaign(state, audience);
  const cost = first ? price ?? 0 : 0;
  const ran = state.cash >= cost || cost === 0;
  // brought: the brand and hype the campaign has really added so far, before they fade (marketingSystem counts them).
  product.audienceFit = { met, asks, campaign: !ran ? 'noCash' : first ? 'ran' : 'update', name, cost, brought: ran ? { brand: 0, hype: 0 } : null };
  if (!ran) return;
  state.cash -= cost;
  const { campaign, update, hypeWeeks, brandWeeks } = B.audience;
  state.campaigns.push({
    id: newId(state, 'c'), channel: null, audience, name, strength: campaign[met] * (first ? 1 : update),
    productId: product.id, projectId: null, weeksLeft: Math.max(hypeWeeks, brandWeeks),
  });
}

// What a product's fit multiplies its appeal by; 1 for one whose fit has never been counted.
export const fitAppeal = (product) => (B.audience.enabled && product.audienceFit ? B.audience.sells[product.audienceFit.met] : 1);
