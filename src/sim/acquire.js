import { B } from './balance.js';
import { registerAction, registerSystem } from './registry.js';
import { int, pick, range, shuffle } from './rng.js';
import { newId, dateOf, clamp } from './util.js';
import { eraAtLeast } from './eras.js';
import { fullSize, salesForce, totalMrr } from './products.js';
import { generateStaff } from './staff.js';
import { assignSeats, deskCapacity } from './office.js';
import { emitChat } from './chat.js';
import { categoryPrice } from './pace.js';
import { fallingFields } from './fade.js';
import { ANGLES } from '../data/angles.js';
import { FOR_SALE, ACQUIRED_LINES } from '../data/forsale.js';

// Sizes a deal to the buyer: a small company's ARR is a slice of the buyer's, and the price a multiple of it.
function listing(state, rng, base) {
  const ownArr = Math.max(B.forSaleMinArr, totalMrr(state) * 12);
  const arr = Math.round((ownArr * range(rng, B.forSaleArrShare[0], B.forSaleArrShare[1])) / 1000) * 1000;
  const mult = range(rng, B.forSalePriceMult[0], B.forSalePriceMult[1]) * (eraAtLeast(state, 'consolidation') ? B.forSaleConsolidationDiscount : 1);
  return {
    id: newId(state, 'fs'), name: base.name, categoryId: pick(rng, state.market.unlockedCategories),
    arr, price: Math.round((arr * mult) / 10000) * 10000, staff: int(rng, 1, 3), expiresWeek: state.week + B.forSaleWeeks,
  };
}

// Once a year from the Agents era (twice from Consolidation) a few small companies come up for sale.
export function forSaleSystem(ctx) {
  const { state, rng } = ctx;
  const list = (state.market.forSale ??= []);
  state.market.forSale = list.filter((c) => c.expiresWeek > state.week);
  if (!eraAtLeast(state, 'agents')) return;
  const { week } = dateOf(state.week);
  const due = week === B.forSaleWeek || (eraAtLeast(state, 'consolidation') && week === B.forSaleWeek + 26);
  if (!due) return;
  const taken = new Set([...state.market.forSale.map((c) => c.name), ...state.products.map((p) => p.name)]);
  const picks = shuffle(rng, FOR_SALE.filter((c) => !taken.has(c.name))).slice(0, B.forSalePerRound);
  for (const base of picks) state.market.forSale.push(listing(state, rng, base));
  if (picks.length) {
    emitChat(ctx, { channel: 'random', from: '@dealbot', text: `${picks.length} small companies are quietly for sale this quarter: ${picks.map((c) => c.name).join(', ')}. Offers close in ${B.forSaleWeeks} weeks.`, important: true });
  }
}

registerSystem('for-sale', forSaleSystem, 62);

registerAction('acquire', (ctx, { targetId }) => acquireCompany(ctx, targetId));

const liveListings = (state) => (state.market.forSale ?? []).filter((c) => c.expiresWeek > state.week);
const byValue = (a, b) => b.arr / b.price - a.arr / a.price;

// The best-value listing the company can take right now (cash for the price, a free desk for each
// person), or null. name: only that company counts.
export function bestDeal(state, name = null) {
  const free = deskCapacity(state) - state.staff.length;
  return liveListings(state).filter((c) => (!name || c.name === name) && state.cash >= c.price && free >= c.staff).sort(byValue)[0] ?? null;
}

// The listing to talk about: the best one the company can take, else the best one there is.
export const featuredDeal = (state) => bestDeal(state) ?? [...liveListings(state)].sort(byValue)[0] ?? null;

// Why no listing, or not the one by that name, can be taken right now; null when one can.
export function dealBlocker(state, name = null) {
  if (bestDeal(state, name)) return null;
  const live = liveListings(state).filter((c) => !name || c.name === name);
  if (!live.length) return 'The listings have closed';
  if (!live.some((c) => state.cash >= c.price)) return 'Not enough cash';
  return 'No desks for their team';
}

// What a listed company would bring in a year here: its revenue at the price customers pay a company of the joint size,
// with the salespeople there are. It counts the full size even while an older save grows into the rule, because it
// promises a whole year. Null when nobody by that id is for sale.
export function forSaleIncome(state, targetId) {
  const deal = liveListings(state).find((c) => c.id === targetId);
  return deal ? Math.round(deal.arr * salesForce(state, fullSize(state, deal.arr / 12)).priceLift) : null;
}

// Buys a listed company: its product, its customers, and its team (one free desk each).
export function acquireCompany(ctx, targetId) {
  const { state, rng } = ctx;
  const t = (state.market.forSale ?? []).find((c) => c.id === targetId && c.expiresWeek > state.week);
  if (!t) return { ok: false, reason: 'No such company' };
  if (state.cash < t.price) return { ok: false, reason: 'Not enough cash' };
  // Everyone always has a desk, so a deal needs a free desk for each incoming person.
  if (deskCapacity(state) - state.staff.length < t.staff) return { ok: false, reason: 'No desks for their team' };
  state.cash -= t.price;
  state.market.forSale = state.market.forSale.filter((c) => c.id !== t.id);
  const mrr = t.arr / 12;
  const customers = Math.max(1, Math.round(mrr / categoryPrice(t.categoryId)));
  const angles = Object.values(ANGLES).filter((a) => a.id !== 'boxed' && (!a.ai || eraAtLeast(state, a.era)));
  const angle = pick(rng, angles.filter((a) => !a.ai)).id;
  const product = {
    id: newId(state, 'p'), name: t.name, category: t.categoryId, angle, model: null, modelVersion: 0, version: 1, size: 'medium',
    stats: { features: 120, polish: 100, reliability: 110, novelty: 40 }, score: Math.round(range(rng, B.acquiredScore[0], B.acquiredScore[1]) * 10) / 10,
    reviews: [], customers, mrr, hype: 10, novelty: 4, health: 85, baseHealth: 85, uptime: 1, launchedWeek: state.week,
    copyAtWeek: state.week + B.copyDelayWeeks[1], copied: false, wrapperHit: false, ownerId: null, migrationDueWeek: null, killed: false, causeOrder: [], userTest: null,
    scoreReason: null, scoreParts: null, release: null, launchNote: false, audience: null, audienceFit: null, ...fallingFields(),
  };
  product.reviewBase = product.score;
  product.releaseFreshness = product.novelty;
  state.products.push(product);
  const roles = ['engineer', 'engineer', 'designer', 'support', 'sales', 'marketer'];
  const joined = [];
  for (let i = 0; i < t.staff; i++) {
    const p = generateStaff(state, { role: pick(rng, roles), seniority: pick(rng, ['mid', 'mid', 'senior']) });
    p.hiredWeek = state.week;
    state.staff.push(p);
    joined.push(p);
    ctx.emit({ type: 'hire', staffId: p.id });
  }
  assignSeats(state);
  state.stats.hires += joined.length;
  const who = `${joined.length} ${joined.length === 1 ? 'person joins' : 'people join'}.`;
  ctx.emit({ type: 'toast', tone: 'good', text: `${state.companyName} acquired ${t.name} for $${t.price.toLocaleString('en-US')}. ${who}` });
  // The greetings talk about the new people, so a deal that brings nobody gets a plain announcement.
  const line = joined.length ? pick(rng, ACQUIRED_LINES) : '{target} is officially ours. {product} keeps its name.';
  emitChat(ctx, { channel: 'wins', from: '@dealbot', text: line.replaceAll('{target}', t.name).replaceAll('{product}', t.name) });
  if (joined[0]) emitChat(ctx, { person: joined[0], text: `Hi all! ${t.name} here. We come in peace and with our own mugs.` });
  state.brand = clamp(state.brand + B.acquiredBrand, 0, 100);
  return { ok: true };
}
