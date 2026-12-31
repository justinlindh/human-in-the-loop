import { B } from './balance.js';
import { dotcomEffect } from './dotcom.js';
import { preinternetEffect } from './boxed.js';
import { addFinishedCandidate, watchOutcome } from './ai-interviews.js';
import { applyCompatibility } from './web2.js';
import { answerFirstTest } from './first-test.js';
import { chance, int, pick } from './rng.js';
import { clamp, newId, marketYear, shortText } from './util.js';
import { sunsetProduct } from './products.js';
import { findStaff, tryAssign, letGo, resignFrom, makeCandidate, staffMods, goAway, mentorProblem } from './staff.js';
import { liveProducts, findProduct } from './projects.js';
import { priceHike } from './vendors.js';
import { retire } from './endgame.js';
import { FUNCTIONS } from './state.js';
import { comboFit } from '../data/combos.js';
import { TRENDS } from '../data/trends.js';
import { ANGLES } from '../data/angles.js';
import { MODELS } from '../data/models.js';
import { incumbentFor } from '../data/incumbents.js';
import { EVENTS } from '../data/events.js';
import { MODIFIER_KEYS } from '../data/modifiers.js';
import { cuttable, consultantRating } from '../data/office-nods.js';
import { emitChat } from './chat.js';
import { bumpDebt } from './debt.js';
import { raiseDecision, ransomFor, summitCost, cardChance } from './events.js';
import { scaled, scaledEffects } from './question-prices.js';
import { backupRestored } from './packs.js';
import { scheduledLabel } from './needs.js';
import { agentSpend, rivalMergePrice } from './economy.js';
import { acquireCompany, bestDeal, dealBlocker } from './acquire.js';
import { moonshotEffect, lastBetEffect } from './moonshot.js';
import { answerRelease, answerRenewal } from './renewal.js';
import { expandOffice, officeGateReason } from './products.js';
import { nextExpansion, desksOf } from './office.js';

// Why the next HQ expansion cannot be bought right now, or null.
function expansionBlocker(state) {
  const step = nextExpansion(state);
  if (!step) return 'Already at the biggest office';
  return officeGateReason(state, step) ?? (state.cash < step.upgradeCost ? 'Not enough cash' : null);
}
import { danceBreak } from './incentives.js';
import { clearOutage, writePostmortem } from './incidents.js';
import { automationCap } from './automation.js';
import { adoptPet } from './ladder.js';
import { setMission, testPurpose, testTitle } from './purpose.js';
import { calmRobot } from './robot.js';
import { takeFunding } from './funding.js';
import { buyItemBlocker, upgradeItemBlocker, ownedCopy, buyItemNow, upgradeItemNow } from './progression.js';

export { modifierBonus } from './modifiers.js';

// The points of a brand gain that go over 100.
export const brandOver = (state, gain) => Math.max(0, state.brand + gain - 100);

const newestLive = (state) => liveProducts(state).at(-1) ?? null;

export function freeMentor(state, junior) {
  const pool = state.staff.filter((p) => !p.menteeId && !mentorProblem(state, p, junior.id));
  if (!pool.length) return null;
  return pool.reduce((a, b) => {
    const score = (p) => (p.seniority === 'senior' ? 10 : 0) + staffMods(p).mentorBonus;
    return score(b) > score(a) ? b : a;
  });
}

// Named conditions used by `cond` effects and by a choice's `requires`.
// scale: that of the question's prices.
export function checkCondition(state, id, subjectId, scale = 1) {
  const product = findProduct(state, subjectId);
  const person = findStaff(state, subjectId);
  switch (id) {
    case 'subjectCompliant': {
      const pool = product ? [product] : liveProducts(state);
      return pool.some((p) => !p.model || MODELS[p.model].complianceOk);
    }
    case 'trustedVendor': return ['claudius', 'chatgbt'].includes(state.flags.lastIncidentModel);
    case 'blameless': return !!state.policies.blameless;
    case 'ik40': return state.institutionalKnowledge >= 40;
    case 'bestScore7': return liveProducts(state).some((p) => p.score >= 7);
    case 'sabbaticalPolicy': return !!state.policies.sabbatical;
    case 'stage1': return state.officeStage >= 1;
    case 'affordConsultants': return state.cash >= B.consultantCost;
    case 'affordY2kConsultant': return state.cash >= scaled(B.y2k.consultantRate * B.y2k.consultantMultiplier, scale);
    case 'noCraftRunning': return !state.projects.some((j) => j.kind === 'craft');
    case 'canBuyEspresso': return !buyItemBlocker(state, 'espresso');
    case 'canUpgradeEspresso': return !upgradeItemBlocker(state, ownedCopy(state, 'espresso'));
    case 'dealTakeable': return !dealBlocker(state);
    case 'expansionReady': return !expansionBlocker(state);
    case 'mentorAvailable': return !!person && !!freeMentor(state, person);
    default: return false;
  }
}

// The reason shown when a choice's requirement is unmet; item requirements say exactly why.
export function requireReason(state, id) {
  if (id === 'canBuyEspresso') return buyItemBlocker(state, 'espresso') ?? 'Not possible right now';
  if (id === 'dealTakeable') return dealBlocker(state) ?? 'Not possible right now';
  if (id === 'expansionReady') return expansionBlocker(state) ?? 'Not possible right now';
  if (id === 'canUpgradeEspresso') {
    const r = upgradeItemBlocker(state, ownedCopy(state, 'espresso'));
    return r === 'Already max level' ? 'Already the fanciest one' : r ?? 'Not possible right now';
  }
  return REQUIRE_REASON[id] ?? 'Not possible right now';
}

export const REQUIRE_REASON = {
  affordY2kConsultant: 'Not enough cash for Clive’s triple rate',
  sabbaticalPolicy: 'Needs the Sabbatical Program', stage1: 'Needs the Office Floor', mentorAvailable: 'No mentor is free',
  subjectCompliant: 'Needs a compliance-friendly model', trustedVendor: 'Needs a trusted model vendor', blameless: 'Needs Blameless Postmortems',
  ik40: 'Needs more institutional knowledge', bestScore7: 'Needs a product scoring 7+', affordConsultants: 'Not enough cash', noCraftRunning: 'A craft project is already running',
  dealTakeable: 'No deal you can take right now', expansionReady: 'The expansion is not open yet',
};

function pivot(ctx) {
  const { state } = ctx;
  const live = liveProducts(state);
  if (live.length < 2) return;
  const weakest = live.reduce((a, b) => (b.score * (b.mrr + 1) < a.score * (a.mrr + 1) ? b : a));
  const cancelled = sunsetProduct(ctx, weakest, { quiet: true });
  const t = TRENDS[state.market.trend];
  let best = null;
  for (const c of state.market.unlockedCategories) {
    for (const a of state.market.unlockedAngles) {
      const f = comboFit(c, a) * (t.angleMods[a] ?? 1) * (t.categoryMods[c] ?? 1);
      if (!best || f > best.f) best = { c, a, f };
    }
  }
  const model = ANGLES[best.a].ai ? Object.keys(state.models).find((m) => state.models[m].available && !state.models[m].deprecated) ?? weakest.model : null;
  state.projects.push({
    id: newId(state, 'j'), kind: 'new', name: `${weakest.name} 2`, category: best.c, angle: best.a, model, size: 'medium', researchId: null,
    pointsNeeded: B.sizes.medium.points * (1 + B.pointsGrowthPerYear * marketYear(state)), progress: 0, stats: { features: 0, polish: 0, reliability: 0, novelty: 0 },
    productId: null, startedWeek: state.week, bankedHype: 0, audience: null, audienceCost: null,
  });
  applyCompatibility(state, state.projects.at(-1));
  const dropped = cancelled.length ? ` Cancelled: ${cancelled.map((j) => j.name).join(', ')}.` : '';
  ctx.emit({ type: 'toast', text: `${weakest.name} is sunset.${dropped} The new plan: ${weakest.name} 2.`, tone: 'info' });
}

// Applies an effects object from event data. subjectId may name a staff member or a product.
export function applyEffects(ctx, fx, subjectId = null, source = null, vars = null) {
  const { state } = ctx;
  if (!fx) return;
  const scale = vars?.priceScale ?? 1;
  if (fx.dotcom) dotcomEffect(ctx, fx.dotcom, scale);
  if (fx.preinternet) preinternetEffect(ctx, fx.preinternet, subjectId);
  if (fx.userTest) answerFirstTest(state, fx.userTest);
  if (fx.aiInterview === 'finish') addFinishedCandidate(state);
  if (fx.aiInterview === 'hire' || fx.aiInterview === 'reject') watchOutcome(ctx, fx.aiInterview, subjectId);
  const person = findStaff(state, subjectId);
  const subjectProduct = findProduct(state, subjectId);
  const product = subjectProduct && !subjectProduct.killed ? subjectProduct : newestLive(state);
  if (fx.legacyPolish && subjectProduct?.legacyCompatible && !subjectProduct.killed) subjectProduct.stats.polish += fx.legacyPolish;

  if (fx.cash) state.cash += scaled(fx.cash, scale);
  const payBefore = person?.salary;
  if (fx.brand) {
    const extra = vars?.big ? brandOver(state, fx.brand) : 0;
    state.brand = clamp(state.brand + fx.brand, 0, 100);
    if (extra) for (const p of liveProducts(state)) p.customers = Math.round(p.customers * (1 + extra * B.bigQuestions.brandCustomers));
  }
  if (fx.debt) bumpDebt(state, fx.debt);
  if (fx.ik) state.institutionalKnowledge = clamp(state.institutionalKnowledge + fx.ik, 0, 100);
  if (fx.hype && product) product.hype = clamp(product.hype + fx.hype, 0, 100);
  if (fx.customersPct && product) {
    product.customers = Math.max(0, Math.floor(product.customers * (1 + fx.customersPct / 100)));
  }
  if (fx.health && product) product.health = clamp(product.health + fx.health, 0, 100);
  if (fx.teamMeaning) for (const p of state.staff) p.meaning = clamp(p.meaning + fx.teamMeaning, 0, 100);
  if (fx.teamSalaryPct) for (const p of state.staff) p.salary = Math.round((p.salary * (1 + fx.teamSalaryPct / 100)) / 10) * 10;
  if (person) {
    if (fx.meaning) person.meaning = clamp(person.meaning + fx.meaning, 0, 100);
    if (fx.strain) person.strain = clamp((person.strain ?? 0) + fx.strain, 0, 100);
    if (fx.xp) person.xp += fx.xp;
    if (fx.salaryPct) person.salary = Math.round((person.salary * (1 + fx.salaryPct / 100)) / 10) * 10;
    if (fx.awayWeeks && person.mood !== 'away') goAway(state, person, { weeks: fx.awayWeeks });
    if (fx.assign) {
      if (fx.assign.type === 'mentor') {
        const m = freeMentor(state, person);
        if (m) m.menteeId = person.id;
      } else {
        tryAssign(state, person, { type: fx.assign.type, targetId: null });
      }
    }
  }
  if (fx.candidates) {
    // 'seniorBatch' and the default add three; 'single' adds one mid-level applicant.
    const single = fx.candidates === 'single';
    const seniority = fx.candidates === 'seniorBatch' ? 'senior' : single ? 'mid' : 'junior';
    for (let i = 0; i < (single ? 1 : 3); i++) state.candidates.push(makeCandidate(state, pick(ctx.rng, ['engineer', 'engineer', 'designer', 'support', 'security', 'marketer']), seniority));
    state.candidates = state.candidates.slice(-8);
  }
  if (fx.flag) state.flags[fx.flag.name] = fx.flag.value;
  if (fx.gpuShortageWeeks) state.flags.gpuShortageWeeks = fx.gpuShortageWeeks;
  if (fx.clones) {
    const cat = product?.category ?? pick(ctx.rng, state.market.unlockedCategories);
    state.market.categories[cat].clones += fx.clones;
  }
  if (fx.priceHike) {
    const used = [...new Set(liveProducts(state).map((p) => p.model).filter(Boolean))];
    priceHike(ctx, used.length ? pick(ctx.rng, used) : null);
  }
  if (fx.vendorOutage) {
    const used = [...new Set(liveProducts(state).map((p) => p.model).filter(Boolean))];
    if (used.length) {
      const m = pick(ctx.rng, used);
      for (const p of liveProducts(state)) if (p.model === m) p.health = clamp(p.health - fx.vendorOutage, 0, 100);
      ctx.emit({ type: 'toast', text: `${MODELS[m].name} is having a bad day. So are its customers.`, tone: 'warn' });
    }
  }
  if (fx.migrateOff) {
    const target = ['chatgbt', 'claudius', 'gemenai'].find((m) => state.models[m].available && !state.models[m].deprecated) ?? 'chatgbt';
    for (const p of liveProducts(state)) {
      if (p.model !== fx.migrateOff) continue;
      p.migrationDueWeek = p.migrationDueWeek ?? state.week + B.migrationDeadlineWeeks;
      state.flags[`migrateTo_${p.id}`] = target;
    }
    for (const fn of FUNCTIONS) if (state.automation[fn].model === fx.migrateOff) state.automation[fn].model = target;
  }
  if (fx.modelBoost) {
    const m = state.models[fx.modelBoost.model];
    if (m) m.capability = Math.min(100, m.capability + fx.modelBoost.capability);
  }
  if (fx.setAutomation) for (const [fn, level] of Object.entries(fx.setAutomation)) state.automation[fn].level = clamp(level, 0, automationCap(state, fn));
  if (fx.automationBump) {
    for (const fn of FUNCTIONS) state.automation[fn].level = clamp(state.automation[fn].level + fx.automationBump, 0, automationCap(state, fn));
  }
  if (fx.startCraft && !state.projects.some((j) => j.kind === 'craft')) {
    const id = newId(state, 'j');
    state.projects.push({
      id, kind: 'craft', name: 'Craft project', category: null, angle: null, model: null, size: 'small', researchId: null,
      pointsNeeded: B.craftPoints, progress: 0, stats: { features: 0, polish: 0, reliability: 0, novelty: 0 },
      productId: null, startedWeek: state.week, bankedHype: 0, audience: null, audienceCost: null,
    });
  }
  if (fx.pivot) pivot(ctx);
  if (fx.buyItem && !buyItemBlocker(state, fx.buyItem)) buyItemNow(ctx, fx.buyItem);
  if (fx.upgradeItem) {
    const owned = ownedCopy(state, fx.upgradeItem);
    if (!upgradeItemBlocker(state, owned)) upgradeItemNow(ctx, owned);
  }
  if (fx.consultants && state.outage) {
    state.cash -= B.consultantCost;
    clearOutage(ctx, ' thanks to very expensive consultants');
  }
  if (fx.postmortem) writePostmortem(state, vars);
  if (fx.clearOutage && state.outage && (!subjectProduct || state.outage.productId === subjectProduct.id)) clearOutage(ctx, ' thanks to the contractor');
  for (const m of [fx.modifier].flat().filter((x) => x && MODIFIER_KEYS[x.key])) {
    state.modifiers.push({ id: newId(state, 'mod'), key: m.key, value: m.value, label: m.label, untilWeek: state.week + m.weeks, source });
  }
  for (const l of fx.later ?? []) {
    state.scheduled.push({ id: newId(state, 'sch'), week: state.week + l.inWeeks, kind: 'effects', payload: { effects: scaledEffects(l.effects, scale), subjectId, source, ...(l.note ? { note: l.note } : {}), ...(vars?.big ? { big: true } : {}) } });
  }
  if (fx.counterOffer && person && chance(ctx.rng, B.bigQuestions.counter.leaves)) {
    const { weeks, match } = B.bigQuestions.counter;
    state.scheduled.push({ id: newId(state, 'sch'), week: state.week + int(ctx.rng, 1, weeks), kind: 'effects', payload: { effects: { recruiterBack: Math.round(payBefore * match) }, subjectId, source } });
  }
  // recruiterBack: the pay that keeps them.
  if (fx.recruiterBack && person && person.salary < fx.recruiterBack) {
    applyEffects(ctx, { chat: { from: '@officebot', important: true, text: 'The recruiter called {first} again, and the small raise wasn\'t enough. {first} is leaving.' }, resign: 'poached' }, subjectId, source);
  }
  if (fx.followUp) {
    const priceScale = fx.followUp.priceScale ?? vars?.priceScale;
    state.scheduled.push({ id: newId(state, 'sch'), week: state.week + fx.followUp.inWeeks, kind: 'event', payload: { eventId: fx.followUp.eventId, subjectId, ...(priceScale ? { priceScale } : {}) } });
  }
  if (fx.cond) applyEffects(ctx, checkCondition(state, fx.cond.test, subjectId, scale) ? fx.cond.then : fx.cond.else, subjectId, source, vars);
  if (fx.gamble) applyEffects(ctx, chance(ctx.rng, fx.gamble.p) ? fx.gamble.effects : fx.gamble.else, subjectId, source, vars);
  if (fx.resign && person && !person.founder) {
    resignFrom(state, person);
    state.stats.resignations++;
    // resign: true for someone who has had enough, or a reason string such as 'poached'.
    ctx.emit({ type: 'resign', staffId: person.id, name: person.name, fired: false, reason: typeof fx.resign === 'string' ? fx.resign : 'burnout' });
  }
  if (fx.efficiencyCuts) {
    const cut = cuttable(state).sort((a, b) => consultantRating(a) - consultantRating(b)).slice(0, fx.efficiencyCuts);
    for (const p of cut) letGo(ctx, p);
  }
  if (fx.teamStrain) for (const p of state.staff) p.strain = clamp((p.strain ?? 0) + fx.teamStrain, 0, 100);
  // The subject owns something until they leave; onDeparture then sets `${name}Gone`.
  if (fx.ownerFlag && person) (state.flags.owners ??= {})[fx.ownerFlag] = person.id;
  if (fx.deskPromise && person) state.flags.deskPromise = { staffId: person.id, week: state.week, desks: desksOf(state.office.placed).length };
  for (const c of [fx.chat].flat().filter(Boolean)) {
    if (c.text.includes('{first}') && !person) continue;
    const text = c.text.replaceAll('{first}', person?.name.split(' ')[0] ?? '').replaceAll('{name}', person?.name ?? '')
      .replaceAll('{company}', state.companyName).replaceAll('{rival}', state.rival?.name ?? 'A rival')
      .replaceAll('{product}', (subjectProduct ?? product)?.name ?? 'our product').replaceAll('{model}', MODELS[(subjectProduct ?? product)?.model]?.name ?? 'the model we use');
    emitChat(ctx, { channel: c.channel ?? 'general', from: c.from, text, important: !!c.important });
  }
  if (fx.ransom) state.cash -= vars?.ransom ?? ransomFor(state);
  if (fx.backupRestore) backupRestored(ctx);
  if (fx.musicNight) danceBreak(ctx, fx.musicNight);
  if (fx.summit === 'skip') {
    state.flags.summitDeclines = (state.flags.summitDeclines ?? 0) + 1;
    state.flags.summitSkipWeek = state.week;
  } else if (fx.summit) {
    state.flags.summitDeclines = 0;
    state.cash -= summitCost(state, fx.summit, scale);
  }
  if (fx.workPolicy) state.workPolicy = fx.workPolicy;
  if (fx.nocMode) Object.assign(state.ops, { noc: fx.nocMode, nocSince: state.week });
  if (fx.robot === 'calm') calmRobot(state);
  if (fx.robot === 'googly' && state.robot) state.robot.googly = true;
  if (fx.funding) takeFunding(state, fx.funding);
  if (fx.mission) setMission(state, fx.mission);
  if (fx.purpose) testPurpose(state, fx.purpose, testTitle(state, EVENTS[source]?.title ?? 'A decision', subjectId, vars));
  if (fx.adoptPet) {
    const owner = person ?? state.staff.find((p) => !p.founder) ?? state.staff[0];
    if (owner) {
      const pet = adoptPet(state, fx.adoptPet, owner.id, ctx.rng);
      ctx.emit({ type: 'toast', text: `${pet.name} the ${pet.species} has joined ${state.companyName}.`, tone: 'good', topic: 'pet', subjectId: null, short: shortText(`New ${pet.species}: ${pet.name}`) });
    }
  }
  if (fx.rivalHit && state.rival) state.rival.strength = clamp(state.rival.strength - fx.rivalHit, 0, 100);
  if (fx.fame) state.fame = clamp((state.fame ?? 0) + fx.fame, 0, 100);
  if (fx.renew) answerRenewal(ctx, vars?.round ?? []);
  if (fx.letOut) answerRelease(ctx, subjectId, fx.letOut);
  if (fx.moonshot) moonshotEffect(ctx, fx.moonshot);
  if (fx.lastBet) lastBetEffect(ctx, fx.lastBet);
  if (fx.agentAudit) {
    state.cash -= agentSpend(state, B.agentAuditWeeks);
    state.modifiers.push({ id: newId(state, 'mod'), key: 'rogueRisk', value: -B.agentAuditRogueRelief, label: 'The agent audit', untilWeek: state.week + 52, source });
  }
  if (fx.agentCap) {
    for (const fn of Object.keys(state.automation)) state.automation[fn].level = Math.min(state.automation[fn].level, B.agentCapLevel);
  }
  if (fx.agentInvoice) state.cash -= agentSpend(state, B.agentInvoiceWeeks) * fx.agentInvoice;
  if (fx.rivalMerge && state.rival) state.cash -= rivalMergePrice(state);
  if (fx.acquireBest) {
    const deal = bestDeal(state, vars?.big ? vars.deal : null);
    if (deal) acquireCompany(ctx, deal.id);
  }
  if (fx.expandNow) expandOffice(ctx);
  if (fx.rivalFate && state.rival) {
    state.rival.status = fx.rivalFate;
    if (fx.rivalFate === 'merged') {
      const mine = liveProducts(state).filter((p) => p.category === state.rival.categoryId).sort((a, b) => b.customers - a.customers)[0];
      if (mine) mine.customers = Math.floor(mine.customers * (1 + B.rivalMergeCustomers));
    }
  }
  if (fx.win === 'acquired' || fx.openOffer) {
    const top = liveProducts(state).reduce((a, b) => (!a || b.mrr > a.mrr ? b : a), null);
    state.flags.acquisitionOfferFrom = vars?.incumbent ?? incumbentFor(top?.category ?? 'crm', state).name;
    if (fx.openOffer) state.flags.acquisitionOfferUntil = state.week + B.acquisitionOfferOpenWeeks;
    else {
      state.flags.acquirer = state.flags.acquisitionOfferFrom;
      retire(ctx, 'acquired');
    }
  }
}

// Weekly: applies due scheduled consequences and raises due follow-up events.
export function processScheduled(ctx) {
  const { state } = ctx;
  const due = state.scheduled.filter((x) => x.week <= state.week);
  for (const x of due) {
    if (x.kind === 'effects') {
      state.scheduled = state.scheduled.filter((y) => y !== x);
      applyEffects(ctx, x.payload.effects, x.payload.subjectId, x.payload.source, x.payload.big ? { big: true } : null);
      const cash = x.payload.effects?.cash;
      if (cash) {
        const amount = `${cash < 0 ? '-' : '+'}$${Math.abs(Math.round(cash)).toLocaleString('en-US')}`;
        ctx.emit({ type: 'toast', text: `${scheduledLabel(x.payload)}: ${amount}.`, tone: cash < 0 ? 'bad' : 'good' });
      }
    } else if (x.kind === 'event' && !state.pendingDecision && EVENTS[x.payload.eventId]) {
      state.scheduled = state.scheduled.filter((y) => y !== x);
      const ev = EVENTS[x.payload.eventId];
      const quiet = !!x.payload.quiet && !chance(ctx.rng, cardChance(state, ev));
      raiseDecision(ctx, x.payload.eventId, x.payload.subjectId, { queue: true, quiet, priceScale: x.payload.priceScale });
    }
  }
}

// Drops modifiers whose last week has been played. tick() runs this after advancing the week, so a
// modifier lasting N weeks applies to exactly N ticks and is gone from the state the player sees next.
export function expireModifiers(ctx) {
  const { state } = ctx;
  const expired = state.modifiers.filter((m) => m.untilWeek <= state.week);
  if (!expired.length) return;
  state.modifiers = state.modifiers.filter((m) => m.untilWeek > state.week);
  for (const label of new Set(expired.map((m) => m.label))) ctx.emit({ type: 'toast', text: `${label} has ended.`, tone: 'info' });
}
