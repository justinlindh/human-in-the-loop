// Turns batches of sim events into what the player sees of sales: one line in the small chat for the quarter,
// said by whoever closed its biggest deal, and a record of every week in #wins. Reads events and state only.
import { fmtMoney, fmtNum } from './dom.js';
import { weeklyRevenue } from '../sim/economy.js';
import { calendarDate } from '../sim/util.js';

// A deal is worth the small chat from this share of a month's revenue, or as the biggest of its kind so far.
export const MATTERS_SHARE = 0.02;

const sum = (list, key) => list.reduce((n, d) => n + (d[key] ?? 0), 0);
const plural = (n, word, many = `${word}s`) => `${fmtNum(n)} ${n === 1 ? word : many}`;
const firstName = (p) => p?.name?.split(' ')[0] ?? null;
const most = (list, key) => list.reduce((a, b) => (!a || (b[key] ?? 0) > (a[key] ?? 0) ? b : a), null);

const fresh = () => ({ count: 0, total: 0, units: 0, top: null, told: false });
// A name that ends a sentence, with one full stop.
const stop = (name) => (name.endsWith('.') ? name : `${name}.`);

// Returns beat(events, state) -> { line: { text, name, person, productId, quarter } | null, wins: [text] }. The
// line is present when this batch holds a deal that matters, and replaces the one before it.
export function createSalesBeats() {
  // The quarter first heard: what was sold before it is unknown, so no deal in it counts as the biggest so far.
  let game = null, week = 0, quarter = null, firstHeard = null;
  let tally = { sales: fresh(), boxes: fresh() };
  const best = { sales: null, boxes: null };

  return function beat(events, state) {
    const out = { line: null, wins: [] };
    const deals = events.filter((e) => e.type === 'deal');
    if (!deals.length) return out;
    if (game !== state.seed || state.week < week) { game = state.seed; quarter = firstHeard = null; best.sales = best.boxes = null; }
    week = state.week;
    const d = calendarDate(state);
    const q = `${d.year}.${d.quarter}`;
    if (q !== quarter) { quarter = q; tally = { sales: fresh(), boxes: fresh() }; }
    firstHeard ??= q;

    const product = (id) => state.products.find((p) => p.id === id)?.name ?? 'a product';
    const seller = (id) => state.staff.find((p) => p.id === id) ?? null;
    const floor = MATTERS_SHARE * weeklyRevenue(state) * 52 / 12;
    let matters = false;

    for (const [kind, key, list] of [['sales', 'mrr', deals.filter((x) => !x.boxed)], ['boxes', 'revenue', deals.filter((x) => x.boxed)]]) {
      if (!list.length) continue;
      const t = tally[kind];
      const lead = most(list, key);
      const past = best[kind];
      const counts = list.some((x) => x[key] >= floor || (q !== firstHeard && past !== null && x[key] > past));
      best[kind] = Math.max(past ?? 0, lead[key] ?? 0);
      t.count += list.length;
      t.total += sum(list, key);
      t.units += sum(list, 'units');
      if (!t.top || (lead[key] ?? 0) > (t.top[key] ?? 0)) t.top = lead;
      if (counts) t.told = matters = true;

      if (kind === 'sales') {
        const rest = list.length - 1;
        out.wins.push(counts
          ? `${firstName(seller(lead.sellerId)) ?? 'The sales team'} closed ${lead.customer} on ${product(lead.productId)}: +${fmtMoney(lead.mrr)}/mo${rest > 0 ? `, +${rest} more (${fmtMoney(sum(list, 'mrr'))}/mo in all)` : ''}`
          : `Sales: ${plural(sum(list, 'customers'), 'new customer')} this week, +${fmtMoney(sum(list, 'mrr'))}/mo.`);
      } else {
        out.wins.push(`Retail: ${plural(sum(list, 'units'), 'copy', 'copies')} sold this week, ${fmtMoney(sum(list, 'revenue'))} net.`);
      }
    }
    if (!matters) return out;

    const { sales, boxes } = tally;
    const person = sales.told ? seller(sales.top.sellerId) : null;
    const parts = [];
    if (sales.told) {
      parts.push(sales.count === 1
        ? `Closed ${sales.top.customer} on ${product(sales.top.productId)}: +${fmtMoney(sales.total)}/mo.`
        : `Closed ${fmtNum(sales.count)} deals this quarter, +${fmtMoney(sales.total)}/mo. The biggest: ${stop(sales.top.customer)}`);
    }
    if (boxes.told) {
      const moved = plural(boxes.units, 'copy', 'copies');
      parts.push(sales.told ? `Retail: ${moved}, ${fmtMoney(boxes.total)} net.`
        : boxes.count === 1 ? `Sold ${moved} of ${product(boxes.top.productId)}: ${fmtMoney(boxes.total)} net.`
        : `Sold ${moved} this quarter, ${fmtMoney(boxes.total)} net. The best seller: ${stop(product(boxes.top.productId))}`);
    }
    out.line = {
      text: parts.join(' '), person, quarter: q,
      name: firstName(person) ?? (sales.told ? 'Sales' : 'Retail'),
      productId: (sales.told ? sales.top : boxes.top).productId,
    };
    return out;
  };
}
