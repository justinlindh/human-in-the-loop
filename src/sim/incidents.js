import { ensureRecord } from './record.js';
import { B } from './balance.js';
import { chance, int, next, pick } from './rng.js';
import { avg, clamp, dateOf, calendarDate, sum, shortText } from './util.js';
import { registerAction, registerSystem } from './registry.js';
import { outputMult, staffMods } from './staff.js';
import { oversightRequired, oversightProvided, overseers } from './automation.js';
import { liveProducts } from './projects.js';
import { totalMrr } from './products.js';
import { emitChat } from './chat.js';
import { raiseDecision } from './events.js';
import { FUNCTIONS } from './state.js';
import { MODELS } from '../data/models.js';
import { CHATTER } from '../data/chatter.js';
import { EVENTS, INCIDENT_EVENT } from '../data/events.js';
import { PERIOD_MARKETS } from '../data/early-eras.js';
import { modifierBonus } from './modifiers.js';
import { fillChat } from './chat.js';
import { researchBonus } from './bonus.js';
import { eraAtLeast, eraLines } from './eras.js';
import { lockedReason } from './unlocks.js';
import { bumpDebt } from './debt.js';
import { itemBonus } from './bonus.js';
import { nocCatch, nocRoll, nocMisread } from './noc.js';
import { warRoomLine, outageRecovered } from './packs.js';
export { responding } from './responders.js';

const ROGUE_KINDS = {
  engineering: ['db_wipe', 'runaway_spend'], support: ['refund_hallucination'], sales: ['pricing_rewrite'],
  marketing: ['mass_email'], qa: ['prompt_injection_leak'], ops: ['prompt_injection_leak'],
};
const CYBER_KINDS = ['credential_stuffing', 'ransomware', 'supply_chain', 'data_exfiltration', 'phishing'];
// The attacks the roll can pick: kinds whose event is not cooling down from a breach that landed. When every
// kind is cooling down, the one whose cooldown ends soonest, so neglecting security never buys a quiet week.
// CEO phishing (the gift-card email) waits for Classic.
export function openCyberKinds(state) {
  const until = (k) => state.flags[`cd_${INCIDENT_EVENT[k]}`] ?? -1;
  const kinds = PERIOD_MARKETS[state.era.id] ? CYBER_KINDS.filter((k) => k !== 'phishing') : CYBER_KINDS;
  const open = kinds.filter((k) => until(k) <= state.week);
  return open.length ? open : [kinds.reduce((a, k) => (until(k) < until(a) ? k : a))];
}

// Incident kinds that can take a product down; stolen data and phished money hurt cash and trust instead.
export const OUTAGE_KINDS = new Set(['db_wipe', 'runaway_spend', 'refund_hallucination', 'pricing_rewrite', 'mass_email', 'prompt_injection_leak', 'ransomware', 'supply_chain']);
const KIND_LABEL = {
  db_wipe: 'agent wiped a database', runaway_spend: 'agent runaway cloud spend', refund_hallucination: 'support bot promised refunds',
  pricing_rewrite: 'agent rewrote pricing', mass_email: 'agent emailed every customer', prompt_injection_leak: 'agent leaked config via prompt injection',
  credential_stuffing: 'credential stuffing', ransomware: 'ransomware', supply_chain: 'supply chain compromise',
  data_exfiltration: 'data exfiltration', phishing: 'CEO phishing',
};

const onSecurity = (state) => state.staff.filter((p) => p.mood !== 'away' && p.assignment.type === 'security');

// Security posture broken into the pieces the Ops panel shows; total is securityPosture.
export function postureParts(state) {
  const staff = sum(onSecurity(state), (p) => avg(Object.values(p.skills)) * B.postureSecurityPerSkill * outputMult(state, p) / 10);
  const bonus = researchBonus(state, 'postureFlat') + sum(state.staff.filter((p) => p.mood !== 'away'), (p) => staffMods(p).postureFlat);
  const audit = state.security.auditBoost;
  const tooling = state.security.tooling ? B.postureTooling : 0;
  const debt = state.comprehensionDebt * B.postureDebtPenalty;
  return { people: onSecurity(state).length, staff, bonus, audit, tooling, debt, total: clamp(staff + bonus + audit + tooling - debt, 0, 100) };
}

export const securityPosture = (state) => postureParts(state).total;

function shortfall(state) {
  const req = oversightRequired(state);
  return req > 0 ? clamp(1 - oversightProvided(state) / req, 0, 1) : 0;
}

export function rogueRisk(state, fn) {
  const a = state.automation[fn];
  if (a.level <= 0 || !eraAtLeast(state, 'agents')) return 0;
  return B.rogueBase * a.level * (1 - MODELS[a.model].guardrails) * (B.rogueShortfallFloor + shortfall(state))
    * (1 + state.comprehensionDebt / 50) * Math.max(0, 1 + modifierBonus(state, 'rogueRisk') + researchBonus(state, 'rogueRisk'));
}

export function catchChance(state) {
  const req = oversightRequired(state);
  const coverage = req > 0 ? Math.min(1, oversightProvided(state) / req) : 1;
  const eyes = overseers(state);
  const people = eyes.length ? B.catchBase * coverage + Math.max(0, ...eyes.map((p) => staffMods(p).catch)) : 0;
  return Math.min(B.catchMax, people + (eraAtLeast(state, 'agents') ? nocCatch(state) : 0));
}

// Attackers find a company once it has been around for a while: no attacks in the first months after the first launch.
export function cyberChance(state) {
  const mrr = totalMrr(state);
  const firstLaunch = Math.min(...state.products.map((p) => p.launchedWeek));
  if (!(mrr > 0) || state.week - firstLaunch < B.cyberGraceWeeks) return 0;
  return Math.min(B.cyberMax, B.cyberBase + B.cyberPerMrr * mrr);
}

// Engineers can debug; founders built the thing and can debug it whatever their role, and do it better.
// Everyone present who can debug, best first, with how much they bring to a fix.
export function fixRanking(state) {
  return state.staff.filter((p) => p.mood !== 'away' && (p.role === 'engineer' || p.founder))
    .map((p) => ({ id: p.id, power: (p.knowledge / 100) * B.seniorityOutput[p.seniority] * (p.founder ? B.founderFixMult : 1) }))
    .sort((a, b) => b.power - a.power);
}

const remoteShare = (state) => (state.staff.length ? state.staff.filter((p) => p.remote).length / state.staff.length : 0);
const commanderOf = (state) => state.staff.filter((p) => p.mood !== 'away' && staffMods(p).outageFix > 1)
  .reduce((a, b) => (!a || staffMods(b).outageFix > staffMods(a).outageFix ? b : a), null);

export function fixCapacity(state) {
  const lead = commanderOf(state);
  const commander = lead ? staffMods(lead).outageFix : 1;
  // Debugging does not parallelize: only the few who best understand the systems count.
  const fixers = fixRanking(state).slice(0, B.fixersCounted).map((x) => x.power);
  return sum(fixers) * commander * (1 + researchBonus(state, 'outageFix')) * (1 + itemBonus(state, 'outageFix'))
    * (1 - B.remoteFixPenalty * remoteShare(state));
}

const responderIds = (state) => fixRanking(state).slice(0, B.fixersCounted).map((x) => x.id);
const weeksToFix = (state, severity) => Math.max(1, Math.ceil(severity / Math.max(fixCapacity(state), 0.1)));

// How much harder tech debt makes a fix, against a clean codebase.
const debtFixMult = (state) => (40 + state.comprehensionDebt) / 40;

// More live products means more tangled systems to understand when something breaks.
const isUnrecoverable = (state, severity) => fixCapacity(state)
  < severity * (0.4 + state.comprehensionDebt / 100) * Math.max(0, 1 + researchBonus(state, 'unrecoverableThreshold'))
    * (1 + B.outageComplexityPerProduct * liveProducts(state).length);

// A boxed product has no service to go down: a compromised build ships on its disks, any other fault breaks
// the copies already installed.
export function outageHeadline(p, kind) {
  const name = p?.name ?? 'A product';
  if (!p?.boxed) return `${name} is down`;
  return kind === 'supply_chain' ? `${name} ships infected disks` : `${name} is broken on customers' machines`;
}

// The recovery that matches outageHeadline.
export function outageRecoveryLine(p, kind) {
  const name = p?.name ?? 'The product';
  if (!p?.boxed) return `${name} is back up`;
  return kind === 'supply_chain' ? `${name}'s fixed disks are back on shelves` : `${name} works on customers' machines again`;
}

// Names an attack, or an outage no attack caused, so every card it raises can carry the same id.
function nextAttackId(state) {
  state.flags.attackSeq = (state.flags.attackSeq ?? 0) + 1;
  return `attack${state.flags.attackSeq}`;
}

export function startOutage(ctx, { productId, kind, severity, cost = { cash: 0, brand: 0 }, cause = '', notes = null, misread = false, attackId = null }) {
  const { state } = ctx;
  state.flags.outageAttackId = attackId ?? nextAttackId(state);
  state.flags.outageSeq = (state.flags.outageSeq ?? 0) + 1;
  state.outage = { productId, kind, severity, weeks: 0, unrecoverable: isUnrecoverable(state, severity),
    responderIds: responderIds(state), etaWeeks: null, cost: { cash: cost.cash, brand: cost.brand, customers: 0 }, cause, misread };
  state.outage.etaWeeks = state.outage.unrecoverable ? null : weeksToFix(state, severity);
  state.flags.outageNotes = notes ?? { helped: [], hurt: [] };
  const p = state.products.find((x) => x.id === productId);
  noteWorstOutage(state, p);
  state.flags.outageRescueAsked = false;
  ctx.emit({ type: 'toast', text: `${outageHeadline(p, kind)}.${state.outage.unrecoverable ? ' Nobody knows how to fix it.' : ''}`, tone: 'bad' });
  warRoomLine(ctx);
  askForRescue(ctx);
}

// Once per outage, when nobody on staff can fix it, ask the player how to get it fixed.
function askForRescue(ctx) {
  const { state } = ctx;
  if (!state.outage?.unrecoverable || state.flags.outageRescueAsked) return;
  state.flags.outageRescueAsked = true;
  raiseDecision(ctx, 'outage_unfixable', state.outage.productId, { queue: true, attackId: state.flags.outageAttackId ?? null });
}

// Drops a rescue card still waiting to open. Returns whether there was one.
function dropRescue(state) {
  const asks = state.asks ?? [];
  const left = asks.filter((a) => a.ref?.eventId !== 'outage_unfixable');
  if (left.length === asks.length) return false;
  state.asks = left;
  return true;
}

const RESCUE_LINE = {
  ' thanks to very expensive consultants': `Consultants fixed it for $${Math.round(B.consultantCost / 1000)}k`,
  ' thanks to the contractor': 'An emergency contractor patched it',
};

export function clearOutage(ctx, how) {
  const { state } = ctx;
  const o = state.outage;
  if (!o) return;
  const p = state.products.find((x) => x.id === o.productId);
  const notes = state.flags.outageNotes ?? { helped: [], hurt: [] };
  const helped = [...notes.helped];
  const hurt = [...notes.hurt];
  if (RESCUE_LINE[how]) helped.push(RESCUE_LINE[how]);
  if (state.flags.outageRescueAsked) hurt.push('Nobody on staff knew how to fix it');
  state.outage = null;
  delete state.flags.outageNotes;
  const engineers = state.staff.filter((x) => x.role === 'engineer');
  if (state.policies.blameless) {
    for (const e of engineers) e.knowledge = Math.min(100, e.knowledge + B.blamelessKnowledge);
    helped.push('Blameless culture: every engineer learned from it');
  } else for (const e of engineers) e.meaning = Math.max(0, e.meaning - 5);
  ctx.emit({ type: 'toast', text: `${outageRecoveryLine(p, o.kind)}${how}.`, tone: 'good' });
  outageRecovered(ctx, o);
  closeOutage(ctx, o, helped, hurt);
}

// The outage's product was shut down or is gone: the incident is over without a fix.
export function outageProductGone(ctx) {
  const { state } = ctx;
  const o = state.outage;
  if (!o) return;
  const notes = state.flags.outageNotes ?? { helped: [], hurt: [] };
  state.outage = null;
  delete state.flags.outageNotes;
  closeOutage(ctx, o, [...notes.helped], [...notes.hurt, 'The product was shut down before anyone fixed it']);
}

function closeOutage(ctx, o, helped, hurt) {
  const { state } = ctx;
  dropRescue(state);
  resolveIncident(ctx, { productId: o.productId, kind: o.kind, severity: o.severity, wentDown: true, weeks: o.weeks, cost: o.cost ?? { cash: 0, brand: 0, customers: 0 },
    responderIds: o.responderIds ?? [], helped: [...fixHelped(state, o.responderIds ?? []), ...helped], hurt: [...fixHurt(state), ...hurt] });
}

const firstName = (p) => p.name.split(' ')[0];
const pct = (x) => Math.round(x * 100);

// What made the fix go better, read off the company as it stands at the all-clear.
function fixHelped(state, ids) {
  const out = [];
  const lead = state.staff.find((p) => p.id === ids[0]);
  if (lead) out.push(`${firstName(lead)} knew the systems best`);
  const commander = commanderOf(state);
  if (commander) out.push(`${firstName(commander)} ran the incident`);
  const research = researchBonus(state, 'outageFix');
  if (research > 0) out.push(`Research made fixing ${pct(research)}% faster`);
  return out;
}

// What made the fix go worse.
function fixHurt(state) {
  const out = [];
  const mult = Math.round(debtFixMult(state) * 10) / 10;
  if (mult >= B.incidentDebtLineMult) out.push(`Messy code (${Math.round(state.comprehensionDebt)}) made this ${mult.toFixed(1)}x harder to fix`);
  const n = liveProducts(state).length;
  if (n >= B.incidentSprawlLine) out.push(`${n} live products made the systems harder to untangle`);
  const remote = B.remoteFixPenalty * remoteShare(state);
  if (remote >= 0.05) out.push(`Remote work made fixing ${pct(remote)}% slower`);
  return out;
}

// The least severity of an attack that gets a postmortem.
export const postmortemSeverity = () => B.postmortemSeverity;

// The incident is over: say what it cost and what helped, and open the postmortem for a severe one.
// A rogue agent's SEV decision waits for this; an attack had its decision at the alarm and gets a short follow-up.
function resolveIncident(ctx, r) {
  const { state } = ctx;
  const cost = { cash: Math.round(r.cost.cash), brand: Math.round(r.cost.brand * 10) / 10, customers: r.cost.customers };
  const event = { type: 'incidentResolved', productId: r.productId, kind: r.kind, severity: r.severity, wentDown: r.wentDown, weeks: r.weeks,
    cost, responderIds: [...r.responderIds], helped: r.helped, hurt: r.hurt };
  ctx.emit(event);
  const record = { week: state.week, kind: r.kind, productId: r.productId, severity: r.severity, weeks: r.weeks, cost, responderIds: [...r.responderIds] };
  state.flags.lastIncident = record;
  const cyber = CYBER_KINDS.includes(r.kind);
  if (r.severity < (cyber ? postmortemSeverity() : 4)) return;
  const eventId = cyber ? 'incident_postmortem' : INCIDENT_EVENT[r.kind];
  // Each postmortem waits with its own incident, so the write-up teaches the right people.
  const waiting = (state.flags.postmortemQueue ??= []);
  waiting.push({ eventId, ...record, wentDown: r.wentDown, label: KIND_LABEL[r.kind] ?? r.kind, helped: [...r.helped], hurt: [...r.hurt] });
  if (waiting.length > B.postmortemQueueMax) waiting.splice(0, waiting.length - B.postmortemQueueMax);
  raiseDecision(ctx, eventId, r.productId, { queue: true });
}

function noteWorstOutage(state, product) {
  if (!state.outage?.unrecoverable) return;
  state.flags.worstOutageYear = calendarDate(state).yearIndex;
  state.flags.worstOutageProduct = product?.name ?? null;
}

function outageStep(ctx) {
  const { state } = ctx;
  const o = state.outage;
  if (!o) return;
  if (!state.products.some((p) => p.id === o.productId && !p.killed)) { outageProductGone(ctx); return; }
  o.weeks++;
  o.unrecoverable = isUnrecoverable(state, o.severity);
  o.responderIds = responderIds(state);
  noteWorstOutage(state, state.products.find((p) => p.id === o.productId));
  // Someone can fix it now: a rescue card nobody has seen goes, and may come back if they no longer can.
  if (!o.unrecoverable && dropRescue(state)) state.flags.outageRescueAsked = false;
  askForRescue(ctx);
  const need = weeksToFix(state, o.severity);
  o.etaWeeks = o.unrecoverable ? null : Math.max(0, need - o.weeks);
  if (!o.unrecoverable && o.weeks >= need) clearOutage(ctx, '');
}

const coverage = (state) => { const req = oversightRequired(state); return req > 0 ? Math.min(1, oversightProvided(state) / req) : 1; };

// The automated function that can make this kind of incident, preferring one that is switched on.
const rogueFunction = (state, kind) => FUNCTIONS.find((fn) => ROGUE_KINDS[fn]?.includes(kind) && state.automation[fn].level > 0)
  ?? FUNCTIONS.find((fn) => ROGUE_KINDS[fn]?.includes(kind));

// Agents and their settings read as on the Automation panel: "the QA agent at 25%".
const AGENT_NAME = { marketing: 'marketing copy', qa: 'QA' };
const agentAt = (state, fn) => `the ${AGENT_NAME[fn] ?? fn} agent at ${pct(state.automation[fn]?.level ?? 0)}%`;

// Why it happened, in plain words, plus the lines the resolution card lists as having helped or hurt.
function explain(state, kind, model, fn) {
  const helped = [];
  const hurt = [];
  if (!model) {
    const posture = Math.round(securityPosture(state));
    hurt.push(`A security posture of ${posture} let it through`);
    return { cause: `${KIND_LABEL[kind]} got past a security posture of ${posture}`, helped, hurt };
  }
  const agent = fn ?? rogueFunction(state, kind);
  // The wording follows the real share; a partial check never rounds to nothing or to everything.
  const share = coverage(state);
  const cov = clamp(pct(share), 1, 99);
  let checked = `got only ${cov}% of the checking it needed`;
  if (!overseers(state).length) {
    checked = 'had nobody checking its work';
    hurt.push("Nobody was checking the agents' work");
  } else if (share < 1) hurt.push(`People checked only ${cov}% of what the agents needed`);
  else checked = 'slipped past the people checking it';
  const sandbox = researchBonus(state, 'rogueDamage');
  if (sandbox < 0) helped.push(`The sandbox kept the damage ${pct(-sandbox)}% smaller`);
  return { cause: `${agentAt(state, agent)} ${checked}`, helped, hurt };
}

// A chat line from a pool with its placeholders filled; falls back to a line that needs none.
function filledLine(ctx, pool, speaker, product) {
  for (let i = 0; i < 6; i++) {
    const text = fillChat(ctx.state, ctx.rng, pick(ctx.rng, eraLines(ctx.state, pool)), { speaker, product });
    if (text !== null) return text;
  }
  return pick(ctx.rng, eraLines(ctx.state, pool).filter((l) => !l.includes('{'))) ?? 'On it.';
}

export function landIncident(ctx, { kind, severity, caught, model, fn = null }) {
  const { state } = ctx;
  // The NOC's agents can read a real alert as routine: nobody catches it and it lands one step worse.
  const misread = nocMisread(state);
  if (misread) {
    caught = false;
    severity = Math.min(5, severity + 1);
  }
  // Attacks stay mild for a while after one that needed an answer, however it was read.
  if (!model && state.week - (state.flags.cyberCardWeek ?? -Infinity) < B.cyberCalmWeeks) severity = Math.min(severity, B.cyberCalmSeverity);
  // A late founding gets time to build a team before incidents can take its products down.
  const kit = B.eraStarts[state.founding?.startEra];
  if (state.week < (kit?.incidentGraceWeeks ?? 0)) severity = Math.min(severity, kit.incidentSeverityCap);
  const live = liveProducts(state);
  const product = live.length ? pick(ctx.rng, live) : null;
  const productId = product?.id ?? null;
  const sandbox = model ? Math.max(0, 1 + researchBonus(state, 'rogueDamage')) : 1;
  const mult = (caught ? B.caughtDamageMult : 1) * sandbox;
  const cashHit = severity * B.incidentCashPerSeverity * (1 + B.incidentCashYearGrowth * dateOf(state.week).yearIndex) * mult;
  const brandBefore = state.brand;
  state.cash -= cashHit;
  state.brand = clamp(state.brand - severity * mult, 0, 100);
  const cost = { cash: cashHit, brand: brandBefore - state.brand };
  state.flags.lastIncidentModel = model;
  state.stats.incidents++;
  if (caught) state.stats.caught++;
  state.incidentLog.push({ week: state.week, kind, productId, caught, severity });
  if (state.incidentLog.length > 30) state.incidentLog.splice(0, state.incidentLog.length - 30);

  ctx.emit({ type: 'incident', kind, productId, caught, severity, misread });
  const where = product ? ` on ${product.name}` : '';
  emitChat(ctx, { channel: 'incidents', from: '@pagerbot', text: caught ? `SEV${6 - severity} caught early${where}: ${KIND_LABEL[kind]}. Crisis averted.` : `SEV${6 - severity}${where}: ${KIND_LABEL[kind]}.` });
  const witnesses = state.staff.filter((p) => p.mood !== 'away');
  if (caught) {
    // Overseers get the credit for an agent incident and the security crew for an attack, each falling back to
    // the other; with neither, the NOC's agents did.
    const [first, second] = model ? [overseers(state), onSecurity(state)] : [onSecurity(state), overseers(state)];
    const eyes = first.length ? first : second;
    if (!eyes.length) {
      emitChat(ctx, { channel: 'incidents', from: '@pagerbot', text: 'The NOC agents flagged it before anyone woke up. They would like that noted.' });
      return;
    }
    for (const p of eyes) {
      p.meaning = Math.min(100, p.meaning + B.meaningCatchBonus);
      ensureRecord(p);
      p.record.incidentsCaught++;
      p.record.catches++;
    }
    const best = eyes.reduce((a, b) => (staffMods(b).catch + b.skills.reliability > staffMods(a).catch + a.skills.reliability ? b : a));
    ctx.emit({ type: 'celebrate', staffId: best.id });
    emitChat(ctx, { channel: 'incidents', person: best, text: filledLine(ctx, CHATTER.overseer, best, product) });
    return;
  }
  if (witnesses.length) {
    const who = pick(ctx.rng, witnesses);
    emitChat(ctx, { channel: 'incidents', person: who, text: filledLine(ctx, CHATTER.incident, who, product) });
  }
  // An attack's decision responds to the attack itself, so it comes at the alarm.
  const attackId = model ? null : nextAttackId(state);
  if (severity >= 4 && !model && raiseDecision(ctx, INCIDENT_EVENT[kind], productId, { queue: true, attackId })) state.flags.cyberCardWeek = state.week;
  const why = explain(state, kind, model, fn);
  if (misread) {
    why.cause = `the NOC's agents read the alert as routine, then ${why.cause}`;
    why.hurt.unshift("The NOC's agents read the alert as routine");
    emitChat(ctx, { channel: 'incidents', from: '@pagerbot', text: 'Correction: the NOC agents marked this "expected behavior" for the first hour. It was not.' });
  }
  if (severity >= B.outageMinSeverity && OUTAGE_KINDS.has(kind) && !state.outage && product) {
    startOutage(ctx, { productId, kind, severity, cost, cause: why.cause, notes: { helped: why.helped, hurt: why.hurt }, misread, attackId });
  } else if (severity >= 4) {
    resolveIncident(ctx, { productId, kind, severity, wentDown: false, weeks: 0, cost: { ...cost, customers: 0 }, responderIds: responderIds(state), helped: why.helped, hurt: why.hurt });
  }
}

// "Write it up properly": the last incident's responders spend another week on it, learn from it,
// and pay tech debt down. Without Blameless Postmortems the write-up stings a little.
export function writePostmortem(state, vars = null) {
  const ids = vars?.incidentResponders ?? state.flags.lastIncident?.responderIds ?? [];
  const people = ids.map((id) => state.staff.find((p) => p.id === id)).filter(Boolean);
  bumpDebt(state, -B.postmortemDebt);
  for (const p of people) {
    p.knowledge = Math.min(100, p.knowledge + B.postmortemKnowledge);
    if (!state.policies.blameless) p.meaning = Math.max(0, p.meaning - B.postmortemMeaning);
  }
  state.flags.postmortem = { staffIds: people.map((p) => p.id), untilWeek: state.week + B.postmortemWeeks };
}

export function incidentsSystem(ctx) {
  const { state } = ctx;
  outageStep(ctx);

  for (const fn of FUNCTIONS) {
    const risk = rogueRisk(state, fn);
    if (risk <= 0 || !chance(ctx.rng, risk)) continue;
    const kind = pick(ctx.rng, ROGUE_KINDS[fn]);
    const severity = Math.min(5, int(ctx.rng, 1, 5) + (state.comprehensionDebt > 60 ? 1 : 0));
    landIncident(ctx, { kind, severity, caught: chance(ctx.rng, catchChance(state)), model: state.automation[fn].model, fn });
  }

  if (chance(ctx.rng, cyberChance(state))) {
    const kind = pick(ctx.rng, openCyberKinds(state));
    if (next(ctx.rng) * 100 > securityPosture(state)) {
      state.stats.breaches++;
      const ev = EVENTS[INCIDENT_EVENT[kind]];
      state.flags[`cd_${ev.id}`] = state.week + ev.cooldownWeeks;
      landIncident(ctx, { kind, severity: int(ctx.rng, 1, 5), caught: nocRoll(state, 3, nocCatch(state)), model: null });
    } else {
      ctx.emit({ type: 'toast', text: `Security blocked a ${KIND_LABEL[kind]} attempt.`, tone: 'good', topic: 'blocked', subjectId: null, short: shortText(`Blocked: ${KIND_LABEL[kind]}`) });
      // Everyone on a security assignment gets credit for the attack they stopped.
      for (const p of state.staff) if (p.assignment.type === 'security' && p.mood !== 'away') ensureRecord(p).incidentsCaught++;
    }
  }

  state.security.auditBoost = Math.max(0, state.security.auditBoost - B.postureAuditDecay);
}

registerSystem('incidents', incidentsSystem, 65);

registerAction('buyAudit', (ctx) => {
  const { state } = ctx;
  const locked = lockedReason(state, 'ops');
  if (locked) return { ok: false, reason: locked };
  if (state.cash < B.auditCost) return { ok: false, reason: 'Not enough cash' };
  state.cash -= B.auditCost;
  state.security.auditBoost = B.postureAudit;
  ctx.emit({ type: 'toast', text: 'Security audit booked. The auditors brought their own coffee.', tone: 'info' });
  return { ok: true };
});

registerAction('setTooling', (ctx, { on }) => {
  const locked = on ? lockedReason(ctx.state, 'ops') : null;
  if (locked) return { ok: false, reason: locked };
  ctx.state.security.tooling = !!on;
  return { ok: true };
});

registerAction('callConsultants', (ctx) => {
  const { state } = ctx;
  if (!state.outage) return { ok: false, reason: 'No outage to fix' };
  if (state.cash < B.consultantCost) return { ok: false, reason: 'Not enough cash' };
  state.cash -= B.consultantCost;
  clearOutage(ctx, ' thanks to very expensive consultants');
  return { ok: true };
});
