import { emitMomentTalk } from './moment-talk.js';
import { B } from './balance.js';
import { paceOn } from './pace.js';
import { createRng, chance, pick } from './rng.js';
import { registerAction, registerSystem } from './registry.js';
import { applyEffects, checkCondition, requireReason } from './effects.js';
import { emitChat } from './chat.js';
import { eraAllowsText, eraLines, currentEra } from './eras.js';
import { PROMPTS, DESK_PROMISE_LINES } from '../data/prompts.js';
import { deskCapacity, deskCap, desksOf, suggestPlacement, nextExpansion } from './office.js';
import { OFFICE_STAGES } from '../data/office.js';
import { hasMentor } from './staff.js';
import { EVENTS } from '../data/events.js';
import { ITEMS } from '../data/items.js';
import { decisionVars, fillText, unansweredChoice } from './events.js';
import { firstAskMissed, noteFirstAskSeen } from './first-asks.js';
import { askQueueOn, defaultChoiceOf, queueStaffPrompt } from './asks.js';
import { expireLetter } from './mail.js';
import { grantBlocker, leaveProp, stageTile } from './props.js';
import { placeNow, findSpot, layoutOf } from './office.js';
import { noteDecision, NO_ANSWER } from './office-log.js';

// Yak reply prompts: a staff post with two or three founder replies, open for a few weeks. Answering applies
// the option's effects and posts the founder's reply and the poster's answer in the thread; seeing it and letting
// it expire applies the template's `ignored` consequence. What set a prompt off lives in flags.promptCtx by prompt id,
// so the thread can name the same product or project when it resolves, with `title`, the question as it was asked.

// Prompts draw from their own stream, seeded from the game seed, the week and the prompt sequence, so with
// prompts switched off (B.chatPromptsEnabled) a seeded game plays exactly as it would without them.
function side(ctx, salt) {
  const { state } = ctx;
  const seq = state.flags.promptSeq ?? 0;
  return { ...ctx, rng: createRng(((state.seed >>> 0) * 7919 + state.week * 263 + seq * 7717 + salt) >>> 0) };
}

const TEMPLATES = Object.fromEntries(PROMPTS.map((t) => [t.id, t]));
const present = (state) => state.staff.filter((p) => p.mood !== 'away' && !p.remote);
const staffOnly = (state) => present(state).filter((p) => !p.founder);

// For each kind of trigger: who posts and what the text refers to this week, or null when it does not apply.
const TRIGGERS = {
  strain: (state) => {
    const tired = staffOnly(state).filter((p) => (p.strain ?? 0) >= B.prompts.strainAt || p.mood === 'burnout');
    const poster = tired.sort((a, b) => (b.strain ?? 0) - (a.strain ?? 0))[0];
    return poster ? { poster } : null;
  },
  incident: (state, ctx) => {
    const hit = ctx.events.find((e) => e.type === 'incident' && !e.caught);
    const productId = state.outage?.productId ?? hit?.productId ?? null;
    if (!productId) return null;
    const people = staffOnly(state);
    const poster = people.find((p) => p.role === 'security') ?? people.find((p) => p.role === 'engineer') ?? people[0];
    return poster ? { poster, productId } : null;
  },
  launch: (state, ctx) => {
    const e = ctx.events.find((x) => x.type === 'launch');
    const people = staffOnly(state);
    const poster = people.find((p) => p.role === 'marketer') ?? people.find((p) => p.role === 'designer') ?? people[0];
    return e && poster ? { poster, productId: e.productId } : null;
  },
  rival: (state) => {
    if (!state.rival || !['rising', 'stalled'].includes(state.rival.status)) return null;
    const people = staffOnly(state);
    const poster = people.find((p) => p.role === 'marketer') ?? people.find((p) => p.role === 'sales') ?? people[0];
    return poster ? { poster } : null;
  },
  late: (state) => {
    const late = state.projects.find((j) => j.kind !== 'craft' && state.week - j.startedWeek >= B.prompts.lateWeeks
      && j.progress < B.prompts.lateProgress * j.pointsNeeded);
    if (!late) return null;
    const people = staffOnly(state);
    const poster = people.find((p) => p.assignment.type === 'project' && p.assignment.targetId === late.id) ?? people.find((p) => p.role === 'engineer');
    return poster ? { poster, projectId: late.id } : null;
  },
  newhire: (state) => {
    const poster = staffOnly(state).filter((p) => state.week - (p.hiredWeek ?? 0) <= B.prompts.newHireWeeks).at(-1);
    return poster ? { poster } : null;
  },
  coasting: (state) => {
    const poster = staffOnly(state).find((p) => p.mood === 'coasting' || (paceOn() && p.mood === 'ok' && p.meaning < B.pace.chores.speaksUpBelow));
    return poster ? { poster } : null;
  },
  support: (state) => {
    const live = state.products.filter((p) => !p.killed);
    if (state.ops.supportShortfall < B.prompts.supportShortfall || !live.length) return null;
    const people = staffOnly(state);
    const poster = people.find((p) => p.role === 'support') ?? people[0];
    return poster ? { poster, productId: live.at(-1).id } : null;
  },
  lowcash: (state) => {
    if (!(state.lowCashWeeks > 0)) return null;
    const poster = staffOnly(state)[0];
    return poster ? { poster } : null;
  },
  // Every desk is taken: with floor for another desk, someone asks for one; with none, for a bigger office,
  // when there is one to move to.
  crowded: (state) => {
    if (state.staff.length < deskCapacity(state) || !deskRoom(state)) return null;
    const poster = staffOnly(state).at(-1);
    return poster ? { poster } : null;
  },
  full: (state) => {
    if (state.staff.length < deskCapacity(state) || deskRoom(state) || !biggerOffice(state)) return null;
    const poster = staffOnly(state).at(-1);
    return poster ? { poster } : null;
  },
  junior: (state) => {
    const poster = staffOnly(state).find((p) => p.seniority === 'junior' && !hasMentor(state, p));
    return poster ? { poster } : null;
  },
  agents: (state) => {
    if (state.automation.engineering.level < B.prompts.agentLevel) return null;
    const people = staffOnly(state).filter((p) => p.role === 'engineer');
    const poster = people.find((p) => p.assignment.type === 'oversight') ?? people.find((p) => p.seniority === 'senior') ?? people[0];
    return poster ? { poster } : null;
  },
};

function fill(state, text, pc) {
  const product = state.products.find((p) => p.id === pc.productId);
  const project = state.projects.find((j) => j.id === pc.projectId);
  const values = { product: product?.name ?? pc.productName, project: project?.name ?? pc.projectName, rival: state.rival?.name ?? pc.rivalName };
  let missing = false;
  const out = text.replace(/\{(\w+)\}/g, (_, k) => { if (!values[k]) missing = true; return values[k] ?? ''; });
  return missing ? null : out;
}

function optionBlocker(state, o, subjectId) {
  return o.requires && !checkCondition(state, o.requires, subjectId) ? requireReason(state, o.requires) : null;
}

// A template fits when it names this era (or names none), one of its posts fits the era and the office, and
// its labels and hints all do. Replies and answers are filtered line by line when they are posted.
const fitsEra = (state, t) => (!t.eras || t.eras.includes(currentEra(state).id))
  && t.text.some((l) => eraAllowsText(state, l))
  && t.options.every((o) => eraAllowsText(state, o.label) && eraAllowsText(state, o.hint));

// Whether there's a bigger office to move to: a later stage, or an HQ expansion still to buy.
const biggerOffice = (state) => state.officeStage < OFFICE_STAGES.length - 1 || !!nextExpansion(state);
// Whether another desk would fit: floor for one, and the office's desk limit not reached.
const deskRoom = (state) => !(state.officeStage >= 1 && desksOf(state.office.placed).length >= deskCap(state)) && !!suggestPlacement(state, 'desk');

// A promised desk: kept when the desk count rises within B.deskPromiseWeeks (the poster says thanks), broken
// after that (the poster's meaning drops by B.deskPromiseBroken). Dropped if the poster leaves.
function checkDeskPromise(ctx) {
  const { state } = ctx;
  const promise = state.flags.deskPromise;
  if (!promise) return;
  const who = state.staff.find((p) => p.id === promise.staffId);
  if (!who) { delete state.flags.deskPromise; return; }
  const kept = deskCapacity(state) > promise.desks;
  if (!kept && state.week - promise.week < B.deskPromiseWeeks) return;
  if (!kept) who.meaning = Math.max(0, who.meaning - B.deskPromiseBroken);
  emitChat(ctx, { channel: 'general', person: who, text: pick(ctx.rng, DESK_PROMISE_LINES[kept ? 'kept' : 'broken']) });
  delete state.flags.deskPromise;
}

const founderOf = (state) => present(state).find((p) => p.founder) ?? state.staff.find((p) => p.founder) ?? null;

function applyOption(ctx, o, pc) {
  applyEffects(ctx, o.effects, pc.posterId, `prompt:${pc.kind}`);
  if (o.productEffects && pc.productId) applyEffects(ctx, o.productEffects, pc.productId, `prompt:${pc.kind}`);
}

// What each reply to an open prompt applies, for choiceEffects: [effects, subjectId] pairs in order.
export function promptChoices(state, prompt) {
  const t = TEMPLATES[prompt.kind];
  const pc = state.flags.promptCtx?.[prompt.id];
  if (prompt.resolved) return [];
  if (!t) return EVENTS[prompt.kind].choices.map((c) => ({ choice: c, on: [[c.effects, pc?.subjectId ?? null]], source: prompt.kind, vars: pc?.vars ?? null }));
  return t.options.map((o) => ({ choice: null, source: `prompt:${prompt.kind}`, vars: null,
    on: [[o.effects, pc?.posterId ?? null], ...(o.productEffects && pc?.productId ? [[o.productEffects, pc.productId]] : [])] }));
}

// Low-stakes events (those with `yak` in src/data/events.js) are delivered as Yak prompts instead of popups:
// officebot posts the event, its choices become the replies, and its staged prop shows while it is open. If
// nobody answers, yak.ignore names the mildest choice, which happens (or nothing, when it is null).
const eventChoiceBlocker = (state, c, subjectId) =>
  (c.requires && !checkCondition(state, c.requires, subjectId) ? requireReason(state, c.requires) : grantBlocker(state, c));

export const promptChance = () => (B.pacing.askRates ? B.askRates.chatPromptChance : B.chatPromptChance);

// Whether a new prompt can open now: fewer than chatPromptsOpen are open.
export const promptSlotFree = (state) => (state.chatPrompts ?? []).filter((p) => !p.resolved).length < B.chatPromptsOpen;

// Opens a prompt for an event the weekly event roll picked, drawing its words from the prompts' stream. A small
// decision opens here too, with size 'small' and the vars its card would have had.
export function openEventPrompt(outer, ev, subjectId, { size = null, vars: own = null } = {}) {
  const ctx = side(outer, 2);
  const { state } = ctx;
  state.chatPrompts ??= [];
  const vars = own ?? decisionVars(state, ctx.rng, subjectId);
  const fill2 = (t) => fillText(state, ctx.rng, t, subjectId, vars);
  const msg = emitChat(ctx, { channel: 'general', from: '@officebot', text: `${fill2(ev.title)}: ${fill2(ev.text)}`, important: true });
  state.flags.promptSeq = (state.flags.promptSeq ?? 0) + 1;
  const id = `cp${state.flags.promptSeq}`;
  (state.flags.promptCtx ??= {})[id] = { kind: ev.id, event: true, subjectId, vars, title: fill2(ev.title) };
  state.chatPrompts.push({
    id, kind: ev.id, size, chatId: msg.id, channel: 'general', fromId: null, week: state.week,
    expiresWeek: state.week + B.chatPromptExpiryWeeks, shownWeek: null,
    options: ev.choices.map((c) => { const why = eventChoiceBlocker(state, c, subjectId); return { label: fill2(c.label), hint: fill2(c.hint), available: !why, reason: why }; }),
    resolved: null,
    stage: ev.stage ? { ...ev.stage, ...stageTile(state, ev.stage.anchor, subjectId) } : null,
    subjectId: state.staff.some((p) => p.id === subjectId) ? subjectId : null,
  });
  state.flags.lastPromptWeek = state.week;
  if (ev.marks) state.flags[ev.marks] = state.week;
  ctx.emit({ type: 'chatPrompt', promptId: id, chatId: msg.id });
}

function botLine(ctx, prompt, text) {
  return emitChat(ctx, { channel: prompt.channel, from: '@officebot', text, replyTo: prompt.chatId, important: true }).id;
}

// The question a prompt asked, for the office's log. A save can hold an open prompt with no title of its own.
const askedAs = (state, prompt, pc) => pc.title ?? state.chatLog.find((m) => m.id === prompt.chatId)?.text ?? 'A question in Yak';

// Applies an event prompt's choice (or its ignore choice) the way resolving the decision would.
function resolveEvent(ctx, prompt, choice) {
  const { state } = ctx;
  const ev = EVENTS[prompt.kind];
  const pc = state.flags.promptCtx?.[prompt.id] ?? { subjectId: null, vars: null };
  const fill2 = (t) => fillText(state, ctx.rng, t, pc.subjectId, pc.vars);
  const index = choice ?? unansweredChoice(state, ev, ev.yak ? ev.yak.ignore : defaultChoiceOf(ev), pc.subjectId);
  let replyId = null;
  if (index !== null && index !== undefined) {
    const c = ev.choices[index];
    if (choice !== null) {
      const founder = founderOf(state);
      if (founder) replyId = emitChat(ctx, { channel: prompt.channel, person: founder, text: fill2(c.label), replyTo: prompt.chatId }).id;
    }
    if (choice !== null || !eventChoiceBlocker(state, c, pc.subjectId)) {
      const noted = choice === null ? noteDecision(state, { how: 'unanswered', eventId: ev.id, subjectId: pc.subjectId, title: askedAs(state, prompt, pc),
        choice: prompt.options[index].label, on: [[c.effects, pc.subjectId]], source: ev.id, vars: pc.vars, grants: c }) : null;
      applyEffects(ctx, c.effects, pc.subjectId, ev.id, pc.vars);
      if (c.grant) {
        placeNow(ctx, c.grant.item, findSpot(layoutOf(state), state.office.placed, c.grant.item));
        if (c.effects?.cash < 0) state.cash += ITEMS[c.grant.item].costs[0];
      }
      if (c.leaves) leaveProp(state, c.leaves, prompt.stage ?? null, pc.subjectId);
      noted?.();
      emitMomentTalk(ctx, { ...prompt, eventId: ev.id }, index);
      if (c.outcome) botLine(ctx, prompt, choice === null ? `Nobody answered, so: ${fill2(c.outcome)}` : fill2(c.outcome));
    }
  } else {
    botLine(ctx, prompt, 'Nobody answered. It sorted itself out, more or less.');
  }
  prompt.resolved = { choice, week: state.week, replyId };
  delete state.flags.promptCtx?.[prompt.id];
  ctx.emit({ type: 'chatPromptResolved', promptId: prompt.id, choice });
}

// When each template opened lately, and for whom: flags.promptHistory[id] = [{ week, posterId }]. Most triggers
// stay true for weeks (a junior without a mentor, a full office), so a template opens at most its yearly cap
// in 52 weeks, and never for the same poster within B.prompts.samePosterWeeks.
const HISTORY_WEEKS = () => Math.max(52, B.prompts.samePosterWeeks);
export const promptYearCap = (id) => B.prompts.yearCaps[id] ?? B.prompts.yearCap;
function recent(state, id) {
  const all = (state.flags.promptHistory ??= {});
  all[id] = (all[id] ?? []).filter((h) => state.week - h.week < HISTORY_WEEKS());
  return all[id];
}
const overYearCap = (state, id) => recent(state, id).filter((h) => state.week - h.week < 52).length >= promptYearCap(id);
const askedLately = (state, id, posterId) => recent(state, id).some((h) => h.posterId === posterId && state.week - h.week < B.prompts.samePosterWeeks);

function openPrompt(ctx) {
  const { state } = ctx;
  const found = [];
  for (const t of PROMPTS) {
    if ((state.flags[`pcd_${t.id}`] ?? -1) > state.week || !fitsEra(state, t) || overYearCap(state, t.id)) continue;
    const hit = TRIGGERS[t.on]?.(state, ctx);
    if (hit && !askedLately(state, t.id, hit.poster.id)) found.push({ t, hit });
  }
  if (!found.length) return;
  const { t, hit } = pick(ctx.rng, found);
  // With the ask queue on, the prompt waits there as a low ask; its cooldowns start now so it is not asked twice.
  if (askQueueOn()) {
    state.flags[`pcd_${t.id}`] = state.week + t.cooldown;
    recent(state, t.id).push({ week: state.week, posterId: hit.poster.id });
    queueStaffPrompt(ctx, t.id, { posterId: hit.poster.id, productId: hit.productId ?? null, projectId: hit.projectId ?? null });
    return;
  }
  openStaffPrompt(ctx, t, hit);
}

// Opens a staff prompt from a queued ask: false when its poster has left.
export function openQueuedStaffPrompt(ctx, ref) {
  const { state } = ctx;
  const t = TEMPLATES[ref.promptTemplate];
  const poster = state.staff.find((p) => p.id === ref.posterId);
  if (!t || !poster) return false;
  state.chatPrompts ??= [];
  return openStaffPrompt(ctx, t, { poster, productId: ref.productId, projectId: ref.projectId }, true);
}

// fromQueue: its cooldown and history were set when it was queued.
function openStaffPrompt(ctx, t, hit, fromQueue = false) {
  const { state } = ctx;
  const pc = { kind: t.id, posterId: hit.poster.id, productId: hit.productId ?? null, projectId: hit.projectId ?? null };
  pc.productName = state.products.find((p) => p.id === pc.productId)?.name ?? null;
  pc.projectName = state.projects.find((j) => j.id === pc.projectId)?.name ?? null;
  pc.rivalName = state.rival?.name ?? null;
  const texts = eraLines(state, t.text).map((x) => fill(state, x, pc)).filter(Boolean);
  if (!texts.length) return false;
  const msg = emitChat(ctx, { channel: t.channel, person: hit.poster, text: pick(ctx.rng, texts) });
  state.flags.promptSeq = (state.flags.promptSeq ?? 0) + 1;
  const id = `cp${state.flags.promptSeq}`;
  (state.flags.promptCtx ??= {})[id] = { ...pc, title: msg.text };
  state.chatPrompts.push({
    id, kind: t.id, size: null, chatId: msg.id, channel: t.channel, fromId: hit.poster.id, week: state.week,
    expiresWeek: state.week + B.chatPromptExpiryWeeks, shownWeek: null,
    options: t.options.map((o) => { const why = optionBlocker(state, o, pc.posterId); return { label: o.label, hint: fill(state, o.hint, pc) ?? o.hint, available: !why, reason: why, ...(o.opens ? { opens: o.opens } : {}) }; }),
    resolved: null,
    stage: null,
    subjectId: null,
  });
  state.flags.lastPromptWeek = state.week;
  if (!fromQueue) {
    state.flags[`pcd_${t.id}`] = state.week + t.cooldown;
    recent(state, t.id).push({ week: state.week, posterId: hit.poster.id });
  }
  ctx.emit({ type: 'chatPrompt', promptId: id, chatId: msg.id });
  return true;
}

// A line in the prompt's thread from someone still at the company; returns the chat id or null.
function threadLine(ctx, prompt, person, lines, pc) {
  if (!person || !ctx.state.staff.includes(person)) return null;
  const texts = eraLines(ctx.state, lines).map((x) => fill(ctx.state, x, pc)).filter(Boolean);
  if (!texts.length) return null;
  return emitChat(ctx, { channel: prompt.channel, person, text: pick(ctx.rng, texts), replyTo: prompt.chatId }).id;
}

// A prompt the player never saw closes with no effect and no line.
function resolve(ctx, prompt, choice) {
  if (choice === null && unseen(prompt)) {
    firstAskMissed(ctx.state, prompt.kind, ctx.state.flags.promptCtx?.[prompt.id]?.subjectId);
    prompt.resolved = { choice, week: ctx.state.week, replyId: null };
    delete ctx.state.flags.promptCtx?.[prompt.id];
    ctx.emit({ type: 'chatPromptResolved', promptId: prompt.id, choice });
    return;
  }
  noteFirstAskSeen(ctx.state, prompt.kind);
  if (!TEMPLATES[prompt.kind] && EVENTS[prompt.kind]) { resolveEvent(ctx, prompt, choice); return; }
  const { state } = ctx;
  const t = TEMPLATES[prompt.kind];
  const pc = state.flags.promptCtx?.[prompt.id] ?? { kind: prompt.kind, posterId: prompt.fromId };
  const poster = state.staff.find((p) => p.id === pc.posterId) ?? null;
  let replyId = null;
  if (choice === null) {
    const source = `prompt:${prompt.kind}`;
    const noted = noteDecision(state, { how: 'unanswered', subjectId: pc.posterId, title: askedAs(state, prompt, pc), choice: NO_ANSWER,
      on: [[t.ignored.effects, pc.posterId]], source });
    applyEffects(ctx, t.ignored.effects, pc.posterId, source);
    noted();
    threadLine(ctx, prompt, poster, t.ignored.line, pc);
  } else {
    const o = t.options[choice];
    applyOption(ctx, o, pc);
    replyId = threadLine(ctx, prompt, founderOf(state), o.reply, pc);
    threadLine(ctx, prompt, poster, o.answer, pc);
  }
  prompt.resolved = { choice, week: state.week, replyId };
  delete state.flags.promptCtx?.[prompt.id];
  ctx.emit({ type: 'chatPromptResolved', promptId: prompt.id, choice });
}

export function promptsSystem(outer) {
  if (!B.chatPromptsEnabled) return;
  const ctx = side(outer, 1);
  const { state } = ctx;
  state.chatPrompts ??= [];
  checkDeskPromise(ctx);
  for (const p of state.chatPrompts) if (!p.resolved && expiresByWeek(p) && state.week >= p.expiresWeek) resolve(ctx, p, null);
  state.chatPrompts = state.chatPrompts.filter((p) => !p.resolved || state.week - p.resolved.week < B.chatPromptsKept);
  const open = state.chatPrompts.filter((p) => !p.resolved);
  for (const p of open) {
    const t = TEMPLATES[p.kind];
    if (t) t.options.forEach((o, i) => { const why = optionBlocker(state, o, p.fromId); p.options[i].available = !why; p.options[i].reason = why; });
    else {
      const subjectId = state.flags.promptCtx?.[p.id]?.subjectId ?? null;
      EVENTS[p.kind].choices.forEach((c, i) => { const why = eventChoiceBlocker(state, c, subjectId); p.options[i].available = !why; p.options[i].reason = why; });
    }
  }
  if (state.week < B.chatPromptFromWeek) return;
  // With the ask queue on, the attention clock owns the spacing, so the open slot and the week gap do not apply.
  if (!askQueueOn()) {
    if (open.length >= B.chatPromptsOpen) return;
    if (state.week - (state.flags.lastPromptWeek ?? -Infinity) < B.chatPromptGapWeeks) return;
  }
  if (!chance(ctx.rng, promptChance())) return;
  openPrompt(ctx);
}

registerSystem('prompts', promptsSystem, 89);

// Under B.pacing.shownExpiry the presentation layer reports when the player sees a prompt or letter, so one
// without a shownWeek was never seen. It expires by weeks only until then; after that the presentation clock
// closes it with expireOpen.
export const unseen = (x) => !!B.pacing.shownExpiry && (x.shownWeek ?? null) === null;
export const expiresByWeek = (x) => !B.pacing.shownExpiry || unseen(x);

registerAction('promptShown', (outer, { promptId }) => {
  const prompt = (outer.state.chatPrompts ?? []).find((p) => p.id === promptId);
  if (!prompt) return { ok: false, reason: 'No such prompt' };
  prompt.shownWeek ??= outer.state.week;
  noteFirstAskSeen(outer.state, prompt.kind);
  return { ok: true };
});

registerAction('expireOpen', (outer, { kind, id }) => {
  const { state } = outer;
  if (!B.pacing.shownExpiry) return { ok: false, reason: 'Expiry is off' };
  if (kind === 'letter') return expireLetter(outer, id);
  const prompt = (state.chatPrompts ?? []).find((p) => p.id === id);
  if (!prompt) return { ok: false, reason: 'No such prompt' };
  if (prompt.resolved) return { ok: false, reason: 'Already answered' };
  resolve(side(outer, 1000 + Number(prompt.id.slice(2)) * 7 + 6), prompt, null);
  return { ok: true };
});

registerAction('answerPrompt', (outer, { promptId, choice }) => {
  const { state } = outer;
  const prompt = (state.chatPrompts ?? []).find((p) => p.id === promptId);
  if (!prompt) return { ok: false, reason: 'No such prompt' };
  if (prompt.resolved?.choice !== undefined && prompt.resolved?.choice !== null) return { ok: false, reason: 'Already answered' };
  if (prompt.resolved) return { ok: false, reason: 'That has gone quiet' };
  const t = TEMPLATES[prompt.kind];
  const ev = t ? null : EVENTS[prompt.kind];
  const count = t ? t.options.length : ev.choices.length;
  if (!Number.isInteger(choice) || choice < 0 || choice >= count) return { ok: false, reason: 'Invalid choice' };
  const why = t ? optionBlocker(state, t.options[choice], prompt.fromId)
    : eventChoiceBlocker(state, ev.choices[choice], state.flags.promptCtx?.[prompt.id]?.subjectId ?? null);
  if (why) return { ok: false, reason: why };
  resolve(side(outer, 1000 + Number(prompt.id.slice(2)) * 7 + choice), prompt, choice);
  return { ok: true };
});
