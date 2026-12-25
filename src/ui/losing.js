// How the game shows a product that is losing customers, while the paced weeks are on: an alarm when something
// is wrong with it, a fast loss, or a calm one. Pure but for the two things kept per game in memory (how long a
// form has to stay, and how long support has been short), so a loaded save starts fresh.
import { B } from '../sim/balance.js';
import { customerChange, productCauses } from '../sim/causes.js';
import { canTake, runwayAfterHire } from '../sim/hire-runway.js';
import { totalMrr } from '../sim/products.js';
import { liveProducts } from '../sim/projects.js';
import { weeklyCosts } from '../sim/economy.js';
import { fmtMoney } from './dom.js';
import { hireBlocker } from './panels/hire.js';

export const LOSING = {
  fast: 0.05,        // of its customers in a month: a fast loss
  big: 0.01,         // of the company's monthly revenue: a fast loss that goes up the list
  holdWeeks: 8,      // an alarm or a fast loss stays until it hasn't been true this long
  supportShort: 0.2, // support shortfall that, for supportWeeks in a row, may offer hiring
  supportWeeks: 4,
  cashWeeks: 26,     // of all weekly costs in the bank before hiring is offered
  hiredWeeks: 12,    // since the last support hire
};

const overdue = (s, p) => p.migrationDueWeek != null && s.week > p.migrationDueWeek
  && !s.projects.some((j) => j.kind === 'migration' && j.productId === p.id);

// 'alarm', 'fast', 'calm' or null, by what is true this week. Online products only.
export function losing(s, p) {
  if (p.boxed || p.killed) return null;
  const { net } = customerChange(s, p.id);
  if (net >= 0) return null;
  if (s.outage?.productId === p.id || p.health < B.needsYou.health || overdue(s, p)) return 'alarm';
  return 4 * -net >= LOSING.fast * Math.max(1, p.customers) ? 'fast' : 'calm';
}

const games = new WeakMap();
function memory(s) {
  let m = games.get(s);
  if (!m || s.week < m.week) games.set(s, m = { week: s.week, alarm: new Map(), fast: new Map(), shortSince: null });
  m.week = s.week;
  return m;
}

// The form on screen: `losing`, with an alarm or a fast loss held after it stops being true. An alarm goes
// ahead of a held fast loss.
export function shownLosing(s, p) {
  if (p.boxed || p.killed) return null;
  const m = memory(s);
  const now = losing(s, p);
  if (now === 'alarm' || now === 'fast') m[now].set(p.id, s.week);
  const held = (form) => s.week - (m[form].get(p.id) ?? -Infinity) < LOSING.holdWeeks;
  return held('alarm') ? 'alarm' : held('fast') ? 'fast' : now;
}

// Called as the weeks pass, so a form is known about whether or not anything on screen asked for it.
export function watchLosing(s) {
  if (!B.pace?.enabled) return;
  for (const p of liveProducts(s)) shownLosing(s, p);
  const m = memory(s);
  if ((s.ops?.supportShortfall ?? 0) > LOSING.supportShort) m.shortSince ??= s.week;
  else m.shortSince = null;
}

const twoDigits = (n) => (n < 100 ? Math.round(n) : Number(n.toPrecision(2)));

// What a month of this loses, rounded for reading: customers, their share and the money. Null while it isn't.
export function monthLoss(s, p) {
  const { net } = customerChange(s, p.id);
  if (net >= 0) return null;
  const customers = 4 * -net;
  return {
    customers: twoDigits(customers),
    percent: Math.round((100 * customers) / Math.max(1, p.customers)),
    money: twoDigits(customers * p.mrr / Math.max(1, p.customers)),
    exactMoney: customers * p.mrr / Math.max(1, p.customers),
  };
}

// The line under a product for its form.
export function losingLine(s, p, form) {
  if (!form) return '';
  if (form === 'alarm') return 'Customers are leaving';
  const n = monthLoss(s, p);
  if (!n) return form === 'fast' ? 'Losing customers fast' : '';
  const cause = productCauses(s, p.id)[0]?.label;
  const count = n.customers.toLocaleString('en-US');
  if (form === 'calm') return `About ${count} fewer ${n.customers === 1 ? 'customer' : 'customers'} a month.${cause ? ` ${cause}` : ''}`;
  return `Losing customers fast: about ${count} a month (${n.percent}%), ${fmtMoney(n.money)} a month less.${cause ? ` ${cause}` : ''}`;
}

// The order the list opens in: alarms, then fast losses that matter to the company, biggest first, then the rest.
export function listOrder(s, products) {
  const floor = LOSING.big * totalMrr(s);
  const rank = (p) => {
    const form = shownLosing(s, p);
    if (form === 'alarm') return [0, 0];
    const money = form === 'fast' ? monthLoss(s, p)?.exactMoney ?? 0 : 0;
    return money > 0 && money >= floor ? [1, -money] : [2, 0];
  };
  return products.map((p) => [rank(p), p]).sort(([a], [b]) => a[0] - b[0] || a[1] - b[1]).map(([, p]) => p);
}

// While support is short: the share it covers, and whether to offer hiring someone for it. Null when it covers.
export function supportAdvice(s) {
  const short = s.ops?.supportShortfall ?? 0;
  if (short <= 0) return null;
  const m = memory(s);
  const since = short > LOSING.supportShort ? m.shortSince ?? (m.shortSince = s.week) : null;
  const hire = since !== null && s.week - since + 1 >= LOSING.supportWeeks
    && !s.staff.some((p) => !p.founder && s.week - p.hiredWeek < LOSING.hiredWeeks && (p.role === 'support' || p.assignment?.type === 'support'))
    && s.candidates.some((c) => canTake(c, 'support') && !hireBlocker(s, c))
    && runwayAfterHire(s, { job: 'support' }).weeks === null
    && s.cash >= LOSING.cashWeeks * Object.values(weeklyCosts(s)).reduce((a, b) => a + b, 0);
  return { covered: Math.round(100 * (1 - short)), hire };
}
