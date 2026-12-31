import { emitMomentTalk, momentTalkSystem } from './moment-talk.js';
import { B } from './balance.js';
import { exitMrr } from './endgame.js';
import { chance, pick, weighted } from './rng.js';
import { registerAction, registerSystem, decisionGateOpen, detailsOf } from './registry.js';
import { newId } from './util.js';
import { hasMentor, menteeOf, hireProblem } from './staff.js';
import { liveProducts } from './projects.js';
import { totalMrr } from './products.js';
import { agentSpend, rivalMergePrice, moonshotWeekly } from './economy.js';
import { MOONSHOT_NAMES } from '../data/forsale.js';
import { dealBlocker, featuredDeal } from './acquire.js';
import { stageTile, grantBlocker, leaveProp, isIn } from './props.js';
import { placeNow, findSpot, layoutOf } from './office.js';
import { ITEMS } from '../data/items.js';
import { automationExposure } from './automation.js';
import { applyEffects, checkCondition, requireReason } from './effects.js';
import { EVENTS } from '../data/events.js';
import { MEMORABLE } from '../data/pace-asks.js';
import { incumbentFor } from '../data/incumbents.js';
import { emitChat } from './chat.js';
import { eraOnlyAllowsText, eraAtLeast, currentEra, eraIndex } from './eras.js';
import { openEventPrompt, promptSlotFree } from './prompts.js';
import { deliversAsMail, letterWords, mailSlotFree, openEventMail, mailEventNotice } from './mail.js';
import { EVENT_MAIL } from '../data/mail.js';
import { preinternetChoiceReason } from './boxed.js';
import { askQueueOn, queueDecision, queuePrompt, queueEventLetter, defaultChoiceOf, isEmergency, mustAsk } from './asks.js';
import { sensibleValue, founderCall, playedQuietly, takesOffJob, costsMoney, letsGo, LEAST_BAD } from './value.js';
import { paceOn } from './pace.js';
import { bigOf, bigOn, held, noteBigAsked } from './big-questions.js';
import { answersOf, topOnline } from './big-answers.js';
import { costOf, fillPrices, scaled, scaleFor } from './question-prices.js';
import { choiceEffects } from './choice-effects.js';
import { asksFirst, firstAskWaiting, noteFirstAskSeen } from './first-asks.js';
import { cashWarning } from './needs.js';
import { decisionSize } from './sizes.js';
import { noteDecision } from './office-log.js';
import { firstTestStuck } from './first-test.js';
import { periodAllows, periodText } from '../data/period-content.js';
import { packAllows } from './packs.js';

// What attackers ask for: sized to the company's cash and revenue, between a floor and a cap, and never
// more than a share of the cash in hand, so paying hurts without ending a careful company.
// What a side-room talk ('small') or a main-stage turn ('big') at the AI Summit costs in this era.
// scale: that of the question (question-prices.js), which takes the place of the era's factor where it costs more.
export function summitCost(state, size, scale = 1) {
  const today = Math.round(B.summitCost[size] * B.summitEraMult[Math.max(0, eraIndex(state))]);
  return Math.max(today, scaled(B.summitCost[size], scale));
}

export const money = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : `$${Math.round(n / 1000)}k`);

export function ransomFor(state) {
  const ask = B.ransomCashShare * Math.max(0, state.cash) + B.ransomMrrMonths * totalMrr(state);
  const affordable = Math.max(B.ransomFloor, B.ransomMaxCashShare * Math.max(0, state.cash));
  return Math.round(Math.min(B.ransomCap, affordable, Math.max(B.ransomFloor, ask)) / 1000) * 1000;
}

// Placeholder values chosen once per event, so every string in a decision names the same incumbent.
export function decisionVars(state, rng, subjectId) {
  const product = state.products.find((p) => p.id === subjectId);
  const top = liveProducts(state).reduce((a, b) => (!a || b.mrr > a.mrr ? b : a), null);
  const category = product?.category ?? top?.category ?? pick(rng, state.market.unlockedCategories);
  const collapseWeeks = Math.max(0, B.outageCollapseWeeks - (state.outage?.weeks ?? 0));
  return { incumbent: incumbentFor(category, state).name, collapseWeeks, rival: state.rival?.name ?? 'A rival', rivalFounder: state.rival?.founderName ?? 'Their founder', ransom: ransomFor(state),
    alum: state.flags.alumni?.at(-1)?.name.split(' ')[0] ?? 'A former colleague',
    deal: featuredDeal(state)?.name ?? 'A small company',
    incidentWeeks: state.flags.lastIncident?.weeks ?? 0, incidentCost: { ...(state.flags.lastIncident?.cost ?? { cash: 0, brand: 0, customers: 0 }) } };
}

// Resolves the text placeholders for an event against a subject (staff or product id).
export function fillText(state, rng, text, subjectId, vars = null) {
  const person = state.staff.find((p) => p.id === subjectId) ?? state.candidates?.find((c) => c.id === subjectId);
  const product = state.products.find((p) => p.id === subjectId);
  const v = vars ?? decisionVars(state, rng, subjectId);
  const own = Object.entries(v.fill ?? {}).reduce((t, [key, words]) => t.replaceAll(`{${key}}`, words), fillPrices(periodText(state, text), v.priceScale));
  return own
    .replaceAll('{name}', person?.name ?? 'Someone')
    .replaceAll('{founder}', v.founder ?? 'A founder')
    .replaceAll('{product}', v.product ?? product?.name ?? liveProducts(state).at(-1)?.name ?? 'production')
    .replaceAll('{company}', state.companyName)
    .replaceAll('{testStuck}', firstTestStuck(state))
    .replaceAll('{incumbent}', v.incumbent)
    .replaceAll('{collapseWeeks}', String(v.collapseWeeks ?? B.outageCollapseWeeks))
    .replaceAll('{rivalFounder}', v.rivalFounder ?? 'Their founder')
    .replaceAll('{rival}', v.rival ?? 'A rival')
    .replaceAll('{alum}', v.alum ?? 'A former colleague')
    .replaceAll('{deal}', v.deal ?? 'A small company')
    .replaceAll('{auditCost}', money(agentSpend(state, B.agentAuditWeeks)))
    .replaceAll('{agentBill}', money(agentSpend(state, B.agentInvoiceWeeks)))
    .replaceAll('{mergePrice}', money(rivalMergePrice(state)))
    .replaceAll('{moonshot}', state.flags.moonshot?.name ?? MOONSHOT_NAMES[state.seed % MOONSHOT_NAMES.length])
    .replaceAll('{moonshotWeekly}', money(state.flags.moonshot?.weekly ?? moonshotWeekly(state)))
    .replaceAll('{lastBetCost}', money(Math.max(0, state.cash) * B.lastBetCashShare))
    .replaceAll('{foundationCost}', money(Math.max(0, state.cash) * B.foundationCashShare))
    .replaceAll('{summitSmall}', thousands(summitCost(state, 'small', v.priceScale)))
    .replaceAll('{summitBig}', thousands(summitCost(state, 'big', v.priceScale)))
    .replaceAll('{ransom}', `$${Math.round(v.ransom ?? ransomFor(state)).toLocaleString('en-US')}`);
}
const thousands = (n) => (n >= 1e6 ? money(n) : `$${Math.round(n / 1000)}k`);

// Why a choice cannot be picked right now (its requirement, or a grant that cannot happen), or null.
// vars: those of the open card.
export function choiceBlocker(state, c, subjectId, vars = null) {
  if (c.effects?.preinternet) {
    const reason = preinternetChoiceReason(state, c.effects.preinternet, subjectId);
    if (reason) return reason;
  }
  if (c.effects?.aiInterview === 'hire') {
    const reason = hireProblem(state, subjectId);
    if (reason) return reason;
  }
  // A big question offers only the company it names.
  if (c.requires === 'dealTakeable' && vars?.big) return dealBlocker(state, vars.deal);
  if (c.requires && !checkCondition(state, c.requires, subjectId, vars?.priceScale ?? 1)) return requireReason(state, c.requires);
  return grantBlocker(state, c);
}

// The last week something paused the game: a decision, a launch or an unlock card. Decisions keep
// B.decisionGapWeeks away from it, so two pausing moments never land back to back.
export function lastPauseWeek(state) {
  const a = state.flags.lastDecisionWeek;
  const b = state.flags.lastPauseWeek;
  return a === undefined ? b : b === undefined ? a : Math.max(a, b);
}

// Emergencies always interrupt; everything else respects the gap between decisions.
const IMMEDIATE_KINDS = new Set(['incident', 'cyber']);

// Opens a decision popup for a choice event. If one is already pending it returns false, or with
// { queue: true } schedules this one to be raised as soon as the popup is clear. { asked: true } is a
// card the player opened, which skips the gap after the last decision; `vars` replaces the card's usual vars
// and `text` its usual text.
// quiet: this raise plays out with no card under quietEvents, as an event marked quiet does.
// A postmortem carries the incident it is about, taken from the queue of those waiting into its vars.
// Returns that incident, or null.
function takeIncident(state, eventId, vars) {
  const waiting = state.flags.postmortemQueue ?? [];
  const at = waiting.findIndex((x) => x.eventId === eventId);
  if (at < 0) return null;
  const inc = waiting.splice(at, 1)[0];
  Object.assign(vars, { incidentWeeks: inc.weeks, incidentCost: { ...inc.cost }, incidentResponders: [...inc.responderIds],
    incidentHelped: [...inc.helped], incidentHurt: [...inc.hurt] });
  // A save can hold a waiting incident without wentDown: its card then doesn't claim anything went down.
  if (inc.wentDown !== undefined) Object.assign(vars, { incidentKind: inc.kind, incidentSeverity: inc.severity, incidentDown: inc.wentDown });
  return inc;
}

export function raiseDecision(ctx, eventId, subjectId = null, { queue = false, asked = false, fromQueue = false, vars: own = null, text = null, quiet = false, attackId = null, raisedWeek = ctx.state.week, priceScale: carried = null } = {}) {
  const { state } = ctx;
  const ev = EVENTS[eventId];
  if (!ev || !ev.choices) return false;
  const big = bigOf(ev);
  if (!periodAllows(state, 'events', eventId) || !packAllows(state, eventId)) return false;
  if (ev.eras && !ev.eras.includes(currentEra(state).id)) return false;
  if (!decisionGateOpen(state, eventId)) return false;
  // A decision with `fits` is dropped, not queued, once it no longer applies (a queued card can come due late).
  if (ev.fits && !ev.fits(state, subjectId)) return false;
  // Under quietEvents a small event plays out with no card and no ask: its default choice, said in Yak. One the
  // player should get once (`firstAsk`) is a question until then, and under B.pace so is one only the player can answer.
  const settled = B.pacing.quietEvents && (quiet || (ev.quiet && !asksFirst(state, ev))) && !asked && !big;
  if (settled && !(paceOn() && mustAsk(ev)) && !onlyPlayer(state, ev, subjectId)) return resolveQuietly(ctx, ev, subjectId, own);
  // With the ask queue on, a card the game raises waits there; one the player asked for opens at once.
  if (askQueueOn() && !fromQueue && !asked) {
    if (paceOn() && MEMORABLE.has(eventId) && state.asks?.some((a) => a.ref.eventId === eventId)) return false;
    queueDecision(ctx, eventId, subjectId, own, attackId, carried);
    return true;
  }
  const again = { eventId, subjectId, ...(carried ? { priceScale: carried } : {}) };
  if (state.pendingDecision) {
    if (queue) state.scheduled.push({ id: newId(state, 'sch'), week: state.week, kind: 'event', payload: again });
    return false;
  }
  // Decisions that are not emergencies wait for a breather after the last one.
  const spaced = !IMMEDIATE_KINDS.has(ev.kind) && !asked;
  const last = lastPauseWeek(state);
  if (spaced && last !== undefined && state.week - last < B.decisionGapWeeks) {
    if (queue) state.scheduled.push({ id: newId(state, 'sch'), week: last + B.decisionGapWeeks, kind: 'event', payload: again });
    return false;
  }
  // A desk-staged decision about someone who is out waits for them, a week at a time, for up to
  // B.deskStageWaitWeeks; after that it goes ahead on a present person's desk, so nothing stalls behind it.
  const subject = state.staff.find((p) => p.id === subjectId);
  const waitKey = `${eventId}:${subjectId}`;
  if (ev.stage?.anchor === 'subjectDesk' && subject && !isIn(subject)) {
    // A roll that will not be retried (queue is false) never gets another look at this waitKey, so
    // recording a start week for it here would leave a marker nothing ever clears.
    if (!queue) {
      if (state.flags.deskWait) delete state.flags.deskWait[waitKey];
      return false;
    }
    const waits = (state.flags.deskWait ??= {});
    waits[waitKey] ??= state.week;
    if (state.week - waits[waitKey] < B.deskStageWaitWeeks) {
      state.scheduled.push({ id: newId(state, 'sch'), week: state.week + 1, kind: 'event', payload: again });
      return false;
    }
  }
  if (state.flags.deskWait) delete state.flags.deskWait[waitKey];
  const details = detailsOf(state, eventId, subjectId);
  if (details === null) return false;
  if (details?.subjectId !== undefined) subjectId = details.subjectId;
  const letter = ev.letter ? letterWords(ctx, ev, subjectId) : undefined;
  if (letter === null) return false;
  if (spaced) state.flags.lastDecisionWeek = state.week;
  if (ev.marks) state.flags[ev.marks] = state.week;
  const vars = own ?? decisionVars(state, ctx.rng, subjectId);
  if (details?.fill) vars.fill = details.fill;
  // The price is fixed as the question opens, also for what an answer brings later.
  const priceScale = scaleFor(state, ev, carried);
  if (bigOn()) vars.priceScale = priceScale;
  if (big) vars.big = true;
  takeIncident(state, eventId, vars);
  const { size, agree } = decisionSize(state, { eventId, subjectId, vars });
  // A small decision doesn't stop the clock: it opens in Yak as a prompt. One the player asked to see, or that
  // brings its own words (an interview tape), stays a card, and so does one that can't be left unanswered.
  if (size === 'small' && !big && !onlyPlayer(state, ev, subjectId) && B.pacing.smallDecisions && B.chatPromptsEnabled && !own && (fromQueue || !asked)) {
    openEventPrompt(ctx, ev, subjectId, { size, vars });
    return true;
  }
  const fill = (t) => fillText(state, ctx.rng, t, subjectId, vars);
  const costs = bigOn() ? choiceEffects(state, { eventId, subjectId, vars }).map((parts) => costOf(state, parts)) : null;
  // Who a big question comes from, when somebody wrote it.
  const writer = big && EVENT_MAIL[eventId]?.from;
  const from = letter?.from ?? (writer ? { name: fill(writer.name), org: writer.org, staffId: null } : null);
  state.pendingDecision = {
    eventId, subjectId, vars, size: size === 'company' ? 'company' : 'ordinary',
    title: letter?.title ?? fill(details?.words?.title ?? ev.title),
    text: letter?.text ?? fill(details?.words?.text ?? text ?? ev.text),
    choices: answersOf(state, ev, subjectId, vars).map((c, i) => {
      const why = details?.blocked?.[c.effects?.renew ?? c.effects?.letOut] ?? choiceBlocker(state, c, subjectId, vars);
      return { label: fill(c.label), hint: fill(details?.words?.hints?.[i] ?? c.hint), available: !why, reason: why, agree: agree[i], ...(costs ? { cost: costs[i] } : {}) };
    }),
    stage: ev.stage ? { ...ev.stage, ...stageTile(state, ev.stage.anchor, subjectId) } : null,
    ...(bigOn() ? { big, priceScale, from } : {}),
    ...details?.fields,
  };
  noteBigAsked(state, ev, raisedWeek);
  noteFirstAskSeen(state, eventId);
  ctx.emit({ type: 'decision' });
  return true;
}

const hasResign = (fx) => !!fx && (fx.resign || hasResign(fx.cond?.then) || hasResign(fx.cond?.else)
  || hasResign(fx.gamble?.effects) || hasResign(fx.gamble?.else) || (fx.later ?? []).some((l) => hasResign(l.effects)));

// The people each event has come up for, newest last (state.flags.eventSubjects), so a repeat on the same
// person is the founder's call and a `oncePerSubject` event never picks them again. People who have left are
// dropped from every list when a new name is noted, which keeps the lists to the current staff.
const seenOn = (state, eventId, subjectId) => !!subjectId && (state.flags.eventSubjects?.[eventId] ?? []).includes(subjectId);
function noteSubject(state, eventId, subjectId) {
  if (!subjectId || !state.staff.some((p) => p.id === subjectId) || seenOn(state, eventId, subjectId)) return;
  const all = (state.flags.eventSubjects ??= {});
  const here = new Set(state.staff.map((p) => p.id));
  for (const [id, list] of Object.entries(all)) {
    const kept = list.filter((x) => here.has(x));
    if (kept.length) all[id] = kept;
    else delete all[id];
  }
  (all[eventId] ??= []).push(subjectId);
}

// Candidate subjects for an event. Events that can make someone leave never pick a founder.
export function resolveSubjects(state, ev) {
  const present = state.staff.filter((p) => p.mood !== 'away' && !(ev.oncePerSubject && seenOn(state, ev.id, p.id)));
  const canLeave = (ev.choices ?? [{ effects: ev.auto }]).some((c) => hasResign(c.effects));
  const people = (canLeave ? present.filter((p) => !p.founder) : present)
    .filter((p) => ev.stage?.anchor !== 'subjectDesk' || !p.remote);
  switch (bigOf(ev) && ev.bigSubject ? ev.bigSubject : ev.subject) {
    case null: case undefined: return [];
    case 'topOnlineProduct': return topOnline(state);
    case 'randomStaff': return people;
    case 'seniorStaff': return people.filter((p) => p.seniority === 'senior');
    case 'juniorStaff': return people.filter((p) => p.seniority === 'junior');
    case 'unmentoredJunior': return people.filter((p) => p.seniority === 'junior' && !hasMentor(state, p));
    case 'burnoutStaff': return people.filter((p) => p.mood === 'burnout');
    case 'coastingStaff': return people.filter((p) => p.mood === 'coasting');
    case 'workingStaff': return people.filter((p) => !p.founder && p.assignment.type !== 'idle');
    case 'automatedSenior': return people.filter((p) => p.seniority === 'senior' && automationExposure(state, p) >= 0.5);
    case 'mentorStaff': return people.filter((p) => menteeOf(state, p));
    case 'founder': return people.filter((p) => p.founder);
    case 'veteranStaff': return people.filter((p) => state.week - (p.hiredWeek ?? 0) >= B.nods.staplerTenureWeeks);
    case 'randomProduct': return liveProducts(state);
    case 'aiProduct': return liveProducts(state).filter((p) => p.model);
    case 'boxedProduct': return liveProducts(state).filter((p) => p.boxed);
    case 'compatibleProduct': return liveProducts(state).filter((p) => p.legacyCompatible);
    default: return [];
  }
}

export function helpers(state) {
  const live = liveProducts(state);
  const used = new Set([...live.map((p) => p.model).filter(Boolean), ...Object.values(state.automation).filter((a) => a.level > 0).map((a) => a.model)]);
  const mrr = totalMrr(state);
  const offerMult = eraAtLeast(state, 'consolidation') ? B.consolidationOfferMult : 1;
  return {
    B, mrr, live, bestScore: Math.max(0, ...live.map((p) => p.score)), usesModel: (id) => used.has(id),
    offerReady: state.week >= B.retireFromWeek && mrr >= exitMrr(state, B.acquisitionOfferMrr) * offerMult && state.brand >= B.acquisitionOfferBrand * offerMult,
  };
}

// Every player-facing string an event can show, for the era text check.
const eventText = (state, ev) => [ev.title, ev.text, ev.chat ?? '', ...(ev.choices ?? []).flatMap((c) => [c.label, c.hint, c.outcome ?? ''])]
  .map((text) => periodText(state, text)).join(' ');

// An event fits the era if it names the era explicitly, or names none and its text fits. An event of a pack
// the company was founded without fits no era.
export const eventFitsEra = (state, ev) => periodAllows(state, 'events', ev.id) && packAllows(state, ev.id)
  && (ev.eras ? ev.eras.includes(currentEra(state).id) : eraOnlyAllowsText(state, eventText(state, ev)));

export function eligibleEvents(state) {
  const h = helpers(state);
  // A new company gets a quiet start: no decisions until its first launch or a few weeks in.
  const grace = (state.stats.launches === 0 && state.week < B.eventGraceWeeks)
    || (lastPauseWeek(state) !== undefined && state.week - lastPauseWeek(state) < B.decisionGapWeeks);
  return Object.values(EVENTS).filter((ev) => ev.random && !(grace && ev.choices)
    && (state.flags[`cd_${ev.id}`] ?? -1) <= state.week
    && !(paceOn() && (state.asks ?? []).some((a) => a.ref.eventId === ev.id))
    && eventFitsEra(state, ev)
    && (!ev.funding || ev.funding === (state.founding?.funding ?? 'bootstrapped'))
    && ev.when(state, h)
    && (ev.subject === null || resolveSubjects(state, ev).length > 0)
    && !(ev.scripted && B.pacing.askRates));
}

// Under askRates a ready scripted event rolls its own weekly chance (B.askRates.scriptedChance), rather than
// riding the cut random roll.
function scriptedEvents(ctx) {
  const { state } = ctx;
  const h = helpers(state);
  for (const ev of Object.values(EVENTS)) {
    if (!ev.scripted || (state.flags[`cd_${ev.id}`] ?? -1) > state.week || !eventFitsEra(state, ev) || !ev.when(state, h)) continue;
    // One of each at a time: no new roll while the last one still waits in the ask queue.
    if (state.asks?.some((a) => a.ref?.eventId === ev.id)) continue;
    if (!chance(ctx.rng, B.askRates.scriptedChance[ev.id] ?? 1)) continue;
    const subjects = resolveSubjects(state, ev);
    if (ev.subject !== null && !subjects.length) continue;
    if (fireEvent(ctx, ev, subjects.length ? pick(ctx.rng, subjects).id : null)) return true;
  }
  return false;
}

export function fireEvent(ctx, ev, subjectId) {
  if (firstAskWaiting(ctx.state, ev)) return false;
  const fired = fireNow(ctx, ev, subjectId);
  if (fired) noteSubject(ctx.state, ev.id, subjectId);
  return fired;
}

function fireNow(ctx, ev, subjectId) {
  const { state } = ctx;
  // A low-stakes event (yak) arrives as a Yak reply prompt instead of a popup while prompts are on, or waits
  // for another week when a prompt is already open. It keeps the popup's place in the decision cadence, so
  // how often every other event comes up is unchanged.
  // With the inbox on, letter-like events arrive as mail instead: a choice event waits for a free mail slot
  // the way a Yak one waits for a prompt slot; a notice keeps its effects and arrives instead of its toast.
  // With the ask queue on, both wait in the queue instead, with no slot or week gap of their own.
  // A big one is always a card.
  const big = bigOf(ev);
  if (deliversAsMail(ev) && ev.choices && !big) {
    if (askQueueOn()) {
      state.flags[`cd_${ev.id}`] = state.week + ev.cooldownWeeks;
      queueEventLetter(ctx, ev, subjectId);
      return true;
    }
    if (!mailSlotFree(state)) return false;
    state.flags[`cd_${ev.id}`] = state.week + ev.cooldownWeeks;
    state.flags.lastDecisionWeek = state.week;
    openEventMail(ctx, ev, subjectId);
    return true;
  }
  if (ev.yak && ev.choices && B.chatPromptsEnabled && !big) {
    if (askQueueOn()) {
      state.flags[`cd_${ev.id}`] = state.week + ev.cooldownWeeks;
      queuePrompt(ctx, ev, subjectId);
      return true;
    }
    if (!promptSlotFree(state)) return false;
    state.flags[`cd_${ev.id}`] = state.week + ev.cooldownWeeks;
    state.flags.lastDecisionWeek = state.week;
    openEventPrompt(ctx, ev, subjectId);
    return true;
  }
  state.flags[`cd_${ev.id}`] = state.week + ev.cooldownWeeks;
  if (ev.chat) emitChat(ctx, { channel: 'random', from: '@officebot', text: fillText(state, ctx.rng, ev.chat, subjectId) });
  if (ev.choices) return raiseDecision(ctx, ev.id, subjectId);
  const vars = decisionVars(state, ctx.rng, subjectId);
  const title = fillText(state, ctx.rng, ev.title, subjectId, vars);
  const text = fillText(state, ctx.rng, ev.text, subjectId, vars);
  if (deliversAsMail(ev)) mailEventNotice(ctx, ev, title, text, subjectId);
  else ctx.emit({ type: 'toast', text: `${title}: ${text}`, tone: 'info' });
  applyEffects(ctx, ev.auto, subjectId, ev.id, vars);
  return true;
}

// Whether a launch or an unlock card (not a decision) is what keeps decisions waiting this week.
function launchPause(state) {
  const p = state.flags.lastPauseWeek;
  const d = state.flags.lastDecisionWeek;
  const recent = (w) => w !== undefined && state.week - w < B.decisionGapWeeks;
  return recent(p) && !recent(d);
}

export const eventChance = () => B.randomEventChance;

// Whether any choice is worth more than B.askRates.stakesValue either way to a careful player.
// A founder's call gives stakes as well.
export const hasStakes = (state, ev) => (ev.choices ?? []).some((c) => Math.abs(sensibleValue(state, c.effects)) > B.askRates.stakesValue
  || founderCall(state, c));

// Whether it matters which answer is given: the best and the worst are B.pace.stakes or more apart, or one of
// them is a founder's call. Unlike hasStakes, two answers that are both good and about equal don't count.
function answersDiffer(state, ev) {
  const worth = ev.choices.map((c) => sensibleValue(state, c.effects));
  return Math.max(...worth) - Math.min(...worth) >= B.pace.stakes || ev.choices.some((c) => founderCall(state, c));
}

// The chance a rolled event becomes a card under askRates rather than playing out quietly. Emergencies and
// events that need an answer or are marked alwaysCard always do, and so does one the player should get once.
// Under B.pace every question with something at stake does, and no other.
export function cardChance(state, ev) {
  if (!B.pacing.askRates || !ev.choices || ev.alwaysCard || isEmergency(ev) || mustAsk(ev) || asksFirst(state, ev)) return 1;
  if (paceOn()) return answersDiffer(state, ev) ? 1 : 0;
  return Math.min(1, B.askRates.cardChance * (hasStakes(state, ev) ? B.askRates.stakesCardMult : 1));
}

// A rolled event that does not become a card plays out with its ask default, as a quiet event does. It keeps
// the card's place in the decision cadence, gap included, so as many events happen as when all were cards.
function fireQuietly(ctx, ev, subjectId) {
  const { state } = ctx;
  if (!B.pacing.quietEvents) return false;
  state.flags[`cd_${ev.id}`] = state.week + ev.cooldownWeeks;
  const last = lastPauseWeek(state);
  if (!IMMEDIATE_KINDS.has(ev.kind) && last !== undefined && state.week - last < B.decisionGapWeeks) return false;
  if (!raiseDecision(ctx, ev.id, subjectId, { quiet: true })) return false;
  if (!IMMEDIATE_KINDS.has(ev.kind)) state.flags.lastDecisionWeek = state.week;
  return true;
}

// Whether the event the draw picked is a big question that may not come now. One whose kind rests or already waits
// starts its cooldown again, as if it had come up.
function heldBack(state, ev) {
  const why = held(state, ev);
  if (why === 'rests' || why === 'waits') state.flags[`cd_${ev.id}`] = state.week + ev.cooldownWeeks;
  return why !== null;
}

export function eventsSystem(ctx) {
  const { state } = ctx;
  if (state.pendingDecision) return;
  if (B.pacing.askRates && !launchPause(state) && scriptedEvents(ctx)) return;
  if (B.pacing.droughtRule && state.droughtPending) {
    if (!launchPause(state)) droughtCard(ctx);
    return;
  }
  const rolled = chance(ctx.rng, eventChance());
  const held = state.flags.heldRolls ?? 0;
  // A roll that lands while a launch or unlock is keeping decisions waiting is held (up to heldRollsMax) and
  // spent once the gap clears, so the spacing never lowers how often events come up.
  if (launchPause(state)) {
    if (rolled) state.flags.heldRolls = Math.min(B.heldRollsMax, held + 1);
    return;
  }
  if (!rolled) {
    if (!held) return;
    state.flags.heldRolls = held - 1;
  }
  const pool = eligibleEvents(state);
  if (!pool.length) return;
  const ev = weighted(ctx.rng, pool, (e) => e.weight);
  if (heldBack(state, ev)) return;
  const subjects = resolveSubjects(state, ev);
  const subjectId = subjects.length ? pick(ctx.rng, subjects).id : null;
  const p = cardChance(state, ev);
  if (p < 1 && !chance(ctx.rng, p)) fireQuietly(ctx, ev, subjectId);
  else fireEvent(ctx, ev, subjectId);
}

// A pending drought skips the weekly roll: it raises a card from the events that ask something (gags marked
// quiet left out), and with none ready the flag waits for next week.
function droughtCard(ctx) {
  const { state } = ctx;
  const pool = eligibleEvents(state).filter((ev) => ev.choices && (!ev.quiet || bigOf(ev)));
  if (!pool.length) return;
  const ev = weighted(ctx.rng, pool, (e) => e.weight);
  if (heldBack(state, ev)) return;
  const subjects = resolveSubjects(state, ev);
  const subjectId = subjects.length ? pick(ctx.rng, subjects).id : null;
  if (fireEvent(ctx, ev, subjectId)) state.droughtPending = false;
}

registerSystem('events', eventsSystem, 70);

// The attention clock found a long stretch with nothing to answer: the next quiet event comes as a card.
registerAction('drought', (ctx) => {
  const { state } = ctx;
  if (!B.pacing.droughtRule) return { ok: false, reason: 'Drought rule is off' };
  if (state.droughtPending) return { ok: false, reason: 'Already pending' };
  state.droughtPending = true;
  return { ok: true };
});

// Systems later in the week can send the person a desk prop was staged for home (the remote roll, a
// burnout leave). At the end of the week the prop moves to someone who is still in, so the moment has a cast.
// Open staged prompts get the same check.
export function restageSystem(ctx) {
  const { state } = ctx;
  const restage = (holder, subjectId) => {
    const st = holder?.stage;
    if (!st?.staffId || st.anchor !== 'subjectDesk') return;
    const who = state.staff.find((p) => p.id === st.staffId);
    if (who && isIn(who)) return;
    const { x, y, staffId, ...rest } = st;
    holder.stage = { ...rest, ...stageTile(state, st.anchor, subjectId) };
  };
  restage(state.pendingDecision, state.pendingDecision?.subjectId);
  for (const p of state.chatPrompts ?? []) if (!p.resolved) restage(p, p.subjectId);
}
registerSystem('restage', restageSystem, 99);
registerSystem('moment-talk', momentTalkSystem, 100);

// What the office does with an event nobody saw: of the open choices that are not the founder's call, the one
// a careful player values most. When every choice is the founder's call and the tray warns about cash, a rolled event
// is judged again without that warning and without counting money coming in (LEAST_BAD), so a short company
// still avoids the bill it can avoid. With nothing left, it takes the ask default, as an event marked `quiet` does.
export function carefulChoice(state, ev, open, subjectId = null) {
  let safe = open.filter((i) => !founderCall(state, ev.choices[i], subjectId));
  if (!safe.length && !ev.quiet && cashWarning(state)) safe = open.filter((i) => !founderCall(state, ev.choices[i], subjectId, LEAST_BAD));
  return safe.length ? mostValued(state, ev, safe) : defaultChoiceOf(ev);
}
const mostValued = (state, ev, among) => among.reduce((a, i) => (a !== null && sensibleValue(state, ev.choices[i].effects) <= sensibleValue(state, ev.choices[a].effects) ? a : i), null);

// The choices the office may take by itself: open, and moving nobody who has a job.
const officeChoices = (state, ev, subjectId) => ev.choices.map((c, i) => i)
  .filter((i) => !choiceBlocker(state, ev.choices[i], subjectId) && !takesOffJob(state, playedQuietly(ev.choices[i]), subjectId));

// The choices the office may take by itself under B.pace: open ones that cost no money, raise nobody's pay and let nobody
// go. A notice tells of something the player already agreed to, so its bill is paid.
const freeChoices = (state, ev, subjectId, effectsOf = playedQuietly) => officeChoices(state, ev, subjectId)
  .filter((i) => !ev.choices[i].grant && !costsMoney(effectsOf(ev.choices[i])) && !letsGo(effectsOf(ev.choices[i])));
const settlesFreely = (ev) => paceOn() && ev.quiet !== 'notice';

// Whether a question has to wait for the player under B.pace, because the office may take none of its choices.
export const onlyPlayer = (state, ev, subjectId) => settlesFreely(ev) && !freeChoices(state, ev, subjectId).length
  && ev.choices.some((c) => !choiceBlocker(state, c, subjectId));

// `choice`, or under B.pace, when the office may not take it: the one a careful player values most of those it may take
// that are not the founder's call, else its ask default, else the most valued. Null when it may take none.
function withoutPaying(state, ev, choice, subjectId, effectsOf) {
  if (!settlesFreely(ev)) return choice;
  const free = freeChoices(state, ev, subjectId, effectsOf);
  if (free.includes(choice)) return choice;
  const own = free.filter((i) => !founderCall(state, ev.choices[i], subjectId));
  if (!own.length && free.includes(defaultChoiceOf(ev))) return defaultChoiceOf(ev);
  return mostValued(state, ev, own.length ? own : free);
}

// What happens to a question the player saw and left: `index`, unless that takes someone off a job; then the
// office picks.
export function unansweredChoice(state, ev, index, subjectId) {
  if (!Number.isInteger(index)) return index;
  let choice = index;
  if (takesOffJob(state, ev.choices[index].effects, subjectId)) {
    const open = officeChoices(state, ev, subjectId);
    choice = carefulChoice(state, ev, open, subjectId);
    if (!open.includes(choice)) choice = open[0] ?? null;
  }
  return withoutPaying(state, ev, choice, subjectId, (c) => c.effects);
}

// The Yak line an event has for playing out by itself, sent when its question went unseen and it happened anyway.
export function tellUnseen(ctx, ev, subjectId, vars) {
  if (ev.quietLine) emitChat(ctx, { ...ev.quietLine, from: '@officebot', text: fillText(ctx.state, ctx.rng, ev.quietLine.text, subjectId, vars) });
}

// The choice the office takes by itself, for an event that doesn't pick at random; `repeat` when it was seen before on
// this person. Null when it may take none.
export function officeAnswer(state, ev, subjectId = null, repeat = false, open = officeChoices(state, ev, subjectId)) {
  if (!open.length) return null;
  const safeDefault = ev.quiet === 'notice' || !founderCall(state, ev.choices[defaultChoiceOf(ev)] ?? {}, subjectId);
  const preferred = (ev.quiet || repeat) && safeDefault ? defaultChoiceOf(ev) : carefulChoice(state, ev, open, subjectId);
  return withoutPaying(state, ev, open.includes(preferred) ? preferred : open[0], subjectId);
}

// A quiet event resolves itself, applied as a resolved card would apply it, with one Yak line saying what
// happened. A gag or a postmortem (`quiet` in its data) and a repeat on the same person take the ask default,
// unless that default is a founder's call; a notice always takes it; `quiet: 'pick'` takes a choice of its own;
// anything else takes carefulChoice. None of them ever takes someone off a job. A choice that leaves a cost or an Active effect also says so in a toast,
// except a notice, whose own line is important.
function resolveQuietly(ctx, ev, subjectId, own = null) {
  const { state } = ctx;
  const open = officeChoices(state, ev, subjectId);
  if (!open.length) return false;
  const repeat = seenOn(state, ev.id, subjectId);
  noteSubject(state, ev.id, subjectId);
  const notice = ev.quiet === 'notice';
  const choice = ev.quiet === 'pick' && !repeat ? withoutPaying(state, ev, pick(ctx.rng, open), subjectId)
    : officeAnswer(state, ev, subjectId, repeat, open);
  const c = ev.choices[choice];
  if (ev.marks) state.flags[ev.marks] = state.week;
  const vars = own ?? decisionVars(state, ctx.rng, subjectId);
  const incident = takeIncident(state, ev.id, vars);
  const fill = (t) => fillText(state, ctx.rng, t, subjectId, vars).replaceAll('{incident}', incident?.label ?? 'the incident');
  const stage = ev.stage ? { ...ev.stage, ...stageTile(state, ev.stage.anchor, subjectId) } : null;
  const scheduled = state.scheduled.length;
  const before = costMark(state);
  const effects = c.quietEffects ?? c.effects;
  const noted = noteDecision(state, { how: 'settled', eventId: ev.id, subjectId, title: fill(ev.title), choice: fill(c.label), on: [[effects, subjectId]], source: ev.id, vars, grants: c });
  applyEffects(ctx, effects, subjectId, ev.id, vars);
  // A follow-up of an event nobody saw rolls the card share again when it comes due (processScheduled).
  for (const x of state.scheduled.slice(scheduled)) if (x.kind === 'event') x.payload.quiet = true;
  if (c.grant) {
    placeNow(ctx, c.grant.item, findSpot(layoutOf(state), state.office.placed, c.grant.item));
    if (c.effects?.cash < 0) state.cash += ITEMS[c.grant.item].costs[0];
  }
  if (c.leaves) leaveProp(state, c.leaves, stage, subjectId);
  noted();
  ctx.emit({ type: 'quietEvent', eventId: ev.id, subjectId: subjectId ?? null, choice, stage: stage ? { staffId: null, ...stage } : null });
  const cost = costWords(state, before);
  if (cost && !notice) ctx.emit({ type: 'toast', text: `The office chose "${fill(c.label)}" for "${fill(ev.title)}": ${cost}.`, tone: 'warn' });
  const line = ev.quietLine
    ? { channel: ev.quietLine.channel, text: fill(ev.quietLine.text), ...(ev.quietLine.important ? { important: true } : {}) }
    : { channel: 'general', text: `${fill(ev.title)}: "${fill(c.label)}". ${c.outcome ? fill(c.outcome) : ''}`.trim() };
  const raise = raiseLine(state, effects, subjectId);
  emitChat(ctx, raise ? { channel: 'general', text: `${line.text} ${raise}`, important: true, from: '@officebot' } : { ...line, from: '@officebot' });
  return true;
}

// What a quiet choice left behind that costs something: cash spent, payroll added, tech debt added, or an
// Active effect (a modifier). costMark is taken before the effects, costWords after; null when it cost nothing.
const payroll = (state) => state.staff.reduce((a, p) => a + p.salary, 0);
const costMark = (state) => ({ cash: state.cash, payroll: payroll(state), debt: state.comprehensionDebt, mods: state.modifiers.length });
const dollars = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
function costWords(state, before) {
  const parts = [];
  if (state.cash < before.cash - 0.5) parts.push(`-${dollars(before.cash - state.cash)}`);
  if (payroll(state) > before.payroll + 0.5) parts.push(`payroll +${dollars(payroll(state) - before.payroll)}/wk`);
  if (state.comprehensionDebt > before.debt + 1e-9) parts.push(`messy code +${Math.round((state.comprehensionDebt - before.debt) * 10) / 10}`);
  // One effect can add several modifiers under one label: name each label and length once.
  const effects = new Set(state.modifiers.slice(before.mods).map((m) => {
    const weeks = m.untilWeek - state.week;
    return `Active effect${m.label ? ` "${m.label}"` : ''} for ${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;
  }));
  parts.push(...effects);
  return parts.length ? parts.join(', ') : null;
}

// The payroll note on a raise the office gave without asking, so the player sees where the money went.
function raiseLine(state, fx, subjectId) {
  const who = state.staff.find((p) => p.id === subjectId);
  const parts = [];
  if (fx?.salaryPct > 0 && who) parts.push(`${who.name} got a raise (+${fx.salaryPct}%)`);
  if (fx?.teamSalaryPct > 0) parts.push(`the team got a raise (+${fx.teamSalaryPct}%)`);
  return parts.length ? `Payroll: ${parts.join(', ')}.` : null;
}

// The products an answer to a renewal renews, in the order the card shows them; null when `productIds` are not one or more
// of those it offers, each once.
function renewalRound({ renewal }, { effects }, productIds) {
  const offered = [renewal, ...renewal.others].map((x) => x.productId);
  if (effects.renew === 'all') return offered;
  const fits = Array.isArray(productIds) && productIds.length > 0 && new Set(productIds).size === productIds.length && productIds.every((id) => offered.includes(id));
  return fits ? offered.filter((id) => productIds.includes(id)) : null;
}

registerAction('resolveDecision', (ctx, { choice, productIds }) => {
  const { state } = ctx;
  const d = state.pendingDecision;
  if (!d) return { ok: false, reason: 'No decision pending' };
  const ev = EVENTS[d.eventId];
  if (!Number.isInteger(choice) || !ev?.choices || choice < 0 || choice >= ev.choices.length) return { ok: false, reason: 'Invalid choice' };
  const c = answersOf(state, ev, d.subjectId, d.vars)[choice];
  // What an answer to a renewal can do depends on the products or the crew the card opened with, so the card's own word counts.
  const onCard = c.effects?.renew || c.effects?.letOut ? d.choices[choice].reason : null;
  const why = onCard ?? choiceBlocker(state, c, d.subjectId, d.vars);
  if (why) return { ok: false, reason: why };
  const round = d.renewal && c.effects?.renew !== 'later' ? renewalRound(d, c, productIds) : [];
  if (!round) return { ok: false, reason: 'Pick a product' };
  const subjectId = round[0] ?? d.subjectId;
  state.pendingDecision = null;
  ctx.emit({ type: 'decisionResolved', eventId: d.eventId, choice, subjectId: subjectId ?? null });
  if (c.outcome) ctx.emit({ type: 'toast', text: fillText(state, ctx.rng, c.outcome, subjectId, d.vars), tone: 'info' });
  applyEffects(ctx, c.effects, subjectId, d.eventId, d.renewal ? { ...d.vars, round } : d.vars);
  // A granted item is paid for by the choice's cash when it has any, so it is placed without charging again.
  if (c.grant) {
    placeNow(ctx, c.grant.item, findSpot(layoutOf(state), state.office.placed, c.grant.item));
    if (c.effects?.cash < 0) state.cash += ITEMS[c.grant.item].costs[0];
  }
  if (c.leaves) leaveProp(state, c.leaves, d.stage, d.subjectId);
  emitMomentTalk(ctx, d, choice);
  return { ok: true };
});
