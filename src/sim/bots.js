// Strategy bots for the balance harness. Each bot is (state) -> action[] and is called once a week
// before tick, after any pending decision has been resolved with the bot's own chooser.
import { B } from './balance.js';
import { isUnlocked } from './unlocks.js';
import { sensibleValue } from './value.js';
import { answersOf } from './big-answers.js';
import { dateOf, sum, earlyWeeks } from './util.js';
import { createGame } from './state.js';
import { tick } from './tick.js';
import { dispatch as rawDispatch } from './actions.js';
import { FUNCTIONS } from './state.js';
import { liveProducts } from './projects.js';
import { totalMrr, officeStage } from './products.js';
import { weeklyCosts, weeklyRevenue, moonshotWeekly } from './economy.js';
import { campaignCost } from './marketing.js';
import { botProductName } from '../data/product-names.js';
import { oversightRequired } from './automation.js';
import { trendMods } from './projects.js';
import { capacity, defaultAssignment, hasMentor, hireProblem } from './staff.js';
import { deskCapacity, suggestPlacement, deskCap, findSpot, layoutOf, upgradeProblem, purchaseProblem } from './office.js';
import { scoreRun } from './endgame.js';
import { comboFit } from '../data/combos.js';
import { CATEGORIES } from '../data/categories.js';
import { MODELS } from '../data/models.js';
import { OFFICE_STAGES } from '../data/office.js';
import { POLICIES } from '../data/policies.js';
import { EVENTS } from '../data/events.js';
import { ITEMS } from '../data/items.js';
import { ROLES } from '../data/roles.js';
import { SQUAD_NAMES } from '../data/squads.js';
import { batchQuote, patchQuote } from './boxed.js';
import { askQueueOn, headAsk, expirable } from './asks.js';
import { next, sideRng } from './rng.js';
import { needsSignals } from './needs.js';
import { CAUSE_JOBS, productCauses } from './causes.js';
import { canTake, runwayAfterHire } from './hire-runway.js';
import { jobSuggestions } from './jobs.js';
import { fillInProduct } from './fill-in.js';
import { advice } from './advisors.js';
import { companyChoices, costlyChoices } from './sizes.js';
import { careerPaths } from './progression.js';
import { AUDIENCES, bestAudience } from './audience.js';
import { paceOn, attentionSizes, categoryPrice } from './pace.js';
import { TRAINING_STYLES, trainPeople } from './bots-training.js';
import { UPDATE_STYLES, handleUpdates, isPicked, suggestedCrew, updatesAsToday } from './bots-updates.js';
import { LEAD_STYLES, gatherSquads, runSquads, squadsPlace } from './bots-leads.js';
import { QUESTION_STYLES, answerBig } from './bots-questions.js';
import { bigOn } from './big-questions.js';
import { squadOf } from './squads.js';

// The parts of its play that every bot can be told, each with its choices; the first is what it does anyway.
export const PLAY = { training: Object.keys(TRAINING_STYLES), updates: UPDATE_STYLES, leads: LEAD_STYLES, questions: QUESTION_STYLES };

// Where the events of the bots' own dispatches go while botTurn or botDecide runs (null: dropped).
let sink = null;
const dispatch = (s, action) => {
  const res = rawDispatch(s, action);
  if (sink && res.events.length) sink(res.events, action);
  return res;
};

// Throws with the path of the first non-finite number found in state.
export function assertFinite(value, path = 'state') {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Non-finite number at ${path}: ${value}`);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertFinite(v, `${path}.${k}`);
  }
}

const burn = (s) => Math.max(1, sum(Object.values(weeklyCosts(s))) - weeklyRevenue(s));
const costs = (s) => sum(Object.values(weeklyCosts(s)));
const net = (s) => weeklyRevenue(s) - costs(s);
// A hire is affordable if the company stays cash-positive with the new salary, or has a long runway.
const canAffordHire = (s, salary = 2000) => net(s) - salary > 0 ? s.cash > 12 * (costs(s) + salary) : s.cash > 40 * (costs(s) + salary - weeklyRevenue(s));
const weeksOfBurn = (s) => s.cash / burn(s);
const present = (s) => s.staff.filter((p) => p.mood !== 'away');
const builders = (s) => present(s).filter((p) => p.role === 'engineer' || p.role === 'designer' || p.founder);

function bestCombo(s) {
  let best = null;
  for (const c of s.market.unlockedCategories) {
    const cat = CATEGORIES[c];
    const inCat = liveProducts(s).filter((p) => p.category === c).length;
    for (const a of s.market.unlockedAngles) {
      const v = comboFit(c, a) * trendMods(s, c, a) * Math.log10(cat.tam * categoryPrice(c)) / (1 + inCat);
      if (!best || v > best.v) best = { c, a, v };
    }
  }
  return best;
}

const bestModel = (s, prefer) => prefer.find((m) => s.models[m].available && !s.models[m].deprecated) ?? 'chatgbt';
const cheapestModel = (s) => Object.keys(s.models).filter((m) => s.models[m].available && !s.models[m].deprecated)
  .sort((a, b) => MODELS[a].autoCost * s.models[a].costMult - MODELS[b].autoCost * s.models[b].costMult)[0];

// Who a bot says a product is for: the best fit that shows in the form with a chance of `right`, else any of the
// three. Its dice are its own, never the game's random stream.
function pickAudience(s, category, angle, right = 0) {
  if (!B.audience.enabled) return null;
  const dice = sideRng(s.seed, 'bot:audience', s.week);
  return next(dice) < right ? bestAudience(s, { category, angle }) : AUDIENCES[Math.floor(next(dice) * AUDIENCES.length)];
}

function startNew(s, size, model, right = 0) {
  const combo = bestCombo(s);
  return { type: 'startProject', kind: 'new', name: botProductName(s, combo.c), category: combo.c, angle: combo.a, model, size, audience: pickAudience(s, combo.c, combo.a, right) };
}

// Whether squads place their own members this turn (bots-leads.js), so the bot puts only the others on projects.
let squadsWork = false;
const mine = (s, people) => (squadsWork ? people.filter((p) => !squadOf(s, p.id)) : people);

// True while allHumans plays the balanced turn: that sets the dials, but allHumans puts them back to 0 when the turn ends.
let humansOnly = false;
const agentsBuild = (s) => !humansOnly && s.automation.engineering.level > 0;

// Starts an update. With squads that place their own members, the bot still picks its crew, unless agents build it.
function startUpdate(s, productId) {
  const ids = squadsWork && !agentsBuild(s) ? suggestedCrew(s, s.products.find((p) => p.id === productId)) : [];
  const res = dispatch(s, { type: 'startProject', kind: 'update', productId });
  if (res.ok) for (const staffId of ids) dispatch(s, { type: 'assign', staffId, assignment: { type: 'project', targetId: res.projectId } });
}

function assignAll(s, people, projectId) {
  return mine(s, people).filter((p) => !(p.assignment.type === 'project' && p.assignment.targetId === projectId))
    .map((p) => ({ type: 'assign', staffId: p.id, assignment: { type: 'project', targetId: projectId } }));
}

// Runs actions immediately so later decisions in the same week see their effects.
function act(s, actions) {
  const results = [];
  for (const a of actions) results.push(dispatch(s, a));
  return results;
}


function pickDecision(s, scorer, d = s.pendingDecision) {
  const ev = EVENTS[d.eventId];
  const answers = answersOf(s, ev, d.subjectId ?? null, d.vars);
  let best = null;
  d.choices.forEach((c, i) => {
    if (c.available === false) return;
    const v = scorer(s, d, answers[i].effects, i);
    if (!best || v > best.v) best = { i, v };
  });
  return best?.i ?? 0;
}

export { sensibleValue };

function balancedChooser(s, d, fx, i, worthOf = sensibleValue) {
  if (d.eventId === 'acquisition_offer') {
    const { yearIndex } = dateOf(s.week);
    const hist = s.history;
    const flat = hist.length > 26 && totalMrr(s) <= hist[hist.length - 27].mrr * 1.05;
    return fx.win ? (yearIndex >= 6 || (yearIndex >= 4 && flat) ? 100 : -100) : 0;
  }
  if (d.eventId === 'bridge_loan') return fx.later ? 10 : fx.modifier ? 2 : 0;
  // Humans on the glass once two or more people work security; agents otherwise.
  if (d.eventId === 'noc_bet') return fx.nocMode === (s.staff.filter((p) => p.assignment.type === 'security').length >= 2 ? 'humans' : 'agents') ? 10 : 0;
  if (d.eventId === 'work_policy') {
    // Juniors learn in the office; a mid-size team splits the difference; a small, tight team saves the rent.
    const want = s.staff.some((p) => p.seniority === 'junior') ? 'office' : s.staff.length >= 6 ? 'hybrid' : 'remote';
    return fx.workPolicy === want ? 10 : 0;
  }
  if (d.eventId === 'outage_unfixable') return fx.consultants ? 10 : fx.clearOutage || fx.later ? 8 : 0;
  // Late money: fund the moonshot and keep it going while the bank can carry it; give it away at the end.
  const weekly = s.flags.moonshot?.weekly ?? moonshotWeekly(s);
  if (d.eventId === 'moonshot_pitch') return (fx.moonshot === 'start') === (s.cash > weekly * 104 * B.botMoonshotCushion) ? 10 : 0;
  if (d.eventId === 'moonshot_checkin') return (fx.moonshot === 'continue') === (s.cash > weekly * 26 * B.botMoonshotCushion) ? 10 : 0;
  if (d.eventId === 'moonshot_result') return fx.moonshot === 'resolve' ? 10 : 0;
  if (d.eventId === 'last_bet') return fx.lastBet === (s.cash > B.botDialCash ? 'foundation' : 'keys') ? 10 : 0;
  return worthOf(s, fx);
}

// balanced and sensible keep the four-day week at its review only while someone is coasting or burnt out.
// sensibleValue counts at most 26 weeks of an effect, so it would call five years of lower output cheap.
function healthyTeamChooser(s, d, fx) {
  if (d.eventId !== 'four_day_week_review') return balancedChooser(s, d, fx);
  return !!fx.modifier === s.staff.some((p) => p.mood === 'coasting' || p.mood === 'burnout') ? 10 : 0;
}

// Cheapest choice: the one that spends the least cash now.
const cheapestChooser = (s, d, fx) => (fx.cash ?? 0) + (fx.consultants ? -B.consultantCost : 0) - (fx.win ? 1e9 : 0) + (fx.workPolicy === 'remote' ? 1 : 0);

const firstChooser = (s, d, fx, i) => -i;

function hireBest(s, filter, rank) {
  const pool = s.candidates.filter(filter).sort(rank);
  return pool.length ? [{ type: 'hire', candidateId: pool[0].id }] : [];
}

const skillSum = (p) => sum(Object.values(p.skills));

// The careful bots' hire: whichever role the company lacks, the most skilled candidate in it.
function hireCarefully(s, needOverseer = false) {
  const seniors = s.staff.filter((p) => p.seniority === 'senior').length;
  const juniors = s.staff.filter((p) => p.seniority === 'junior').length;
  const needSecurity = s.officeStage >= 1 && !s.staff.some((p) => p.role === 'security');
  const hasProduct = liveProducts(s).length > 0;
  const filter = needSecurity ? (c) => c.role === 'security'
    : needOverseer ? (c) => c.role === 'engineer' && c.seniority !== 'junior'
      : juniors < seniors ? (c) => c.seniority === 'junior'
        : (c) => c.role === 'engineer' || c.role === 'designer' || (hasProduct && (c.role === 'marketer' || c.role === 'support'));
  act(s, hireBest(s, filter, (a, b) => skillSum(b) - skillSum(a)));
}

function pairMentors(s) {
  const out = [];
  const juniors = present(s).filter((p) => p.seniority === 'junior' && !hasMentor(s, p));
  const free = present(s).filter((p) => p.seniority === 'senior' && !p.founder && !p.menteeId);
  for (const j of juniors) {
    const m = free.shift();
    if (m) out.push({ type: 'setMentee', staffId: m.id, menteeId: j.id });
  }
  return out;
}

// How many desks a bot is willing to fit on each stage.
const STAGE_DESKS = [6, 14, 30];

// Keeps one free desk ready for the next hire, up to the stage's desk count (the HQ's grows with expansions).
function furnish(s) {
  const stageDesks = s.officeStage === OFFICE_STAGES.length - 1 ? deskCap(s) : STAGE_DESKS[s.officeStage];
  const want = Math.min(stageDesks, s.staff.length + 1);
  for (let n = deskCapacity(s); n < want; n++) {
    const spot = suggestPlacement(s, 'desk');
    if (!spot || !dispatch(s, { type: 'placeItem', itemId: 'desk', ...spot }).ok) break;
  }
}

// A simple layout heuristic: at most one piece of furniture a week, placed by suggestPlacement.
const DECOR = [['plant', 3], ['water_cooler', 6], ['whiteboard', 6], ['bookshelf', 8]];

function decorate(s) {
  const desks = deskCapacity(s);
  if (desks < 2 || s.cash < 50000 || s.flags.botDecorFull === s.officeStage) return;
  for (const [itemId, per] of DECOR) {
    const have = s.office.placed.filter((p) => p.itemId === itemId).length;
    if (have >= Math.floor(desks / per)) continue;
    const spot = suggestPlacement(s, itemId);
    if (!spot || !dispatch(s, { type: 'placeItem', itemId, x: spot.x, y: spot.y, rot: spot.rot }).ok) s.flags.botDecorFull = s.officeStage;
    return;
  }
}

function upgradeIfRich(s, cushion, careful = false) {
  const next = officeStage(s, s.officeStage + 1);
  if (!next || s.cash < next.upgradeCost * cushion) return [];
  const rentJump = next.rent - OFFICE_STAGES[s.officeStage].rent;
  if (careful && net(s) - rentJump < 0) return [];
  if (careful && s.staff.length < STAGE_DESKS[s.officeStage]) return [];
  return [{ type: 'upgradeOffice' }];
}

// Late money: at the HQ, expand when the desks are nearly full and the bank can take it twice over; turn on
// the upkeep dials once rich; buy the best-value company for sale when it costs a small share of the bank.
function spendLate(s) {
  if (s.officeStage !== OFFICE_STAGES.length - 1) return;
  const step = OFFICE_STAGES[s.officeStage].expansions?.[s.office.expansion ?? 0];
  if (step && s.staff.length >= deskCap(s) - 2 - B.botAcquireDesks && s.cash > step.upgradeCost * B.botExpandCushion) dispatch(s, { type: 'upgradeOffice' });
  if (s.cash > B.botDialCash && net(s) > 0) {
    for (const id of ['office_upkeep', 'top_pay']) if (!s.policies[id]) dispatch(s, { type: 'setPolicy', id, on: true });
  }
  // A famous company is cheaper to run; a rich one buys fame when it has faded.
  const top = liveProducts(s).reduce((a, b) => (!a || b.mrr > a.mrr ? b : a), null);
  if (top && (s.fame ?? 0) < B.botFameBelow) {
    const ch = ['documentary', 'big_game_ad', 'stadium'].find((id) => s.cash > campaignCost(s, id) * B.botFameCushion);
    if (ch) dispatch(s, { type: 'runCampaign', channel: ch, productId: top.id });
  }
  const deal = [...(s.market.forSale ?? [])].sort((a, b) => b.arr / b.price - a.arr / a.price)[0];
  if (deal && s.cash > deal.price * B.botAcquireCushion) {
    // Make room for the incoming team first.
    for (let n = deskCapacity(s) - s.staff.length; n < deal.staff; n++) {
      const spot = suggestPlacement(s, 'desk');
      if (!spot || !dispatch(s, { type: 'placeItem', itemId: 'desk', ...spot }).ok) break;
    }
    dispatch(s, { type: 'acquire', targetId: deal.id });
  }
}

function launchedThisWeek(s) {
  return liveProducts(s).filter((p) => p.launchedWeek === s.week - 1 && p.version === 1);
}

// Plays like the plan's "automate everything" player.
function automateAll(s) {
  const model = cheapestModel(s);
  const live = liveProducts(s).length > 0;
  act(s, FUNCTIONS.filter((fn) => fn === 'engineering' || live)
    .filter((fn) => s.automation[fn].level !== 1 || s.automation[fn].model !== model)
    .map((fn) => ({ type: 'setAutomation', fn, level: 1, model })));
  // It hires through the interview bot as soon as it can.
  if (!s.policies.ai_interviews && POLICIES.ai_interviews.unlock(s)) dispatch(s, { type: 'setPolicy', id: 'ai_interviews', on: true });
  if (canAffordHire(s, 2600) && s.staff.length < capacity(s)) act(s, hireBest(s, (c) => c.seniority === 'senior' && c.role === 'engineer', (a, b) => skillSum(b) - skillSum(a)));
  if (!s.projects.some((j) => j.kind === 'new')) {
    const res = dispatch(s, startNew(s, 'medium', model));
    if (res.ok) act(s, assignAll(s, builders(s), res.projectId));
  }
  const pj = s.projects.find((j) => j.kind === 'new');
  if (pj) act(s, assignAll(s, builders(s).filter((p) => p.assignment.type !== 'project'), pj.id));
  for (const p of launchedThisWeek(s)) act(s, [{ type: 'runCampaign', channel: 'launch', productId: p.id }]);
  for (const p of liveProducts(s)) if (p.migrationDueWeek !== null && !s.projects.some((j) => j.productId === p.id)) act(s, [{ type: 'startProject', kind: 'migration', productId: p.id }]);
  return [];
}

// An impatient humans-only player: overhires, builds big, takes the first choice. Kept for invariant runs.
function recklessHumans(s) {
  act(s, FUNCTIONS.filter((fn) => s.automation[fn].level !== 0).map((fn) => ({ type: 'setAutomation', fn, level: 0 })));
  if (canAffordHire(s) && s.staff.length < capacity(s)) act(s, hireBest(s, () => true, (a, b) => skillSum(b) - skillSum(a)));
  act(s, pairMentors(s));
  // The impatient player crunches whenever something is in flight.
  const crunch = s.projects.length > 0;
  if (!!s.policies.crunch !== crunch) dispatch(s, { type: 'setPolicy', id: 'crunch', on: crunch });
  if (!s.projects.some((j) => j.kind === 'new')) {
    const size = s.officeStage >= 1 ? 'large' : 'medium';
    const res = dispatch(s, startNew(s, size, 'chatgbt'));
    if (!res.ok) dispatch(s, startNew(s, 'small', 'chatgbt'));
  }
  const pj = s.projects.find((j) => j.kind === 'new');
  if (pj) act(s, assignAll(s, builders(s).filter((p) => p.assignment.type === 'idle' || p.assignment.type === 'maintenance' && builders(s).filter((q) => q.assignment.type === 'maintenance').length > 1), pj.id));
  for (const p of launchedThisWeek(s)) act(s, [{ type: 'runCampaign', channel: 'content', productId: p.id }]);
  for (const p of liveProducts(s)) if (p.migrationDueWeek !== null && !s.projects.some((j) => j.productId === p.id)) act(s, [{ type: 'startProject', kind: 'migration', productId: p.id }]);
  // Even the reckless wait for a first launch before moving out of the garage.
  if (s.stats.launches > 0) act(s, upgradeIfRich(s, 1.5));
  if (s.outage?.unrecoverable && s.cash > B.consultantCost * 2) act(s, [{ type: 'callConsultants' }]);
  return [];
}

const BOT_PATHS = { engineer: 'architect', designer: 'ux_lead', marketer: 'growth_lead', support: 'support_lead', security: 'red_team_lead', sales: 'enterprise_ae' };
const choosePath = (s, p) => { if (p.pathPending) dispatch(s, { type: 'choosePath', staffId: p.id, pathId: BOT_PATHS[p.role] }); };
const choosePaths = (s) => { for (const p of present(s)) choosePath(s, p); };

function careTeam(s) {
  for (const p of present(s)) {
    choosePath(s, p);
    if ((p.strain ?? 0) >= B.botTimeOffStrain && p.mood !== 'away') dispatch(s, { type: 'timeOff', staffId: p.id });
    else if (p.mood === 'burnout' && s.policies.sabbatical) dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'sabbatical', targetId: null } });
    else if (p.mood === 'coasting' && p.seniority === 'senior' && s.staff.length >= 6 && p.assignment.type !== 'project') {
      dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'hardProblem', targetId: null } });
    } else if (p.assignment.type === 'hardProblem' && p.meaning > 60) {
      // A hard problem is a break for someone coasting; once they have recovered they go back to their job.
      dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: ROLES[p.role].defaultAssignment, targetId: null } });
    }
  }
}

const crewOf = (s, j) => s.staff.filter((p) => p.assignment.type === 'project' && p.assignment.targetId === j.id);
// Engineering automation works on new products, updates, and migrations even with nobody assigned.
const AUTOMATED_KINDS = new Set(['new', 'update', 'migration']);
// Whether the bots update products by their own rule this turn, or handleUpdates does it for them.
let ownUpdates = true;
// Projects whose crew the bot leaves as it is.
const openProjects = (s) => s.projects.filter((j) => !isPicked(s, j.id));
const stalled = (s, j) => !crewOf(s, j).length && !(agentsBuild(s) && AUTOMATED_KINDS.has(j.kind));

// Starts updates only when no stalled project is already waiting, and cancels optional projects that have
// sat stalled (nobody on them and no automation) for botCancelUnstaffedWeeks. Under B.pace the office suggests the
// updates, and one the bot agreed to stays.
function maintainProducts(s) {
  const optional = paceOn() ? ['craft', 'refactor'] : ['update', 'craft', 'refactor'];
  for (const j of [...s.projects]) {
    if (optional.includes(j.kind) && stalled(s, j) && s.week - j.startedWeek >= B.botCancelUnstaffedWeeks) {
      dispatch(s, { type: 'cancelProject', projectId: j.id });
    }
  }
  // An optional project starts only if automation will work on it or someone is free to take it.
  const waiting = () => s.projects.some((j) => stalled(s, j));
  // A squad's member with a usual job only waits to be placed.
  const placed = (p) => squadsWork && squadOf(s, p.id) && defaultAssignment(p).type !== 'idle';
  const free = () => builders(s).some((p) => p.assignment.type === 'idle' && !placed(p));
  const automated = agentsBuild(s);
  for (const p of liveProducts(s)) {
    const busy = s.projects.some((j) => j.productId === p.id);
    if (p.migrationDueWeek !== null && !busy) dispatch(s, { type: 'startProject', kind: 'migration', productId: p.id });
    else if (!paceOn() && ownUpdates && p.novelty < 3 && !busy && s.cash > 50000 && !waiting() && (automated || free())) startUpdate(s, p.id);
  }
  if (s.comprehensionDebt > 40 && !s.projects.some((j) => j.kind === 'refactor') && !waiting() && free()) dispatch(s, { type: 'startProject', kind: 'refactor' });
}

// Lends one more engineer from a project to maintenance when it runs short.
function lendToMaintenance(s) {
  if (!liveProducts(s).length || !(s.ops.maintenanceShortfall > 0.15)) return;
  const pull = builders(s).find((p) => p.role === 'engineer' && p.assignment.type === 'project' && !p.founder && !isPicked(s, p.assignment.targetId));
  if (pull) dispatch(s, { type: 'assign', staffId: pull.id, assignment: { type: 'maintenance', targetId: null } });
}

// Staffs every project: the first new project gets the most people; maintenance keeps one engineer.
function staffProjects(s) {
  const projects = openProjects(s).sort((a, b) => (a.kind === 'new' ? -1 : 1) - (b.kind === 'new' ? -1 : 1));
  if (!projects.length) return;
  const free = mine(s, builders(s)).filter((p) => ['idle', 'maintenance'].includes(p.assignment.type) || (p.assignment.type === 'project' && !s.projects.some((j) => j.id === p.assignment.targetId)));
  // Keep enough engineers on maintenance that products stay healthy; pull one more off projects when short.
  const maint = builders(s).filter((p) => p.assignment.type === 'maintenance' && p.role === 'engineer');
  lendToMaintenance(s);
  const keep = s.ops.maintenanceShortfall > 0.05 ? maint.length : Math.max(liveProducts(s).length ? 1 : 0, maint.length - 1);
  const spare = free.filter((p) => p.assignment.type !== 'maintenance' || maint.indexOf(p) >= keep);
  let i = 0;
  for (const p of spare) {
    // A project nobody is on comes first; otherwise spread people round the list.
    const j = projects.find((x) => stalled(s, x)) ?? projects[i % projects.length];
    dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'project', targetId: j.id } });
    i++;
  }
  // A migration, or a new product nobody is on, borrows someone from whichever project has the biggest crew.
  for (const j of s.projects.filter((x) => x.kind === 'migration' || (x.kind === 'new' && stalled(s, x)))) {
    if (crewOf(s, j).length) continue;
    const donor = openProjects(s).map((x) => mine(s, crewOf(s, x))).filter((c) => c.length > 1).sort((a, b) => b.length - a.length)[0];
    const p = donor?.find((x) => !x.founder) ?? donor?.[0];
    if (p) dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'project', targetId: j.id } });
  }
}

// The squad player: once squads open, builders join squads of about botBuildersPerProject and each squad is
// posted as a unit to a project nobody else's squad has; a squad with nothing to build covers maintenance.
// Before squads open it staffs like the balanced player.
let useSquads = false;
function staffSquads(s) {
  if (!(s.officeStage >= 1 || s.staff.length >= B.squadUnlockStaff)) { staffProjects(s); return; }
  // Products outgrow their crews.
  lendToMaintenance(s);
  const inSquad = new Set(s.squads.flatMap((q) => q.memberIds));
  for (const p of builders(s).filter((x) => !inSquad.has(x.id))) {
    const room = s.squads.filter((q) => q.memberIds.length < B.botBuildersPerProject).sort((a, b) => a.memberIds.length - b.memberIds.length)[0];
    if (room) dispatch(s, { type: 'setSquadMembers', squadId: room.id, memberIds: [...room.memberIds, p.id] });
    else if (s.squads.length < B.squadMax) dispatch(s, { type: 'createSquad', name: SQUAD_NAMES[s.squads.length], memberIds: [p.id] });
  }
  const taken = new Set(s.squads.filter((q) => q.posting.type === 'project').map((q) => q.posting.targetId));
  const projects = openProjects(s).sort((a, b) => (a.kind === 'new' ? -1 : 1) - (b.kind === 'new' ? -1 : 1));
  for (const q of s.squads) {
    if (!q.memberIds.length || (q.posting.type === 'project' && s.projects.some((j) => j.id === q.posting.targetId))) continue;
    const j = projects.find((x) => !taken.has(x.id));
    if (j) {
      if (dispatch(s, { type: 'postSquad', squadId: q.id, posting: { type: 'project', targetId: j.id } }).ok) taken.add(j.id);
    } else if (q.benchUntil === null && q.posting.type !== 'maintenance') dispatch(s, { type: 'postSquad', squadId: q.id, posting: { type: 'maintenance', targetId: null } });
  }
}

// Plays like the plan's "balanced" player: moderate automation, mentoring, oversight, and care.
function balanced(s) {
  const rich = s.cash > 300000;
  const model = rich ? bestModel(s, ['claudius', 'chatgbt']) : 'chatgbt';
  const target = { engineering: 0.5, support: 0.5, sales: 0.25, marketing: 0.25, qa: 0.25, ops: 0.25 };
  const hasProduct = liveProducts(s).length > 0;
  const affordAuto = hasProduct && (net(s) > 3000 || s.cash > 250000);
  for (const fn of FUNCTIONS) {
    const level = fn === 'engineering' || affordAuto ? target[fn] : 0;
    if (s.automation[fn].level !== level || s.automation[fn].model !== model) dispatch(s, { type: 'setAutomation', fn, level, model });
  }
  const standup = s.flags.botStandup ?? 'daily_standups';
  if (!s.policies[standup]) dispatch(s, { type: 'setPolicy', id: standup, on: true });
  for (const id of ['pair', 'comprehension_reviews', 'apprenticeship', 'sabbatical']) {
    if (!s.policies[id] && POLICIES[id].unlock(s) && (POLICIES[id].weeklyCost === 0 || weeksOfBurn(s) > 30)) dispatch(s, { type: 'setPolicy', id, on: true });
  }

  // allHumans turns the dials set above back to 0 at the end of its turn, so it has no agents to check.
  const overseersNeeded = humansOnly ? 0 : Math.ceil(oversightRequired(s) / 20);
  const overseers = present(s).filter((p) => p.assignment.type === 'oversight');
  // Staff are listed in the order they were hired, so the newest hires are the ones sent back to their usual job.
  for (const p of overseers.slice(overseersNeeded)) dispatch(s, { type: 'assign', staffId: p.id, assignment: defaultAssignment(p) });
  const spareForOversight = present(s).filter((p) => !p.founder && ['maintenance', 'idle', 'support', 'sales'].includes(p.assignment.type) && p.role !== 'support');
  for (let i = overseers.length; i < overseersNeeded && spareForOversight.length; i++) {
    const p = spareForOversight.shift();
    dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'oversight', targetId: null } });
  }

  // A rich HQ keeps a few desks free for the team of a company it might buy.
  const atHq = s.officeStage === OFFICE_STAGES.length - 1;
  const reserve = atHq && s.cash > B.botDialCash ? B.botAcquireDesks : 0;
  if (s.staff.length < capacity(s) && (!atHq || s.staff.length < deskCap(s) - reserve) && canAffordHire(s)) {
    hireCarefully(s, overseersNeeded > overseers.length && !spareForOversight.length);
  }
  act(s, pairMentors(s));
  careTeam(s);

  // A bigger team runs more than one new product at a time.
  const parallel = Math.max(1, Math.floor(builders(s).length / B.botBuildersPerProject));
  if (s.projects.filter((j) => j.kind === 'new').length < parallel && s.cash > 15000) {
    const size = s.officeStage >= 1 && s.cash > 200000 ? 'large' : s.cash > 60000 && builders(s).length >= 3 ? 'medium' : 'small';
    dispatch(s, startNew(s, size, model, B.audience.botRight));
  }
  maintainProducts(s);
  if (useSquads && !squadsWork) staffSquads(s);
  else staffProjects(s);
  spendLate(s);

  for (const p of launchedThisWeek(s)) {
    dispatch(s, { type: 'runCampaign', channel: 'launch', productId: p.id });
    if (s.cash > 20000) dispatch(s, { type: 'runCampaign', channel: 'content', productId: p.id });
  }
  const marketers = present(s).filter((p) => p.role === 'marketer');
  for (const m of marketers) if (m.assignment.type !== 'marketing') dispatch(s, { type: 'assign', staffId: m.id, assignment: { type: 'marketing', targetId: null } });

  if (s.outage?.unrecoverable && s.cash > B.consultantCost * 1.5) dispatch(s, { type: 'callConsultants' });
  // Brand is slow; keep a brand-building campaign going once the company can afford it.
  const newest = liveProducts(s).at(-1);
  if (newest && s.cash > 20000 && !s.campaigns.some((c) => ['community', 'conference', 'enterprise'].includes(c.channel))) {
    const channel = s.officeStage >= 1 && s.cash > 300000 ? 'conference' : 'community';
    dispatch(s, { type: 'runCampaign', channel, productId: newest.id });
  }
  if (s.officeStage >= 1 && !s.security.tooling && net(s) > 2000) dispatch(s, { type: 'setTooling', on: true });
  if (s.security.auditBoost < 2 && s.cash > 500000) dispatch(s, { type: 'buyAudit' });
  act(s, upgradeIfRich(s, 1.5, true));
  dispatch(s, { type: 'ipo' });
  return [];
}

// The balanced player's careful play with every automation dial at 0.
function allHumans(s) {
  humansOnly = true;
  const out = balanced(s);
  humansOnly = false;
  for (const fn of FUNCTIONS) if (s.automation[fn].level !== 0) dispatch(s, { type: 'setAutomation', fn, level: 0 });
  return out;
}

// The balanced player, organised into squads.
function squads(s) {
  useSquads = true;
  try { return balanced(s); } finally { useSquads = false; }
}

// A careful new player: one early hire, small products on good combos, light automation, sensible choices.
function sensible(s) {
  s.flags.botStandup = 'async_standups';
  if (!s.policies.async_standups) dispatch(s, { type: 'setPolicy', id: 'async_standups', on: true });
  if (s.week <= 2 && s.stats.hires < (s.flags.botEarlyHires ?? 1)) act(s, hireBest(s, (c) => c.role === 'engineer' && c.seniority !== 'senior', (a, b) => skillSum(b) - skillSum(a)));
  if (s.week < 52) {
    if (!s.projects.some((j) => j.kind === 'new') && s.cash > 5000) dispatch(s, startNew(s, 'small', 'chatgbt', B.audience.botRight));
    const pj = s.projects.find((j) => j.kind === 'new');
    if (pj) act(s, assignAll(s, builders(s).filter((p) => p.assignment.type !== 'project' && (p.assignment.type !== 'maintenance' || !liveProducts(s).length || builders(s).filter((q) => q.assignment.type === 'maintenance').length > 1)), pj.id));
    for (const p of launchedThisWeek(s)) dispatch(s, { type: 'runCampaign', channel: 'launch', productId: p.id });
    maintainProducts(s);
    staffProjects(s);
    careTeam(s);
    if (s.outage?.unrecoverable && s.cash > B.consultantCost * 1.5) dispatch(s, { type: 'callConsultants' });
    return [];
  }
  return balanced(s);
}

// The follower's own dice: one roll from 0 to 1 per question a week, never from the game's random stream.
const roll = (s, question) => next(sideRng(s.seed, `follower:${question}`, s.week));
const anyOf = (s, question, list) => list[Math.floor(roll(s, question) * list.length)];

// Takes whatever the interface offers and never compares: ships the filled-in product, gives idle people one of
// their suggested jobs, sends someone from the short list at a failing product's first fixable cause, and answers
// the NEEDS YOU rows. noHelper(job, productId) is called when a cause needs someone and there is nobody to send.
function takeOffers(s, noHelper = () => {}) {
  for (const p of present(s)) if ((p.strain ?? 0) >= B.strainWarn) dispatch(s, { type: 'timeOff', staffId: p.id });
  if (s.stats.launches > 0) act(s, upgradeIfRich(s, 1.5, true));

  if (!s.projects.some((j) => j.kind === 'new')) {
    const { category, angle, model, size, audience } = fillInProduct(s);
    const team = builders(s).filter((p) => p.assignment.type === 'idle' || (p.founder && p.assignment.type !== 'project'));
    const res = team.length || (squadsWork && s.squads.length) ? dispatch(s, { type: 'startProject', kind: 'new', name: botProductName(s, category), category, angle, model, size, audience: audience ?? pickAudience(s, category, angle) }) : { ok: false };
    if (res.ok) act(s, assignAll(s, team, res.projectId));
  }
  for (const p of liveProducts(s)) {
    if (p.migrationDueWeek !== null && !s.projects.some((j) => j.kind === 'migration' && j.productId === p.id)) dispatch(s, { type: 'startProject', kind: 'migration', productId: p.id });
  }
  const failing = needsSignals(s).weakProducts.map((w) => w.productId);
  if (s.outage?.unrecoverable && !failing.includes(s.outage.productId)) failing.push(s.outage.productId);
  for (const productId of failing) {
    const fixable = productCauses(s, productId).filter((c) => c.fix && !((paceOn() || !ownUpdates) && c.fix === 'update'));
    // A list of nothing but burnt-out people is as good as an empty one.
    const spent = new Set(s.staff.filter((p) => p.mood === 'burnout').map((p) => p.id));
    const alone = fixable.filter((c) => c.fix === 'staff' && c.helpers.every((h) => spent.has(h.staffId)));
    for (const c of alone) noHelper(CAUSE_JOBS[c.key], productId);
    const cause = fixable.find((c) => !alone.includes(c) && !(c.fix === 'patch' && patchQuote(s, s.products.find((p) => p.id === productId)).reason));
    if (cause?.fix === 'staff') dispatch(s, { type: 'assign', staffId: anyOf(s, `help:${productId}`, cause.helpers).staffId, assignment: { type: CAUSE_JOBS[cause.key], targetId: null } });
    else if (cause?.fix === 'update') startUpdate(s, productId);
    else if (cause?.fix === 'patch') dispatch(s, { type: 'mailPatch', productId });
    else if (cause?.fix === 'consultants') dispatch(s, { type: 'callConsultants' });
  }
  for (const p of mine(s, present(s)).filter((x) => x.assignment.type === 'idle')) {
    const offers = jobSuggestions(s, p.id).filter((o) => !isPicked(s, o.assignment.targetId));
    if (offers.length) dispatch(s, { type: 'assign', staffId: p.id, assignment: anyOf(s, `job:${p.id}`, offers).assignment });
  }
}

// The job behind an advisor's "hire someone": watching the agents in a new era, upkeep for the rest.
const adviceJob = (key) => (key.startsWith('era:') ? 'oversight' : 'maintenance');

// Hires a random affordable candidate who can do a job, at most once per need every B.botRehireWeeks.
function hireFor(s, job, need) {
  const hired = (s.flags.botHiredFor ??= {});
  if (s.week - (hired[need] ?? -Infinity) < B.botRehireWeeks) return;
  const able = s.candidates.filter((c) => !hireProblem(s, c.id) && canTake(c, job));
  if (able.length && dispatch(s, { type: 'hire', candidateId: anyOf(s, `hire:${need}`, able).id }).ok) hired[need] = s.week;
}

// A player on autopilot: takes every offer, hires only when the game points at a missing person, and picks at
// random on cards, career paths and candidates. It skips a hire for a failing product when the game warns that it
// would leave too little cash, unless heedHireWarning is false.
function follower(s, { heedHireWarning = true } = {}) {
  for (const p of present(s).filter((x) => x.pathPending)) {
    dispatch(s, { type: 'choosePath', staffId: p.id, pathId: anyOf(s, `path:${p.id}`, careerPaths(s, p.role)).id });
  }
  // With nothing to report the advisors fill in with a look at the candidates, which points at no need.
  for (const a of advice(s)) if (a.key !== 'fine' && a.options.some((o) => o.target.tab === 'hire')) hireFor(s, adviceJob(a.key), a.key);
  takeOffers(s, (job, productId) => {
    if (!heedHireWarning || !runwayAfterHire(s, { job }).warn) hireFor(s, job, `${job}:${productId}`);
  });
  return [];
}

// A player who trusts the offers but thinks about everything else: cards, career paths and hires as the careful
// bots do them.
function trusting(s) {
  choosePaths(s);
  if (canAffordHire(s) && s.staff.length < capacity(s)) hireCarefully(s);
  takeOffers(s);
  return [];
}

// Someone clicking through a card never confirms a choice that changes the company or takes most of its cash, unless
// every choice does.
const randomChooser = (s, d, fx, i) => roll(s, `card:${d.eventId}:${i}`)
  - (d === s.pendingDecision && (companyChoices(d)[i] || costlyChoices(s, d)[i]) ? 1 : 0);

export const BOTS = { automateAll, allHumans, balanced, sensible, recklessHumans, squads, follower, trusting };

// The bots that play a strategy, which the balance floors hold for. The others take whatever the interface offers,
// to test the offers, and have targets of their own.
const OFFER_BOTS = new Set(['follower', 'trusting']);
export const STRATEGIES = Object.keys(BOTS).filter((name) => !OFFER_BOTS.has(name));

export const CHOOSERS = { automateAll: cheapestChooser, allHumans: balancedChooser, balanced: healthyTeamChooser, sensible: healthyTeamChooser, recklessHumans: firstChooser, squads: balancedChooser, follower: randomChooser, trusting: balancedChooser };

// Resolves pending decisions the way the named bot would. Returns how many bridge loans it took.
// onEvents(events, action) receives the events of every dispatch.
// The careful bots run a NOC: bought once Ops and Security opens and there is money to spare, and grown a level
// whenever the office allows it and it costs under a tenth of the bank.
const NOC_BOTS = new Set(['balanced', 'sensible']);
function runNoc(s) {
  const noc = s.office.placed.find((p) => p.itemId === 'noc');
  const top = ITEMS.noc.costs.length;
  if (!noc) {
    if (s.unlocks.ops === undefined || s.cash < 10 * ITEMS.noc.costs[0]) return;
    const spot = findSpot(layoutOf(s), s.office.placed, 'noc', [0, 1, 2, 3], top) ?? findSpot(layoutOf(s), s.office.placed, 'noc');
    if (spot) dispatch(s, { type: 'placeItem', itemId: 'noc', ...spot });
    return;
  }
  if (noc.level >= top || s.cash < 10 * ITEMS.noc.costs[noc.level]) return;
  if (upgradeProblem(s, noc) === 'Needs clear floor in front') {
    const others = s.office.placed.filter((p) => p !== noc);
    const spot = findSpot(layoutOf(s), others, 'noc', [0, 1, 2, 3], top) ?? findSpot(layoutOf(s), others, 'noc', [0, 1, 2, 3], noc.level + 1);
    if (spot) dispatch(s, { type: 'moveItem', id: noc.id, ...spot });
  }
  dispatch(s, { type: 'upgradeItem', id: noc.id });
}

// The careful bots and the all-in automator buy the office robot once the Agents era offers it, on the same
// tenth-of-the-bank rule; the automator is the one whose staff come to resent it.
const ROBOT_BOTS = new Set(['balanced', 'sensible', 'automateAll']);
function runRobot(s) {
  const robot = s.office.placed.find((p) => p.itemId === 'office_robot');
  const costs = ITEMS.office_robot.costs;
  if (!robot) {
    if (s.cash < 10 * costs[0] || purchaseProblem(s, 'office_robot')) return;
    const spot = findSpot(layoutOf(s), s.office.placed, 'office_robot');
    if (spot) dispatch(s, { type: 'placeItem', itemId: 'office_robot', ...spot });
    return;
  }
  if (robot.level < costs.length && s.cash >= 10 * costs[robot.level]) dispatch(s, { type: 'upgradeItem', id: robot.id });
}

// With the ask queue on, a bot plays the attention clock's part: asks other than emergencies that waited
// B.attention.botExpiryWeeks expire (with askExpiry on), an emergency or a rush ask is presented at once, and anything else
// once B.attention.botGapWeeks have passed since the last one. With nothing waiting for
// B.attention.botDroughtWeeks since the last ask, it sets the drought flag the clock's drought action would.
export function botAsks(s, { onEvents = null } = {}) {
  if (!askQueueOn()) return;
  if (B.pacing.droughtRule && !s.droughtPending && !s.asks?.length && !s.pendingDecision
    && s.week - (s.flags.lastAskWeek ?? 0) >= B.attention.botDroughtWeeks) s.droughtPending = true;
  if (!s.asks?.length) return;
  const prev = sink;
  sink = onEvents;
  try {
    if (B.pacing.askExpiry) {
      for (const a of s.asks.filter((x) => expirable(s, x) && s.week - x.week >= B.attention.botExpiryWeeks)) dispatch(s, { type: 'expireAsk', askId: a.id });
    }
    const head = headAsk(s);
    if (!head || (head.kind === 'decision' && s.pendingDecision)) return;
    const gapOver = s.week - (s.flags.lastAskWeek ?? -Infinity) >= attentionSizes().botGapWeeks;
    if (head.priority === 'emergency' || head.rush || gapOver) dispatch(s, { type: 'presentAsk', askId: head.id });
  } finally { sink = prev; }
}

// Every bot renews all the office suggests and releases what is done. Null when another card is open.
function aboutRenewal(s) {
  const d = s.pendingDecision;
  const at = (key, value) => EVENTS[d.eventId].choices.findIndex((c) => c.effects?.[key] === value);
  return d.release ? at('letOut', 'release') : d.renewal ? at('renew', 'all') : null;
}

// options.questions: how it answers the big questions (see botTurn). onEvents also gets a `botAnswered` event for each one
// that isn't answered in its usual way: the choice, and the best and the worst of those that were open.
export function botDecide(name, s, { onEvents = null, questions = 'usual' } = {}) {
  const prev = sink;
  sink = onEvents;
  let bridges = 0;
  try {
    for (let guard = 0; s.pendingDecision && guard < 5; guard++) {
      const renewal = aboutRenewal(s);
      const big = renewal === null ? answerBig(s, questions, balancedChooser) : null;
      const pickIdx = renewal ?? big?.choice ?? pickDecision(s, CHOOSERS[name]);
      if (big) sink?.([{ type: 'botAnswered', ...big }], { type: 'resolveDecision', choice: pickIdx });
      if (s.pendingDecision.eventId === 'bridge_loan' && pickIdx === 0) bridges++;
      const res = dispatch(s, { type: 'resolveDecision', choice: pickIdx });
      if (!res.ok) for (let c = 0; c < 4 && s.pendingDecision; c++) dispatch(s, { type: 'resolveDecision', choice: c });
    }
  } finally {
    sink = prev;
  }
  return bridges;
}

// One week of the named bot's play before tick: furnishing, then every action it takes.
// onEvents(events, action) receives the events of every dispatch, including the bot's internal ones.
// Bots answer open Yak prompts the week they appear: the reckless bot takes a reply that pushes output when one
// is offered, and otherwise everyone takes the first reply that is available.
function answerPrompts(name, s) {
  for (const p of (s.chatPrompts ?? []).filter((x) => !x.resolved)) {
    // An event delivered in Yak is answered the way the bot answers that decision as a popup.
    if (EVENTS[p.kind]?.choices) {
      const d = { eventId: p.kind, subjectId: s.flags.promptCtx?.[p.id]?.subjectId ?? null, choices: p.options };
      if (p.options.some((o) => o.available)) dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: pickDecision(s, CHOOSERS[name], d) });
      continue;
    }
    const open = p.options.map((o, i) => (o.available ? i : -1)).filter((i) => i >= 0);
    const push = open.find((i) => /^Output up/.test(p.options[i].hint));
    const choice = name === 'follower' ? anyOf(s, `prompt:${p.kind}`, open) : name === 'recklessHumans' && push !== undefined ? push : open[0];
    if (choice !== undefined) dispatch(s, { type: 'answerPrompt', promptId: p.id, choice });
  }
}

// Bots answer mail: an event delivered as mail the way they answer it as a popup, a reply-all storm by muting
// it, and any other mail with its first available reply. Most answer the week it arrives; automateAll gets to
// it B.mail.botLateWeeks later, and recklessHumans never opens the inbox, so its mail expires unanswered.
const MAIL_LATE = new Set(['automateAll']);
const MAIL_NEVER = new Set(['recklessHumans']);
function answerMail(name, s) {
  if (MAIL_NEVER.has(name)) return;
  const age = MAIL_LATE.has(name) ? B.mail.botLateWeeks : 0;
  for (const m of (s.mail ?? []).filter((x) => x.options.length && !x.resolved && s.week - x.week >= age)) {
    const open = m.options.map((o, i) => (o.available ? i : -1)).filter((i) => i >= 0);
    if (!open.length) continue;
    let choice = open[0];
    if (m.kind === 'reply_all' && open.includes(1)) choice = 1;
    else if (EVENTS[m.kind]?.choices) {
      const d = { eventId: m.kind, subjectId: s.flags.mailCtx?.[m.id]?.subjectId ?? null, choices: m.options };
      choice = pickDecision(s, CHOOSERS[name], d);
    } else if (name === 'follower') choice = anyOf(s, `mail:${m.kind}`, open);
    dispatch(s, { type: 'answerMail', mailId: m.id, choice });
  }
}

// options.training: how much it trains its people, 'none' | 'little' | 'lot' (bots-training.js). options.updates: how it
// handles updates, 'usual' | 'well' | 'badly' | 'never' | 'always' (bots-updates.js). options.leads: who leads its squads,
// 'hand' | 'good' | 'weak' | 'watched' | 'nobody' | 'mixed' (bots-leads.js). options.questions: how it answers the big
// questions, 'usual' | 'well' | 'office' | 'badly' (bots-questions.js).
export function botTurn(name, s, { onEvents = null, training = 'none', updates = 'usual', leads = 'hand', questions = 'usual', ...options } = {}) {
  const prev = sink;
  sink = onEvents;
  ownUpdates = updatesAsToday(updates);
  squadsWork = squadsPlace(leads);
  try {
    furnish(s);
    if (name !== 'recklessHumans') decorate(s);
    if (NOC_BOTS.has(name)) runNoc(s);
    // The week the NOC choice opens, a bot sets who watches as it would have answered the card. One that is told how to
    // answer big questions waits for that card.
    if ((questions === 'usual' || !bigOn()) && s.ops.noc === 'humans' && s.flags.nocBetAsked === s.week - 1) {
      const { choices } = EVENTS.noc_bet;
      const mode = choices[pickDecision(s, CHOOSERS[name], { eventId: 'noc_bet', choices })].effects.nocMode;
      if (mode !== 'humans') dispatch(s, { type: 'setNocMode', mode });
    }
    if (ROBOT_BOTS.has(name)) runRobot(s);
    answerPrompts(name, s);
    answerMail(name, s);
    gatherSquads(s, leads, dispatch);
    // Before the bot's own turn, while the people a project has just let go are still free.
    handleUpdates(s, name, updates, dispatch);
    for (const a of BOTS[name](s, options)) dispatch(s, a);
    trainPeople(s, training, dispatch);
    runSquads(s, leads, dispatch);
    // Every bot but the reckless one verifies its gold masters once the policy opens.
    if (name !== 'recklessHumans' && !s.policies.verify_masters && isUnlocked(s, 'policy.verify_masters')) dispatch(s, { type: 'setPolicy', id: 'verify_masters', on: true });
    for (const p of liveProducts(s).filter((p) => p.boxed)) {
      if (!p.boxed.deliveries.length && p.boxed.stock <= B.preinternet.batches[0]) {
        const units = [...B.preinternet.batches].reverse().find((units) => !batchQuote(s, p, units).reason);
        if (units) dispatch(s, { type: 'orderBatch', productId: p.id, units });
      }
      if (p.health < B.preinternet.botPatchHealth && !patchQuote(s, p).reason) dispatch(s, { type: 'mailPatch', productId: p.id });
    }
  } finally {
    sink = prev;
    ownUpdates = true;
    squadsWork = false;
  }
}

// Plays one full run headless (by default 20 years). Returns the outcome plus a few numbers for the balance
// table; eras holds { week, cash, staff, mrr } at each era's arrival, stageWeeks the week each office
// stage was reached; exited is true for a retirement (IPO or acquisition).
// onWeek(state, tickEvents) after each tick; onEvents(events, action) for every dispatch; setup(state) once at the start;
// stopWhen(state) after each week ends the run early once it returns true;
// founding: { founders, funding } passed to createGame; options: passed to the bot, such as follower's heedHireWarning, or the parts of PLAY.
export function runBot(name, seed, maxWeeks = null, { onWeek, onEvents = null, setup, founding = {}, stopWhen = null, options = {} } = {}) {
  const s = createGame({ seed, companyName: `Bot ${name}`, ...founding });
  maxWeeks ??= B.runWeeks + earlyWeeks(s);
  setup?.(s);
  let maxStage = s.officeStage;
  let firstLaunch = s.founding?.startMode === 'takeover' && s.products.length
    ? Math.min(...s.products.map((p) => p.launchedWeek)) : null;
  let crises = 0;
  let wasUnrecoverable = false;
  const eras = {};
  const stageWeeks = { 0: 0 };
  if (s.founding?.startEra || s.founding?.startMode === 'takeover') {
    eras[s.era.id] = { week: s.week, cash: s.cash, staff: s.staff.length, mrr: totalMrr(s) };
    stageWeeks[s.officeStage] = s.week;
  }
  if (s.founding?.startMode === 'takeover') {
    for (const [stage, goal] of [[1, 'office_floor'], [2, 'hq']]) {
      if (s.goals[goal]?.done) stageWeeks[stage] = s.goals[goal].week;
    }
  }
  while (!s.gameOver && s.week < maxWeeks) {
    botAsks(s, { onEvents });
    crises += botDecide(name, s, { onEvents, questions: options.questions });
    if (s.gameOver) break;
    botTurn(name, s, { ...options, onEvents });
    // The first product brings the funding card, which holds the week until it is answered.
    if (s.pendingDecision?.eventId === 'founding_funding') botDecide(name, s, { onEvents, questions: options.questions });
    const era = s.era.id;
    const events = tick(s);
    if (s.era.id !== era) eras[s.era.id] = { week: s.week, cash: s.cash, staff: s.staff.length, mrr: totalMrr(s) };
    if (stageWeeks[s.officeStage] === undefined) stageWeeks[s.officeStage] = s.week;
    maxStage = Math.max(maxStage, s.officeStage);
    const unrecoverable = !!s.outage?.unrecoverable;
    if (unrecoverable && !wasUnrecoverable) crises++;
    wasUnrecoverable = unrecoverable;
    if (firstLaunch === null && s.stats.launches > 0) firstLaunch = s.week;
    onWeek?.(s, events);
    if (stopWhen?.(s)) break;
  }
  return {
    won: !!s.gameOver?.won, exited: s.gameOver?.reason === 'retired', reason: s.gameOver?.reason ?? 'unfinished', weeks: s.week,
    peakMrr: s.stats.peakMrr, score: s.gameOver?.score ?? scoreRun(s).score, maxStage, firstLaunch, state: s,
    resignations: s.stats.resignations, incidents: s.stats.incidents, crises, eras, stageWeeks,
    lostAfterAgents: !s.gameOver?.won && !!s.gameOver && s.week >= s.eraSchedule.agents,
  };
}
