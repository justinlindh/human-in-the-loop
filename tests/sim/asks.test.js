import { describe, it, expect, beforeEach, afterEach, onTestFinished } from 'vitest';
import { createGame, dispatch } from '../../src/sim/index.js';
import { promptsSystem } from '../../src/sim/prompts.js';
import { PROMPTS } from '../../src/data/prompts.js';
import { makeCtx } from '../../src/sim/registry.js';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { EVENT_MAIL, MAIL_TEMPLATES } from '../../src/data/mail.js';
import { raiseDecision, fireEvent } from '../../src/sim/events.js';
import { defaultChoiceOf, opensEarly, queueTemplateLetter } from '../../src/sim/asks.js';
import { botAsks, runBot } from '../../src/sim/bots.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addDesks, addProduct, expectFail } from './helpers.js';

function company(seed = 1) {
  const s = game(seed);
  s.week = 60;
  addDesks(s, 6);
  for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  for (const p of s.staff) { p.mood = 'ok'; p.strain = 0; p.meaning = 60; }
  addProduct(s, { name: 'Ledgerly', customers: 300, mrr: 6000 });
  return s;
}
const raise = (s, id, subjectId = null) => { const ctx = makeCtx(s); const ok = raiseDecision(ctx, id, subjectId); return { ok, events: ctx.events }; };
const fire = (s, id, subjectId = null) => { const ctx = makeCtx(s); const ok = fireEvent(ctx, EVENTS[id], subjectId); return { ok, events: ctx.events }; };

let keep;
beforeEach(() => { keep = { ...B.pacing }; });
afterEach(() => { Object.assign(B.pacing, keep); });

describe('issue #1646: the ask queue', () => {
  it('every pacing switch but small decisions and the first test is on, with the attention clock in real seconds', () => {
    const { smallDecisions, firstTest, ...on } = B.pacing;
    expect([smallDecisions, firstTest]).toEqual([false, false]);
    expect(on).toEqual({ askQueue: true, askExpiry: true, shownExpiry: true, askRates: true, letterMail: true, quietEvents: true, droughtRule: true });
    expect(B.attention).toEqual({ gap: 90, gapFast: 150, launchGap: 90, launchGapFast: 150, quiet: 45, expiry: 180, momentWindow: 300, momentCap: 25,
      watchWindow: 600, watchStretch: 180, yakGap: 20, botGapWeeks: 11, botExpiryWeeks: 22, staleWeeks: 52, queueCap: 3, openExpiry: 120,
      drought: 240, botDroughtWeeks: 30, emergencyGapShare: 0.5, followUpGap: 5,
      panelBreath: 5, panelBreathEmergency: 3, bigWaitCap: 150 });
  });

  it('above 1x, asks and launch cards wait longer than at 1x', () => {
    expect(B.attention.gapFast).toBeGreaterThan(B.attention.gap);
    expect(B.attention.launchGapFast).toBeGreaterThan(B.attention.launchGap);
  });

  it('off: a decision opens as it always has and the queue stays empty', () => {
    B.pacing.askQueue = false;
    const s = company();
    expect(raise(s, 'team_offsite').ok).toBe(true);
    expect(s.pendingDecision.eventId).toBe('team_offsite');
    expect(s.asks).toEqual([]);
  });

  it('off: a whole bot game never touches the queue', () => {
    B.pacing.askQueue = false;
    const r = runBot('balanced', 3, 300, { onWeek: (s, events) => { expect(events.some((e) => e.type === 'askQueued')).toBe(false); } });
    expect(r.state.asks).toEqual([]);
  });

  it('on: a decision waits as a candidate, an incident as an emergency ahead of it, and presentAsk opens them in that order', () => {
    B.pacing.askQueue = true;
    const s = company();
    const a = raise(s, 'team_offsite');
    expect(a.ok).toBe(true);
    expect(s.pendingDecision).toBeNull();
    expect(a.events).toContainEqual({ type: 'askQueued', askId: s.asks[0].id, kind: 'decision', priority: 'normal' });
    raise(s, 'agent_db_wipe');
    expect(s.asks.map((x) => [x.kind, x.priority])).toEqual([['decision', 'normal'], ['decision', 'emergency']]);
    for (const x of s.asks) expect(Object.keys(x).sort()).toEqual(['attackId', 'defaultChoice', 'expiresWeek', 'id', 'kind', 'priority', 'ref', 'rush', 'week']);
    expect(dispatch(s, { type: 'presentAsk' }).ok).toBe(true);
    expect(s.pendingDecision.eventId).toBe('agent_db_wipe');
    expectFail(expect, dispatch, s, { type: 'presentAsk' }, 'Finish the open decision first');
    expectFail(expect, dispatch, s, { type: 'presentAsk', askId: 'nope' }, 'No such ask');
    s.pendingDecision = null;
    dispatch(s, { type: 'presentAsk' });
    expect(s.pendingDecision.eventId).toBe('team_offsite');
    s.pendingDecision = null;
    expectFail(expect, dispatch, s, { type: 'presentAsk' }, 'No asks waiting');
  });

  it('on: a Yak event and a letter event wait as low-priority candidates and open as a prompt and a mail', () => {
    B.pacing.askQueue = true;
    B.pacing.letterMail = false;
    const s = company();
    s.chatPrompts = [{ id: 'x', resolved: null }];
    s.mail = [{ id: 'm', options: [{}], resolved: null }, { id: 'n', options: [{}], resolved: null }];
    expect(fire(s, 'pet_request').ok).toBe(true);
    expect(fire(s, 'vendor_new_version').ok).toBe(true);
    expect(s.asks.map((x) => [x.kind, x.priority, x.defaultChoice])).toEqual([['prompt', 'low', 1], ['letter', 'low', 1]]);
    s.chatPrompts = [];
    s.mail = [];
    dispatch(s, { type: 'presentAsk' });
    expect(s.chatPrompts.at(-1).kind).toBe('pet_request');
    dispatch(s, { type: 'presentAsk' });
    expect(s.mail[0].kind).toBe('vendor_new_version');
  });

  it('presentAsk emits askPresented naming the mail or prompt it opened, and nothing when it opened nothing', () => {
    B.pacing.askQueue = true;
    B.pacing.letterMail = false;
    const s = company();
    s.chatPrompts = [{ id: 'x', resolved: null }];
    s.mail = [{ id: 'm', options: [{}], resolved: null }, { id: 'n', options: [{}], resolved: null }];
    fire(s, 'pet_request');
    fire(s, 'vendor_new_version');
    raise(s, 'team_offsite');
    s.chatPrompts = [];
    s.mail = [];
    const presented = (r) => r.events.filter((e) => e.type === 'askPresented');
    const unmarked = { attackId: null, rush: false };
    const [prompt, letter, decision] = s.asks.map((a) => a.id);
    let r = dispatch(s, { type: 'presentAsk', askId: prompt });
    expect(presented(r)).toEqual([{ type: 'askPresented', askId: prompt, kind: 'prompt', priority: 'low', mailId: null, promptId: s.chatPrompts.at(-1).id, ...unmarked }]);
    r = dispatch(s, { type: 'presentAsk', askId: letter });
    expect(presented(r)).toEqual([{ type: 'askPresented', askId: letter, kind: 'letter', priority: 'low', mailId: s.mail[0].id, promptId: null, ...unmarked }]);
    r = dispatch(s, { type: 'presentAsk', askId: decision });
    expect(presented(r)).toEqual([{ type: 'askPresented', askId: decision, kind: 'decision', priority: 'normal', mailId: null, promptId: null, ...unmarked }]);
    s.pendingDecision = null;
    // A candidate whose subject has gone opens nothing and says nothing.
    s.asks = [{ id: 'ask99', kind: 'decision', priority: 'normal', week: s.week, expiresWeek: null, defaultChoice: null, ref: { eventId: 'no_such_event', subjectId: null } }];
    r = dispatch(s, { type: 'presentAsk' });
    expect(r.opened).toBe(false);
    expect(presented(r)).toEqual([]);
  });

  it('with askExpiry off, expireAsk refuses and the queue has no cap', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = false;
    const s = company();
    for (const id of ['team_offsite', 'open_plan_office', 'remote_debate', 'pivot_pitch', 'hackathon_week']) raise(s, id);
    expect(s.asks).toHaveLength(5);
    expectFail(expect, dispatch, s, { type: 'expireAsk', askId: s.asks[0].id }, 'Expiry is off');
  });

  it('an event or letter marked emergency in its data is an emergency; a legal letter without the mark is not', () => {
    B.pacing.askQueue = true;
    const s = company();
    raise(s, 'bridge_loan');
    raise(s, 'hearing_summons');
    fire(s, 'app_store_rejection');
    expect(s.asks.map((x) => [x.ref.eventId, x.kind, x.priority, x.expiresWeek === null])).toEqual([
      ['bridge_loan', 'decision', 'emergency', true], ['hearing_summons', 'decision', 'emergency', true],
      ['app_store_rejection', 'letter', 'low', false]]);
    const flagged = Object.keys(EVENTS).filter((id) => EVENTS[id].emergency);
    expect(flagged.sort()).toEqual(['bridge_loan', 'hearing_summons']);
    expect(Object.keys(EVENT_MAIL).filter((id) => EVENT_MAIL[id].emergency)).toEqual([]);
    expect(MAIL_TEMPLATES.filter((t) => t.emergency).map((t) => t.id)).toEqual([]);
  });

  it('a mail template marked emergency queues as an emergency letter', () => {
    B.pacing.askQueue = true;
    const s = company();
    const ctx = makeCtx(s);
    expect(queueTemplateLetter(ctx, 'some_template', {}, true).priority).toBe('emergency');
    expect(queueTemplateLetter(ctx, 'some_template', {}, false).priority).toBe('low');
  });

  it('expireAsk lets an ask go without a word; an emergency never expires', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    raise(s, 'senior_grumble', s.staff[1].id);
    raise(s, 'agent_db_wipe');
    const [normal, emergency] = s.asks;
    expect(normal.defaultChoice).toBe(defaultChoiceOf(EVENTS.senior_grumble));
    const chat = s.chatLog.length;
    const res = dispatch(s, { type: 'expireAsk', askId: normal.id });
    expect(res.ok).toBe(true);
    expect(res.events).toContainEqual({ type: 'askExpired', askId: normal.id, kind: 'decision' });
    expect(s.chatLog.length).toBe(chat);
    expect(s.asks.map((x) => x.id)).toEqual([emergency.id]);
    expectFail(expect, dispatch, s, { type: 'expireAsk', askId: emergency.id }, 'Emergencies never expire');
    expectFail(expect, dispatch, s, { type: 'expireAsk', askId: 'nope' }, 'No such ask');
  });

  it('a candidate left past its expiresWeek is dropped silently, with no default; an emergency never goes stale', () => {
    B.pacing.askQueue = true;
    const s = company();
    raise(s, 'senior_grumble', s.staff[1].id);
    raise(s, 'agent_db_wipe');
    expect(s.asks.map((x) => x.expiresWeek)).toEqual([s.week + B.attention.staleWeeks, null]);
    const meaning = s.staff[1].meaning, chat = s.chatLog.length;
    s.week += B.attention.staleWeeks;
    dispatch(s, { type: 'presentAsk' });
    expect(s.pendingDecision.eventId).toBe('agent_db_wipe');
    expect(s.asks).toEqual([]);
    expect(s.staff[1].meaning).toBe(meaning);
    expect(s.chatLog.slice(chat).some((m) => /sorted itself|default|left on read/.test(m.text))).toBe(false);
  });

  it('a default is the event\'s own, else the one picked for it, else its no-effect choice, and never a guess', () => {
    expect(defaultChoiceOf({ id: 'x', choices: [{ effects: { cash: 1 } }, { effects: {} }] })).toBe(1);
    expect(defaultChoiceOf({ id: 'x', defaultChoice: 0, choices: [{ effects: { cash: 1 } }, { effects: {} }] })).toBe(0);
    expect(defaultChoiceOf({ id: 'x', choices: [{ effects: { cash: 1 } }, { effects: { cash: 2 } }] })).toBeNull();
    expect(defaultChoiceOf(EVENTS.senior_grumble)).not.toBe(2);
  });

  it('every decision that can expire has a default that exists', () => {
    const missing = [];
    for (const ev of Object.values(EVENTS)) {
      if (!ev.choices || ['incident', 'cyber'].includes(ev.kind)) continue;
      const d = defaultChoiceOf(ev);
      if (d === null || !ev.choices[d]) missing.push(ev.id);
    }
    // The funding card opens outside the queue and stays until it is answered.
    expect(missing).toEqual(['founding_funding']);
  });

  it('presents by priority, then age, and with expiry on a fourth waiting ask lets the least pressing, oldest one go', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    fire(s, 'pet_request');
    raise(s, 'team_offsite');
    raise(s, 'agent_db_wipe');
    raise(s, 'open_plan_office');
    expect(s.asks.map((x) => x.ref.eventId)).toEqual(['pet_request', 'team_offsite', 'agent_db_wipe', 'open_plan_office']);
    const chat = s.chatLog.length;
    const ev = makeCtx(s);
    raiseDecision(ev, 'remote_debate');
    expect(ev.events).toContainEqual(expect.objectContaining({ type: 'askExpired', kind: 'prompt' }));
    expect(s.chatLog.length).toBe(chat);
    expect(s.asks.map((x) => x.ref.eventId)).toEqual(['team_offsite', 'agent_db_wipe', 'open_plan_office', 'remote_debate']);
    const order = [];
    while (s.asks.length) { dispatch(s, { type: 'presentAsk' }); order.push(s.pendingDecision.eventId); s.pendingDecision = null; }
    expect(order).toEqual(['agent_db_wipe', 'team_offsite', 'open_plan_office', 'remote_debate']);
  });

  it('bots present an emergency at once and anything else after botGapWeeks, and let low asks expire with askExpiry on', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    s.flags.lastAskWeek = s.week;
    raise(s, 'team_offsite');
    botAsks(s);
    expect(s.pendingDecision).toBeNull();
    raise(s, 'agent_db_wipe');
    botAsks(s);
    expect(s.pendingDecision.eventId).toBe('agent_db_wipe');
    s.pendingDecision = null;
    s.week += B.attention.botGapWeeks;
    botAsks(s);
    expect(s.pendingDecision.eventId).toBe('team_offsite');
    s.pendingDecision = null;
    fire(s, 'pet_request');
    raise(s, 'open_plan_office');
    raise(s, 'agent_db_wipe');
    s.flags.lastAskWeek = s.week + B.attention.botExpiryWeeks;
    s.week += B.attention.botExpiryWeeks;
    botAsks(s);
    expect(s.asks).toEqual([]);
    expect(s.pendingDecision.eventId).toBe('agent_db_wipe');
  });

  it('on: a staff Yak prompt waits as a low ask, opens from its poster, and expires with no effect', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    B.pacing.askRates = false;
    const keep = B.chatPromptChance;
    B.chatPromptChance = 1;
    onTestFinished(() => { B.chatPromptChance = keep; });
    const s = company();
    const tired = s.staff.find((p) => !p.founder);
    tired.strain = 80;
    s.flags.lastPromptWeek = undefined;
    promptsSystem(makeCtx(s));
    expect(s.chatPrompts.filter((p) => !p.resolved)).toEqual([]);
    const [ask] = s.asks;
    expect(ask).toMatchObject({ kind: 'prompt', priority: 'low', ref: { posterId: tired.id } });
    expect(PROMPTS.some((t) => t.id === ask.ref.promptTemplate)).toBe(true);
    const r = dispatch(s, { type: 'presentAsk' });
    expect(r.opened).toBe(true);
    const opened = s.chatPrompts.at(-1);
    expect(opened).toMatchObject({ kind: ask.ref.promptTemplate, fromId: tired.id });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'askPresented', promptId: opened.id }));
    // A second one, left to expire, was never on screen.
    s.chatPrompts = [];
    s.week += 60;
    promptsSystem(makeCtx(s));
    const next = s.asks.find((a) => a.kind === 'prompt');
    const meaning = tired.meaning;
    expect(dispatch(s, { type: 'expireAsk', askId: next.id }).ok).toBe(true);
    expect(tired.meaning).toBe(meaning);
  });

  it('the era beats (the 1990 CD-ROM choice too), the funding card, the mission and its tests, the moonshot pitch and its unveiling, the last bet and the four-day-week review are marked noExpire, and the postmortem is no emergency', () => {
    const marked = Object.keys(EVENTS).filter((id) => EVENTS[id].noExpire).sort();
    expect(marked).toEqual(['acquisition_offer', 'era_agents', 'era_chatgbt', 'era_consolidation', 'era_plateau', 'founding_funding', 'four_day_week_review', 'last_bet', 'mission_statement', 'mission_test_demo', 'mission_test_support', 'moonshot_pitch', 'moonshot_result', 'pre_cd_rom', 'vc_offer']);
    B.pacing.askQueue = true;
    B.pacing.quietEvents = false;
    const s = company();
    raise(s, 'incident_postmortem');
    expect(s.asks.map((a) => a.priority)).toEqual(['normal']);
    B.pacing.askExpiry = true;
    expect(dispatch(s, { type: 'expireAsk', askId: s.asks[0].id }).ok).toBe(true);
    expect(s.asks).toEqual([]);
  });

  it('issue #2169: a queued 1990 CD-ROM choice waits for the player instead of taking its default', () => {
    B.pacing.askQueue = true;
    B.pacing.quietEvents = false;
    B.pacing.askExpiry = true;
    const s = createGame({ seed: 17, startEra: 'preinternet' });
    s.week = 78;
    raiseDecision(makeCtx(s), 'pre_cd_rom', null, { queue: true });
    const ask = s.asks.find((a) => a.ref?.eventId === 'pre_cd_rom');
    expect(ask.expiresWeek).toBeNull();
    expect(dispatch(s, { type: 'expireAsk', askId: ask.id })).toMatchObject({ ok: false, reason: 'This one needs an answer' });
    expect(s.asks).toContain(ask);
  });

  it.each(['moonshot_pitch', 'last_bet'])('%s waits for an answer however long it takes, and may open early', (id) => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    raiseDecision(makeCtx(s), id, null, { queue: true });
    const ask = s.asks.find((a) => a.ref?.eventId === id);
    expect([ask.priority, ask.expiresWeek, opensEarly(ask)]).toEqual(['normal', null, true]);
    s.week += 10 * B.attention.staleWeeks;
    expectFail(expect, dispatch, s, { type: 'expireAsk', askId: ask.id }, 'This one needs an answer');
    dispatch(s, { type: 'presentAsk' });
    expect(s.pendingDecision.eventId).toBe(id);
  });

  it.each(['moonshot_pitch', 'last_bet'])('%s waiting in an old save stops running out', (id) => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    raiseDecision(makeCtx(s), id, null, { queue: true });
    s.asks[0].expiresWeek = s.week + 5;
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    saveGame(s, storage);
    expect(loadGame(storage).state.asks.map((a) => [a.ref.eventId, a.expiresWeek])).toEqual([[id, null]]);
  });

  it('expireAsk refuses a noExpire ask, which still waits its turn by priority', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    raise(s, 'era_chatgbt');
    raise(s, 'agent_db_wipe');
    const era = s.asks.find((a) => a.ref.eventId === 'era_chatgbt');
    expect(era.priority).toBe('normal');
    expectFail(expect, dispatch, s, { type: 'expireAsk', askId: era.id }, 'This one needs an answer');
    dispatch(s, { type: 'presentAsk' });
    expect(s.pendingDecision.eventId).toBe('agent_db_wipe');
    s.pendingDecision = null;
    dispatch(s, { type: 'presentAsk' });
    expect(s.pendingDecision.eventId).toBe('era_chatgbt');
  });

  it('a noExpire ask is never pushed out by the cap and does not count toward it', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    raise(s, 'era_chatgbt');
    for (const id of ['team_offsite', 'open_plan_office', 'remote_debate']) raise(s, id);
    expect(s.asks.map((a) => a.ref.eventId)).toEqual(['era_chatgbt', 'team_offsite', 'open_plan_office', 'remote_debate']);
    raise(s, 'pivot_pitch');
    expect(s.asks.map((a) => a.ref.eventId)).toEqual(['era_chatgbt', 'open_plan_office', 'remote_debate', 'pivot_pitch']);
  });

  it('bots never let a noExpire ask expire, however long it waits', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    raise(s, 'mission_test_support');
    s.flags.lastAskWeek = s.week + 10 * B.attention.botExpiryWeeks;
    s.week += 5 * B.attention.botExpiryWeeks;
    botAsks(s);
    expect(s.asks.map((a) => a.ref.eventId)).toEqual(['mission_test_support']);
  });

  it('status-news toasts carry a known topic and a subject id or null; money, staff changes and goals carry none', () => {
    const TOPICS = ['progress', 'timeoff', 'back', 'mood', 'trend', 'blocked', 'reward', 'pet', 'rival', 'replyall', 'incident', 'shared'];
    const seen = new Set();
    const toasts = [];
    for (const bot of ['balanced', 'allHumans']) {
      runBot(bot, 5, 400, { onWeek: (s, events) => { for (const e of events) if (e.type === 'toast') toasts.push(e); } });
    }
    for (const t of toasts) {
      if (t.topic === undefined) continue;
      expect(TOPICS).toContain(t.topic);
      expect(t.subjectId === null || typeof t.subjectId === 'string').toBe(true);
      seen.add(t.topic);
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
    expect(toasts.some((t) => /resigned|has left|launched|payroll/.test(t.text) && t.topic !== undefined)).toBe(false);
  });

  it('asks survive a save, and an old save without them loads with an empty queue', () => {
    B.pacing.askQueue = true;
    const s = company();
    raise(s, 'team_offsite');
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    saveGame(s, storage);
    expect(loadGame(storage).state.asks).toEqual(s.asks);
    delete s.asks;
    saveGame(s, storage);
    expect(loadGame(storage).state.asks).toEqual([]);
  });
});
