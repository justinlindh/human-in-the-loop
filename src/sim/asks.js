import { B } from './balance.js';
import { registerAction, registerSystem } from './registry.js';
import { EVENTS } from '../data/events.js';
import { EVENT_MAIL } from '../data/mail.js';
import { ASK_DEFAULTS } from '../data/ask-defaults.js';
import { raiseDecision, choiceBlocker, helpers, onlyPlayer, tellUnseen } from './events.js';
import { firstAskMissed, firstAskOf, waitsUntilSeen } from './first-asks.js';
import { next, sideRng } from './rng.js';
import { DANGER, LAPSING, MEMORABLE } from '../data/pace-asks.js';
import { openEventPrompt, openQueuedStaffPrompt } from './prompts.js';
import { openEventMail, sendTemplate } from './mail.js';
import { applyEffects } from './effects.js';
import { attentionSizes, paceOn } from './pace.js';
import { awaitsFirstTest } from './first-test.js';
import { bigOf, bigOn, bigRank } from './big-questions.js';
import { bestDeal } from './acquire.js';

// The ask queue (#1639): with B.pacing.askQueue on, decisions, Yak prompts and letters wait here as candidates
// instead of opening, and the attention clock (or a bot) presents them one at a time. Off, nothing reaches it.

export const askQueueOn = () => !!B.pacing.askQueue;

// What interrupts at once and never expires: incident and cyber events unless their data says
// `emergency: false`, and any event or mail template whose data says `emergency: true`.
const EMERGENCY_KINDS = new Set(['incident', 'cyber']);
export const isEmergency = (ev) => (EMERGENCY_KINDS.has(ev.kind) && ev.emergency !== false) || !!ev.emergency || !!EVENT_MAIL[ev.id]?.emergency;
const decisionPriority = (ev) => (isEmergency(ev) ? 'emergency' : 'normal');
const RANK = { emergency: 0, normal: 1, low: 2 };

// A choice only the player can make (`noExpire` or `waits` in its data, or `paceWaits` under B.pace): it goes ahead of
// everyday questions and never expires, goes stale or counts toward the cap.
const noExpire = (ev) => !!(ev?.noExpire || (ev?.paceWaits === 'early' && paceOn()));
export const mustAsk = (ev) => noExpire(ev) || !!ev?.waits || !!(ev?.paceWaits && paceOn()) || !!bigOf(ev);
// Two more were queued without an expiresWeek: the first ask of an `untilSeen` event, and under B.pace one the office
// may not settle (onlyPlayer).
export function needsAnswer(ask) {
  const ev = EVENTS[ask.ref?.eventId];
  return mustAsk(ev) || (ask.expiresWeek === null && (firstAskOf(ev) === 'untilSeen' || (paceOn() && ask.kind === 'decision' && ask.priority !== 'emergency')));
}
// Whether the attention clock may open it early above 1x.
export const opensEarly = (ask) => noExpire(EVENTS[ask.ref?.eventId]);
// A question only worth asking around the time it is raised (`dated` in its data): it goes ahead of everyday ones and
// the cap leaves it alone, but it can still run out.
export const isDated = (ask) => !!EVENTS[ask.ref?.eventId]?.dated;
// What kind of question an ask is, whoever it is about, as state.asksSeen lists those that have opened for the player.
export const askKey = ({ ref }) => ref.eventId ?? (ref.template ? `mail:${ref.template}` : `chat:${ref.promptTemplate}`);
// Under B.pace, whether the player has never been shown a question of this kind. It then waits for its turn.
export const unseen = (state, ask) => paceOn() && ask.priority !== 'emergency' && !(state.asksSeen ?? []).includes(askKey(ask));
// Under B.pace, whether it gives way to the others because the player knows it (`yieldsOnceSeen` in its data).
const yields = (state, ask) => paceOn() && !!EVENTS[ask.ref.eventId]?.yieldsOnceSeen && !unseen(state, ask);
// Asks that can run out: neither emergencies nor ones that need an answer or that nobody has seen.
export const expirable = (state, ask) => ask.priority !== 'emergency' && !needsAnswer(ask) && !unseen(state, ask);

const FIRST_ERA = /^(era|dotcom)_|^(lockdown_start|work_policy)$/;
const FIRST_OFFERS = new Set(['vc_offer', 'mission_statement']);
const RESULTS = new Set(['four_day_week_review', 'moonshot_result']);
const FIRST_PLANS = new Set(['moonshot_pitch']);

// The line without B.pace: what needs an answer, the big ones, dated ones, normal and low.
function usualRank(ask) {
  const ev = EVENTS[ask.ref.eventId];
  return bigOf(ev) ? bigRank(ev) : needsAnswer(ask) ? 0.5 : isDated(ask) ? 0.75 : RANK[ask.priority];
}

// Whether a question that needs an answer has waited so long that it goes ahead of waiting emergencies, once the
// usual gap since the last question is over.
export const askTurn = (state, ask) => bigOn() && ask.priority !== 'emergency' && needsAnswer(ask)
  && state.week - ask.week >= B.bigQuestions.turnAfter;

// Where a question stands in the line, lowest first: by the rules of B.pace, else as usual with the big questions in
// their place. Null for an emergency and with both off. The first rule that fits decides. smallDue: it is a small
// question's turn. The attention clock and the bots both use it.
export function askRank(state, ask, smallDue) {
  if (ask.priority === 'emergency') return null;
  if (!paceOn()) return bigOn() ? usualRank(ask) : null;
  const { turns } = B.pace;
  const id = askKey(ask);
  const ev = EVENTS[ask.ref.eventId];
  const must = needsAnswer(ask);
  const fresh = unseen(state, ask);
  const memorable = MEMORABLE.has(id);
  const waited = state.week - ask.week;
  // Weeks since the last new everyday question opened.
  const sinceDraw = state.week - (state.flags.lastDrawWeek ?? 0);
  if (ask.priority === 'low' && !must) return !smallDue ? 2 : fresh ? 0.5 : 0.55;
  if (LAPSING.has(id)) return fresh ? 0.466 : 0.525;
  if (yields(state, ask)) return 1;
  if (fresh && id === 'renewal_offer' && waited >= turns.renewal) return 0.4645;
  if (id === 'renewal_offer') return waited >= turns.renewal ? 0.468 : 0.525;
  if (ev?.holdsWork) return 0.45;
  if (fresh && FIRST_ERA.test(id)) return 0.46;
  if (fresh && FIRST_OFFERS.has(id)) return 0.463;
  if (fresh && id === 'ceo_replace_support' && !must && sinceDraw >= turns.draw) return 0.4695;
  if (RESULTS.has(id)) return 0.464;
  if (fresh && memorable && (ev.eras || isDated(ask))) return 0.465;
  if (fresh && isDated(ask) && !must && sinceDraw >= turns.dated) return 0.4655;
  if (fresh && memorable && waited >= turns.must) return 0.4665;
  if (fresh && FIRST_PLANS.has(id) && waited >= turns.must) return 0.467;
  if (must && DANGER.has(id)) return 0.5;
  if (fresh && must && !memorable && waited >= turns.long) return 0.4675;
  if (must && !memorable) {
    if (waited >= (fresh ? turns.must : turns.known[1])) return 0.51;
    if (!fresh && waited >= turns.known[0]) return 0.53;
  }
  if (fresh && memorable) return 0.52;
  if (fresh && !must) return (sinceDraw >= turns.draw ? 0.47 : 0.7) + turns.spread * next(sideRng(state.seed, `ask:${id}`));
  if (fresh && isDated(ask)) return 0.58;
  if (must) return !fresh && waited < turns.must ? 0.75 : 0.6;
  return isDated(ask) ? 0.8 : 1;
}

// Whether opening it counts as the last new everyday question: one the player had never seen and could leave alone.
const isDraw = (state, ask) => unseen(state, ask) && ask.priority !== 'low' && !needsAnswer(ask)
  && !MEMORABLE.has(askKey(ask)) && !ask.ref.eventId?.startsWith('dotcom_');

// Whether a decision is still to be answered: open, in the ask queue, or scheduled.
export const cardWaiting = (state, eventId) => state.pendingDecision?.eventId === eventId
  || (state.asks ?? []).some((a) => a.ref?.eventId === eventId)
  || state.scheduled.some((x) => x.kind === 'event' && x.payload?.eventId === eventId);

// The choice a decision takes when it plays out quietly: its own defaultChoice, the one picked for it in
// ASK_DEFAULTS, or the choice that does nothing. Null when it has none of these.
export function defaultChoiceOf(ev) {
  if (Number.isInteger(ev.defaultChoice)) return ev.defaultChoice;
  if (Number.isInteger(ASK_DEFAULTS[ev.id])) return ASK_DEFAULTS[ev.id];
  const idle = ev.choices.findIndex((c) => !c.effects || Object.keys(c.effects).length === 0);
  return idle >= 0 ? idle : null;
}

// attackId: the attack or outage that raised this card, the same on every card it raises. rush: useless if
// it comes late, so the attention clock opens it without the usual gap.
function enqueue(ctx, { kind, priority, ref, defaultChoice, attackId = null, rush = false }) {
  const { state } = ctx;
  state.asks ??= [];
  state.flags.askSeq = (state.flags.askSeq ?? 0) + 1;
  const ev = EVENTS[ref.eventId];
  const waits = priority === 'emergency' || mustAsk(ev) || waitsUntilSeen(state, ev) || (kind === 'decision' && onlyPlayer(state, ev, ref.subjectId));
  const ask = {
    id: `ask${state.flags.askSeq}`, kind, priority, week: state.week, expiresWeek: waits ? null : state.week + B.attention.staleWeeks, defaultChoice, ref, attackId, rush,
    ...(bigOn() ? { big: bigOf(ev) } : {}),
  };
  state.asks.push(ask);
  ctx.emit({ type: 'askQueued', askId: ask.id, kind, priority });
  // With expiry on, a full queue lets its least pressing, oldest ask go.
  const waiting = state.asks.filter((a) => expirable(state, a) && !isDated(a));
  if (B.pacing.askExpiry && waiting.length > B.attention.queueCap) {
    const out = waiting.sort((a, b) => RANK[b.priority] - RANK[a.priority] || a.week - b.week || seqOf(a) - seqOf(b))[0];
    expire(ctx, out);
  }
  return ask;
}

const seqOf = (a) => Number(a.id.slice(3));

// vars: a card that brings its own (an interview tape) keeps them for when it opens.
// priceScale: that of the answer this question follows from.
export function queueDecision(ctx, eventId, subjectId, vars = null, attackId = null, priceScale = null) {
  const ev = EVENTS[eventId];
  return enqueue(ctx, { kind: 'decision', priority: decisionPriority(ev),
    ref: { eventId, subjectId, ...(vars ? { vars } : {}), ...(priceScale ? { priceScale } : {}) }, defaultChoice: defaultChoiceOf(ev), attackId, rush: !!ev.rush });
}

export function queuePrompt(ctx, ev, subjectId) {
  return enqueue(ctx, { kind: 'prompt', priority: 'low', ref: { eventId: ev.id, subjectId }, defaultChoice: ev.yak?.ignore ?? null });
}

// A staff Yak prompt: its template and who posts it.
export function queueStaffPrompt(ctx, promptTemplate, { posterId, productId, projectId }) {
  return enqueue(ctx, { kind: 'prompt', priority: 'low', ref: { promptTemplate, posterId, productId, projectId }, defaultChoice: null });
}

export function queueEventLetter(ctx, ev, subjectId) {
  return enqueue(ctx, { kind: 'letter', priority: isEmergency(ev) ? 'emergency' : 'low', ref: { eventId: ev.id, subjectId }, defaultChoice: EVENT_MAIL[ev.id]?.ignore ?? null });
}

export function queueTemplateLetter(ctx, templateId, mc, emergency = false) {
  return enqueue(ctx, { kind: 'letter', priority: emergency ? 'emergency' : 'low', ref: { template: templateId, mc }, defaultChoice: null });
}

// A candidate past its expiresWeek no longer fits: it goes unseen, without an askExpired. One that must be answered
// stays, whatever date it was queued with, except under B.pace one that lapses and one that gives way.
export function dropStale(ctx) {
  const { state } = ctx;
  const stale = (x) => {
    if (paceOn() && LAPSING.has(x.ref.eventId)) return state.week - x.week >= B.pace.turns.lapse;
    if (yields(state, x)) return state.week - x.week >= B.attention.staleWeeks;
    return x.expiresWeek !== null && state.week >= x.expiresWeek && !needsAnswer(x);
  };
  for (const a of (state.asks ?? []).filter(stale)) letGo(ctx, a);
}

registerSystem('asks', dropStale, 9);

const botGapSince = (state, week) => state.week - (week ?? -Infinity) >= attentionSizes().botGapWeeks;

// Whether the bots open this one now because it has waited long enough (askTurn). The clock leaves room for it between two
// emergencies. Bots open emergencies without a gap, so theirs counts from the last question that wasn't one. A launch
// that waits for its question holds it back.
const botTurnFor = (state, ask) => askTurn(state, ask) && botGapSince(state, state.flags.lastCalmAskWeek)
  && !(state.projects ?? []).some((p) => awaitsFirstTest(state, p));

// Whether the bots open this one now. The gap counts from the last question of any kind.
export const botOpens = (state, ask) => ask.priority === 'emergency' || !!ask.rush || botGapSince(state, state.flags.lastAskWeek) || botTurnFor(state, ask);

// A card from the attack last shown goes first, then a rush card, then one whose turn it is, then emergencies and the
// rest by askRank; oldest first within each.
export function headAsk(state) {
  const asks = state.asks ?? [];
  const last = state.flags.lastAskAttackId ?? null;
  const smallDue = state.week - (state.flags.lastSmallAskWeek ?? 0) >= B.pace.attention.botSmallTurnWeeks;
  const follow = (a) => (last !== null && a.attackId === last ? 0 : a.rush ? 1 : botTurnFor(state, a) ? 2 : 3);
  // Those whose turn it is go by age alone.
  const rank = (a) => (follow(a) === 2 ? 0 : askRank(state, a, smallDue) ?? (a.priority === 'emergency' ? 0 : usualRank(a)));
  return asks.length ? [...asks].sort((a, b) => follow(a) - follow(b) || rank(a) - rank(b) || a.week - b.week || seqOf(a) - seqOf(b))[0] : null;
}

const removeAsk = (state, id) => { state.asks = state.asks.filter((a) => a.id !== id); };

// Whether what a question is about has left the company or been shut down since.
const subjectGone = (state, id) => !!id && ![state.staff, state.candidates, state.products.filter((p) => !p.killed)].some((list) => (list ?? []).some((x) => x.id === id));

// Keeps an open big question true after an action. It closes, with nothing chosen, when the person, the product or the
// listing it names has gone. An offer for a company says why when that company is out of reach.
export function checkOpenCard(state) {
  const d = state.pendingDecision;
  if (!d?.big) return;
  const deal = d.eventId === 'deals_open' ? d.vars?.deal : null;
  if (subjectGone(state, d.subjectId) || (deal && !(state.market.forSale ?? []).some((c) => c.name === deal))) {
    state.pendingDecision = null;
    return;
  }
  if (!deal) return;
  const choices = d.choices.map((c, i) => {
    const reason = choiceBlocker(state, EVENTS[d.eventId].choices[i], d.subjectId, d.vars);
    return reason === c.reason ? c : { ...c, available: !reason, reason };
  });
  // The page draws a card again when it is a new object.
  if (choices.some((c, i) => c !== d.choices[i])) state.pendingDecision = { ...d, choices };
}

function open(ctx, ask) {
  const { state } = ctx;
  const { ref } = ask;
  if (ref.template) return sendTemplate(ctx, ref.template, ref.mc);
  if (ref.promptTemplate) return openQueuedStaffPrompt(ctx, ref);
  const ev = EVENTS[ref.eventId];
  if (!ev) return false;
  // Under B.pace a question can wait for years, as a big one can, and there may be nobody left to ask about.
  if ((paceOn() || bigOf(ev)) && ask.kind === 'decision' && needsAnswer(ask) && subjectGone(state, ref.subjectId)) return false;
  if (bigOf(ev) && ev.id === 'deals_open' && !bestDeal(state)) return false;
  // A scripted beat whose condition no longer holds (an offer to a company that stopped qualifying) has gone stale.
  if (ev.scripted && ev.when && !ev.when(state, helpers(state))) return false;
  if (ask.kind === 'decision') return raiseDecision(ctx, ev.id, ref.subjectId, { fromQueue: true, asked: true, vars: ref.vars ?? null, raisedWeek: ask.week, priceScale: ref.priceScale });
  if (ask.kind === 'prompt') { state.chatPrompts ??= []; openEventPrompt(ctx, ev, ref.subjectId); return true; }
  openEventMail(ctx, ev, ref.subjectId);
  return true;
}

registerAction('presentAsk', (ctx, { askId } = {}) => {
  const { state } = ctx;
  dropStale(ctx);
  if (!(state.asks ?? []).length) return { ok: false, reason: 'No asks waiting' };
  const ask = askId ? state.asks.find((a) => a.id === askId) : headAsk(state);
  if (!ask) return { ok: false, reason: 'No such ask' };
  if (ask.kind === 'decision' && state.pendingDecision) return { ok: false, reason: 'Finish the open decision first' };
  removeAsk(state, ask.id);
  state.flags.lastAskWeek = state.week;
  if (paceOn() && ask.priority === 'low') state.flags.lastSmallAskWeek = state.week;
  if (bigOn() && ask.priority !== 'emergency') state.flags.lastCalmAskWeek = state.week;
  const mailSeq = state.flags.mailSeq ?? 0;
  const promptSeq = state.flags.promptSeq ?? 0;
  const draw = isDraw(state, ask);
  // A candidate whose moment has passed (its subject left, its era ended) opens nothing.
  const opened = !!open(ctx, ask);
  if (opened) {
    if (draw) state.flags.lastDrawWeek = state.week;
    // New mail goes to the front of the inbox; new prompts go to the end of the list.
    const mailId = ask.kind === 'letter' && (state.flags.mailSeq ?? 0) > mailSeq ? state.mail[0]?.id ?? null : null;
    // A small decision was queued as one and opened as a prompt, so it is reported as what is on screen.
    const promptId = ask.kind !== 'letter' && (state.flags.promptSeq ?? 0) > promptSeq ? state.chatPrompts.at(-1)?.id ?? null : null;
    ctx.emit({ type: 'askPresented', askId: ask.id, kind: promptId ? 'prompt' : ask.kind, priority: ask.priority, mailId, promptId, attackId: ask.attackId ?? null, rush: !!ask.rush });
    state.flags.lastAskAttackId = ask.attackId ?? null;
    state.asksSeen ??= [];
    if (!state.asksSeen.includes(askKey(ask))) state.asksSeen.push(askKey(ask));
    // Any ask on screen ends a drought.
    state.droughtPending = false;
  } else firstAskMissed(state, ask.ref.eventId, ask.ref.subjectId);
  return { ok: true, opened };
});

// An ask that leaves the queue without opening was never on screen, so it changes nothing and nobody is told.
// The exception is `happensUnseen` in its event's data: something the world does whether or not it is answered,
// told by the event's quietLine when it has one.
function letGo(ctx, ask) {
  const { state } = ctx;
  removeAsk(state, ask.id);
  firstAskMissed(state, ask.ref.eventId, ask.ref.subjectId);
  const ev = EVENTS[ask.ref.eventId];
  const c = ev?.happensUnseen ? ev.choices[ask.defaultChoice] : null;
  if (!c || choiceBlocker(state, c, ask.ref.subjectId)) return;
  applyEffects(ctx, c.effects, ask.ref.subjectId, ev.id, ask.ref.vars ?? null);
  tellUnseen(ctx, ev, ask.ref.subjectId, ask.ref.vars ?? null);
}

function expire(ctx, ask) {
  letGo(ctx, ask);
  ctx.emit({ type: 'askExpired', askId: ask.id, kind: ask.kind });
}

registerAction('expireAsk', (ctx, { askId } = {}) => {
  const { state } = ctx;
  if (!B.pacing.askExpiry) return { ok: false, reason: 'Expiry is off' };
  const ask = (state.asks ?? []).find((a) => a.id === askId);
  if (!ask) return { ok: false, reason: 'No such ask' };
  if (ask.priority === 'emergency') return { ok: false, reason: 'Emergencies never expire' };
  if (needsAnswer(ask)) return { ok: false, reason: 'This one needs an answer' };
  if (unseen(state, ask)) return { ok: false, reason: 'Nobody has seen this one yet' };
  expire(ctx, ask);
  return { ok: true };
});
