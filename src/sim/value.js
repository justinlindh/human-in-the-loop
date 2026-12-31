import { B } from './balance.js';
import { cashWarning } from './needs.js';
import { EVENTS } from '../data/events.js';
import { MODIFIER_KEYS } from '../data/modifiers.js';

// Effects that make a structural or identity call: automation and models, policies, the NOC, pivots and
// product or market switches, people joining or leaving, exits, era bets, the mission and the moonshot,
// pets, buying or upgrading items, starting a project, and how the company is funded.
export const STRUCTURAL_KEYS = ['setAutomation', 'automationBump', 'migrateOff', 'modelBoost', 'agentCap', 'workPolicy',
  'efficiencyCuts', 'nocMode', 'pivot', 'rivalMerge', 'acquireBest', 'expandNow', 'preinternet', 'dotcom',
  'resign', 'candidates', 'aiInterview', 'win', 'openOffer', 'mission', 'purpose', 'moonshot', 'lastBet',
  'adoptPet', 'buyItem', 'upgradeItem', 'startCraft', 'funding'];
// Story flags that give away part of the company; other flags only remember what happened.
export const EQUITY_FLAGS = ['diluted', 'incubatorCut'];

// How strictly `structural` judges cash. `short`: the tray warns about cash, so every spend counts. `income`:
// money coming in counts as a swing too, not only money going out. LEAST_BAD is the rule carefulChoice falls
// back to when every choice is the founder's call.
export const LEAST_BAD = { short: false, income: false };
const ruleFor = (s) => ({ short: cashWarning(s), income: true });

// Effects that take cash, some without a `cash` amount of their own.
const spends = (fx) => fx.cash < 0 || !!(fx.consultants || fx.ransom || fx.agentAudit || fx.agentInvoice || (fx.summit && fx.summit !== 'skip'));
// Keys whose price is only known when they happen.
const PRICED_KEYS = ['buyItem', 'upgradeItem', 'rivalMerge', 'acquireBest', 'expandNow'];
const PRICED_VALUES = { dotcom: ['float', 'retain', 'y2k_consultant'], preinternet: ['cd', 'verify'], moonshot: ['start', 'continue'], lastBet: ['moonshot', 'foundation'] };
const priced = (fx) => PRICED_KEYS.some((k) => fx[k]) || Object.entries(PRICED_VALUES).some(([k, values]) => values.includes(fx[k]));
// Every way effects can turn out, at once or later.
const turnsOut = (fx) => [fx.cond?.then, fx.cond?.else, fx.gamble?.effects, fx.gamble?.else, ...(fx.later ?? []).map((l) => l.effects)];
// Whether effects cost money: at once, as a raise, or in one of the ways they can turn out.
export function costsMoney(fx, depth = 0) {
  if (!fx || depth > 3) return false;
  return spends(fx) || priced(fx) || fx.salaryPct > 0 || fx.teamSalaryPct > 0 || turnsOut(fx).some((n) => costsMoney(n, depth + 1));
}
// Whether somebody leaves the company through them.
export function letsGo(fx, depth = 0) {
  if (!fx || depth > 3) return false;
  return !!fx.resign || !!fx.efficiencyCuts || turnsOut(fx).some((n) => letsGo(n, depth + 1));
}
// A modifier that works against the player.
const harmful = (m) => (MODIFIER_KEYS[m.key]?.goodWhen === 'down' ? m.value > 0 : m.value < 0);

// Who an `assign` effect moves: the event's subject, or nobody when it pairs a junior with a mentor.
const movedBy = (s, assign, subjectId) => (assign.type === 'mentor' ? undefined : s.staff.find((p) => p.id === subjectId));

// Whether effects take someone off a job, which the office never does by itself. Any assignment but idle is a
// job, hard problems included; time off isn't one, so a sabbatical doesn't count.
export function takesOffJob(s, fx, subjectId = null, depth = 0) {
  if (!fx || depth > 3) return false;
  if (fx.assign && fx.assign.type !== 'sabbatical') {
    const now = movedBy(s, fx.assign, subjectId)?.assignment.type ?? 'idle';
    if (now !== 'idle' && now !== fx.assign.type) return true;
  }
  return [fx.cond?.then, fx.cond?.else, fx.gamble?.effects, fx.gamble?.else, ...(fx.later ?? []).map((l) => l.effects)]
    .some((n) => takesOffJob(s, n, subjectId, depth + 1));
}

// Whether an `assign` effect takes someone off a product being built, new or an update.
const PRODUCT_BUILDS = ['new', 'update'];
function leavesBuild(s, assign, subjectId) {
  const moved = movedBy(s, assign, subjectId);
  if (moved?.assignment.type !== 'project') return false;
  return s.projects.some((j) => j.id === moved.assignment.targetId && PRODUCT_BUILDS.includes(j.kind));
}

// Whether effects make a founder's call: a structural key, an equity flag, any change to one person's or the
// team's pay, the founder's own time off (subjectId is the event's subject), a modifier over
// B.askRates.structuralWeeks, a cash swing over B.askRates.structuralCashShare of the cash in hand, taking
// someone off a product being built, or a follow-up event that asks a founder's call. With `rule.short`, any
// spend and any harmful modifier is one too; a follow-up is judged without that, since it comes later.
export function structural(s, fx, subjectId = null, depth = 0, rule = ruleFor(s)) {
  if (!fx || depth > 3) return false;
  if (rule.short && (spends(fx) || [fx.modifier].flat().some((m) => m && harmful(m)))) return true;
  if (fx.assign && leavesBuild(s, fx.assign, subjectId)) return true;
  if (fx.followUp && EVENTS[fx.followUp.eventId]?.choices?.some((c) => !!c.grant || structural(s, playedQuietly(c), subjectId, depth + 1, { ...rule, short: false }))) return true;
  if (STRUCTURAL_KEYS.some((k) => fx[k] !== undefined && fx[k] !== null && fx[k] !== false)) return true;
  if (EQUITY_FLAGS.includes(fx.flag?.name)) return true;
  if (fx.salaryPct || fx.teamSalaryPct) return true;
  if (fx.awayWeeks && s.staff.some((p) => p.id === subjectId && p.founder)) return true;
  if ((fx.cash < 0 || (rule.income && fx.cash)) && Math.abs(fx.cash) > Math.max(0, s.cash) * B.askRates.structuralCashShare) return true;
  if ([fx.modifier].flat().some((m) => m && m.weeks > B.askRates.structuralWeeks)) return true;
  const nested = [fx.cond?.then, fx.cond?.else, fx.gamble?.effects, fx.gamble?.else, ...(fx.later ?? []).map((l) => l.effects)];
  return nested.some((n) => structural(s, n, subjectId, depth + 1, rule));
}

// What a choice does when the office takes it with no card.
export const playedQuietly = (c) => c.quietEffects ?? c.effects;

// Whether a choice is the founder's to make: what it does with no card is structural, or it grants an item.
export const founderCall = (s, c, subjectId = null, rule = ruleFor(s)) => !!c.grant || structural(s, playedQuietly(c), subjectId, 0, rule);

// Rough value of an effects object for a careful player. unit: how much money is worth one point.
export function sensibleValue(s, fx, depth = 0, unit = Math.max(20000, s.cash * 0.15)) {
  if (!fx || depth > 3) return 0;
  let v = 0;
  v += (fx.cash ?? 0) / unit;
  // A careful player never spends money they do not have.
  if (fx.cash < 0 && s.cash + fx.cash < 0) v -= 20;
  v += (fx.brand ?? 0) * 0.8 + (fx.teamMeaning ?? 0) * 0.6 + (fx.meaning ?? 0) * 0.15 + (fx.ik ?? 0) * 0.3;
  v -= (fx.debt ?? 0) * 0.3;
  v += (fx.customersPct ?? 0) * 0.3 + (fx.hype ?? 0) * 0.05;
  if (fx.resign) v -= 6;
  if (fx.assign?.type === 'mentor') v += 3;
  if (fx.assign?.type === 'hardProblem') v += s.staff.length >= 6 ? 3 : -3;
  if (fx.setAutomation || fx.automationBump > 0) v -= 3;
  if (fx.automationBump < 0) v += 1;
  if (fx.salaryPct) v -= fx.salaryPct * 0.05;
  if (fx.teamSalaryPct) v -= fx.teamSalaryPct * 0.1;
  if (fx.consultants) v += 5;
  if (fx.clearOutage) v += 4;
  if (fx.postmortem) v += B.postmortemDebt * 0.3 + B.postmortemXp * 0.02 - (s.policies.blameless ? 0 : B.postmortemMeaning * 0.15);
  if (fx.pivot) v -= 2;
  const inner = (x) => sensibleValue(s, x, depth + 1, unit);
  if (fx.cond) v += 0.5 * (inner(fx.cond.then) + inner(fx.cond.else));
  if (fx.gamble) v += fx.gamble.p * inner(fx.gamble.effects) + (1 - fx.gamble.p) * inner(fx.gamble.else);
  for (const l of fx.later ?? []) v += 0.8 * inner(l.effects);
  for (const m of [fx.modifier].flat().filter(Boolean)) {
    const good = ['output', 'meaningRecovery', 'hype', 'brandPerWeek', 'acquisition', 'boxDemand', 'xp', 'oversight'].includes(m.key);
    v += (good ? 1 : -1) * m.value * Math.min(m.weeks, 26) * 0.15;
  }
  if (fx.win === 'acquired') v -= 100;
  return v;
}
