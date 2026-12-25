import { B } from './balance.js';
import { clamp, sum, newId } from './util.js';
import { registerAction, registerSystem } from './registry.js';
import { outputMult, staffMods, jobSkill } from './staff.js';
import { liveProducts, findProduct } from './projects.js';
import { CHANNELS } from '../data/channels.js';
import { periodChannel } from '../data/early-eras.js';
import { periodCopy } from '../data/period-content.js';
import { PRESS } from '../data/press.js';
import { modifierBonus } from './modifiers.js';
import { itemBonus } from './bonus.js';
import { lockedReason } from './unlocks.js';
import { eraAtLeast } from './eras.js';
import { totalMrr } from './products.js';
import { campaignWeek } from './audience.js';

// What a campaign costs now: its price, or for a fame campaign that many weeks of revenue if that is more.
export function campaignCost(state, channel) {
  const ch = CHANNELS[channel];
  if (!ch) return 0;
  const scaled = Math.round(((ch.mrrWeeks ?? 0) * totalMrr(state) * 12 / 52) / 10000) * 10000;
  return Math.max(ch.cost, scaled);
}

const marketers = (state) => state.staff.filter((p) => p.mood !== 'away' && p.assignment.type === 'marketing');

registerAction('runCampaign', (ctx, { channel, productId, projectId }) => {
  const { state } = ctx;
  const ch = CHANNELS[channel];
  if (!ch) return { ok: false, reason: 'Unknown channel' };
  if (B.audience.enabled) {
    if (!ch.fame) return { ok: false, reason: 'That runs by itself at launch now' };
    if (productId === null || productId === undefined || (projectId !== null && projectId !== undefined)) return { ok: false, reason: 'Pick a product' };
  }
  if (!periodChannel(state.era.id, ch)) return { ok: false, reason: 'This channel is not available in this era' };
  const locked = lockedReason(state, 'marketing');
  if (locked) return { ok: false, reason: locked };
  if (state.officeStage < ch.minStage) return { ok: false, reason: 'Needs a bigger office' };
  if (ch.era && !eraAtLeast(state, ch.era)) return { ok: false, reason: 'Arrives with the Consolidation era' };
  const hasProduct = productId !== null && productId !== undefined;
  const hasProject = projectId !== null && projectId !== undefined;
  if (hasProduct === hasProject) return { ok: false, reason: 'Pick a product or a project' };
  if (hasProduct) {
    const p = findProduct(state, productId);
    if (!p || p.killed) return { ok: false, reason: 'No such product' };
  } else if (!state.projects.some((j) => j.id === projectId && j.kind === 'new')) {
    return { ok: false, reason: 'No such project' };
  }
  const cost = campaignCost(state, channel);
  if (state.cash < cost) return { ok: false, reason: 'Not enough cash' };
  state.cash -= cost;
  if (ch.fame) state.fame = clamp((state.fame ?? 0) + ch.fame, 0, 100);
  state.campaigns.push({
    id: newId(state, 'c'), channel, audience: null, name: null, strength: null,
    productId: hasProduct ? productId : null, projectId: hasProject ? projectId : null, weeksLeft: ch.weeks,
  });
  ctx.emit({ type: 'toast', text: `${periodChannel(state.era.id, ch).name} is live.`, tone: 'info' });
  return { ok: true };
});

// How much someone on marketing gets done this week, by how good their ideas are.
const promoting = (state, p) => jobSkill(p, 'novelty') * outputMult(state, p) * staffMods(p).hype;

// What the marketers multiply a campaign's hype and brand by, and what automation multiplies its hype by.
function campaignMults(state) {
  const { base, perMarketer, most } = B.campaignTeam;
  return {
    marketerMult: Math.min(most, base + perMarketer * sum(marketers(state), (p) => promoting(state, p))),
    autoMult: (1 + B.autoMarketingHype * state.automation.marketing.level) * Math.max(0, 1 + modifierBonus(state, 'hype')),
  };
}

// What the marketers and automation make of a campaign's brand this week: (brand) -> brand. Every caller multiplies in
// this order, because another one changes the last digits, and with them a seeded game.
function brandMaker(state) {
  const { marketerMult } = campaignMults(state);
  const auto = 1 - B.autoMarketingBrandPenalty * state.automation.marketing.level;
  const brandGain = Math.max(1, ...marketers(state).map((p) => staffMods(p).brandGain));
  return (brand) => brand * marketerMult * auto * brandGain;
}

// The brand the running campaigns bring this week, before it fades.
export const campaignBrand = (state) => brandMaker(state)(sum(state.campaigns, (c) => weekOf(c, findProduct(state, c.productId)).brand));

// What a running campaign brings this week for its product (null while that is still being built), before the marketers.
const weekOf = (c, product) => (c.audience ? campaignWeek(c, product) : CHANNELS[c.channel]);

// The product the marketers work on each week, the newest without a campaign of its own, and the hype they add; null
// when every product has one. The campaign that comes with a release doesn't count as one.
export function marketersPush(state) {
  const covered = new Set(state.campaigns.filter((c) => !c.audience).map((c) => c.productId));
  const product = [...liveProducts(state)].reverse().find((p) => !covered.has(p.id));
  return product ? { product, hype: sum(marketers(state), (p) => B.marketerHypePerWeek * promoting(state, p)) } : null;
}

// The hype each live product gains in a week as things stand, by product id, before hype fades. running: the campaigns
// that keep the marketers off a product; the ones in their last week already leave it to them.
export function weeklyHype(state, running = state.campaigns) {
  const { marketerMult, autoMult } = campaignMults(state);
  const out = Object.fromEntries(liveProducts(state).map((p) => [p.id, 0]));
  for (const c of state.campaigns) if (c.productId in out) out[c.productId] += weekOf(c).hype * marketerMult * autoMult;
  const push = marketersPush({ ...state, campaigns: running });
  if (push) out[push.product.id] += push.hype;
  return out;
}

// What the press calls a product whose hype is far above its score: only one built on an AI model can be a wrapper.
export const hypeJab = (product) => (product.model ? 'just a wrapper' : 'all hype, no product');

// The part of a gain that fits under 100, where brand and hype end.
const under100 = (now, gain) => Math.max(0, Math.min(gain, 100 - now));

export function marketingSystem(ctx) {
  const { state } = ctx;
  const { marketerMult, autoMult } = campaignMults(state);
  const asBrand = brandMaker(state);

  for (const c of state.campaigns) {
    const product = c.productId ? findProduct(state, c.productId) : null;
    const week = weekOf(c, product);
    const project = c.projectId ? state.projects.find((j) => j.id === c.projectId) : null;
    if ((product && product.killed) || (!product && !project)) {
      c.weeksLeft = 0;
      // Nobody started an audience campaign by hand, so it ends without a word.
      if (!c.audience) ctx.emit({ type: 'toast', text: `${CHANNELS[c.channel].name} stopped: ${product ? `${product.name} was sunset` : 'its project is gone'}.`, tone: 'info' });
      continue;
    }
    const gain = week.hype * marketerMult * autoMult;
    const brand = asBrand(week.brand);
    // The campaign of the latest release is the last one in the list; an older one still running brings its share unrecorded.
    const brought = c.audience && state.campaigns.filter((x) => x.audience && x.productId === c.productId).at(-1) === c ? product?.audienceFit?.brought : null;
    if (brought) {
      brought.brand += under100(state.brand, brand);
      brought.hype += under100(product.hype, gain);
    }
    if (product) product.hype += gain;
    else project.bankedHype = Math.min(100, project.bankedHype + gain);
    state.brand += brand;
    c.weeksLeft--;
  }
  state.campaigns = state.campaigns.filter((c) => c.weeksLeft > 0);

  const live = liveProducts(state);
  const push = marketersPush(state);
  if (push) push.product.hype += push.hype;

  const steady = sum(state.staff.filter((p) => p.mood !== 'away'), (p) => staffMods(p).brandPerWeek);
  // Brand fades faster the higher it is, so steady marketing settles instead of pinning at 100.
  const decay = (B.brandDecay + B.brandDecayRate * state.brand) * Math.max(0, 1 + itemBonus(state, 'brandDecay'));
  state.brand = clamp(state.brand - decay + modifierBonus(state, 'brandPerWeek') + steady, 0, 100);
  // Fame fades slowly unless something keeps it up.
  state.fame = Math.max(0, (state.fame ?? 0) - B.fameDecay);
  for (const p of live) {
    p.hype = clamp(p.hype * (1 - B.hypeDecay), 0, 100);
    if (!p.wrapperHit && p.hype / 10 > p.score + B.wrapperGap) {
      p.wrapperHit = true;
      state.brand = Math.max(0, state.brand - B.wrapperBrandHit);
      const outlet = periodCopy(state, 'press', PRESS.find((o) => o.id === 'vergence')).name;
      ctx.emit({ type: 'toast', text: `${outlet} calls ${p.name} '${hypeJab(p)}'`, tone: 'bad' });
    }
  }
}

registerSystem('marketing', marketingSystem, 45);
