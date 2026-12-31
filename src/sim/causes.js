// Why a product is failing (#2248): what costs it the most revenue, and who could help.
import { B } from './balance.js';
import { registerSystem } from './registry.js';
import { liveProducts, findProduct } from './projects.js';
import { boxDemand, brokenTime, churnRate, competition, customerPays, joinRate, maintenanceNeed, marketSize, onlineWeek, productAppeal, salesForce, shortOf, supportHours, supportLoad, takenByRival, targetCustomers, upkeepHealth, upkeepWear, uptimeAt } from './products.js';
import { twoDigits } from './util.js';
import { boxedWeek, installedCustomers } from './boxed.js';
import { planWork, projectRates, weeksToShip } from './work.js';
import { offered } from './advisors.js';
import { responding } from './responders.js';
import { audienceFit } from './audience.js';
import { paceOn } from './pace.js';
import { fadeSteps, weeksOld } from './fade.js';
import { CATEGORIES } from '../data/categories.js';
import { MODELS } from '../data/models.js';
import { AUDIENCE_DATA } from '../data/audiences.js';

const weeks = (n) => `${n} ${n === 1 ? 'week' : 'weeks'}`;
const count = (n) => Math.round(n).toLocaleString('en-US');

const targetAgainst = (state, p, rivals) => targetCustomers(state, p, { ...rivals, total: rivals.appeal + rivals.incumbent + rivals.clones + rivals.ownOthers });

// A boxed product's average weekly sales over the next B.causes.costWeeks, from the copies in use today, if the
// shelf stays stocked and nothing about it or its market changes. Gross.
function yearRevenue(state, p, force, rivals) {
  const target = targetAgainst(state, p, rivals);
  const join = joinRate(state, p, force);
  let installed = p.boxed.installed;
  let sold = 0;
  for (let i = 0; i < B.causes.costWeeks; i++) {
    const buys = boxDemand(state, { ...p, boxed: { installed } }, target, join);
    sold += buys;
    installed = (installed + buys) * (1 - 1 / B.preinternet.upgradeWeeks);
  }
  return sold / B.causes.costWeeks * B.preinternet.price;
}

// The weekly revenue a product settles at if nothing about it or its market changes. Boxed sales are gross.
function steadyRevenue(state, p, force, rivals) {
  const target = targetAgainst(state, p, rivals);
  const join = Math.min(1, joinRate(state, p, force));
  if (p.boxed) {
    // Installed copies settle where new buyers replace the copies that age out.
    const buys = boxDemand(state, { ...p, boxed: { installed: 0 } }, 1, join);
    const ages = 1 / B.preinternet.upgradeWeeks;
    return target * buys / (buys + ages) * ages * B.preinternet.price;
  }
  const stay = 1 - Math.min(1, churnRate(state, p, force));
  const gone = 1 - (1 - join) * stay;
  return gone > 0 ? target * join * stay / gone * customerPays(p, force) * 12 / 52 : 0;
}

// The available model customers trust most in this product's category.
function trustedModel(state, p) {
  let best = p.model;
  let bestAppeal = productAppeal(state, p);
  for (const m of Object.keys(state.models)) {
    if (!state.models[m].available || state.models[m].deprecated) continue;
    const appeal = productAppeal(state, { ...p, model: m });
    if (appeal > bestAppeal) { best = m; bestAppeal = appeal; }
  }
  return best;
}

const underWay = (state, p, kind) => state.projects.some((j) => j.kind === kind && j.productId === p.id);

function outageCause(state, p) {
  if (state.outage?.productId !== p.id) return null;
  const { weeks: n, responderIds, unrecoverable } = state.outage;
  const on = state.staff.filter((x) => x.mood !== 'away' && responderIds?.includes(x.id)).length;
  // Whoever knows the systems best is on it already, so no assignment helps; only the consultants can.
  return { key: 'outage', label: p.boxed ? 'Broken on customers\' machines' : 'It is down', urgent: true, fix: unrecoverable ? 'consultants' : null,
    detail: `Down for ${n > 0 ? weeks(n) : 'under 1 week'}, ${on ? `${on} ${on === 1 ? 'person' : 'people'}` : 'nobody'} on it` };
}

function stockCause(state, p) {
  if (!p.boxed || p.boxed.stock > 0) return null;
  const next = [...p.boxed.deliveries].sort((a, b) => a.dueWeek - b.dueWeek)[0];
  // A save can hold `true` here, which says buyers were turned away but not how many.
  const missed = Number.isFinite(p.boxed.unmet) ? p.boxed.unmet : 0;
  return { key: 'stock', label: 'The shelf is empty', urgent: true, fix: next ? null : 'order', worth: missed * B.preinternet.price,
    detail: next ? `${count(next.units)} copies arrive in ${weeks(Math.max(1, next.dueWeek - state.week))}` : '0 copies on the shelf' };
}

// The company with its support and upkeep shortfalls worked out from today's assignments. The saved ones are last
// week's, and someone the player has just sent counts at once. A shortfall that rounds to 0% is none.
export function today(state) {
  const short = (have, need) => { const x = shortOf(have, need); return x < 0.005 ? 0 : x; };
  const support = supportLoad(state);
  return { ...state, ops: { ...state.ops, supportShortfall: short(support.have, support.need), maintenanceShortfall: short(planWork(state).maintenance, maintenanceNeed(state)) } };
}

// Every cause worth minShare or more of the product's revenue, with what putting it right would add. Each is
// measured with everything else left as it is, and as if an outage were over and the shelf stocked. revenue says
// what the product brings in a week. state is the company as today() has it.
function measured(state, product, revenue = steadyRevenue, minShare = B.causes.minShare) {
  const p = { ...product, uptime: uptimeAt(state, product.health) };
  const force = salesForce(state);
  const rivals = competition(state, p);
  const base = revenue(state, p, force, rivals);
  const out = [];
  // byUpdate: an update puts it right, whether or not one is under way.
  const add = (key, label, detail, fix, worth, byUpdate = UPDATE_CAUSES.has(key)) => {
    if (worth > 0 && worth >= base * minShare) out.push({ key, label, detail, urgent: false, fix, worth, byUpdate });
  };
  // The product with some of its own numbers put right.
  const better = (over) => {
    const fixed = { ...p, ...over };
    return revenue(state, fixed, force, { ...rivals, appeal: productAppeal(state, fixed) }) - base;
  };
  const against = (over) => revenue(state, p, force, { ...rivals, ...over }) - base;

  const { maintenanceShortfall, supportShortfall } = state.ops;
  // An online product can recover while some maintenance is missing (upkeepHealth); then it has no drain to fix.
  const upkeepDrain = p.boxed ? upkeepWear(state, maintenanceShortfall) : Math.max(0, -upkeepHealth(state, maintenanceShortfall));
  const upkeepFix = (p.boxed ? maintenanceShortfall : upkeepDrain) > 0 ? 'staff' : null;
  const sick = p.health < p.baseHealth ? better({ uptime: uptimeAt(state, p.baseHealth) }) : 0;
  const { words } = brokenTime(state, p);
  const broken = words[0].toUpperCase() + words.slice(1);
  if (p.boxed) {
    // Copies already sold never mend by themselves: a patch does that, and upkeep only slows the wear. Thin upkeep
    // is measured by the wear it brings on a freshly patched product, so it stays listed after a patch.
    add('bugs', 'Bugs in the copies sold', broken,p.boxed.installed > 0 ? 'patch' : null, sick);
    const worn = better({ uptime: uptimeAt(state, Math.max(0, p.baseHealth - upkeepDrain * B.causes.wearWeeks)) });
    add('upkeep', 'Maintenance is thin', `Maintenance covered ${Math.round(100 * (1 - maintenanceShortfall))}%`, upkeepFix, better({ uptime: uptimeAt(state, p.baseHealth) }) - worn);
  } else {
    // Lost health is shared between what is draining it now: missing upkeep and a migration past its date.
    const overdue = p.migrationDueWeek !== null && p.migrationDueWeek !== undefined && state.week > p.migrationDueWeek ? state.week - p.migrationDueWeek : 0;
    const drain = upkeepDrain + (overdue ? B.missedMigrationHealth : 0);
    const upkeepPart = drain > 0 ? upkeepDrain / drain : 1;
    add('upkeep', 'Maintenance', broken,upkeepFix, sick * upkeepPart);
    add('migration', 'Missed migration', `${weeks(overdue)} overdue`, underWay(state, p, 'migration') ? null : 'migrate', sick * (1 - upkeepPart));
  }

  if (supportShortfall > 0) {
    const answered = { ...state, ops: { ...state.ops, supportShortfall: 0 } };
    add('support', 'Unanswered support', `Support covers ${Math.round(100 * (1 - supportShortfall))}% of tickets`, 'staff', revenue(answered, p, force, rivals) - base);
  }
  const update = underWay(state, p, 'update') ? null : 'update';
  // Under B.pace an update is a renewal: it gives back all the freshness, and the market's causes don't offer it.
  const pace = paceOn();
  const market = pace ? null : update;
  const released = Math.max(p.novelty, p.releaseFreshness ?? 0);
  const fades = fadeSteps(state, p) > 0;
  if (fades || released - p.novelty >= (pace ? B.pace.renewal.offerLost : B.causes.staleLoss)) {
    const years = Math.floor(weeksOld(state, p) / 52);
    add('age', 'It feels old', fades ? `No update for ${years < 2 ? 'a year and a half' : `${years} years`}` : 'An update makes it feel newer', update,
      better({ novelty: pace ? released : Math.min(released, p.novelty + B.updateFreshness), renewed: true }));
  }
  const { clones } = state.market.categories[p.category];
  add('copies', 'Copycats', `${clones} ${clones === 1 ? 'copycat' : 'copycats'} in its market`, market, against({ clones: 0 }));
  const trusted = p.model && trustedModel(state, p);
  if (rivals.rival > 0) {
    const lost = twoDigits(takenByRival(state, p, rivals));
    add('rival', `${state.rival.name} is taking customers`, `About ${count(lost)} ${lost === 1 ? 'person' : 'people'} chose it instead`, market, against({ incumbent: rivals.incumbent - rivals.rival }));
  }
  // Fewer than two asks met is a weak fit. An update can add the strength they ask for, or count a product as the
  // first of its kind once the other one is gone. With neither to gain there is no fix, and the cost is measured
  // against a fair fit.
  const fair = { audienceFit: p.audienceFit?.met < 2 ? { met: 2 } : p.audienceFit };
  if (B.audience.enabled && p.audienceFit?.met < 2) {
    const { met, asks } = p.audienceFit;
    const kindNow = audienceFit(state, p, p.audience).asks[0].met;
    const canGain = asks.some((a) => a.met === false && (a.key === 'strength' || (a.key === 'kind' && kindNow)));
    add('audience', `Not what ${AUDIENCE_DATA[p.audience].who} ${p.audience === 'everybody' ? 'wants' : 'want'}`, `Meets ${met} of their ${asks.length} asks`,
      canGain ? update : null, better(canGain ? { audienceFit: { met: met + 1 } } : fair), canGain);
  }
  // The big company counts as bigger only beside this product at its best, so its own faults are never blamed on it.
  const best = productAppeal(state, { ...p, ...fair, uptime: uptimeAt(state, Math.max(p.health, p.baseHealth)), novelty: released, model: trusted });
  // Customers who came with a takeover or an event can outnumber the market.
  const holds = Math.min(100, 100 * installedCustomers(p) / marketSize(state, p.category));
  add('rivals', 'Bigger rivals', `Holds ${holds < 10 ? holds.toFixed(1) : Math.round(holds)}% of its market`, market, against({ incumbent: Math.min(rivals.incumbent - rivals.rival, best) + rivals.rival }));
  if (p.model) {
    const model = MODELS[p.model];
    const category = CATEGORIES[p.category];
    // Only a migration already due to another vendor moves a live product; otherwise there is no fix, and the text says so.
    const next = p.migrationDueWeek !== null && p.migrationDueWeek !== undefined ? state.flags[`migrateTo_${p.id}`] : null;
    const moving = next && next !== p.model;
    const why = moving ? `it is due to move to ${MODELS[next].name}` : 'a live product keeps its vendor';
    const fix = moving && !underWay(state, p, 'migration') ? 'migrate' : null;
    const worth = better({ model: moving ? next : trusted });
    if (category.compliance && !model.complianceOk) add('compliance', 'Its model fails compliance', `${model.name} is not approved for ${category.name}, and ${why}`, fix, worth);
    else add('trust', 'A model few people trust', `${model.name}: brand trust ${Math.round(100 * model.trust)}%, and ${why}`, fix, worth);
  }
  const believable = 10 * (p.score + B.wrapperGap);
  if (p.hype > believable) add('hype', 'Oversold', `Hype ${Math.round(p.hype)}, score ${p.score.toFixed(1)}`, market, better({ hype: believable }));
  return out;
}

// Last time's order, with anything new after it, where a cause moves up only once it is worth B.causes.moveUp
// times the one above it.
function settled(found, order) {
  const was = (c) => { const i = order.indexOf(c.key); return i < 0 ? order.length : i; };
  const out = [...found].sort((a, b) => was(a) - was(b) || b.worth - a.worth);
  for (let moved = true; moved;) {
    moved = false;
    for (let i = 1; i < out.length; i++) {
      if (out[i].worth < out[i - 1].worth * B.causes.moveUp) continue;
      [out[i - 1], out[i]] = [out[i], out[i - 1]];
      moved = true;
    }
  }
  return out;
}

// The causes an update always puts right. A weak fit is one only while the update could meet one more ask.
const UPDATE_CAUSES = new Set(['age', 'copies', 'rival', 'rivals', 'hype']);

// The causes to show. When an update is the answer to all of them, the last place goes to the biggest other cause
// that can be fixed now. state is the company as today() has it.
function ranked(state, p) {
  const urgent = [outageCause(state, p), stockCause(state, p)].filter(Boolean);
  const all = [...urgent, ...settled(measured(state, p), p.causeOrder ?? [])];
  const shown = all.slice(0, B.causes.shown);
  if (!shown.every((c) => c.byUpdate)) return shown;
  const other = all.slice(B.causes.shown).find((c) => c.fix && !c.byUpdate);
  return other ? [...shown.slice(0, -1), other] : shown;
}

// The biggest of the causes shown that something can be done about, an update under way included, or else the biggest.
// An outage and an empty shelf don't count. Null when there is none. state is the company as today() has it.
export function topCause(state, p) {
  const causes = ranked(state, p).filter((c) => !c.urgent);
  return causes.find((c) => c.fix || c.byUpdate) ?? causes[0] ?? null;
}

// The biggest cause an update puts right, shown or not, or null.
export const updateCause = (state, p) => settled(measured(state, p), p.causeOrder ?? []).find((c) => c.byUpdate) ?? null;

// The job that works on each cause a person can fix, and what makes someone good at it: the skill it uses, or for
// support the hours they would put in.
export const CAUSE_JOBS = { upkeep: 'maintenance', support: 'support' };
const SKILL = { maintenance: 'reliability', support: null };
const worthAt = (state, p, skill) => (skill ? p.skills[skill] : supportHours(state, p));

const middle = (values) => {
  const v = [...values].sort((a, b) => a - b);
  return v.length ? (v[Math.floor((v.length - 1) / 2)] + v[Math.ceil((v.length - 1) / 2)]) / 2 : 0;
};

// How much a person is giving up to help: nothing, an ordinary job, or a project.
const tied = (p) => (p.assignment.type === 'idle' ? 0 : p.assignment.type === 'project' ? 2 : 1);

function helpersFor(state, type) {
  const skill = SKILL[type];
  const present = state.staff.filter((p) => p.mood !== 'away');
  const bar = middle(present.filter((p) => p.mood !== 'burnout').map((p) => worthAt(state, p, skill)));
  const could = present
    .filter((p) => p.assignment.type !== type && offered(p, type) && (type !== 'maintenance' || (p.role === 'engineer' && !responding(state, p.id))))
    .sort((a, b) => tied(a) - tied(b) || a.hiredWeek - b.hiredWeek);
  // Burnt-out people are offered only when nobody else can do the job.
  const fit = could.filter((p) => p.mood !== 'burnout');
  const able = fit.length ? fit : could;
  const skilled = able.filter((p) => worthAt(state, p, skill) >= bar);
  const picked = new Set((skilled.length < 2 ? [...skilled, ...able] : skilled).filter((p, i, all) => all.indexOf(p) === i).slice(0, B.causes.helpers));
  const rates = projectRates(state);
  return able.filter((p) => picked.has(p)).map((p) => ({
    staffId: p.id, skill, value: skill && p.skills[skill], seniority: p.seniority, energy: Math.round(100 - (p.strain ?? 0)),
    leaves: p.assignment.type === 'idle' ? null : { ...p.assignment }, ...withoutThem(state, p, rates),
  }));
}

// What leaving does to the project a person is on: how many weeks later it ships, or that it stops.
function withoutThem(state, p, rates) {
  const j = p.assignment.type === 'project' ? state.projects.find((x) => x.id === p.assignment.targetId) : null;
  if (!j) return { delay: null, stops: false };
  const now = weeksToShip(j, rates[j.id]);
  const then = weeksToShip(j, projectRates({ ...state, staff: state.staff.filter((x) => x !== p) })[j.id]);
  return { delay: now !== null && then !== null ? Math.max(0, then - now) : null, stops: now !== null && then === null };
}

// A weekly amount as the game shows that product's income: by the month, or for a boxed product by the week, after
// the retailer's share. Two digits that count; null for nothing.
function shownCost(p, weekly, kind) {
  if (!weekly) return null;
  const amount = weekly * (p.boxed ? 1 - B.preinternet.retailerShare : 52 / 12);
  return { amount: twoDigits(amount), per: p.boxed ? 'week' : 'month', kind };
}

// cost: up to how much the cause costs the product now, or for an empty shelf the sales missed this week; null for
// an outage, whose cost so far is on state.outage. The costs overlap, so they don't add up. The order holds until a
// cause is B.causes.moveUp times the one above it, so a bigger one below shows the amount of the one above. A boxed
// product's causes are ranked by what they cost once its sales settle, and show what they cost over the next
// B.causes.costWeeks. One that costs nothing in that time shows no amount and holds none below it down.
export const productCauses = (state, productId) => causeList(state, productId).map(({ byUpdate, ...c }) => c);

// The same, with whether an update puts each cause right (byUpdate).
export function causeList(state, productId) {
  const p = findProduct(state, productId);
  if (!p || p.killed) return [];
  const now = today(state);
  const year = p.boxed ? new Map(measured(now, p, yearRevenue, 0).map((c) => [c.key, c.worth])) : null;
  let above = Infinity;
  return ranked(now, p).map(({ worth, ...c }) => {
    const costs = c.urgent || !year ? worth : year.get(c.key) ?? 0;
    if (!c.urgent && costs > 0) above = Math.min(above, costs);
    const cost = c.urgent ? shownCost(p, costs, 'missed') : shownCost(p, costs > 0 ? above : 0, 'upTo');
    return { ...c, cost, helpers: c.fix === 'staff' ? helpersFor(state, CAUSE_JOBS[c.key]) : [] };
  });
}

// How a product's customers (copies in use for a boxed one) change in the week ahead, going by today's
// assignments: { joins, leaves, net }, whole numbers, net under zero while it loses them.
export function customerChange(state, productId) {
  const p = findProduct(state, productId);
  if (!p || p.killed) return { joins: 0, leaves: 0, net: 0 };
  const now = today(state);
  const force = salesForce(now);
  const target = targetCustomers(now, p);
  if (p.boxed) {
    const { joins, leaves } = boxedWeek(now, p, now.outage?.productId === p.id ? 0 : boxDemand(now, p, target, joinRate(now, p, force)));
    return { joins, leaves, net: joins - leaves };
  }
  const { reached, kept } = onlineWeek(now, p, target, force);
  const net = Math.round(kept - p.customers);
  const joins = Math.max(0, net, Math.round(reached - p.customers));
  return { joins, leaves: joins - net, net };
}

// Remembers each product's order, so causes of about the same size don't swap places every week.
export function causesSystem({ state }) {
  const now = today(state);
  for (const p of liveProducts(state)) p.causeOrder = ranked(now, p).map((c) => c.key);
}

registerSystem('causes', causesSystem, 97);
