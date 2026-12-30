import { addToRecord } from './record.js';
import { B } from './balance.js';
import { int, range, pick, createRng } from './rng.js';
import { clamp, round, sum, newId, marketYear, shortText } from './util.js';
import { registerAction, registerSystem } from './registry.js';
import { STATS, defaultAssignment } from './staff.js';
import { zeroPoints } from './work.js';
import { comboFit } from '../data/combos.js';
import { TRENDS } from '../data/trends.js';
import { PRESS, REVIEW_QUOTES, AI_REVIEW_QUOTES } from '../data/press.js';
import { CATEGORIES } from '../data/categories.js';
import { RESEARCH, RESEARCH_ANNOUNCE } from '../data/research.js';
import { PACK_COPY } from '../data/packs.js';
import { packOn } from './packs.js';
import { ANGLES } from '../data/angles.js';
import { lockedReason } from './unlocks.js';
import { eraAtLeast, eraIndex } from './eras.js';
import { emitChat } from './chat.js';
import { squadsAfterProject } from './squads.js';
import { noteReleaseCrew } from './release-crew.js';
import { bumpDebt } from './debt.js';
import { raiseDecision } from './events.js';
import { startFirstTest, holdFirstLaunch, endFirstTest, firstTestReviews } from './first-test.js';
import { askFunding, fundingOpen } from './funding.js';
import { applyCompatibility, compatibleLaunch } from './web2.js';
import { y2kProjectOpen } from './y2k.js';
import { Y2K_PROJECT } from '../data/y2k.js';
import { isPeriod, periodCopy } from '../data/period-content.js';
import { newInventory, applyMaster, launchEvent } from './boxed.js';
import { announceLaunch, recordRelease, releaseFigures } from './launch-note.js';
import { scoreParts, newReason, updateReason } from './score-reason.js';
import { audienceCampaign, isAudience, releaseToAudience } from './audience.js';
import { paceOn } from './pace.js';
import { relaunchFor } from './products.js';
import { fallingFields, fallingOn, fixField } from './fade.js';
import { countCrew, newFix, noteUpdate, updateResult } from './falling.js';
import { addExtraWork, countWork, holdRenewal, inExtraWeeks, renewedScore } from './renewal.js';

const STAT_LABEL = { features: 'Features', polish: 'Polish', reliability: 'Reliability', novelty: 'New ideas' };

export function trendMods(state, category, angle) {
  const t = TRENDS[state.market.trend] ?? TRENDS.steady;
  return (t.angleMods[angle] ?? 1) * (t.categoryMods[category] ?? 1);
}

export const isLive = (p) => !p.killed;
export const liveProducts = (state) => state.products.filter(isLive);
// The week each product last launched or shipped a new version, which is what the Saasies judge. Migrations, mailed
// patches and products bought from another company leave no mark here.
export const noteRelease = (state, p, week = state.week) => { (state.flags.releasedWeek ??= {})[p.id] = week; };
export const findProduct = (state, id) => state.products.find((p) => p.id === id);

// A product's work with an update's added to it.
export const updatedStats = (product, update) => Object.fromEntries(STATS.map((st) => [st, product.stats[st] * B.updateKeeps + update.stats[st]]));

// What reviewers make of a finished project's work, before each outlet's own taste. Quality is stat points per point of
// effort (the team's skill mix), judged against a bar that rises each year the project started, up to a cap; combo fit and
// trends add or subtract a flat amount.
export function judgeWork(state, project) {
  const stats = project.stats;
  const total = sum(STATS, (st) => stats[st]);
  const yearIndex = marketYear(state, project.startedWeek ?? state.week);
  const effort = project.pointsNeeded ?? B.sizes[project.size].points;
  const quality = effort > 0 ? total / effort : 0;
  const bar = 1 + B.expectationGrowth * Math.min(yearIndex, B.expectationYearsCap);
  const combo = comboFit(project.category, project.angle);
  const trend = trendMods(state, project.category, project.angle);
  const fit = combo * trend;
  const starved = BALANCED.filter((st) => total <= 0 || stats[st] / total < B.balancePenaltyBelow);
  const pulls = { quality: B.reviewScale * (quality / bar - 1), fit: B.fitScoreScale * (fit - 1), balance: -B.balancePenalty * starved.length };
  const base = clamp(B.reviewBase + pulls.quality + pulls.fit + pulls.balance, 1, 10);
  return { base, fit, quality, pulls, starved, bar, combo, trend };
}

// Scores a finished project. Uses rng for per-outlet noise.
// `remember` is for reviews the player will see: their quotes join the run's memory (see pressReviews).
export function reviewScore(state, project, { remember = false } = {}) {
  const made = judgeWork(state, project);
  const reviews = pressReviews(state, made.base, { update: project.kind === 'update', remember });
  return { score: meanScore(reviews), reviews, ...made };
}

export const BALANCED =['features', 'polish', 'reliability'];

// The product score is the outlets' mean at the precision the game shows.
const meanScore = (reviews) => round(sum(reviews, (r) => r.score) / reviews.length, 1);

// The lowest target that gives a product this score or more, since the outlets score in half points.
const atLeast = (score) => Math.min(10, Math.ceil(score * 2 * PRESS.length - 1e-9) / (2 * PRESS.length));

// One review per outlet around a target score, each with a different quote that fits a first launch or an
// update. The product's score is then the mean of these, so what the popup shows always adds up.
// Uncentred reviews draw an offset then a quote per outlet from state.rng, outlet by outlet.
// Centred reviews (shifted so they average to the target) are only for display, so they draw from their own
// stream and leave state.rng exactly as it would otherwise be.
// With `remember`, quotes shown earlier in the run (state.flags.shownQuotes) wait until every quote that fits
// has had its turn. Each quote is still one draw, so memory changes the words and never the random stream.
export function pressReviews(state, target, { update = false, centered = false, exact = false, rng = state.rng, remember = false } = {}) {
  const used = new Set();
  const shown = remember ? (state.flags.shownQuotes ??= []) : [];
  const quoteFor = (score) => {
    const band = score < 5 ? 'low' : score >= 8 ? 'high' : 'mid';
    const all = eraIndex(state) > 0 ? [...REVIEW_QUOTES[band], ...AI_REVIEW_QUOTES[band]] : REVIEW_QUOTES[band];
    const fits = all.filter((q) => typeof q === 'string' || q.when === (update ? 'update' : 'first')).map((q) => (typeof q === 'string' ? q : q.text));
    let fresh = fits.filter((q) => !used.has(q) && !shown.includes(q));
    if (!fresh.length && remember) {
      // Every quote that fits has been shown: a new pass starts. This review's quotes and the last few shown
      // before it (one launch's worth) sit the new pass out, so neighbouring launches never share one.
      const recent = shown.filter((q) => fits.includes(q) && !used.has(q)).slice(-PRESS.length);
      const keep = shown.filter((q) => !fits.includes(q) || used.has(q) || recent.includes(q));
      shown.splice(0, shown.length, ...keep);
      fresh = fits.filter((q) => !used.has(q) && !shown.includes(q));
      if (!fresh.length) fresh = fits.filter((q) => !used.has(q));
    }
    const quote = pick(rng, fresh.length ? fresh : fits);
    used.add(quote);
    if (remember) shown.push(quote);
    return quote;
  };
  const toHalf = (x) => Math.round(clamp(x, 1, 10) * 2) / 2;
  if (!centered) {
    return PRESS.map((outlet) => {
      const score = toHalf(target + range(rng, -B.reviewNoise, B.reviewNoise));
      return { outlet: periodCopy(state, 'press', outlet).name, score, quote: quoteFor(score) };
    });
  }
  const offsets = PRESS.map(() => range(rng, -B.reviewNoise, B.reviewNoise));
  const shift = sum(offsets, (o) => o) / offsets.length;
  const raw = offsets.map((o) => clamp(target + o - shift, 1, 10));
  const scores = raw.map(toHalf);
  // Rounding each outlet to a half point can move their mean off the target. Nudge the outlets that rounded
  // furthest, half a point each, until the halves add up to the sum nearest the target's.
  const want = Math.round(clamp(target, 1, 10) * 2 * scores.length);
  let gap = want - Math.round(sum(scores, (x) => x) * 2);
  const order = scores.map((_, i) => i).sort((a, b) => Math.sign(gap) * ((raw[b] - scores[b]) - (raw[a] - scores[a])) || a - b);
  // One round can fall short of a target close to 1 or 10, where some outlets have no room left; `exact` goes on.
  do {
    for (const i of order) {
      if (!gap) break;
      const next = scores[i] + Math.sign(gap) / 2;
      if (next < 1 || next > 10) continue;
      scores[i] = next;
      gap -= Math.sign(gap);
    }
  } while (exact && gap);
  return PRESS.map((outlet, i) => ({ outlet: periodCopy(state, 'press', outlet).name, score: scores[i], quote: quoteFor(scores[i]) }));
}

// Founders built the company, so any founder can build, whatever their role.
export const freeBuilders = (state) => state.staff.some((p) => p.mood !== 'away' && (p.role === 'engineer' || p.role === 'designer' || p.founder));

function baseProject(state, fields) {
  return {
    id: newId(state, 'j'), kind: fields.kind, name: fields.name, category: fields.category ?? null, angle: fields.angle ?? null,
    model: fields.model ?? null, size: fields.size ?? 'small', researchId: fields.researchId ?? null, pointsNeeded: fields.pointsNeeded, progress: 0,
    stats: zeroPoints(), productId: fields.productId ?? null, startedWeek: state.week, bankedHype: 0, agentEffort: 0, userTest: null,
    audience: fields.audience ?? null, audienceCost: fields.audience ? audienceCampaign(state, fields.audience).cost : null, ...fixField(),
  };
}

// The project that updates a product, started this week.
export const updateProject = (state, pr) => ({
  kind: 'update', name: `${pr.name} v${pr.version + 1}`, category: pr.category, angle: pr.angle, model: pr.model, size: pr.size, productId: pr.id,
  pointsNeeded: (B.sizes[pr.size].points * B.updatePointsMult) * (1 + B.pointsGrowthPerYear * marketYear(state)),
});

function validateNew(state, a) {
  const size = B.sizes[a.size];
  if (!size) return 'Unknown size';
  if (!state.market.unlockedCategories.includes(a.category)) return 'Category is locked';
  if (!state.market.unlockedAngles.includes(a.angle)) return 'Angle is locked';
  if (a.angle === 'boxed' && eraAtLeast(state, 'classic')) return 'Boxed releases start before Classic';
  if (ANGLES[a.angle].ai) {
    const m = state.models[a.model];
    if (!m || !m.available || m.deprecated) return 'Model is not available';
  }
  if (a.audience !== null && a.audience !== undefined && !isAudience(a.audience)) return 'No such audience';
  if (state.officeStage < size.minStage) return 'Needs a bigger office';
  if (state.cash < size.cost) return 'Not enough cash';
  return null;
}

registerAction('startProject', (ctx, a) => {
  const { state } = ctx;
  const yearIndex = marketYear(state);
  let project;
  if (a.kind === 'new') {
    const reason = validateNew(state, a);
    if (reason) return { ok: false, reason };
    // A name is 1 to productNameMax characters after trimming; with no name at all the product gets a default.
    const given = a.name === undefined || a.name === null ? null : String(a.name).trim();
    if (given === '') return { ok: false, reason: 'Needs a name' };
    if (given && given.length > B.productNameMax) return { ok: false, reason: `Names are ${B.productNameMax} characters at most` };
    if (!freeBuilders(state)) return { ok: false, reason: 'Nobody is free to build it' };
    const name = given ?? `${CATEGORIES[a.category].name}${isPeriod(state) ? 'Works' : ANGLES[a.angle].ai ? ' AI' : 'ly'}`.slice(0, B.productNameMax);
    state.cash -= B.sizes[a.size].cost;
    project = baseProject(state, {
      kind: 'new', name, category: a.category, angle: a.angle, model: ANGLES[a.angle].ai ? a.model : null, size: a.size,
      pointsNeeded: B.sizes[a.size].points * (1 + B.pointsGrowthPerYear * yearIndex), audience: B.audience.enabled ? a.audience : null,
    });
  } else if (a.kind === 'update' || a.kind === 'migration') {
    const pr = findProduct(state, a.productId);
    if (!pr || pr.killed) return { ok: false, reason: 'No such product' };
    if (a.kind === 'migration' && pr.migrationDueWeek === null) return { ok: false, reason: 'No migration needed' };
    if (state.projects.some((j) => j.productId === pr.id && j.kind === a.kind)) return { ok: false, reason: 'Already in progress' };
    if (!freeBuilders(state)) return { ok: false, reason: 'Nobody is free to build it' };
    project = baseProject(state, a.kind === 'update' ? updateProject(state, pr) : {
      kind: a.kind, name: `${pr.name} migration`,
      category: pr.category, angle: pr.angle, model: state.flags[`migrateTo_${pr.id}`] ?? pr.model, size: pr.size, productId: pr.id,
      pointsNeeded: B.migrationPoints * (1 + B.pointsGrowthPerYear * yearIndex),
    });
    if (a.kind === 'update' && fallingOn()) project.fix = newFix(state, pr);
  } else if (a.kind === 'refactor' || a.kind === 'craft') {
    if (state.projects.some((j) => j.kind === a.kind)) return { ok: false, reason: 'Already in progress' };
    if (!freeBuilders(state)) return { ok: false, reason: 'Nobody is free to build it' };
    project = baseProject(state, {
      kind: a.kind, name: a.kind === 'refactor' ? 'The Big Refactor' : 'Craft project',
      pointsNeeded: a.kind === 'refactor' ? B.refactorPoints : B.craftPoints,
    });
  } else if (a.kind === 'y2k_compliance') {
    if (!y2kProjectOpen(state)) return { ok: false, reason: `Y2K contracts are available in ${B.y2k.year}, one at a time, up to ${B.y2k.contractLimit} per company` };
    if (!freeBuilders(state)) return { ok: false, reason: 'Nobody is free to build it' };
    project = baseProject(state, { kind: a.kind, name: Y2K_PROJECT.name, pointsNeeded: B.y2k.contractPoints });
  } else if (a.kind === 'research') {
    const r = periodCopy(state, 'research', RESEARCH[a.researchId]);
    if (!r) return { ok: false, reason: 'Unknown research' };
    const locked = lockedReason(state, 'research');
    if (locked) return { ok: false, reason: locked };
    if (r.ai && !eraAtLeast(state, 'agents')) return { ok: false, reason: 'Arrives with the Agents era' };
    if (state.research.done.includes(r.id)) return { ok: false, reason: 'Already researched' };
    if (r.requires && !state.research.done.includes(r.requires)) return { ok: false, reason: `Requires ${periodCopy(state, 'research', RESEARCH[r.requires]).name}` };
    if (state.projects.some((j) => j.researchId === r.id)) return { ok: false, reason: 'Already in progress' };
    if (!freeBuilders(state)) return { ok: false, reason: 'Nobody is free to build it' };
    project = baseProject(state, { kind: 'research', name: r.name, researchId: r.id, pointsNeeded: r.points });
  } else {
    return { ok: false, reason: 'Unknown project kind' };
  }
  applyCompatibility(state, project);
  state.projects.push(project);
  ctx.emit({ type: 'toast', text: `Started: ${project.name}`, tone: 'info' });
  if (project.kind === 'new' && fundingOpen(state)) askFunding(ctx);
  return { ok: true, projectId: project.id };
});

const shares = (stats) => {
  const total = sum(STATS, (st) => stats[st]);
  return (st) => (total > 0 ? stats[st] / total : 0);
};

function launchNew(ctx, j, team) {
  const { state } = ctx;
  const review = reviewScore(state, j, { remember: true });
  const reviews = firstTestReviews(j, review.reviews);
  const share = shares(j.stats);
  const baseHealth = clamp(50 + 150 * share('reliability'), 30, 100);
  const product = {
    id: newId(state, 'p'), name: j.name, category: j.category, angle: j.angle, model: j.model,
    modelVersion: j.model ? state.models[j.model].version : 0, version: 1, size: j.size,
    stats: { ...j.stats }, score: meanScore(reviews), reviewBase: review.base, reviews,
    customers: 0, mrr: 0, hype: clamp(j.bankedHype, 0, 100),
    novelty: clamp(30 * share('novelty') * review.fit, 0, 10),
    health: baseHealth, baseHealth, uptime: 1, launchedWeek: state.week,
    copyAtWeek: state.week + int(state.rng, B.copyDelayWeeks[0], B.copyDelayWeeks[1]),
    copied: false, wrapperHit: false, ownerId: null, migrationDueWeek: null, killed: false, causeOrder: [],
    userTest: j.userTest ? { ...j.userTest } : null, audience: j.audience ?? null, audienceFit: null, ...fallingFields(),
  };
  product.scoreParts = scoreParts(state, j, team, review);
  product.scoreReason = newReason(product.score, product.scoreParts);
  endFirstTest(state, j);
  state.products.push(product);
  noteRelease(state, product);
  if (j.angle === 'boxed') {
    product.boxed = newInventory();
    if (state.era.id === 'preinternet') applyMaster(ctx, product);
  }
  compatibleLaunch(state, j, product);
  product.releaseFreshness = product.novelty;
  const combo = `${j.category}:${j.angle}`;
  if (!(combo in state.discoveredCombos)) state.discoveredCombos[combo] = round(review.fit, 2);
  delete state.comboIdeas[combo];
  for (const c of state.campaigns) if (c.projectId === j.id) { c.projectId = null; c.productId = product.id; }
  state.stats.launches++;
  releaseToAudience(state, product, { first: true, price: j.audienceCost });
  announceLaunch(ctx, product);
  ctx.state.flags.lastPauseWeek = ctx.state.week;
  ctx.emit({ type: 'celebrate', staffId: null, cause: `${product.name} launched` });
  ctx.emit({ type: 'toast', text: `${product.name} launched! Reviews average ${product.score}.`, tone: product.score >= 6 ? 'good' : 'warn' });
  return product;
}

// A product's owner: the highest level on the team that shipped it, and whoever joined first on a tie.
const ownerFrom = (team) => [...team].sort((a, b) => b.level - a.level || a.hiredWeek - b.hiredWeek)[0]?.id ?? null;

function complete(ctx, j) {
  const { state } = ctx;
  const team = state.staff.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id);
  const pr = j.productId ? findProduct(state, j.productId) : null;
  // Everyone on a new product's launch gets credit; the Waffle Party milestone counts these.
  const credit = () => { for (const p of team) addToRecord(state, p, 'launches', 1); };
  let launched = null;
  if (j.kind === 'new') {
    launched = launchNew(ctx, j, team);
    launched.ownerId = ownerFrom(team);
    credit();
    for (const p of team) p.meaning = Math.min(100, p.meaning + B.meaningLaunchBonus);
  } else if (j.kind === 'update' && pr && !pr.killed) {
    const before = releaseFigures(pr);
    pr.stats = updatedStats(pr, j);
    // The new version's score moves from the old one by the change in review base, so an update built as well as
    // the last version keeps its score and only the work moves it; the score tracks the latest work plus the
    // launch's press luck. The outlets then review that target, so the scores shown average to the score the
    // product gets. reviewScore still draws its own uncentred reviews from state.rng, which keeps the random stream
    // as it was.
    const review = reviewScore(state, j);
    const prevScore = pr.score;
    const work = scoreParts(state, j, team, review);
    const renewed = paceOn() ? renewedScore(j, pr, work, review.base) : null;
    const { gain, keepsScore } = updateResult(state, pr, j);
    const moved = renewed ? renewed.target : clamp(pr.score + review.base - (pr.reviewBase ?? pr.score), 1, 10);
    const target = keepsScore ? Math.max(moved, atLeast(pr.score)) : moved;
    // A score that the crew kept is still the one earlier work earned, so the next version is measured against that work.
    const kept = keepsScore && moved < pr.score;
    if (!kept) pr.reviewBase = review.base;
    // Seeded from things fixed to the product (its launch week, version and place in the product list), never its
    // id, so ids handed out elsewhere cannot change the scores an update gets.
    const shown = createRng(state.seed * 7577 + state.week * 131 + (pr.launchedWeek ?? 0) * 97 + pr.version * 13 + state.products.indexOf(pr) * 7919);
    const reviews = pressReviews(state, target, { update: true, centered: true, exact: keepsScore, rng: shown, remember: true });
    Object.assign(pr, { score: meanScore(reviews), reviews, version: pr.version + 1, novelty: Math.min(10, Math.max(pr.novelty + gain, renewed ? pr.releaseFreshness ?? 0 : 0)), wrapperHit: false });
    pr.releaseFreshness = pr.novelty;
    if (renewed) pr.relaunch = relaunchFor(state, pr);
    pr.ownerId = ownerFrom(team) ?? pr.ownerId;
    noteRelease(state, pr);
    noteUpdate(state, pr);
    const made = renewed?.parts ?? work;
    Object.assign(pr, { scoreReason: updateReason(pr.score, prevScore, made, pr.scoreParts ?? null, pr.version), scoreParts: kept ? pr.scoreParts ?? null : made });
    const prevAudienceFit = pr.audienceFit ?? null;
    releaseToAudience(state, pr, { first: false });
    recordRelease(state, pr, before);
    if (B.launchCard.updateNotes) pr.launchNote = true;
    ctx.emit(launchEvent(pr, { prevScore, prevAudienceFit }));
    const down = pr.score < prevScore;
    ctx.emit({ type: 'toast', text: `${pr.name} v${pr.version} shipped. Reviews average ${pr.score}${down ? `, down from ${prevScore}` : ''}. ${pr.scoreReason.text}.`, tone: !down ? 'good' : round(prevScore - pr.score, 1) >= B.updateDropWarn ? 'warn' : 'info' });
    for (const p of team) p.meaning = Math.min(100, p.meaning + B.meaningLaunchBonus);
  } else if (j.kind === 'migration' && pr && !pr.killed) {
    pr.model = j.model;
    pr.modelVersion = j.model ? state.models[j.model].version : 0;
    pr.migrationDueWeek = null;
    delete state.flags[`migrateTo_${pr.id}`];
    ctx.emit({ type: 'toast', text: `${pr.name} migrated. Nothing broke. Probably.`, tone: 'good' });
  } else if (j.kind === 'refactor') {
    bumpDebt(state, -state.comprehensionDebt * B.debtRefactorShare);
    for (const p of team) p.xp += B.refactorXp;
    ctx.emit({ type: 'toast', text: 'The Big Refactor is done. People understand things again.', tone: 'good' });
  } else if (j.kind === 'research' && RESEARCH[j.researchId] && !state.research.done.includes(j.researchId)) {
    const r = periodCopy(state, 'research', RESEARCH[j.researchId]);
    state.research.done.push(r.id);
    (ctx.happenings ??= {}).research = true;
    ctx.emit({ type: 'toast', text: `${r.name} is live. ${r.desc}`, tone: 'good' });
    // A node a pack names keeps its own launch post only while the company has that pack; without it, the
    // node ships with the line every other node gets.
    const own = PACK_COPY.research[r.id];
    const announce = !own || packOn(state, own.pack) ? RESEARCH_ANNOUNCE[r.id] : null;
    if (announce) emitChat(ctx, { channel: 'wins', from: '@launchbot', text: announce, important: true });
    else emitChat(ctx, { channel: 'wins', person: team[0] ?? null, from: team[0]?.name ?? '@buildbot', text: `${r.name} shipped. Internal tools are the best tools.` });
  } else if (j.kind === 'y2k_compliance') {
    const f = state.flags.y2k ??= {};
    f.contracts = (f.contracts ?? 0) + 1;
    state.cash += B.y2k.contractFee;
    ctx.emit({ type: 'toast', text: `Y2K compliance delivered: date is now date_four_digits. Client paid $${B.y2k.contractFee.toLocaleString('en-US')}.`, tone: 'good' });
  } else if (j.kind === 'craft') {
    for (const p of team) p.meaning = Math.min(100, p.meaning + 15);
    state.brand = Math.min(100, state.brand + 1);
    ctx.emit({ type: 'toast', text: 'The craft project shipped. It is small and perfect.', tone: 'good' });
  }
  for (const p of team) {
    p.assignment = defaultAssignment(p);
    ctx.emit({ type: 'celebrate', staffId: p.id });
  }
  squadsAfterProject(ctx, j, team, launched ?? (pr && !pr.killed ? pr : null));
  const released = launched ?? (j.kind === 'update' && pr && !pr.killed ? pr : null);
  if (released) noteReleaseCrew(state, released, team);
  state.projects = state.projects.filter((x) => x.id !== j.id);
}

export function projectsSystem(ctx) {
  const { state } = ctx;
  const reviews = !!state.policies.comprehension_reviews;
  const speed = reviews ? B.comprehensionReviewSpeed : 1;
  for (const j of [...state.projects]) {
    if (j.compatibility) for (const c of ctx.contributors?.[j.id] ?? []) {
      if (sum(STATS, (st) => c.pts[st]) > 0 && state.staff.some((p) => p.id === c.staffId && p.role === 'engineer') && !j.compatibility.contributors.includes(c.staffId)) j.compatibility.contributors.push(c.staffId);
    }
    const effort = ctx.weekEffort?.[j.id] ?? zeroPoints();
    const gained = ctx.weekStats?.[j.id] ?? zeroPoints();
    const step = sum(STATS, (st) => effort[st]) * speed;
    // The final week only counts the effort needed to finish, so overshoot cannot inflate quality.
    const f = step > 0 ? Math.min(1, (j.pointsNeeded - j.progress) / step) : 0;
    for (const st of STATS) {
      const bonus = reviews && st === 'reliability' ? 1 + B.reviewsReliabilityBonus : 1;
      j.stats[st] += gained[st] * speed * f * bonus;
    }
    countCrew(ctx, j, speed * f);
    if (inExtraWeeks(state, j)) addExtraWork(j, gained);
    if (f > 0 || (step > 0 && inExtraWeeks(state, j))) countWork(j);
    j.progress = Math.min(j.pointsNeeded, j.progress + step * f);
    j.agentEffort = (j.agentEffort ?? 0) + (ctx.weekAgentEffort?.[j.id] ?? 0) * speed * f;
    const top = [...(ctx.contributors?.[j.id] ?? [])]
      .sort((a, b) => sum(STATS, (st) => b.pts[st]) - sum(STATS, (st) => a.pts[st])).slice(0, 3);
    for (const c of top) {
      const best = STATS.reduce((m, st) => (c.pts[st] > c.pts[m] ? st : m), 'features');
      const n = Math.round(c.pts[best]);
      if (n > 0) ctx.emit({ type: 'bubble', staffId: c.staffId, text: `+${n} ${STAT_LABEL[best]}`, tone: best });
    }
    if (j.progress < j.pointsNeeded) openingBeats(ctx, j);
    else if (!holdFirstLaunch(state, j) && !holdRenewal(ctx, j)) complete(ctx, j);
  }
}

export const OPENING_BEATS = [
  { at: 0.25, toast: '{project}: the prototype runs. As long as nobody clicks the second button.', say: ['It works! Do not touch it.', 'Prototype is up. It is ugly and I love it.', 'First end-to-end run. Only one thing caught fire.'] },
  { at: 0.5, decision: 'first_user_test' },
  { at: 0.75, toast: '{project} is three-quarters done. Someone has started a launch playlist.', say: ['I can see the finish line. It is blurry, but I can see it.', 'We should pick a launch date. A real one.', 'I rewrote the landing page again. Last time. Probably.'] },
];

// Small moments during the very first product, so the opening build is never silent.
function openingBeats(ctx, j) {
  const { state } = ctx;
  if (j.kind !== 'new' || state.stats.launches > 0) return;
  const done = state.flags.openingBeats ?? 0;
  const beat = OPENING_BEATS[done];
  if (!beat || j.progress / j.pointsNeeded < beat.at) return;
  state.flags.openingBeats = done + 1;
  if (beat.decision) { startFirstTest(state, j); raiseDecision(ctx, beat.decision, null, { queue: true }); return; }
  ctx.emit({ type: 'toast', text: beat.toast.replace('{project}', j.name), tone: 'good', topic: 'progress', subjectId: j.id,
    short: shortText(`${j.name}: ${Math.round(beat.at * 100)}% done`) });
  const team = state.staff.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id);
  const speaker = team.find((p) => p.founder) ?? team[0];
  if (speaker) ctx.emit({ type: 'say', id: newId(state, 'v'), week: state.week, staffId: speaker.id, text: beat.say[state.week % beat.say.length], toId: null, replyTo: null });
}

registerSystem('projects', projectsSystem, 30);

const CANCEL_LINES = [
  'We are shelving {project}. It was a good idea at the time. The time has passed.',
  'Calling it: {project} is cancelled. I will miss the kickoff doc. It had nice fonts.',
  '{project} is no more. If anyone needs me, I will be deleting a branch with feeling.',
  'Pulling the plug on {project}. Everyone who worked on it, thank you. Sorry. Both.',
];

// Cancels an unfinished project: progress is lost, nothing is refunded, its people go idle, and campaigns
// aimed at it end. Someone who worked on it (or a founder) says so in Yak.
registerAction('cancelProject', (ctx, { projectId }) => cancelProject(ctx, projectId));

export function cancelProject(ctx, projectId) {
  const { state } = ctx;
  const j = state.projects.find((x) => x.id === projectId);
  if (!j) return { ok: false, reason: 'No such project' };
  const crew = state.staff.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id);
  const rank = { senior: 0, mid: 1, junior: 2 };
  const voice = [...crew].sort((a, b) => (rank[a.seniority] ?? 3) - (rank[b.seniority] ?? 3))[0]
    ?? state.staff.find((p) => p.founder && p.mood !== 'away') ?? state.staff.find((p) => p.founder);
  for (const p of crew) p.assignment = { type: 'idle', targetId: null };
  squadsAfterProject(ctx, j, crew, null, { cancelled: true });
  endFirstTest(state, j);
  for (const k of Object.keys(state.flags)) if (k.startsWith('returnTo_') && state.flags[k].targetId === j.id) delete state.flags[k];
  state.campaigns = state.campaigns.filter((c) => c.projectId !== j.id);
  state.projects = state.projects.filter((x) => x.id !== j.id);
  if (voice) emitChat(ctx, { person: voice, text: pick(ctx.rng, CANCEL_LINES).replaceAll('{project}', j.name) });
  return { ok: true };
}
