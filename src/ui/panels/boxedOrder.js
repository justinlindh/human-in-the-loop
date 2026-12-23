import { h, setText, toggleClass, fmtMoney, fmtNum } from '../dom.js';
import { B } from '../../sim/balance.js';
import { batchQuote, awaitingFirstOrder } from '../../sim/boxed.js';

// The three batch sizes for one boxed product, each with the sim's quote and the reason it can't be ordered.
export function batchOptions(state, p) {
  return B.preinternet.batches.map((units) => {
    const q = batchQuote(state, p, units);
    return { units, copies: q.units || units, cost: q.cost || units * B.preinternet.unitCost, reason: q.reason };
  });
}

export const arrivalText = () => `${B.preinternet.leadWeeks} weeks to arrive`;

// The gold-master line for a new boxed product's launch card.
export function masterLine(p) {
  const m = p?.boxed?.master;
  if (!m || p.version > 1) return null;
  return m === 'verify'
    ? `Master verified before duplication: ${fmtMoney(B.preinternet.verifyCost)}, +${B.preinternet.verifyReliability} reliability. Change it in Policies.`
    : `Shipped on the deadline: +${fmtMoney(B.preinternet.rushCash)}, +${B.preinternet.rushDebt} messy code. Change it in Policies.`;
}

// An empty shelf the retailer's clearance emptied: the clearance keeps copies of anything that sells, so it
// takes the last one only from a product that never sold.
export const clearedByRetailer = (p) => !!p?.boxed && !p.boxed.stock && p.boxed.withdrawn > 0 && !p.boxed.unitsSold;

// "Stock 240", "Sold out" (warn) while buyers are turned away, "Cleared by the retailer" (warn) when the
// clearance took the lot, plus "100 on the way" when a batch is due.
export function stockLine(p) {
  const b = p.boxed;
  if (!b) return { text: '', warn: false };
  const onWay = b.deliveries.reduce((n, d) => n + d.units, 0);
  const cleared = !p.killed && clearedByRetailer(p);
  const soldOut = !b.stock && b.delivered > 0 && !!b.unmet;
  const parts = [cleared ? 'Cleared by the retailer' : soldOut ? 'Sold out' : `Stock ${fmtNum(b.stock)}`];
  if (onWay) parts.push(`${fmtNum(onWay)} on the way`);
  return { text: parts.join(' · '), warn: cleared || soldOut };
}

// Three order buttons for one product. `compact` is the tray's one-line form; the card form shows the cost
// under the count and the reason a button is greyed. Reads the live state each frame (bind) so a cost or a
// cash change greys it at once. onOrdered runs after a successful order.
export function orderRow(ctx, p, { compact = false, onOrdered = null } = {}) {
  const cells = B.preinternet.batches.map((units) => {
    const button = h(`button.btn${compact ? '.small' : ''}.order`, {
      onclick: (e) => { e.stopPropagation(); if (ctx.act({ type: 'orderBatch', productId: p.id, units }).ok) onOrdered?.(); },
    });
    const note = compact ? null : h('span.small.muted.ordernote');
    // The compact button stacks the count over its price so all three stay the same height.
    const count = h('b.num'), price = h('span.oprice.num');
    if (compact) button.append(count, price);
    return { units, button, count, price, note, el: h('div.ordercell', null, button, note) };
  });
  const row = h(`div.orderrow${compact ? '.compact' : ''}`, null, ...cells.map((c) => c.el));
  // The compact form has no room under each button, so one line says why some are greyed.
  const why = compact ? h('div.small.muted.ordernote') : null;
  const el = h('div.orders', { dataset: { orders: p.id } }, row, why);
  const update = (st) => {
    const current = st.products.find((x) => x.id === p.id);
    if (!current) return;
    const opts = batchOptions(st, current);
    if (why) setText(why, opts.find((o) => o.reason)?.reason ?? '');
    opts.forEach((o, i) => {
      const { button, count, price, note, el: cell } = cells[i];
      if (compact) { setText(count, fmtNum(o.copies)); setText(price, fmtMoney(o.cost)); } else setText(button, `Order ${fmtNum(o.copies)}`);
      button.disabled = !!o.reason;
      if (note) setText(note, o.reason ?? `${fmtMoney(o.cost)}, ${arrivalText()}`);
      else {
        const tip = o.reason ?? `${fmtMoney(o.cost)}, ${arrivalText()}`;
        if (button.dataset.tip !== tip) button.dataset.tip = tip;
      }
      toggleClass(cell, 'blocked', !!o.reason);
    });
  };
  return { el, update, awaiting: (st) => awaitingFirstOrder(st.products.find((x) => x.id === p.id)) };
}
