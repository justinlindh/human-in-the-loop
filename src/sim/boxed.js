import { B } from './balance.js';
import { itemBonus } from './bonus.js';
import { registerAction } from './registry.js';
import { raiseDecision } from './events.js';
import { PREINTERNET_EVENTS, PREINTERNET_CHAT, clearanceText } from '../data/preinternet.js';
import { emitChat } from './chat.js';
import { bumpDebt } from './debt.js';
import { chapterStart } from './util.js';
import { addBoxDeal } from './deals.js';
import { noteOpsOrder } from './office-log.js';

// Physical installations are never subscription customers. Inventory survives every era transition.
export const newInventory = () => ({
  stock: 0, stockCost: 0, installed: 0, deliveries: [], unitsOrdered: 0, unitsSold: 0, returns: 0,
  returnUnits: 0, salesHistory: [], grossSales: 0, retailerFees: 0, refunds: 0, manufacturingCost: 0,
  patchCost: 0, patches: 0, patchedVersion: 1, weeklyNet: 0, salesWeek: null,
  delivered: 0, buybackCost: 0, withdrawn: 0, buybackWeek: null, returnsSettled: false, master: null,
  upgradeCarry: 0, unmet: 0, soldOutWeek: null,
});

// A boxed product waiting on its first order: nothing in stock, nothing delivered, nothing on the way.
export const awaitingFirstOrder = (p) => !!p.boxed && !p.boxed.stock && !p.boxed.delivered && !p.boxed.deliveries.length;

// The launch event for a new product or version: boxed when it sells from stock, orderPending while it waits on
// its first order (the launch card then offers the order buttons). An update passes the score and the audience's fit
// from before it shipped, and never has a card; announceLaunch (launch-note.js) decides the card for a new product.
export const launchEvent = (p, { prevScore = null, prevAudienceFit = null, card = false } = {}) =>
  ({ type: 'launch', productId: p.id, boxed: !!p.boxed, orderPending: awaitingFirstOrder(p), prevScore, scoreReason: p.scoreReason, card, prevAudienceFit });

// Live boxed products sold out with buyers still asking and nothing on the way (NEEDS YOU lists them).
export const outOfStock = (state) => state.products
  .filter(isOutOfStock).map((p) => p.id);
// Had a delivery, no stock now, nothing on the way, and last week's demand above copies sold.
function isOutOfStock(p) {
  const inv = p.boxed;
  return liveBox(p) && inv.delivered > 0 && !inv.stock && !inv.deliveries.length && !!inv.unmet;
}

// The gold master under the verify_masters policy, at a boxed launch: verify when it is on and affordable, else
// ship on the deadline.
export function applyMaster(ctx, p) {
  const { state } = ctx;
  if (state.policies.verify_masters && state.cash >= B.preinternet.verifyCost) {
    p.boxed.master = 'verify';
    state.cash -= B.preinternet.verifyCost;
    p.stats.reliability += B.preinternet.verifyReliability;
    p.baseHealth = Math.min(100, p.baseHealth + B.preinternet.verifyReliability);
    p.health = Math.min(p.baseHealth, p.health + B.preinternet.verifyReliability);
  } else {
    p.boxed.master = 'rush';
    state.cash += B.preinternet.rushCash;
    bumpDebt(state, B.preinternet.rushDebt);
  }
}

// When the player has not ordered: the smallest batch after firstOrderWeeks from launch, or after soldOutWeeks
// sold out, with one Yak line: an important one naming the cost when it had sold out. A batch the company cannot afford waits for a later week.
export function boxedStep(ctx) {
  const { state } = ctx;
  const out = outOfStock(state);
  for (const p of state.products.filter(liveBox)) {
    const firstDue = awaitingFirstOrder(p) && state.week - p.launchedWeek >= B.preinternet.firstOrderWeeks;
    const reorderDue = out.includes(p.id) && state.week - p.boxed.soldOutWeek >= B.preinternet.soldOutWeeks;
    if (!firstDue && !reorderDue) continue;
    if (!orderBatch(ctx, { productId: p.id, units: B.preinternet.batches[0] }, { quiet: true }).ok) continue;
    const { units, cost } = p.boxed.deliveries.at(-1);
    const copies = units.toLocaleString('en-US');
    noteOpsOrder(state, p, { units, cost }, reorderDue);
    emitChat(ctx, { channel: 'general', from: '@officebot', important: reorderDue,
      text: reorderDue ? `${p.name} sold out, so ops ordered ${copies} more copies for $${cost.toLocaleString('en-US')}.` : `Ops ordered ${copies} copies of ${p.name}.` });
  }
}

// The upgrade cycle: each week one installed copy in B.preinternet.upgradeWeeks ages out, and its owner is
// back in the market for the new version (retail demand is the market's target less the installed base).
// Fractions carry over, so the count stays whole and a small base still turns over.
function aging(inv, installed) {
  const carry = (inv.upgradeCarry ?? 0) + installed / B.preinternet.upgradeWeeks;
  return { carry, aged: Math.min(installed, Math.floor(carry)) };
}
export function ageInstalls(p) {
  const inv = p.boxed;
  const { carry, aged } = aging(inv, inv.installed);
  inv.installed -= aged;
  inv.upgradeCarry = carry - aged;
  return aged;
}

// What one more copy sold brings in once it is made and the retailer has its share.
export const copyBrings = () => B.preinternet.price * (1 - B.preinternet.retailerShare) - B.preinternet.unitCost;

export const installedCustomers =(p) => p.customers + (p.boxed?.installed ?? 0);
export const boxRevenue = (state) => state.products.reduce((n, p) => n + (p.boxed && !p.killed
  && (p.boxed.salesWeek === state.week || p.boxed.salesWeek === state.week - 1) ? p.boxed.weeklyNet : 0), 0);
const liveBox = (p) => !!p?.boxed && !p.killed;

// One boxed product's realized net sales over a trailing year.
export const boxProductAnnualSales = (state, p) => (p.boxed?.salesHistory ?? [])
  .filter((sale) => sale.week >= state.week - B.preinternet.valuationWeeks && sale.week <= state.week)
  .reduce((n, sale) => n + sale.net, 0);

// Value realized net sales over a trailing year, without treating installations as subscribers.
export const boxAnnualSales = (state) => state.products.filter(liveBox).reduce((total, p) => total + boxProductAnnualSales(state, p), 0);

export function batchQuote(state, p, requested) {
  const reason = !liveBox(p) ? 'No live boxed product' : !B.preinternet.batches.includes(requested) ? 'Choose a listed batch size'
    : null;
  if (reason) return { reason, units: 0, cost: 0 };
  const units = Math.floor(requested * (state.flags.preinternet?.cdCredit ? 1 + B.preinternet.cdCapacity : 1));
  const cost = Math.round(units * B.preinternet.unitCost * (1 - itemBonus(state, 'batchRelief')));
  return { units, cost, reason: p.boxed.deliveries.length ? 'A batch is already on its way' : state.cash < cost ? 'Not enough cash' : null };
}

export function patchQuote(state, p) {
  const cost = Math.min(B.preinternet.patchCap, (p?.boxed?.installed ?? 0) * B.preinternet.patchPerCustomer);
  const reason = !liveBox(p) ? 'No live boxed product' : !p.boxed.installed ? 'No installed customers'
    : p.health >= p.baseHealth && Math.max(1, p.boxed.patchedVersion ?? 1) >= p.version ? 'Installed copies are already patched'
      : state.cash < cost ? 'Not enough cash' : null;
  return { cost, reason };
}

// The orderBatch action. quiet: no toast (the team's own order, which posts its own Yak line).
function orderBatch(ctx, { productId, units }, { quiet = false } = {}) {
  const { state } = ctx, p = state.products.find((x) => x.id === productId);
  const quote = batchQuote(state, p, units);
  if (quote.reason) return { ok: false, reason: quote.reason };
  state.cash -= quote.cost;
  p.boxed.deliveries.push({ units: quote.units, cost: quote.cost, dueWeek: state.week + B.preinternet.leadWeeks });
  p.boxed.unitsOrdered += quote.units;
  p.boxed.manufacturingCost += quote.cost;
  if (state.flags.preinternet?.cdCredit) state.flags.preinternet.cdCredit = false;
  p.boxed.soldOutWeek = null;
  if (!quiet) ctx.emit({ type: 'toast', tone: 'info', text: `${p.name}: ${quote.units} copies ordered. Delivery in ${B.preinternet.leadWeeks} playable weeks.` });
  return { ok: true };
}
registerAction('orderBatch', (ctx, payload) => orderBatch(ctx, payload));

registerAction('mailPatch', (ctx, { productId }) => {
  const { state } = ctx, p = state.products.find((x) => x.id === productId);
  const quote = patchQuote(state, p);
  if (quote.reason) return { ok: false, reason: quote.reason };
  state.cash -= quote.cost;
  p.boxed.patchCost += quote.cost; p.boxed.patches++; p.boxed.patchedVersion = p.version;
  const result = p.health < p.baseHealth ? 'It crashes less now.' : `Installed copies are now on version ${p.version}.`;
  p.health = p.baseHealth;
  emitChat(ctx, { channel: 'wins', from: '@office', text: PREINTERNET_CHAT.text });
  ctx.emit({ type: 'toast', tone: 'good', text: `${p.name}: patches mailed to ${p.boxed.installed} installations for $${quote.cost}. ${result}` });
  return { ok: true };
});

const lands = (state, d) => d.dueWeek <= state.week + 1;

// What a week's demand does with this many copies on the shelf: copies sold, copies that come back, and the
// eligible units left over. Whole units avoid rounding drift when retailers sell only a few copies at a time.
function shelfWeek(p, stock, demand) {
  const { returnEvery, returnScore } = B.preinternet;
  const sold = Math.min(stock, Math.max(0, Math.floor(demand)));
  const due = (p.boxed.returnUnits ?? Math.round((p.boxed.returnRemainder ?? 0) * returnEvery)) + (p.score < returnScore ? sold : 0);
  const returned = Math.min(sold, Math.floor(due / returnEvery));
  return { sold, returned, returnUnits: due - returned * returnEvery };
}

// How the copies in use change in a week with this demand: new ones that stay, and old ones that age out.
export function boxedWeek(state, p, demand) {
  const stock = p.boxed.deliveries.reduce((n, d) => n + (lands(state, d) ? d.units : 0), p.boxed.stock);
  const { sold, returned } = shelfWeek(p, stock, demand);
  return { joins: sold - returned, leaves: aging(p.boxed, p.boxed.installed + sold - returned).aged };
}

// Demand comes from the ordinary product appeal, market share and acquisition calculation.
export function sellBoxes(ctx, p, demand) {
  const { state } = ctx, inv = p.boxed;
  const deliveryWeek = state.week + 1;
  const due = inv.deliveries.filter((d) => lands(state, d));
  for (const batch of due) { inv.stock += batch.units; inv.stockCost += batch.cost; inv.delivered += batch.units; inv.soldOutWeek = null; }
  inv.deliveries = inv.deliveries.filter((d) => !lands(state, d));
  if (due.length && inv.buybackWeek === null) {
    inv.buybackWeek = deliveryWeek + B.preinternet.buybackDelayWeeks;
  }
  const { sold, returned, returnUnits } = shelfWeek(p, inv.stock, demand);
  inv.stockCost *= inv.stock > 0 ? (inv.stock - sold) / inv.stock : 0;
  inv.stock -= sold; inv.unitsSold += sold;
  inv.returnUnits = returnUnits;
  delete inv.returnRemainder;
  inv.returns += returned; inv.installed += sold - returned;
  const gross = sold * B.preinternet.price, fees = gross * B.preinternet.retailerShare;
  const refund = returned * B.preinternet.price * (1 - B.preinternet.retailerShare);
  inv.grossSales += gross; inv.retailerFees += fees; inv.refunds += refund;
  inv.weeklyNet = gross - fees - refund; inv.salesWeek = state.week;
  addBoxDeal(ctx, p, sold, inv.weeklyNet);
  inv.salesHistory = (inv.salesHistory ?? []).filter((sale) => sale.week > state.week - B.preinternet.valuationWeeks);
  const sale = inv.salesHistory.at(-1);
  if (sale?.week === state.week) sale.net += inv.weeklyNet;
  else inv.salesHistory.push({ week: state.week, net: inv.weeklyNet });
  p.customers = 0; p.mrr = 0;
  if (inv.buybackWeek !== null && deliveryWeek >= inv.buybackWeek) clearShelf(ctx, p);
  // How many buyers this week the shelf could not serve; soldOutWeek marks when the product first entered outOfStock.
  inv.unmet = Math.max(0, Math.floor(demand) - sold);
  inv.soldOutWeek = isOutOfStock(p) ? inv.soldOutWeek ?? state.week : null;
}

// The retailer's one shelf clearance, after that week's sales. It keeps shelfWeeks of copies at the rate sold
// since the first delivery and withdraws the rest, billing a capped share of the withdrawn copies' remaining
// manufacturing cost. The notice comes only when something is withdrawn.
export function clearShelf(ctx, p) {
  const { state } = ctx, inv = p?.boxed;
  if (!liveBox(p) || inv.returnsSettled) return;
  inv.returnsSettled = true;
  const firstDelivery = (inv.buybackWeek ?? state.week + 1) - B.preinternet.buybackDelayWeeks;
  const weeks = Math.max(1, state.week + 2 - firstDelivery);
  const keep = Math.ceil(B.preinternet.shelfWeeks * inv.unitsSold / weeks);
  const cleared = Math.max(0, inv.stock - keep);
  if (!cleared) return;
  const share = inv.stockCost * cleared / inv.stock;
  const cost = Math.min(B.preinternet.buybackCap, share * B.preinternet.buybackShare);
  state.cash -= cost; inv.buybackCost += cost; inv.withdrawn += cleared;
  inv.stock -= cleared; inv.stockCost = inv.stock ? inv.stockCost - share : 0;
  const ev = PREINTERNET_EVENTS.find((e) => e.id === 'pre_retail_returns');
  ctx.emit({ type: 'toast', text: `${ev.title}: ${clearanceText(cleared, p.name, cost)}`, tone: 'info' });
}

export function preinternetChoiceReason(state, choice) {
  if (choice === 'cd' && !state.flags.preinternet?.cdChoice && state.cash < B.preinternet.cdCost) return 'Not enough cash';
  return null;
}

export function preinternetEffect(ctx, choice, productId) {
  const { state } = ctx, p = state.products.find((x) => x.id === productId);
  if (preinternetChoiceReason(state, choice, productId)) return;
  if (choice === 'returns') clearShelf(ctx, p);
  else if ((choice === 'cd' || choice === 'disks') && state.era.id === 'preinternet'
    && state.week - chapterStart(state, 'preinternet') >= B.preinternet.cdWeek) {
    const f = state.flags.preinternet ??= {};
    if (f.cdChoice) return;
    f.cdChoice = choice;
    if (choice === 'cd') { state.cash -= B.preinternet.cdCost; f.cdCredit = true; }
  }
}

export function preinternetStep(ctx) {
  const { state } = ctx;
  if (state.era.id !== 'preinternet') return;
  const f = state.flags.preinternet ??= {};
  if (!f.cdOffered && state.week - chapterStart(state, 'preinternet') >= B.preinternet.cdWeek) {
    f.cdOffered = true; raiseDecision(ctx, 'pre_cd_rom', null, { queue: true });
  }
}
