// What a customer really pays for a product, and why that differs from the category's price.
import * as sim from '../sim/index.js';
import { CATEGORY } from './content.js';

// Without the sim's customerPrice the category's price is what is paid.
export function priceOf(state, category) {
  const q = sim.customerPrice?.(state, category) ?? { pays: CATEGORY[category].price, sizeOff: 0, salesAdd: 0 };
  const why = [];
  if (q.sizeOff >= 0.01) why.push(`The bigger you get, the harder customers haggle: ${Math.round(q.sizeOff * 100)}% off`);
  if (q.salesAdd >= 0.01) why.push(`Good salespeople: +${Math.round(q.salesAdd * 100)}%`);
  return { pays: q.pays, text: dollars(q.pays), why };
}

// A price can have cents once it has been haggled down.
const dollars = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
