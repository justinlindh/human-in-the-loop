// The "Falling" mark: which products lose customers fast enough to matter, why, and what an update would do about it.
// Everything here is behind B.falling.enabled.
import { B } from './balance.js';
import { clamp, sum } from './util.js';
import { registerSystem } from './registry.js';
import { causeList, today, topCause, updateCause } from './causes.js';
import { automationQuality, personEffort, planWork, projectRates, weeksToShip, zeroPoints } from './work.js';
import { customerPays, salesForce } from './products.js';
import { findProduct, liveProducts, updateProject } from './projects.js';
import { responding } from './responders.js';
import { meters } from './jobs.js';
import { suffers } from './rest.js';
import { fallingOn, weeksOld } from './fade.js';
import { AUDIENCE_DATA } from '../data/audiences.js';

const mean = (xs) => (xs.length ? sum(xs) / xs.length : 0);

// What an update needs to put each cause right. An audience asks for a strength of its own; any other cause isn't an
// update's to fix.
const NEEDS = { copies: 'novelty', age: 'polish', rival: 'features', rivals: 'features', hype: 'features' };
const statFor = (p, cause) => (cause.key === 'audience' ? (cause.byUpdate ? AUDIENCE_DATA[p.audience].stat : null) : NEEDS[cause.key] ?? null);

// A mark with nothing worth naming behind it: what is left is that the product isn't new.
const JUST_OLD = { key: 'age', detail: 'An update makes it feel newer', cost: null, fix: 'update', byUpdate: true };

const updateOf = (state, p) => state.projects.find((j) => j.kind === 'update' && j.productId === p.id) ?? null;

const reasonNow = (state, p) => (topCause(today(state), p) ?? JUST_OLD).key;

// What an update that starts now is for, and the sums its crew's average skill comes from. It works on the biggest cause
// an update puts right, even when the mark's own reason is another. Without one there is nothing for a crew to be right for.
export function newFix(state, p) {
  const now = today(state);
  const top = topCause(now, p);
  const cause = updateCause(now, p) ?? (p.falling && !top ? JUST_OLD : null);
  return { reason: (cause ?? top ?? JUST_OLD).key, stat: cause && statFor(p, cause), effort: 0, skill: 0 };
}

// The share of its customers an online product lost in the last weeks, or how far a boxed one's sales dropped. Weeks
// without sales are left out, so an empty shelf doesn't look like a fall. Null without enough weeks to tell.
function lossOf(p) {
  if (!p.boxed) {
    const { weeks } = B.falling.online;
    return p.recent?.length > weeks && p.recent[0] > 0 ? (p.recent[0] - p.recent.at(-1)) / p.recent[0] : null;
  }
  const { weeks, saleWeeks } = B.falling.boxed;
  const sold = p.boxed.salesHistory ?? [];
  if (sold.length < 2 * weeks) return null;
  const [before, last] = [sold.slice(-2 * weeks, -weeks), sold.slice(-weeks)].map((part) => part.map((x) => x.net).filter((net) => net > 0));
  return before.length < saleWeeks || last.length < saleWeeks ? null : 1 - mean(last) / mean(before);
}

// What a product brings in a week, over the last weeks.
function incomeOf(p, force) {
  const last = -B.falling.incomeWeeks;
  return p.boxed ? mean((p.boxed.salesHistory ?? []).slice(last).map((x) => x.net)) : mean((p.recent ?? []).slice(last)) * customerPays(p, force) * 12 / 52;
}

// Each live product's part of the product income, by id.
function sharesOf(state) {
  const force = salesForce(state);
  const incomes = liveProducts(state).map((p) => [p.id, Math.max(0, incomeOf(p, force))]);
  const all = sum(incomes, ([, x]) => x);
  return Object.fromEntries(incomes.map(([id, x]) => [id, all > 0 ? x / all : 0]));
}

const limits = (p) => (p.boxed ? B.falling.boxed : B.falling.online);

function mayComeOn(state, p) {
  if (state.week - (state.flags.lastDown?.[p.id] ?? -Infinity) <= B.falling.outageWeeks) return false;
  return !p.boxed || (p.boxed.stock > 0 && weeksOld(state, p) >= B.falling.boxedReleaseWeeks);
}

function markProduct(ctx, p, share) {
  const { state } = ctx;
  const loss = lossOf(p);
  if (p.falling) {
    if ((loss !== null && loss < limits(p).off) || share < B.falling.share.off) p.falling = null;
    else p.falling.reason = reasonNow(state, p);
  } else if (loss !== null && loss >= limits(p).on && share >= B.falling.share.on && mayComeOn(state, p)) {
    p.falling = { since: state.week, reason: reasonNow(state, p) };
    ctx.emit({ type: 'productFalling', productId: p.id, reason: p.falling.reason });
  }
}

// Notes a new version, before its product counts as fresh: one that comes out under the mark can turn it around.
export function noteUpdate(state, p) {
  if (!fallingOn()) return;
  const turning = (state.flags.turning ??= {});
  if (p.falling) turning[p.id] = p.version;
  else delete turning[p.id];
}

// Says once that a product grows again after such an update, while the update is new enough to be why.
function checkTurned(ctx, p) {
  const { state } = ctx;
  const { turning } = state.flags;
  if (!turning || !(p.id in turning)) return;
  const grows = !p.falling && (lossOf(p) ?? 0) < 0;
  if (grows) ctx.emit({ type: 'productTurned', productId: p.id, version: turning[p.id] });
  if (grows || weeksOld(state, p) >= limits(p).turnedWithin) delete turning[p.id];
}

export function fallingSystem(ctx) {
  if (!fallingOn()) return;
  const { state } = ctx;
  if (state.outage?.productId) (state.flags.lastDown ??= {})[state.outage.productId] = state.week;
  for (const p of state.products) {
    p.falling = p.killed ? null : p.falling ?? null;
    p.recent = p.boxed || p.killed ? [] : [...(p.recent ?? []), p.customers].slice(-1 - B.falling.online.weeks);
  }
  const shares = sharesOf(state);
  for (const p of liveProducts(state)) {
    markProduct(ctx, p, shares[p.id]);
    checkTurned(ctx, p);
  }
}

// Right after the causes, so that a mark goes by this week's order of them.
registerSystem('falling', fallingSystem, 97.5);

export function fallingInfo(state, productId) {
  const p = findProduct(state, productId);
  if (!fallingOn() || !p?.falling || p.killed) return null;
  const { since, reason } = p.falling;
  const updating = !!updateOf(state, p);
  const causes = causeList(state, p.id);
  // The week's figures may have moved on since the mark was last looked at.
  const cause = causes.find((c) => c.key === reason) ?? topCause(today(state), p) ?? { ...JUST_OLD, fix: updating ? null : 'update' };
  const { detail, cost = null, fix } = causes.find((c) => c.key === cause.key) ?? cause;
  return { since, loss: Math.max(0, lossOf(p) ?? 0), share: sharesOf(state)[p.id], reason: cause.key, detail, cost, stat: statFor(p, cause), fix, updating };
}

// The work a crew does on an update in a week, and that work times their skill in what it needs. Agents count with their
// own quality as a skill, or as a share of the people they work with.
function crewWeek(state, people, agents, stat) {
  const efforts = people.map((p) => [p, sum(Object.values(personEffort(state, p)))]);
  const work = sum(efforts, ([, e]) => e);
  const skill = stat ? sum(efforts, ([p, e]) => e * p.skills[stat]) : 0;
  const own = agents > 0 ? 100 * Math.max(0, automationQuality(state) - B.qualityBase) : 0;
  const agentSkill = stat ? Math.max(own, work > 0 ? B.autoAssistQuality * skill / work : 0) : 0;
  return { effort: work + agents, skill: skill + agents * agentSkill };
}

// Adds a week's work to an update's sums. part: how much of the week's work counted.
export function countCrew(ctx, j, part) {
  if (!j.fix || !(part > 0)) return;
  const ids = new Set((ctx.contributors?.[j.id] ?? []).map((c) => c.staffId));
  const week = crewWeek(ctx.state, ctx.state.staff.filter((p) => ids.has(p.id)), ctx.weekAgentEffort?.[j.id] ?? 0, j.fix.stat);
  j.fix.effort += week.effort * part;
  j.fix.skill += week.skill * part;
}

// How right a crew is for what an update needs, 0 to 1.
function fitOf({ effort, skill }) {
  const [none, all] = B.falling.skill;
  return effort > 0 ? clamp((skill / effort - none) / (all - none), 0, 1) : 0;
}

// The freshness an update brings when it ships this many weeks after the last release.
const freshens = (fit, weeks) => (B.falling.freshness.base + B.falling.freshness.crew * fit) * clamp(weeks / B.falling.fullAfter, 0, 1);

// What the update that ships now does: the freshness it gives back, and whether it keeps the product's score up.
export function updateResult(state, p, j) {
  if (!fallingOn() || !j.fix) return { gain: B.updateFreshness, keepsScore: false };
  const fit = fitOf(j.fix);
  return { gain: freshens(fit, weeksOld(state, p)), keepsScore: fit >= B.falling.keepsScore };
}

// The company with these people, and nobody else, on the product's update: the one under way, or one started now.
export function withUpdate(state, p, staffIds) {
  const j = updateOf(state, p) ?? { ...updateProject(state, p), id: 'preview', progress: 0, stats: zeroPoints() };
  const crew = new Set(staffIds);
  const on = (x) => x.assignment.type === 'project' && x.assignment.targetId === j.id;
  const job = (x) => (crew.has(x.id) ? { type: 'project', targetId: j.id } : on(x) ? { type: 'idle', targetId: null } : x.assignment);
  const s = { ...state, projects: state.projects.includes(j) ? state.projects : [...state.projects, j], staff: state.staff.map((x) => ({ ...x, assignment: job(x) })) };
  return { s, j, weeks: s.staff.some(on) ? weeksToShip(j, projectRates(s)[j.id]) : null };
}

export function updatePreview(state, productId, staffIds) {
  const p = findProduct(state, productId);
  if (!fallingOn() || !p || p.killed) return null;
  const ids = Array.isArray(staffIds) ? staffIds : [];
  const { s, j, weeks } = withUpdate(state, p, ids);
  const fix = j.fix ?? newFix(state, p);
  const crew = s.staff.filter((x) => x.mood !== 'away' && ids.includes(x.id) && !responding(s, x.id));
  const week = crewWeek(s, crew, planWork(s).weekAgentEffort[j.id] ?? 0, fix.stat);
  // The rest of the work goes on as in this week.
  const rest = week.effort > 0 ? (j.pointsNeeded - j.progress) / week.effort : 0;
  const fit = fitOf({ effort: fix.effort + week.effort * rest, skill: fix.skill + week.skill * rest });
  // Whole weeks that pass before the one it ships in.
  const until = Math.max(0, (weeks ?? 0) - 1);
  const old = weeksOld(state, p) + until;
  const fresh = Math.max(0, p.novelty - B.noveltyDecay * until);
  const gain = Math.min(10 - fresh, freshens(fit, old));
  const { some, good } = B.falling.outlook;
  return {
    reason: fix.reason, stat: fix.stat, fit, outlook: gain >= good ? 'good' : gain >= some ? 'some' : 'little',
    soon: Math.max(0, B.falling.fullAfter - old), weeks, worse: ids.length ? suffers(state, meters(state), meters(s)) : [],
  };
}

// Fills in what a save from before these rules lacks. Its products are eased into the fade, and an update under way
// counts only the crew from here on.
export function addFallingFields(state) {
  if (state.products.some((p) => !('recent' in p))) state.flags.fadeFrom ??= state.week;
  for (const p of state.products) { p.falling ??= null; p.recent ??= []; }
  for (const j of state.projects) {
    const p = j.kind === 'update' && findProduct(state, j.productId);
    if (!('fix' in j)) j.fix = p ? newFix(state, p) : null;
  }
}
