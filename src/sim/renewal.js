// Renewing a product: an update that comes out as a second launch. With B.pace on, the office suggests up to
// B.pace.renewal.round products at once and renews one after another (state.flags.renewalQueue holds the rest of the
// round), and asks before a version goes out that reviewers would like less than the one before.
import { B } from './balance.js';
import { clamp, round, sum } from './util.js';
import { getAction, registerDecisionDetails, registerSystem } from './registry.js';
import { ageing, paceOn } from './pace.js';
import { STATS } from './staff.js';
import { planWork, projectRates, weeksToShip } from './work.js';
import { BALANCED, cancelProject, findProduct, judgeWork, liveProducts, updateProject } from './projects.js';
import { boxDemand, churnRate, competition, customerPays, joinRate, maintenanceNeed, marketSize, productAppeal, relaunchFor, salesForce, uptimeAt } from './products.js';
import { copyBrings } from './boxed.js';
import { raiseDecision } from './events.js';
import { emitChat, reactionsFor } from './chat.js';
import { sideRng } from './rng.js';
import { scoreParts, updateReason } from './score-reason.js';
import { EVENTS } from '../data/events.js';

const rules = () => B.pace.renewal;
const lostFreshness = (p) => (p.releaseFreshness ?? 0) - p.novelty;
const isRenewal = (j) => j.kind === 'update';
const crewOf = (state, j) => state.staff.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id);

// What a product earns over the next B.pace.renewal.gainWeeks, left alone or renewed today, with everything around it
// as it is now. A boxed product is taken to stay in stock.
function earns(state, product, renewed) {
  const x = { ...product, uptime: uptimeAt(state, product.health), boxed: product.boxed ? { ...product.boxed } : undefined };
  if (renewed) Object.assign(x, { novelty: Math.max(x.novelty, x.releaseFreshness ?? 0), relaunch: relaunchFor(state, product) });
  const force = salesForce(state);
  const rivals = competition(state, x);
  const others = rivals.total - rivals.appeal;
  const then = { ...state };
  let total = 0;
  for (let w = 0; w < rules().gainWeeks; w++) {
    then.week = state.week + w;
    const appeal = productAppeal(then, x);
    const target = marketSize(then, x.category) * appeal / (others + appeal);
    const joins = joinRate(then, x, force);
    if (x.boxed) {
      const sold = boxDemand(then, x, target, joins);
      x.boxed.installed += sold - x.boxed.installed / B.preinternet.upgradeWeeks;
      total += sold * copyBrings();
    } else {
      if (x.customers < target) x.customers += (target - x.customers) * Math.min(1, joins);
      x.customers *= 1 - churnRate(then, x, force);
      total += x.customers * customerPays(x, force) * 12 / 52;
    }
    x.novelty = Math.max(0, x.novelty - ageing(state.ops.maintenanceShortfall ?? 0));
  }
  return total;
}

// How much more a month a product brings when it is renewed now than when it is left alone, on average.
export const renewalGain = (state, product) => Math.round((earns(state, product, true) - earns(state, product, false)) / (rules().gainWeeks * 12 / 52));

const skill = (p) => sum(STATS, (st) => p.skills[st]);
const builds = (p) => p.mood !== 'away' && (p.role === 'engineer' || p.role === 'designer' || p.founder);

// Who the office puts on a renewal: idle builders, the best first, up to a usual crew for the size. With none idle, one
// from maintenance when it stays covered without them, else the best of the biggest crew that has two or more.
export function renewalCrew(state, size) {
  const idle = state.staff.filter((p) => builds(p) && p.assignment.type === 'idle').sort((a, b) => skill(b) - skill(a));
  if (idle.length) return idle.slice(0, B.jobs.crew[size] ?? B.jobs.crew.small);
  const need = maintenanceNeed(state);
  const spare = state.staff.filter((p) => builds(p) && p.assignment.type === 'maintenance')
    .find((p) => planWork({ ...state, staff: state.staff.filter((x) => x !== p) }).maintenance >= need);
  if (spare) return [spare];
  const crew = state.projects.map((j) => crewOf(state, j).filter(builds)).filter((c) => c.length > 1).sort((a, b) => b.length - a.length)[0] ?? [];
  return [...crew].sort((a, b) => a.founder - b.founder || skill(b) - skill(a)).slice(0, 1);
}

const send = (ctx, crew, projectId) => { for (const p of crew) getAction('assign')(ctx, { staffId: p.id, assignment: { type: 'project', targetId: projectId } }); };

// { productId, gain, weeks, crewIds, borrowed }: what renewing this product now would bring a month, how many weeks the
// work takes with the crew the office would send, and who they are. weeks: null when nobody would work on it.
// borrowed: { staffId, projectId } when the one it sends leaves another project for it, else null.
export function renewalPlan(state, product) {
  const crew = renewalCrew(state, product.size);
  const job = { ...updateProject(state, product), id: 'renewal', progress: 0 };
  const staffed = { ...state, projects: [...state.projects, job], staff: state.staff.map((p) => (crew.includes(p) ? { ...p, assignment: { type: 'project', targetId: job.id } } : p)) };
  const leaves = crew.find((p) => p.assignment.type === 'project');
  return { productId: product.id, gain: renewalGain(state, product), weeks: weeksToShip(job, projectRates(staffed)[job.id]), crewIds: crew.map((p) => p.id),
    borrowed: leaves ? { staffId: leaves.id, projectId: leaves.assignment.targetId } : null };
}

// The same for a product's own page: null with B.pace off, and while the product is gone or being worked on.
export function renewalPreview(state, productId) {
  const product = findProduct(state, productId);
  if (!paceOn() || !product || product.killed || state.projects.some((j) => j.productId === productId)) return null;
  return renewalPlan(state, product);
}

// The products worth suggesting, the one that brings the most first; [] when none has aged enough to ask about.
export function renewalChoices(state) {
  const live = liveProducts(state).filter((p) => !state.projects.some((j) => j.productId === p.id));
  if (!live.some((p) => lostFreshness(p) >= rules().offerLost)) return [];
  return live.filter((p) => lostFreshness(p) >= rules().listLost).map((p) => renewalPlan(state, p)).filter((x) => x.gain > 0).sort((a, b) => b.gain - a.gain);
}

export function renewalSystem(ctx) {
  const { state } = ctx;
  if (!paceOn()) return;
  const running = state.projects.filter(isRenewal);
  if (running.length) {
    state.flags.lastRenewalWeek = state.week;
    // One that everybody left gets people again, or it would keep every other product waiting.
    for (const j of running) if (!crewOf(state, j).length) send(ctx, renewalCrew(state, j.size), j.id);
    return;
  }
  if (state.flags.renewalQueue?.length) { startNext(ctx); return; }
  if (state.week - (state.flags.lastRenewalWeek ?? -Infinity) < rules().gapWeeks || asked(state, 'renewal_offer')) return;
  if (!renewalChoices(state).length) return;
  raiseDecision(ctx, 'renewal_offer', null, { queue: true });
}
registerSystem('renewals', renewalSystem, 41);

const money = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${n}`);
const weeksOf = (n) => (n === null ? 'Nobody is free. It starts as soon as somebody is.' : `About ${n} ${n === 1 ? 'week' : 'weeks'} of work.`);

registerDecisionDetails('renewal_offer', (state) => {
  if (state.projects.some(isRenewal)) return null;
  const round = renewalChoices(state).slice(0, rules().round);
  const [first, ...others] = round;
  if (!first) return null;
  const names = round.map((x) => findProduct(state, x.productId).name);
  const weeks = round.some((x) => x.weeks === null) ? null : sum(round, (x) => x.weeks);
  return {
    subjectId: first.productId, fill: { gain: money(sum(round, (x) => x.gain)), work: weeksOf(weeks), products: `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` },
    fields: { renewal: { ...first, others } },
    ...(others.length ? { words: EVENTS.renewal_offer.roundWords } : { blocked: { some: 'Nothing else needs it yet' } }),
  };
});

// The player's answer to a suggestion: the products to renew, one after another in this order; none for not now.
export function answerRenewal(ctx, productIds) {
  const { state } = ctx;
  state.flags.lastRenewalWeek = state.week;
  state.flags.renewalQueue = [...productIds];
  startNext(ctx);
}

// Starts the next renewal of the round. A product that is gone or already being worked on is skipped; with nobody there
// to build it, the round waits.
function startNext(ctx) {
  const { state } = ctx;
  const queue = state.flags.renewalQueue;
  while (queue.length) {
    const product = findProduct(state, queue[0]);
    if (product && !product.killed && !state.projects.some((j) => j.productId === product.id)) {
      state.flags.lastRenewalWeek = state.week;
      const crew = renewalCrew(state, product.size);
      const started = getAction('startProject')(ctx, { kind: 'update', productId: product.id });
      if (!started.ok) return;
      queue.shift();
      send(ctx, crew, started.projectId);
      return;
    }
    queue.shift();
  }
}

// Whether a card with this event is open, in the ask queue or scheduled, for this subject when one is given.
function asked(state, eventId, subjectId = null) {
  const same = (x) => x?.eventId === eventId && (subjectId === null || x.subjectId === subjectId);
  return same(state.pendingDecision) || (state.asks ?? []).some((a) => same(a.ref)) || state.scheduled.some((x) => x.kind === 'event' && same(x.payload));
}

// What reviewers make of a renewal: { target, parts }. Better work raises the score and sound work, B.pace.renewal.sound
// of the standard its last version was held to, keeps it. A trend can only help. Extra weeks after the work was done win
// back the old score at most. A product with nothing kept about its last version goes up to what the work alone earns.
export function renewedScore(project, product, made, base) {
  const last = product.scoreParts ?? null;
  const bar = last?.bar ?? made.bar;
  const sound = bar * rules().sound;
  let parts = made;
  let change;
  if (last) {
    const best = project.renewal?.extra ? Math.min(made.quality, last.quality) : made.quality;
    const quality = made.quality >= last.quality ? best : made.quality >= sound ? last.quality : last.quality - (Math.min(last.quality, sound) - made.quality);
    const trend = Math.max(last.trend, made.trend);
    parts = { ...made, quality, bar, trend };
    change = B.reviewScale * (quality - last.quality) / bar + B.fitScoreScale * last.combo * (trend - last.trend) - B.balancePenalty * (made.low.length - last.low.length);
  } else change = made.quality >= sound ? Math.max(0, base - product.score) : -B.reviewScale * (sound - made.quality) / bar;
  const target = clamp(product.score + change + rules().fresh, 1, 10);
  return { target: project.renewal?.extra ? Math.min(target, product.score) : target, parts };
}

// The score a renewal would get with the work as it stands: { score, was, reason }.
function scoreAhead(state, project, product) {
  const made = judgeWork(state, project);
  const { target, parts } = renewedScore(project, product, scoreParts(state, project, crewOf(state, project), made), made.base);
  const score = round(target, 1);
  return { score, was: product.score, reason: updateReason(score, product.score, parts, product.scoreParts ?? null, product.version + 1).text };
}
const worse = ({ score, was }) => round(was - score, 1) >= rules().askDrop;

// Where a renewal is heading, from halfway on: { score, was, reason } while it would come out clearly worse, else null.
export function renewalOutlook(state, projectId) {
  const j = state.projects.find((x) => x.id === projectId);
  const product = j && isRenewal(j) ? findProduct(state, j.productId) : null;
  if (!paceOn() || !product || j.progress < j.pointsNeeded * rules().warnFrom) return null;
  const ahead = scoreAhead(state, { ...j, pointsNeeded: j.progress }, product);
  return worse(ahead) ? ahead : null;
}

// from: the first week worked in them.
const addWeeks = (project, from) => { project.renewal = { ...project.renewal, extra: true, extraUntil: from + rules().extraWeeks }; };

// Whether a renewal whose work is done stays in: its extra weeks aren't over, or the question about a lower score waits.
// The office gives one that would come out clearly worse its first extra weeks without asking, if somebody works on it.
export function holdRenewal(ctx, project) {
  const { state } = ctx;
  if (!paceOn() || !isRenewal(project) || project.renewal?.release) return false;
  if (inExtraWeeks(state, project)) return true;
  const product = findProduct(state, project.productId);
  if (!product || product.killed || !worse(scoreAhead(state, project, product))) return false;
  if (!project.renewal?.extra && crewOf(state, project).length) {
    // This week's work is done, so they start next week.
    addWeeks(project, state.week + 1);
    // Its id and reactions are its own, so the post changes nothing else in the game.
    emitChat(ctx, { id: `renewal-extra-${project.id}`, channel: 'general', from: '@officebot', text: `${product.name} gets ${rules().extraWeeks} more weeks. It isn't as good as the last version yet.`,
      reactions: reactionsFor(state, sideRng(state.seed, 'renewal-extra', state.week), 'general', null) });
    return true;
  }
  if (!asked(state, 'renewal_release', product.id)) raiseDecision(ctx, 'renewal_release', product.id, { queue: true });
  return true;
}

// Notes a week of work on a renewal: what dropping it would lose.
export function countWork(project) {
  if (paceOn() && isRenewal(project)) project.renewal = { ...project.renewal, worked: (project.renewal?.worked ?? 0) + 1 };
}

export const inExtraWeeks = (state, project) => state.week < (project.renewal?.extraUntil ?? 0);

// A week of extra work on a finished renewal: it goes into what is missing first, and the rest where the crew is good.
export function addExtraWork(project, gained) {
  const { stats } = project;
  const pool = sum(STATS, (st) => gained[st]);
  if (pool <= 0) return;
  const all = sum(STATS, (st) => stats[st]) + pool;
  let left = pool;
  for (const st of [...BALANCED].sort((a, b) => stats[a] - stats[b])) {
    const put = clamp(all * B.pace.renewal.enough - stats[st], 0, left);
    stats[st] += put;
    left -= put;
  }
  for (const st of STATS) stats[st] += left * gained[st] / pool;
}

const waiting = (state, productId) => state.projects.find((j) => isRenewal(j) && j.productId === productId && j.progress >= j.pointsNeeded && !inExtraWeeks(state, j) && !j.renewal?.release);

registerDecisionDetails('renewal_release', (state, productId) => {
  const j = waiting(state, productId);
  const product = findProduct(state, productId);
  if (!j || !product || product.killed) return null;
  const ahead = scoreAhead(state, j, product);
  if (!worse(ahead)) return null;
  return { subjectId: productId, fill: { score: ahead.score.toFixed(1), was: ahead.was.toFixed(1), why: ahead.reason[0].toLowerCase() + ahead.reason.slice(1), extra: String(rules().extraWeeks) },
    fields: { release: { projectId: j.id, ...ahead, weeks: j.renewal?.worked ?? 0 } }, blocked: crewOf(state, j).length ? {} : { extend: 'Nobody works on it' } };
});

// The player's answer: 'extend' keeps the crew on it, 'release' lets it out as it is, 'drop' loses the work.
export function answerRelease(ctx, productId, answer) {
  const { state } = ctx;
  const j = waiting(state, productId);
  if (!j) return;
  if (answer === 'extend') addWeeks(j, state.week);
  else if (answer === 'release') j.renewal = { ...j.renewal, release: true };
  else if (answer === 'drop') cancelProject(ctx, j.id);
}
