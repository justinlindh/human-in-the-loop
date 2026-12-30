import { addToRecord } from './record.js';
import { B } from './balance.js';
import { clamp, sum, calendarDate, marketWeek, marketYear } from './util.js';
import { dotcomAcquisition } from './dotcom.js';
import { itemBonus } from './bonus.js';
import { registerAction, registerSystem } from './registry.js';
import { outputMult, defaultAssignment, jobSkill, goodSkill } from './staff.js';
import { trendMods, liveProducts, findProduct } from './projects.js';
import { comboFit } from '../data/combos.js';
import { CATEGORIES } from '../data/categories.js';
import { MODELS } from '../data/models.js';
import { OFFICE_STAGES } from '../data/office.js';
import { modifierBonus } from './modifiers.js';
import { perk } from './bonus.js';
import { staffMods } from './staff.js';
import { currentEra, eraAtLeast } from './eras.js';
import { autoArrange, spentOn } from './office.js';
import { rivalPressure } from './ladder.js';
import { purposeLift } from './purpose.js';
import { outageProductGone } from './incidents.js';
import { backToLead } from './squads.js';
import { ageInstalls, installedCustomers, sellBoxes } from './boxed.js';
import { addDeal, flushDeals } from './deals.js';
import { clearSoldDesks } from './left-behind.js';
import { fitAppeal } from './audience.js';
import { ageing, categoryPrice, paceOn, relaunchLeft, upkeepOf } from './pace.js';
import { fadeChurn, fadeSales } from './fade.js';

// Addressable customers in a category right now: the AI market grows toward full size over the early years.
export function marketSize(state, category) {
  const adoption = Math.min(1, B.adoptionStart + B.adoptionPerYear * marketWeek(state) / 52);
  return CATEGORIES[category].tam * B.marketScale * adoption;
}

export function productAppeal(state, product) {
  const cat = CATEGORIES[product.category];
  const model = product.model ? MODELS[product.model] : null;
  const trust = model ? model.trust : B.noModelTrust;
  let appeal = Math.max(0, product.score) ** B.appealExp
    * comboFit(product.category, product.angle) * trendMods(state, product.category, product.angle)
    * (1 + state.brand / 100) * (1 + product.novelty * B.noveltyAppealPer) * (0.7 + 0.3 * trust) * product.uptime
    * B.appealScale * (B.sizeAppeal[product.size] ?? 1)
    * (1 + B.marketingAppeal * Math.min(B.teamCounted, sum(onAssignment(state, 'marketing'), (p) => outputMult(state, p) * goodSkill(p, 'novelty'))));
  if (cat.compliance && model && !model.complianceOk) appeal *= B.enterpriseComplianceMult;
  appeal *= fitAppeal(product) * (1 + relaunchLeft(state, product) * (product.relaunch?.pull ?? 0));
  // In the Plateau everyone has the same AI, so polish and a trusted brand are what set a product apart.
  if (eraAtLeast(state, 'plateau')) {
    const total = product.stats.features + product.stats.polish + product.stats.reliability + product.stats.novelty;
    appeal *= 1 + B.plateauPolishAppeal * (total > 0 ? product.stats.polish / total : 0) + B.plateauBrandAppeal * state.brand / 100
      + B.purposeAppeal * purposeLift(state);
  }
  return appeal;
}

// Competitive pressure in a product's category, excluding the product itself. rival is the founder rival's part of
// incumbent.
export function competition(state, product, appeal = productAppeal(state, product)) {
  const yearIndex = marketYear(state);
  const c = state.market.categories[product.category];
  // Incumbents and clones bolt AI onto their products as the eras turn, which raises the bar for everyone.
  const era = B.eraCompetition[currentEra(state).id] ?? 1;
  const pull = rivalPressure(state, product.category);
  const incumbent = (c.incumbentStrength * (1 + B.incumbentStrengthGrowth * yearIndex) + pull) * era;
  const clones = c.clones * B.cloneStrength * (1 + 0.2 * yearIndex) * era;
  const ownOthers = sum(liveProducts(state).filter((p) => p.id !== product.id && p.category === product.category), (p) => productAppeal(state, p));
  return { appeal, incumbent, rival: pull * era, clones, ownOthers, total: appeal + incumbent + clones + ownOthers };
}

export function categoryShare(state, product) {
  const c = competition(state, product);
  return c.total > 0 ? { mine: c.appeal / c.total, incumbent: c.incumbent / c.total } : { mine: 0, incumbent: 1 };
}

export const totalMrr = (state) => sum(liveProducts(state), (p) => p.mrr);

const onAssignment = (state, type) => state.staff.filter((p) => p.mood !== 'away' && p.assignment.type === type);

// The share of a needed amount that is missing, 0 to 1.
export const shortOf = (have, need) => (need > 0 ? clamp(1 - have / need, 0, 1) : 0);

// The support hours someone would put in a week on that job.
export const supportHours = (state, p) => B.supportHoursPerPerson * jobSkill(p, 'polish') * outputMult(state, p) * staffMods(p).supportHours;

// Support hours the customers need a week, the hours each person on support puts in, and everything available.
export function supportLoad(state) {
  const need = sum(liveProducts(state), installedCustomers) * B.supportHoursPerCustomer;
  const supporters = onAssignment(state, 'support').map((p) => [p, supportHours(state, p)]);
  const peopleHours = sum(supporters, ([, h]) => h);
  return { need, supporters, peopleHours, have: peopleHours + state.automation.support.level * B.autoSupportHours };
}

// The maintenance capacity the live products need a week.
export const maintenanceNeed = (state) => sum(liveProducts(state), (p) => upkeepOf(installedCustomers(p)))
  * Math.max(0, 1 + perk(state, 'maintenanceNeed'));

// How much someone closes: the seller's strength this week, by how well they build a case.
const closing = (state, p) => staffMods(p).salesBoost * outputMult(state, p) * jobSkill(p, 'features');

// How big the company is by its monthly revenue, 0 to 1, for what size costs it (B.companySize). `added` is monthly
// revenue it doesn't have yet.
export const fullSize = (state, added = 0) => clamp((totalMrr(state) + added - B.companySize.from) / B.companySize.span, 0, 1);

// The part of that size that counts now. A company saved before size cost anything grows into the rule from the week it
// was loaded, flags.sizeEaseWeek; one founded with the rule has no such week.
const companySize = (state) => fullSize(state)
  * ('sizeEaseWeek' in state.flags ? clamp((state.week - state.flags.sizeEaseWeek) / B.companySize.easeWeeks, 0, 1) : 1);

// Who is selling, and what they, the support team and the company's size do for every product: the boost to the join
// rate, what an online product's price and the loss to unanswered support are multiplied by, and the career paths'
// multipliers on joining and leaving.
export function salesForce(state, size = companySize(state)) {
  const sellers = onAssignment(state, 'sales');
  const peopleBoost = B.salesCloseBoostPerPerson * Math.min(B.teamCounted, sum(sellers, (p) => closing(state, p)));
  const sizeOff = B.companySize.price * size;
  const salesAdd = B.salesPriceLift * Math.min(B.teamCounted, sum(sellers, (p) => staffMods(p).salesBoost * outputMult(state, p) * goodSkill(p, 'features')));
  return {
    sellers, peopleBoost, sizeOff, salesAdd, priceLift: (1 - sizeOff) * (1 + salesAdd), supportLoss: 1 + B.companySize.support * size, salesBoost: peopleBoost + B.autoSalesBoost * state.automation.sales.level,
    pathAcquisition: Math.max(1, ...sellers.map((p) => staffMods(p).acquisition)),
    pathChurn: Math.min(1, ...onAssignment(state, 'support').map((p) => staffMods(p).churn)),
  };
}

// What one customer of an online product pays a month at this company, with these salespeople behind it.
export const customerPays = (p, force) => categoryPrice(p.category) * force.priceLift;

// The same for any category, for the player: { base, pays, sizeOff, salesAdd }. base is the category's price, pays what
// a customer pays now, sizeOff the share a big company's size takes off and salesAdd the share good salespeople add.
export function customerPrice(state, category) {
  const { sizeOff, salesAdd, priceLift } = salesForce(state), base = categoryPrice(category);
  return { base, pays: base * priceLift, sizeOff, salesAdd };
}

// The customers a product would hold if everyone who prefers it had already come.
export function targetCustomers(state, p, c = competition(state, p)) {
  return c.total > 0 ? marketSize(state, p.category) * c.appeal / c.total : 0;
}

// How many more customers the product would hold without the founder rival.
export const takenByRival = (state, p, c = competition(state, p)) =>
  (c.rival > 0 ? targetCustomers(state, p, { ...c, total: c.total - c.rival }) - targetCustomers(state, p, c) : 0);

// The share of the people it could still win that join in a week.
export const joinRate = (state, p, force) => (B.acquisitionRate + B.hypeAcquisition * p.hype + force.salesBoost) * (1 + state.brand / 200)
  * Math.max(0, 1 + modifierBonus(state, 'acquisition')) * force.pathAcquisition * dotcomAcquisition(state) * (1 + B.pace.renewal.launchJoin * relaunchLeft(state, p))
  * (p.boxed || state.era.id !== 'dotcom' ? 1 : 1 + itemBonus(state, 'bannerAcquisition'));

// The second launch a renewal of this product gets if it comes out this week: { until, pull }.
export function relaunchFor(state, p) {
  const { launchWeeks, launchPull, launchScore: [none, all], launchShare } = B.pace.renewal;
  const share = installedCustomers(p) / Math.max(1, marketSize(state, p.category));
  return { until: state.week + launchWeeks, pull: launchPull * clamp((p.score - none) / (all - none), 0, 1) * clamp(1 - share / launchShare, 0, 1) };
}

// Copies of a boxed product buyers ask for in a week.
export const boxDemand = (state, p, target, rate) => Math.max(0, target - p.boxed.installed) * Math.min(1, rate) * (1 + itemBonus(state, 'retailDemand'))
  * Math.max(0, 1 + modifierBonus(state, 'boxDemand')) * (1 - fadeSales(state, p));

// The share of a product's customers that leave in a week, with its service down or up.
export const churnRate = (state, p, force, down = false) => Math.max(B.minChurn, B.baseChurn - B.churnBrandRelief * state.brand
  + (p.hype / 10 > p.score + B.wrapperGap ? B.wrapperChurn : 0)
  + state.ops.supportShortfall * B.supportShortfallChurn * force.supportLoss
  + (1 - Math.min(10, p.novelty) / 10) * B.staleChurn
  + (down ? B.outageChurn : 0)) * Math.max(0, 1 + modifierBonus(state, 'churn')) * force.pathChurn
  * (1 - B.fameChurnRelief * (state.fame ?? 0) / 100) + fadeChurn(state, p);

// What a week does to an online product's customers: how many it holds once the new ones have joined, and how many
// of those stay.
export function onlineWeek(state, p, target, force) {
  const reached = p.customers < target
    ? Math.min(marketSize(state, p.category), p.customers + (target - p.customers) * Math.min(1, joinRate(state, p, force))) : p.customers;
  return { reached, kept: Math.max(0, Math.floor(reached * (1 - churnRate(state, p, force, state.outage?.productId === p.id)))) };
}

// The uptime a product runs at with this health, outages aside.
export function uptimeAt(state, health) {
  const floor = Math.min(0.9, B.uptimeFloor + perk(state, 'uptimeFloor'));
  return floor + (1 - floor) * health / 100;
}

// How often a product fails, as the player reads it: { days, amount, often, words }. days: whole days a week, 0
// under one day. amount: '3 days', '8 hours', 'now and then' (boxed, under a day) or 'never'. often: the same with
// 'a week'. words: 'broken 3 days a week', or 'crashes 3 days a week' for a boxed product. Outages aside. health:
// asks about another health than the one it has, such as after a patch.
export function brokenTime(state, product, health = product.health) {
  // Rounded first, so a half day that isn't exact in floating point still rounds down.
  const time = Math.round((1 - uptimeAt(state, health)) * 7 * 1e6) / 1e6;
  const hours = Math.round(time * 24);
  const never = time * 24 < 1;
  const days = hours >= 24 ? Math.max(1, Math.ceil(time - 0.5)) : 0;
  const count = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const rarely = !never && !days && !!product.boxed;
  const amount = never ? 'never' : days ? count(days, 'day') : rarely ? 'now and then' : count(hours, 'hour');
  const often = never || rarely ? amount : `${amount} a week`;
  const words = product.boxed ? (never ? 'never crashes' : `crashes ${often}`) : never ? 'never broken' : `broken ${often}`;
  return { days, amount, often, words };
}

// The health a product loses in a week with this share of its maintenance missing.
export const upkeepWear = (state, shortfall) => B.healthDecay * Math.max(0, 1 + perk(state, 'healthDecay')) * shortfall;

// What a week does to an online product's health at that share: with B.pace on it recovers by the share that is
// covered while it wears by the share that is missing, else it recovers only when nothing is missing.
export function upkeepHealth(state, shortfall) {
  const recovery = paceOn() ? B.pace.healthRecovery * (1 - shortfall) : shortfall > 0 ? 0 : B.healthRecovery;
  return recovery - upkeepWear(state, shortfall);
}

export function productsSystem(ctx) {
  const { state } = ctx;
  const live = liveProducts(state);

  const support = supportLoad(state);
  // Tickets people handled this week, shared by the hours each put in.
  const handled = Math.min(support.need, support.have) * (support.have > 0 ? support.peopleHours / support.have : 0);
  for (const [p, h] of support.supporters) if (support.peopleHours > 0) addToRecord(state, p, 'tickets', (handled * h / support.peopleHours) / B.recordTicketHours);
  state.ops.supportShortfall = shortOf(support.have, support.need);

  const shortfall = shortOf(state.ops.maintenanceCapacity, maintenanceNeed(state));
  state.ops.maintenanceShortfall = shortfall;

  const force = salesForce(state);
  const { sellers, peopleBoost, salesBoost } = force;
  let soldCustomers = 0;
  let soldMrr = 0;
  const wear = upkeepWear(state, shortfall);
  const change = upkeepHealth(state, shortfall);

  // Targets use this week's appeal for every product before any customers move.
  const targets = live.map((p) => targetCustomers(state, p));

  live.forEach((p, i) => {
    const target = targets[i];
    const { reached, kept } = onlineWeek(state, p, target, force);
    if (p.boxed) {
      sellBoxes(ctx, p, state.outage?.productId === p.id ? 0 : boxDemand(state, p, target, joinRate(state, p, force)));
      ageInstalls(p);
    } else if (p.customers < target) {
      const rate = joinRate(state, p, force);
      const before = p.customers;
      p.customers = reached;
      // The salespeople's share of this week's new customers.
      const share = rate > 0 ? (peopleBoost * (1 + state.brand / 200)) / ((B.acquisitionRate + B.hypeAcquisition * p.hype + salesBoost) * (1 + state.brand / 200)) : 0;
      const won = (p.customers - before) * share;
      soldCustomers += won;
      soldMrr += won * customerPays(p, force);
      addDeal(ctx, p, won, won * customerPays(p, force), sellers);
    }
    const inOutage = state.outage?.productId === p.id;
    if (inOutage && state.outage.cost) state.outage.cost.customers += Math.max(0, Math.floor(p.customers * (1 - churnRate(state, p, force))) - kept);
    p.customers = p.boxed ? 0 : kept;

    if (p.boxed) p.health -= wear;
    else if (change < 0) p.health += change;
    else p.health = Math.min(p.baseHealth, p.health + change);
    if (p.migrationDueWeek !== null && state.week > p.migrationDueWeek) p.health -= B.missedMigrationHealth;
    p.health = clamp(p.health, 0, 100);
    p.uptime = inOutage ? 0 : uptimeAt(state, p.health);

    p.novelty = Math.max(0, p.novelty - ageing(shortfall));
    p.mrr = p.customers * customerPays(p, force);
  });
  const weight = sum(sellers, (p) => closing(state, p));
  for (const p of sellers) {
    if (weight <= 0) break;
    const part = closing(state, p) / weight;
    addToRecord(state, p, 'salesMrr', soldMrr * part);
    addToRecord(state, p, 'deals', (soldCustomers * part) / B.recordCustomersPerDeal);
  }
  flushDeals(ctx);
  state.stats.peakMrr = Math.max(state.stats.peakMrr, totalMrr(state));
}

registerSystem('products', productsSystem, 40);

registerAction('killProduct', (ctx, { productId }) => {
  const p = findProduct(ctx.state, productId);
  if (!p || p.killed) return { ok: false, reason: 'No such product' };
  sunsetProduct(ctx, p);
  return { ok: true };
});

// Sunsets a live product: zeroes it, hurts its builders, and cancels its update and migration work.
export function sunsetProduct(ctx, p, { quiet = false } = {}) {
  const { state } = ctx;
  Object.assign(p, { killed: true, customers: 0, mrr: 0, launchNote: false });
  if (p.boxed) {
    p.boxed.withdrawn += p.boxed.stock + sum(p.boxed.deliveries, (d) => d.units);
    Object.assign(p.boxed, { stock: 0, stockCost: 0, deliveries: [], weeklyNet: 0 });
  }
  for (const s of state.staff) {
    const builder = (s.role === 'engineer' || s.role === 'designer') && s.hiredWeek <= p.launchedWeek;
    if (builder) s.meaning = Math.max(0, s.meaning - 10);
  }
  if (state.outage?.productId === p.id) outageProductGone(ctx);
  p.ownerId = null;
  const cancelled = state.projects.filter((j) => j.productId === p.id);
  if (cancelled.length) {
    const ids = new Set(cancelled.map((j) => j.id));
    for (const s of state.staff) if (s.assignment.type === 'project' && ids.has(s.assignment.targetId) && !backToLead(state, s)) s.assignment = defaultAssignment(s);
    state.projects = state.projects.filter((j) => !ids.has(j.id));
  }
  if (quiet) return cancelled;
  ctx.emit({ type: 'toast', text: `${p.name} has been sunset. A moment of silence in #general.`, tone: 'info' });
  if (cancelled.length) ctx.emit({ type: 'toast', text: `Cancelled work on ${p.name}: ${cancelled.map((j) => j.name).join(', ')}.`, tone: 'info' });
  return cancelled;
}

// An office stage with this company's own price and gate, or undefined past the last one.
export function officeStage(state, index) {
  const { early, ...stage } = OFFICE_STAGES[index] ?? {};
  if (!stage.id) return undefined;
  return state.founding?.earlyOffices ? { ...stage, ...early } : stage;
}

// Why the company cannot move into a stage yet, or null. Stage gates spread the office across the run.
// stage is an office stage index, a stage, or an HQ expansion step.
export function officeGateReason(state, stage) {
  const index = typeof stage === 'number' ? stage : OFFICE_STAGES.indexOf(stage);
  const g = (index < 0 ? stage : officeStage(state, index))?.gate ?? {};
  // The date in the HUD's own form, "2021 · Q3 · Wk 32".
  const dateLabel = (week) => { const d = calendarDate(state, week); return `${d.year} · Q${d.quarter} · Wk ${d.week}`; };
  if (g.week && state.week < g.week) return state.founding?.startEra ? `Available after ${g.week} company weeks` : `Available from ${dateLabel(g.week)}`;
  if (g.launches && state.stats.launches < g.launches) return `Needs ${g.launches} launches`;
  if (g.liveProducts && liveProducts(state).length < g.liveProducts) return `Needs ${g.liveProducts} live products`;
  if (g.staff && state.staff.length < g.staff) return `Needs ${g.staff} people`;
  if (g.brand && state.brand < g.brand) return `Needs brand ${g.brand}`;
  // Revenue, or from orCashWeek on, enough savings to carry the move instead.
  const savings = g.orCash && state.week >= (g.orCashWeek ?? 0) && state.cash >= g.orCash;
  if (g.mrr && totalMrr(state) < g.mrr && !savings) {
    const need = `Needs $${g.mrr.toLocaleString('en-US')} monthly income`;
    const when = state.founding?.startEra ? `company week ${g.orCashWeek ?? 0}` : dateLabel(g.orCashWeek ?? 0);
    return g.orCash ? `${need}, or $${g.orCash.toLocaleString('en-US')} in the bank from ${when}` : need;
  }
  return null;
}

// At the last stage, upgradeOffice buys the next expansion step instead: more room, more desks, more rent.
export function expandOffice(ctx) {
  const { state } = ctx;
  const st = OFFICE_STAGES[state.officeStage];
  const step = st.expansions?.[state.office.expansion ?? 0];
  if (!step) return { ok: false, reason: 'Already at the biggest office' };
  const blocked = officeGateReason(state, step);
  if (blocked) return { ok: false, reason: blocked };
  if (state.cash < step.upgradeCost) return { ok: false, reason: 'Not enough cash' };
  state.cash -= step.upgradeCost;
  state.office.expansion = step.step;
  state.flags.officeMovedWeek = state.week;
  ctx.emit({ type: 'officeUpgrade', stage: state.officeStage, expansion: step.step });
  ctx.emit({ type: 'toast', text: `The ${step.name} is open. Room for ${B.expansionDeskStep} more desks.`, tone: 'good' });
  return { ok: true };
}

registerAction('upgradeOffice', (ctx) => {
  const { state } = ctx;
  const next = officeStage(state, state.officeStage + 1);
  if (!next) return expandOffice(ctx);
  const blocked = officeGateReason(state, next);
  if (blocked) return { ok: false, reason: blocked };
  if (state.cash < next.upgradeCost) return { ok: false, reason: 'Not enough cash' };
  state.cash -= next.upgradeCost;
  state.officeStage++;
  // The movers put everything somewhere sensible; anything that does not fit is refunded in full.
  const { placed, left } = autoArrange(state.officeStage, state.office.placed);
  for (const p of left) state.cash += spentOn(p);
  // Lingering props belong to the old layout, so they stay behind.
  state.office = { stage: state.officeStage, placed, expansion: 0, props: [] };
  clearSoldDesks(state);
  state.flags.officeMovedWeek = state.week;
  ctx.emit({ type: 'officeUpgrade', stage: state.officeStage });
  ctx.emit({ type: 'toast', text: `Welcome to the ${next.name}! The movers put everything somewhere. Rearrange as you like.`, tone: 'good' });
  return { ok: true };
});
