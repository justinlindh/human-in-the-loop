// How the game shows a product that is losing customers, while the paced weeks are on: an alarm when something
// is wrong with it, a fast loss, or a calm one. Pure but for what is kept per game in memory (the last weeks'
// customer changes, how long an alarm has to stay, and how long support has been short), so a loaded save starts
// fresh.
import { B } from '../sim/balance.js';
import { customerChange, productCauses } from '../sim/causes.js';
import { canTake, runwayAfterHire } from '../sim/hire-runway.js';
import { brokenTime, totalMrr, upkeepHealth } from '../sim/products.js';
import { liveProducts } from '../sim/projects.js';
import { weeklyCosts } from '../sim/economy.js';
import { fmtMoney } from './dom.js';
import { hireBlocker } from './panels/hire.js';

export const LOSING = {
  fast: 0.05,        // of its customers in a month: a fast loss
  big: 0.01,         // of the company's monthly revenue: the least a fast loss costs
  holdWeeks: 4,      // that an alarm stays, after the last week that earned it, on a product still in trouble
  averageWeeks: 8,   // of customer changes that say whether a loss is fast, and give its figures
  supportShort: 0.2, // support shortfall that, for supportWeeks in a row, may offer hiring
  supportWeeks: 4,
  cashWeeks: 26,     // of all weekly costs in the bank before hiring is offered
  hiredWeeks: 12,    // since the last support hire
};

const overdue = (s, p) => p.migrationDueWeek != null && s.week > p.migrationDueWeek
  && !s.projects.some((j) => j.kind === 'migration' && j.productId === p.id);

const games = new WeakMap();
function memory(s) {
  let m = games.get(s);
  if (!m || s.week < m.week) games.set(s, m = { week: s.week, alarm: new Map(), nets: new Map(), shortSince: null });
  m.week = s.week;
  return m;
}

// The change in customers a week that the game speaks of: the mean of the weeks kept for this version of the
// product, or this week's figure before any is.
export function averageNet(s, p) {
  const kept = memory(s).nets.get(p.id);
  if (kept?.version !== p.version) return customerChange(s, p.id).net;
  return kept.list.reduce((a, b) => a + b, 0) / kept.list.length;
}

const down = (s, p) => s.outage?.productId === p.id;
const troubled = (s, p) => down(s, p) || p.health < B.needsYou.health || overdue(s, p);

// What a week does to an online product's health with the maintenance as it is now.
const healthRate = (s) => upkeepHealth(s, s.ops?.maintenanceShortfall ?? 0);
export const gettingWorse = (s) => healthRate(s) <= 0;

// Customers are leaving for a reason that will not go by itself: it is out, or it loses them with its move
// overdue, or with its health low and falling.
const alarming = (s, p) => down(s, p)
  || (customerChange(s, p.id).net < 0 && (overdue(s, p) || (p.health < B.needsYou.health && gettingWorse(s))));

// 'alarm', 'fast', 'calm' or null. An alarm goes by what is true this week, the other two by the average. Online
// products only.
export function losing(s, p, avg = averageNet(s, p)) {
  if (p.boxed || p.killed) return null;
  if (alarming(s, p)) return 'alarm';
  if (avg >= 0) return null;
  return steep(p, avg) && monthMoney(p, avg) >= LOSING.big * totalMrr(s) ? 'fast' : 'calm';
}

// A month of losing `avg` customers a week: whether it is a large share of them, and the money.
const steep = (p, avg) => -4 * avg >= LOSING.fast * Math.max(1, p.customers);
const monthMoney = (p, avg) => -4 * avg * p.mrr / Math.max(1, p.customers);

// The form on screen: `losing`, with an alarm held through weeks without a loss while the trouble lasts.
export function shownLosing(s, p) {
  if (p.boxed || p.killed) return null;
  const m = memory(s);
  const now = losing(s, p);
  if (now === 'alarm') m.alarm.set(p.id, s.week);
  return troubled(s, p) && s.week - (m.alarm.get(p.id) ?? -Infinity) <= LOSING.holdWeeks ? 'alarm' : now;
}

// Called as the weeks pass, so a week is counted whether or not anything on screen asked about it.
export function watchLosing(s) {
  if (!B.pace?.enabled) return;
  const m = memory(s);
  for (const p of liveProducts(s)) {
    if (p.boxed) continue;
    let kept = m.nets.get(p.id);
    if (kept?.version !== p.version) m.nets.set(p.id, kept = { version: p.version, week: null, list: [] });
    if (kept.week !== s.week) {
      kept.week = s.week;
      kept.list.push(customerChange(s, p.id).net);
      if (kept.list.length > LOSING.averageWeeks) kept.list.shift();
    }
    shownLosing(s, p);
  }
  if ((s.ops?.supportShortfall ?? 0) > LOSING.supportShort) m.shortSince ??= s.week;
  else m.shortSince = null;
}

const twoDigits = (n) => (n < 100 ? Math.round(n) : Number(n.toPrecision(2)));

// What a month of this loses, rounded for reading: customers, their share and the money. Null while it isn't.
export function monthLoss(s, p, avg = averageNet(s, p)) {
  const customers = -4 * avg;
  // Less than one customer a month is not worth a figure.
  if (customers < 0.5) return null;
  return {
    customers: twoDigits(customers),
    percent: Math.round((100 * customers) / Math.max(1, p.customers)),
    money: twoDigits(monthMoney(p, avg)),
    exactMoney: monthMoney(p, avg),
    steep: steep(p, avg),
  };
}

// A small loss to the company still gives its figures when it is a large share of the product.
const calmFigures = (n) => `About ${n.customers.toLocaleString('en-US')} fewer ${n.customers === 1 ? 'customer' : 'customers'} a month${n.steep ? ` ${share(n)}` : ''}.`;
const share = (n) => `(${n.percent}%), ${fmtMoney(n.money)} a month less`;

// How the biggest cause of a loss ends "Mostly ...".
const BECAUSE = {
  outage: () => 'because it\u2019s down',
  upkeep: (c) => (c.label === 'Maintenance' ? 'because it\u2019s often broken' : 'because maintenance is thin'),
  migration: () => 'because it missed a model move',
  support: () => 'because support goes unanswered',
  age: () => 'because it feels old',
  copies: () => 'because of copycats',
  rival: (c) => `because ${c.label}`,
  audience: (c) => `because it\u2019s ${c.label.replace(/^N/, 'n')}`,
  rivals: () => 'because of bigger rivals',
  compliance: () => 'because its model fails compliance',
  trust: () => 'because few people trust its model',
  hype: () => 'because it\u2019s oversold',
};

function mostly(s, p) {
  const top = productCauses(s, p.id)[0];
  const why = top && BECAUSE[top.key]?.(top);
  return why ? ` Mostly ${why}.` : '';
}

const lossFigures = (n) => `about ${n.customers.toLocaleString('en-US')} a month ${share(n)}.`;

// The line under a product for its form.
export function losingLine(s, p, form) {
  if (!form) return '';
  if (form === 'alarm') {
    // This week's loss speaks where the weeks before it were good ones.
    const now = monthLoss(s, p) ?? monthLoss(s, p, customerChange(s, p.id).net);
    return now ? `Customers are leaving: ${lossFigures(now)}` : 'Customers are leaving';
  }
  const n = monthLoss(s, p);
  if (!n) return '';
  if (form === 'calm') return `${calmFigures(n)}${mostly(s, p)}`;
  return `Losing customers fast: ${lossFigures(n)}${mostly(s, p)}`;
}

// The weeks until a product being repaired is no longer broken a whole day a week, or back at the health it
// launched with where that comes first.
export function repairWeeks(s, p, rate = healthRate(s)) {
  let target = p.baseHealth;
  if (brokenTime(s, p, p.baseHealth).days === 0) {
    let low = p.health;
    for (let i = 0; i < 30; i++) {
      const mid = (low + target) / 2;
      if (brokenTime(s, p, mid).days === 0) target = mid;
      else low = mid;
    }
  }
  return Math.max(1, Math.ceil((target - p.health) / rate - 1e-6));
}

// What maintenance is doing for an online product that is still broken a day a week or more, and what it costs
// meanwhile. Empty while it gets worse, and during an outage.
export function repairLine(s, p, form) {
  if (p.boxed || p.killed || down(s, p) || brokenTime(s, p).days < 1) return '';
  const rate = healthRate(s);
  if (rate <= 0) return '';
  if (p.health >= p.baseHealth) return 'Often broken. Maintenance can\u2019t get it any better, an update can.';
  const weeks = repairWeeks(s, p, rate);
  const line = `Being repaired, ${weeks > 52 ? 'more than a year' : `about ${weeks} ${weeks === 1 ? 'week' : 'weeks'}`}.`;
  // An alarm and a fast loss have their own line with the figures, which goes after this one.
  if (form === 'fast' || form === 'alarm') return line;
  const n = monthLoss(s, p);
  if (n) return `${line} ${calmFigures(n)}`;
  return averageNet(s, p) < 0 ? `${line} Customers are still leaving.` : line;
}

// The order the list opens in: alarms, then fast losses, the most money first, then the rest.
export function listOrder(s, products) {
  const rank = (p) => {
    const form = shownLosing(s, p);
    if (form === 'alarm') return [0, 0];
    return form === 'fast' ? [1, -(monthLoss(s, p)?.exactMoney ?? 0)] : [2, 0];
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
