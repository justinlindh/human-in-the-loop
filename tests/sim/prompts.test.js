import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { promptsSystem, promptYearCap } from '../../src/sim/prompts.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { runBot } from '../../src/sim/bots.js';
import { B } from '../../src/sim/balance.js';
import { PROMPTS } from '../../src/data/prompts.js';
import { eraAllowsText } from '../../src/sim/eras.js';
import { EVENTS } from '../../src/data/events.js';
import { fireEvent, resolveSubjects } from '../../src/sim/events.js';
import { game, addStaff, addDesks, addProduct, pinPacing } from './helpers.js';

// The ask queue is off to check the sim's own limits on prompts: one open at a time, and a yearly cap on each.
pinPacing({ askQueue: false, askExpiry: false });

// These cases cover the prompt roll at its full rate; askRates' cut has its own test in pacing-rates.test.js.
let keepAskRates;
beforeEach(() => { keepAskRates = B.pacing.askRates; B.pacing.askRates = false; });
afterEach(() => { B.pacing.askRates = keepAskRates; });

const TRIGGERS = ['strain', 'incident', 'launch', 'rival', 'late', 'agents', 'newhire', 'coasting', 'support', 'lowcash', 'crowded', 'full', 'junior'];

// A settled company where only one thing is going on: someone is worn out.
function strained(seed = 1) {
  const s = game(seed);
  s.week = 40;
  addDesks(s, 6);
  for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  for (const p of s.staff) { p.mood = 'ok'; p.strain = 0; p.meaning = 60; }
  s.staff.find((p) => !p.founder).strain = 80;
  s.flags.lastPromptWeek = undefined;
  return s;
}
const weekOf = (s) => { const ctx = makeCtx(s); promptsSystem(ctx); return ctx.events; };
// Runs the prompts system until one opens (the open roll is a chance each week).
function openOne(s) {
  for (let i = 0; i < 40; i++) {
    const ev = weekOf(s);
    if (ev.some((e) => e.type === 'chatPrompt')) return ev;
    s.week++;
  }
  throw new Error('no prompt opened');
}

describe('issue #16: Yak reply prompts', () => {
  it('templates have 2 or 3 options with hints, replies and answers, a known trigger, and fit their eras', () => {
    const classic = { era: { id: 'classic' } };
    for (const t of PROMPTS) {
      expect(TRIGGERS, t.id).toContain(t.on);
      expect(t.options.length, t.id).toBeGreaterThanOrEqual(2);
      expect(t.options.length, t.id).toBeLessThanOrEqual(3);
      expect(t.text.length, t.id).toBeGreaterThanOrEqual(2);
      for (const o of t.options) {
        expect(o.hint && o.reply.length && o.answer.length, `${t.id}: ${o.label}`).toBeTruthy();
        expect(o.effects || o.productEffects, `${t.id}: ${o.label}`).toBeTruthy();
      }
      expect(t.ignored.line.length, t.id).toBeGreaterThanOrEqual(1);
      const all = [...t.text, ...t.options.flatMap((o) => [o.label, o.hint, ...o.reply, ...o.answer]), ...t.ignored.line];
      for (const line of all) {
        expect(line, t.id).not.toMatch(/startup/i);
        expect(line.replace(/\{(product|project|rival)\}/g, ''), t.id).not.toMatch(/[{}]/);
      }
      if (!t.eras) for (const line of all) expect(eraAllowsText(classic, line), `${t.id}: ${line}`).toBe(true);
    }
  });

  it('at the calmer pace somebody asks what the work is for before the office sends them home', () => {
    const keep = B.pace.enabled;
    const asks = (on, over) => {
      B.pace.enabled = on;
      const s = strained(1);
      for (const p of s.staff) p.strain = 0;
      const who = s.staff.filter((p) => !p.founder)[2];
      Object.assign(who, over);
      for (let i = 0; i < 40; i++, s.week++) weekOf(s);
      const asked = s.flags.promptHistory?.coasting_check ?? [];
      for (const h of asked) expect(h.posterId).toBe(who.id);
      return asked.length > 0;
    };
    try {
      const { speaksUpBelow } = B.pace.chores;
      expect([asks(true, { meaning: speaksUpBelow - 1 }), asks(false, { meaning: speaksUpBelow - 1 })]).toEqual([true, false]);
      expect([asks(true, { meaning: speaksUpBelow }), asks(false, { meaning: speaksUpBelow })]).toEqual([false, false]);
      const coasting = { meaning: 30, mood: 'coasting' };
      expect([asks(true, coasting), asks(false, coasting)]).toEqual([true, true]);
      expect(asks(true, { meaning: 30, mood: 'away' })).toBe(false);
    } finally { B.pace.enabled = keep; }
  });

  it('a worn-out teammate posts a prompt with the contract shape, one at a time', () => {
    const s = strained(1);
    const ev = openOne(s);
    const chat = ev.find((e) => e.type === 'chat');
    const opened = ev.find((e) => e.type === 'chatPrompt');
    expect(ev.indexOf(chat)).toBeLessThan(ev.indexOf(opened));
    const p = s.chatPrompts[0];
    expect(p).toMatchObject({ id: expect.stringMatching(/^cp\d+$/), kind: 'strain_vent', chatId: chat.id, channel: 'general', fromId: chat.fromId, week: s.week,
      expiresWeek: s.week + B.chatPromptExpiryWeeks, resolved: null });
    expect(opened).toEqual({ type: 'chatPrompt', promptId: p.id, chatId: chat.id });
    expect(s.chatLog.some((m) => m.id === p.chatId)).toBe(true);
    for (const o of p.options) expect(o).toEqual({ label: expect.any(String), hint: expect.any(String), available: true, reason: null });
    for (let i = 0; i < 10; i++) { s.week++; weekOf(s); }
    expect(s.chatPrompts.filter((x) => !x.resolved).length).toBeLessThanOrEqual(B.chatPromptsOpen);
    expect(JSON.parse(JSON.stringify(s.chatPrompts))).toEqual(s.chatPrompts);
  });

  it('answering applies the reply\'s effects, and the founder and the poster reply in the thread', () => {
    const s = strained(2);
    openOne(s);
    const p = s.chatPrompts[0];
    const poster = s.staff.find((x) => x.id === p.fromId);
    const res = dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: 0 });
    expect(res.ok).toBe(true);
    expect(poster.strain).toBe(80 - B.prompts.restStrain);
    expect(p.resolved).toEqual({ choice: 0, week: s.week, replyId: expect.any(String) });
    const thread = res.events.filter((e) => e.type === 'chat' && e.replyTo === p.chatId);
    const founder = thread.find((e) => e.id === p.resolved.replyId);
    expect(s.staff.find((x) => x.id === founder.fromId).founder).toBe(true);
    expect(thread.some((e) => e.fromId === poster.id)).toBe(true);
    expect(res.events.find((e) => e.type === 'chatPromptResolved')).toEqual({ type: 'chatPromptResolved', promptId: p.id, choice: 0 });
    expect(dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: 1 }).reason).toBe('Already answered');
    expect(dispatch(s, { type: 'answerPrompt', promptId: 'cp999', choice: 0 }).reason).toBe('No such prompt');
  });

  it('never draws from the game\'s random stream, so prompts cannot reshuffle a seeded game', () => {
    const s = strained(8);
    for (let i = 0; i < 40 && !s.chatPrompts.length; i++) {
      const rng = s.rng.s;
      weekOf(s);
      expect(s.rng.s).toBe(rng);
      s.week++;
    }
    const p = s.chatPrompts[0];
    const rng = s.rng.s;
    dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: 1 });
    expect(s.rng.s).toBe(rng);
  });

  it('the prompted post carries the prompt\'s chatId as its chat event id', () => {
    const s = strained(11);
    const ev = openOne(s);
    const p = s.chatPrompts[0];
    const post = ev.find((e) => e.type === 'chat' && e.id === p.chatId);
    expect(post).toBeTruthy();
    expect(post.fromId).toBe(p.fromId);
    expect(post.channel).toBe(p.channel);
  });

  it('answering, even while the game is paused, returns the resolution and the founder\'s reply from the dispatch itself', () => {
    const s = strained(9);
    openOne(s);
    const p = s.chatPrompts[0];
    const res = dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: 0 });
    const types = res.events.map((e) => e.type);
    expect(types).toContain('chatPromptResolved');
    expect(res.events.some((e) => e.type === 'chat' && e.id === p.resolved.replyId && e.replyTo === p.chatId)).toBe(true);
  });

  it('switched off, prompts never open', () => {
    const s = strained(10);
    B.chatPromptsEnabled = false;
    try {
      for (let i = 0; i < 30; i++) { weekOf(s); s.week++; }
    } finally {
      B.chatPromptsEnabled = true;
    }
    expect(s.chatPrompts).toEqual([]);
  });

  it('rejects an invalid choice without resolving', () => {
    const s = strained(3);
    openOne(s);
    const p = s.chatPrompts[0];
    for (const choice of [-1, 5, 0.5, '0', null]) expect(dispatch(s, { type: 'answerPrompt', promptId: p.id, choice }).reason).toBe('Invalid choice');
    expect(p.resolved).toBe(null);
  });

  it('a prompt nobody saw goes quiet at expiresWeek with no consequence, then leaves after a few weeks', () => {
    const s = strained(4);
    openOne(s);
    const p = s.chatPrompts[0];
    const poster = s.staff.find((x) => x.id === p.fromId);
    const meaning = poster.meaning;
    s.week = p.expiresWeek - 1;
    expect(weekOf(s).some((e) => e.type === 'chatPromptResolved')).toBe(false);
    s.week = p.expiresWeek;
    const ev = weekOf(s);
    expect(ev.find((e) => e.type === 'chatPromptResolved')).toEqual({ type: 'chatPromptResolved', promptId: p.id, choice: null });
    expect(p.resolved).toEqual({ choice: null, week: p.expiresWeek, replyId: null });
    expect(poster.meaning).toBe(meaning);
    expect(dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: 0 }).reason).toBe('That has gone quiet');
    s.week = p.expiresWeek + B.chatPromptsKept;
    weekOf(s);
    expect(s.chatPrompts.some((x) => x.id === p.id)).toBe(false);
  });

  it('one they saw and left takes its ignored consequence when the clock closes it', () => {
    const s = strained(4);
    openOne(s);
    const p = s.chatPrompts[0];
    const poster = s.staff.find((x) => x.id === p.fromId);
    const meaning = poster.meaning;
    dispatch(s, { type: 'promptShown', promptId: p.id });
    dispatch(s, { type: 'expireOpen', kind: 'prompt', id: p.id });
    expect(p.resolved.choice).toBeNull();
    expect(poster.meaning).toBeLessThan(meaning);
  });

  it('a launch prompt names the product, and its hype reply lands on that product', () => {
    const s = strained(5);
    for (const p of s.staff) p.strain = 0;
    addStaff(s, 'marketer', 'mid', { hiredWeek: 0 });
    const product = addProduct(s, { name: 'Inboxer' });
    let ev = [];
    for (let i = 0; i < 40 && !s.chatPrompts.length; i++) {
      const ctx = makeCtx(s);
      ctx.events.push({ type: 'launch', productId: product.id });
      promptsSystem(ctx);
      ev = ctx.events;
      s.week++;
    }
    const p = s.chatPrompts[0];
    expect(p.kind).toBe('launch_hype');
    expect(ev.find((e) => e.type === 'chat').text).toContain('Inboxer');
    const hype = product.hype;
    dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: 0 });
    expect(product.hype).toBe(Math.min(100, hype + B.prompts.launchHype));
  });

  it('prompts survive a save and load; saves without them load with none', () => {
    const s = strained(6);
    openOne(s);
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    saveGame(s, storage);
    expect(loadGame(storage).state.chatPrompts).toEqual(s.chatPrompts);
    const old = strained(7);
    delete old.chatPrompts;
    saveGame(old, storage);
    expect(loadGame(storage).state.chatPrompts).toEqual([]);
  });

  // Spaced by the per-template caps of #1568: roughly one prompt every five to seven weeks.
  it('a long run opens prompts every few weeks, never more than one at a time', () => {
    let opened = 0;
    let worst = 0;
    const r = runBot('balanced', 3, 520, { onWeek: (s, ev) => {
      opened += ev.filter((e) => e.type === 'chatPrompt').length;
      worst = Math.max(worst, s.chatPrompts.filter((p) => !p.resolved).length);
    } });
    expect(worst).toBeLessThanOrEqual(B.chatPromptsOpen);
    expect(r.weeks / opened).toBeLessThan(8);
    expect(r.weeks / opened).toBeGreaterThan(1);
  });
});

describe('issue #1568: the same prompt does not keep coming back', () => {
  it('a trigger that stays true asks the same person once, not every cooldown', () => {
    const s = strained(4);
    const keep = B.chatPromptChance;
    B.chatPromptChance = 1;
    const asked = [];
    try {
      for (let i = 0; i < 104; i++) {
        for (const e of weekOf(s)) if (e.type === 'chatPrompt') asked.push(s.chatPrompts.find((p) => p.id === e.promptId));
        for (const p of s.chatPrompts) if (!p.resolved) dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: 1 });
        s.staff.find((p) => !p.founder).strain = 80;
        s.week++;
      }
    } finally { B.chatPromptChance = keep; }
    const vents = asked.filter((p) => p.kind === 'strain_vent');
    expect(vents.length).toBeGreaterThan(0);
    for (let i = 1; i < vents.length; i++) expect(vents[i].week - vents[i - 1].week).toBeGreaterThanOrEqual(B.prompts.samePosterWeeks);
  });

  it('over a long game no template opens more than its yearly cap in any year, nor twice from one poster within the gap', () => {
    for (const bot of ['balanced', 'recklessHumans', 'automateAll']) {
      const opened = [];
      runBot(bot, 6, 780, { onWeek: (s, ev) => {
        for (const e of ev) if (e.type === 'chatPrompt') { const p = s.chatPrompts.find((x) => x.id === e.promptId); opened.push({ kind: p.kind, week: p.week, from: p.fromId }); }
      } });
      expect(opened.length, bot).toBeGreaterThan(5);
      for (const a of opened) {
        const year = opened.filter((b) => b.kind === a.kind && b.week >= a.week && b.week < a.week + 52);
        expect(year.length, `${bot} ${a.kind} from week ${a.week}`).toBeLessThanOrEqual(promptYearCap(a.kind));
        const again = opened.filter((b) => b.kind === a.kind && b.from === a.from && b.week > a.week && b.week < a.week + B.prompts.samePosterWeeks);
        if (a.from) expect(again, `${bot} ${a.kind} ${a.from}`).toEqual([]);
      }
    }
  });
});

describe('issue #911: prompt lines never contradict the rules', () => {
  const lines = (t) => [...t.text, ...t.options.flatMap((o) => [...(o.reply ?? []), ...(o.answer ?? [])]), ...(t.ignored?.line ?? [])];

  it('a full office is cramped, never deskless: every hire has a desk', () => {
    const squeeze = PROMPTS.find((t) => t.id === 'desk_squeeze');
    expect(squeeze.on).toBe('crowded');
    for (const line of PROMPTS.flatMap(lines)) expect(line).not.toMatch(/beanbag|without a desk|working from|sharing a desk|live (in|there)|a desk now/i);
  });
});

describe('issue #929: a full office asks for a desk, and a promised desk is remembered', () => {
  // Every desk taken; only the prompt under test may open.
  function crowded(seed, { room = true } = {}) {
    const s = game(seed);
    s.week = 40;
    s.office.placed = s.office.placed.filter((p) => p.itemId !== 'desk');
    if (room) addDesks(s, 4);
    else for (;;) { try { addDesks(s, 1); } catch { break; } }
    const desks = s.office.placed.filter((p) => p.itemId === 'desk').length;
    while (s.staff.length < desks) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
    for (const p of s.staff) { p.mood = 'ok'; p.strain = 0; p.meaning = 60; p.hiredWeek = 0; }
    s.flags.lastPromptWeek = undefined;
    for (const t of PROMPTS) if (!['desk_squeeze', 'office_full'].includes(t.id)) s.flags[`pcd_${t.id}`] = 999;
    return s;
  }
  const opened = (s) => { openOne(s); return s.chatPrompts.at(-1); };
  const answer = (s, prompt, choice) => dispatch(s, { type: 'answerPrompt', promptId: prompt.id, choice });
  const poster = (s, prompt) => s.staff.find((p) => p.id === prompt.fromId);

  it('with floor for another desk it asks for a desk, and the desk option opens desk placement', () => {
    const s = crowded(40);
    const p = opened(s);
    expect(p.kind).toBe('desk_squeeze');
    expect(p.options[0].opens).toEqual({ panel: 'office', arg: 'desk' });
    expect(p.options[1].opens).toBeUndefined();
  });

  it('with no floor left it nudges toward a bigger office instead', () => {
    const s = crowded(41, { room: false });
    const p = opened(s);
    expect(p.kind).toBe('office_full');
    expect(p.options[0].opens).toEqual({ panel: 'office' });
  });

  it('never suggests a bigger office when there is none: the last stage with every expansion bought', async () => {
    const { OFFICE_STAGES } = await import('../../src/data/office.js');
    const last = OFFICE_STAGES.length - 1;
    const cap = B.hqDeskCap;
    B.hqDeskCap = 0;
    try {
      const atTop = (expansion) => {
        const s = crowded(44, { room: false });
        s.flags.pcd_desk_squeeze = 999;
        s.officeStage = last;
        s.office.expansion = expansion;
        for (let i = 0; i < 40 && !s.chatPrompts.some((p) => p.kind === 'office_full'); i++) { weekOf(s); s.week++; }
        return s.chatPrompts.some((p) => p.kind === 'office_full');
      };
      expect(atTop(0)).toBe(true);
      expect(atTop((OFFICE_STAGES[last].expansions ?? []).length)).toBe(false);
    } finally { B.hqDeskCap = cap; }
  });

  it('a desk added within the promise keeps it: a thanks, and no meaning lost', () => {
    const s = crowded(42);
    const p = opened(s);
    answer(s, p, 0);
    const who = poster(s, p);
    expect(s.flags.deskPromise).toMatchObject({ staffId: who.id, week: s.week });
    const before = who.meaning;
    addDesks(s, 1);
    s.week += 1;
    const ev = weekOf(s);
    expect(s.flags.deskPromise).toBeUndefined();
    expect(ev.some((e) => e.type === 'chat' && e.fromId === who.id)).toBe(true);
    expect(who.meaning).toBe(before);
  });

  it('a desk that never comes costs the poster more than "Not now" does', () => {
    const s = crowded(43);
    const p = opened(s);
    answer(s, p, 0);
    const who = poster(s, p);
    const before = who.meaning;
    for (let i = 0; i < B.deskPromiseWeeks; i++) { s.week += 1; weekOf(s); }
    expect(s.flags.deskPromise).toBeUndefined();
    expect(before - who.meaning).toBe(B.deskPromiseBroken);
    const notNow = PROMPTS.find((t) => t.id === 'desk_squeeze').options[1].effects.meaning;
    expect(B.deskPromiseBroken).toBeGreaterThan(-notNow);
  });
});

describe('interruption cut 2: low-stakes events arrive as Yak prompts', () => {
  // vendor_new_version and app_store_rejection go to the inbox while it is on; these tests cover the Yak path.
  let mail;
  beforeEach(() => { mail = B.mail.enabled; B.mail.enabled = false; });
  afterEach(() => { B.mail.enabled = mail; });
  const YAK = ['coffee_wanted', 'coffee_wanted_corner', 'pet_request', 'vendor_new_version', 'senior_side_project', 'app_store_rejection'];

  it('the six are marked, with an ignore choice that exists', () => {
    const marked = Object.values(EVENTS).filter((e) => e.yak).map((e) => e.id).sort();
    expect(marked).toEqual([...YAK].sort());
    for (const id of YAK) {
      const { ignore } = EVENTS[id].yak;
      expect(ignore === null || (Number.isInteger(ignore) && ignore < EVENTS[id].choices.length), id).toBe(true);
    }
  });

  it('when the event roll picks one, it arrives as a prompt instead of a popup; with prompts off it is a popup again', () => {
    const s = strained(20);
    for (const p of s.staff) p.strain = 0;
    s.week = 200;
    const ctx = makeCtx(s);
    expect(fireEvent(ctx, EVENTS.vendor_new_version, null)).toBe(true);
    expect(s.pendingDecision).toBe(null);
    expect(s.chatPrompts).toHaveLength(1);
    expect(ctx.events.map((e) => e.type)).toContain('chatPrompt');
    // With a prompt already open, the event waits instead of stacking a second one.
    const cd = s.flags.cd_senior_side_project;
    expect(fireEvent(makeCtx(s), EVENTS.senior_side_project, s.staff.find((p) => !p.founder).id)).toBe(false);
    expect(s.flags.cd_senior_side_project).toBe(cd);
    const t = strained(20);
    B.chatPromptsEnabled = false;
    try {
      fireEvent(makeCtx(t), EVENTS.vendor_new_version, null);
    } finally {
      B.chatPromptsEnabled = true;
    }
    expect(t.pendingDecision?.eventId).toBe('vendor_new_version');
  });

  // Opens one specific event's prompt the way the weekly event roll would when it picks that event.
  function eventPrompt(s, id) {
    const ev = EVENTS[id];
    if (!s.products.some((p) => !p.killed)) addProduct(s, { name: 'Inboxer' });
    const subjects = resolveSubjects(s, ev);
    const ctx = makeCtx(s);
    expect(fireEvent(ctx, ev, subjects.length ? subjects[0].id : null), id).toBe(true);
    return ctx.events;
  }

  it('officebot posts the event; answering applies that choice, with the founder replying and the outcome in the thread', () => {
    const s = strained(21);
    for (const p of s.staff) p.strain = 0;
    s.cash = 50000;
    const ev = eventPrompt(s, 'vendor_new_version');
    const p = s.chatPrompts[0];
    expect(p).toMatchObject({ kind: 'vendor_new_version', fromId: null, channel: 'general' });
    expect(ev.find((e) => e.id === p.chatId)).toMatchObject({ from: '@officebot', fromId: null });
    expect(p.options.map((o) => o.label)).toEqual(EVENTS.vendor_new_version.choices.map((c) => c.label));
    const res = dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: 0 });
    expect(res.ok).toBe(true);
    expect(s.cash).toBe(50000 + EVENTS.vendor_new_version.choices[0].effects.cash);
    const thread = res.events.filter((e) => e.type === 'chat' && e.replyTo === p.chatId);
    expect(s.staff.find((x) => x.id === thread[0].fromId).founder).toBe(true);
    expect(thread.at(-1)).toMatchObject({ from: '@officebot', text: EVENTS.vendor_new_version.choices[0].outcome });
  });

  it('seen and left unanswered, the ignore choice happens, props and all', () => {
    const s = strained(22);
    for (const p of s.staff) p.strain = 0;
    s.week = 60;
    eventPrompt(s, 'coffee_wanted');
    const p = s.chatPrompts[0];
    dispatch(s, { type: 'promptShown', promptId: p.id });
    dispatch(s, { type: 'expireOpen', kind: 'prompt', id: p.id });
    expect(p.resolved).toEqual({ choice: null, week: s.week, replyId: null });
    expect((s.office.props ?? []).some((x) => x.prop === 'french_press')).toBe(true);
  });

  it('a choice with a requirement shows why it is greyed out, and the pet request still brings a dog', () => {
    const s = strained(23);
    for (const p of s.staff) p.strain = 0;
    s.cash = 0;
    s.week = 60;
    eventPrompt(s, 'coffee_wanted');
    expect(s.chatPrompts[0].options[0]).toMatchObject({ available: false, reason: expect.any(String) });
    const t = strained(24);
    for (const p of t.staff) p.strain = 0;
    t.week = 60;
    eventPrompt(t, 'pet_request');
    const pets = (t.pets ?? []).length;
    dispatch(t, { type: 'answerPrompt', promptId: t.chatPrompts[0].id, choice: 0 });
    expect(t.pets.length).toBe(pets + 1);
  });

  it('a prompt from a staged event carries its stage while open; template prompts have none', () => {
    const s = strained(25);
    for (const p of s.staff) p.strain = 0;
    s.week = 60;
    eventPrompt(s, 'coffee_wanted');
    expect(s.chatPrompts[0].stage).toMatchObject({ prop: 'french_press', anchor: 'kitchen', x: expect.any(Number), y: expect.any(Number) });
    expect(s.chatPrompts[0].subjectId).toBe(null);
    const t = strained(26);
    openOne(t);
    expect(t.chatPrompts[0].stage).toBe(null);
    expect(t.chatPrompts[0].subjectId).toBe(null);
  });

  it('every default is the mildest choice: an unanswered dog request keeps the dog at home', () => {
    const s = strained(27);
    for (const p of s.staff) p.strain = 0;
    s.week = 60;
    eventPrompt(s, 'pet_request');
    const p = s.chatPrompts[0];
    expect(p.subjectId).toBe(s.flags.promptCtx[p.id].subjectId);
    expect(p.subjectId).toBeTruthy();
    const pets = (s.pets ?? []).length;
    s.week = p.expiresWeek;
    weekOf(s);
    expect(p.resolved.choice).toBe(null);
    expect((s.pets ?? []).length).toBe(pets);
    expect(EVENTS.pet_request.choices[EVENTS.pet_request.yak.ignore].label).toBe('Not in the office');
    // A prompt nobody saw never grants an item or a pet.
    for (const e of Object.values(EVENTS).filter((x) => x.yak && x.yak.ignore !== null)) {
      const c = e.choices[e.yak.ignore];
      expect(!c.grant && !c.effects?.adoptPet && !c.effects?.buyItem && !c.effects?.upgradeItem, e.id).toBe(true);
    }
  });
});
