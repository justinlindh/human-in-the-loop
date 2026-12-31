// Prices in a question that comes to the player grow with what the company earns (B.bigQuestions).
import { B } from './balance.js';
import { isEmergency, mustAsk } from './asks.js';
import { bigOn } from './big-questions.js';
import { avg, sum, twoDigits } from './util.js';
import { totalMrr } from './products.js';

// Prices of a small company (founding money, investors, a loan), and those that follow a rule of their own.
const KEEPS_PRICE = new Set(['founding_funding', 'vc_offer', 'incubator_house', 'bridge_loan', 'family_checkin', 'outage_unfixable',
  'pre_cd_rom', 'dotcom_ipo_frenzy', 'dotcom_bust', 'big_customer_threat']);

// Whether the amounts in an event's question grow: in the big ones and in those the player has always answered.
export const scales = (ev) => bigOn() && !KEEPS_PRICE.has(ev.id)
  && (mustAsk(ev) || isEmergency(ev) || ev.kind === 'era' || ev.id === 'lockdown_start');

// What products bring in a month, over the last weeks that state.history holds: subscriptions, and boxes net of the
// retailer's share and refunds.
export function productIncome(state) {
  const rows = state.history.slice(-B.bigQuestions.weeks);
  if (!rows.length) return Math.max(0, totalMrr(state));
  const [from, to] = [rows[0].week, rows.at(-1).week];
  const boxes = sum(state.products, (p) => sum((p.boxed?.salesHistory ?? []).filter((x) => x.week >= from && x.week <= to), (x) => x.net));
  return Math.max(0, avg(rows, (r) => r.mrr) + (boxes / rows.length) * (52 / 12));
}

export const priceScale = (state) => (bigOn() ? Math.max(1, productIncome(state) / B.bigQuestions.income) : 1);

// An amount at a scale, with two digits that count and never less than it was; the amount itself at scale 1.
export function scaled(amount, scale = 1) {
  if (scale === 1 || !amount) return amount;
  const size = Math.abs(amount);
  return Math.sign(amount) * Math.max(size, twoDigits(size * scale));
}

export const questionPrice = (state, amount) => scaled(amount, priceScale(state));

// The scale of a question that opens now: that of the answer it follows from, or the company's.
export const scaleFor = (state, ev, carried = null) => (KEEPS_PRICE.has(ev.id) ? 1 : carried ?? (scales(ev) ? priceScale(state) : 1));

// Effects that land later, at the scale of the question they come from.
export function scaledEffects(fx, scale = 1) {
  if (!fx || scale === 1) return fx;
  const out = { ...fx };
  const inner = (x) => scaledEffects(x, scale);
  if (fx.cash) out.cash = scaled(fx.cash, scale);
  if (fx.cond) out.cond = { ...fx.cond, then: inner(fx.cond.then), else: inner(fx.cond.else) };
  if (fx.gamble) out.gamble = { ...fx.gamble, effects: inner(fx.gamble.effects), else: inner(fx.gamble.else) };
  if (fx.later) out.later = fx.later.map((l) => ({ ...l, effects: inner(l.effects) }));
  if (fx.followUp) out.followUp = { ...fx.followUp, priceScale: scale };
  return out;
}

// "$71k", "$2.4k", "$850", "$1.2M"
export const short = (n) => (n >= 1e6 ? `$${n / 1e6}M` : n >= 1000 ? `$${n / 1000}k` : `$${n}`);

// Fills in {$40000|$40k}: an amount, and how the text writes it at today's price.
export const fillPrices = (text, scale = 1) => text.replace(/\{\$(\d+)\|([^}]+)\}/g, (_, amount, today) => {
  const n = scaled(Number(amount), scale);
  return n === Number(amount) ? today : short(n);
});

// What a choice certainly costs, now or later, from its parts in choiceEffects; null when that is nothing.
export function costOf(state, parts) {
  const amount = Math.round(-sum(parts.filter((p) => p.key === 'cash' && p.amount < 0), (p) => p.amount));
  if (!amount) return null;
  const weekly = (productIncome(state) * 12) / 52;
  return { amount, incomeWeeks: weekly > 0 ? Math.round((amount / weekly) * 10) / 10 : null };
}
