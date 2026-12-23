import { describe, it, expect } from 'vitest';
import { dispatch } from '../../src/sim/index.js';
import { raiseDecision, fireEvent, cardChance } from '../../src/sim/events.js';
import { promptsSystem } from '../../src/sim/prompts.js';
import { moonshotSystem, moonshotEffect } from '../../src/sim/moonshot.js';
import { boxedStep } from '../../src/sim/boxed.js';
import { applyEffects, freeMentor } from '../../src/sim/effects.js';
import { takesOffJob } from '../../src/sim/value.js';
import { makeCtx } from '../../src/sim/registry.js';
import { checkUnlocks } from '../../src/sim/unlocks.js';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { EVENT_MAIL } from '../../src/data/mail.js';
import { FIRST_ASKS } from '../../src/data/first-asks.js';
import { DATED_ASKS } from '../../src/data/dated-asks.js';
import { isDated, headAsk, opensEarly } from '../../src/sim/asks.js';
import { botDecide } from '../../src/sim/bots.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addDesks, addProduct } from './helpers.js';

function company(seed = 1) {
  const s = game(seed);
  s.week = 60;
  s.cash = 5e6;
  addDesks(s, 6);
  for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  for (const p of s.staff) { p.mood = 'ok'; p.strain = 0; p.meaning = 60; p.assignment = { type: 'maintenance', targetId: null }; }
  addProduct(s, { name: 'Ledgerly', customers: 300, mrr: 6000 });
  for (let i = 0; i < 3; i++) checkUnlocks(makeCtx(s));
  s.asks = [];
  return s;
}
const fire = (s, id, subjectId = null) => { const ctx = makeCtx(s); return { fired: fireEvent(ctx, EVENTS[id], subjectId), events: ctx.events }; };
const quiet = (s, id, subjectId = null) => { const ctx = makeCtx(s); raiseDecision(ctx, id, subjectId, { quiet: true }); return ctx.events.find((e) => e.type === 'quietEvent'); };
const waiting = (s, id) => s.asks.filter((a) => a.ref.eventId === id);
const other = (s) => raiseDecision(makeCtx(s), 'remote_debate');
const important = (s, text) => s.chatLog.filter((m) => m.important && text.test(m.text));

describe('a question the first time (#2239)', () => {
  it('marks the 17 that matter and the 18 for a quiet moment, all real events with choices', () => {
    const by = (kind) => Object.keys(FIRST_ASKS).filter((id) => FIRST_ASKS[id] === kind);
    expect(by('always')).toHaveLength(17);
    expect(by('whenQuiet')).toHaveLength(18);
    for (const id of Object.keys(FIRST_ASKS)) {
      expect(EVENTS[id]?.choices, id).toBeTruthy();
      expect(EVENTS[id].firstAsk, id).toBe(FIRST_ASKS[id]);
    }
  });

  it('one that matters is always a question until it has been seen, then the office settles it again', () => {
    const s = company();
    other(s);
    expect(cardChance(s, EVENTS.four_day_week)).toBe(1);
    fire(s, 'four_day_week', s.staff[0].id);
    dispatch(s, { type: 'presentAsk', askId: waiting(s, 'four_day_week')[0].id });
    expect(s.pendingDecision.eventId).toBe('four_day_week');
    expect(s.firstAsksSeen).toEqual(['four_day_week']);
    expect(cardChance(s, EVENTS.four_day_week)).toBeLessThan(1);
  });

  it('the rebrand joins the line behind another question, so the office cannot settle it unseen (#2669)', () => {
    const s = company();
    other(s);
    expect(cardChance(s, EVENTS.rebrand)).toBe(1);
    const { fired, events } = fire(s, 'rebrand', s.staff[0].id);
    expect(fired).toBe(true);
    expect(events.some((e) => e.type === 'quietEvent')).toBe(false);
    expect(waiting(s, 'rebrand')).toHaveLength(1);
  });

  it('a roll does nothing while the same question waits', () => {
    const s = company();
    fire(s, 'senior_grumble', s.staff.at(-1).id);
    s.week += EVENTS.senior_grumble.cooldownWeeks;
    const cooldown = s.flags.cd_senior_grumble;
    expect(fire(s, 'senior_grumble', s.staff.at(-2).id)).toEqual({ fired: false, events: [] });
    expect(waiting(s, 'senior_grumble')).toHaveLength(1);
    expect(s.flags.cd_senior_grumble).toBe(cooldown);
  });

  it('a fun one asks only when nothing waits and no decision is open', () => {
    const s = company();
    expect(cardChance(s, EVENTS.team_offsite)).toBe(1);
    other(s);
    expect(cardChance(s, EVENTS.team_offsite)).toBeLessThan(1);
    dispatch(s, { type: 'presentAsk' });
    expect(s.asks).toEqual([]);
    expect(cardChance(s, EVENTS.team_offsite)).toBeLessThan(1);
    expect(s.firstAsksSeen).toEqual([]);
  });

  it('a fun one the calendar raises is a question the first time, and settled when something waits', () => {
    const s = company();
    raiseDecision(makeCtx(s), 'conference_expo');
    expect(waiting(s, 'conference_expo')).toHaveLength(1);
    const busy = company();
    other(busy);
    const ctx = makeCtx(busy);
    raiseDecision(ctx, 'conference_expo');
    expect(waiting(busy, 'conference_expo')).toEqual([]);
    expect(ctx.events).toContainEqual(expect.objectContaining({ type: 'quietEvent', eventId: 'conference_expo' }));
    expect(busy.firstAsksSeen).toEqual([]);
  });

  it.each([['expired', (s, id) => dispatch(s, { type: 'expireAsk', askId: waiting(s, id)[0].id })],
    ['stale', (s) => { s.week += B.attention.staleWeeks; dispatch(s, { type: 'presentAsk' }); }]])('one that goes unseen (%s) may come again, a once-a-game one too', (_, leave) => {
    const s = company();
    fire(s, 'four_day_week', s.staff[0].id);
    leave(s, 'four_day_week');
    expect(waiting(s, 'four_day_week')).toEqual([]);
    expect(s.firstAsksSeen).toEqual([]);
    expect(s.flags.cd_four_day_week).toBe(s.week + B.askRates.firstAskRetryWeeks);
  });

  it('comes again after its own cooldown when that is shorter', () => {
    const s = company();
    fire(s, 'junior_asks_mentor', s.staff.at(-1).id);
    dispatch(s, { type: 'expireAsk', askId: s.asks[0].id });
    expect(s.flags.cd_junior_asks_mentor).toBe(s.week + EVENTS.junior_asks_mentor.cooldownWeeks);
  });

  it('may come again about the same person when they never saw it', () => {
    const s = company();
    const who = s.staff.at(-1);
    fire(s, 'poached_by_bigco', who.id);
    expect(s.flags.eventSubjects.poached_by_bigco).toEqual([who.id]);
    dispatch(s, { type: 'expireAsk', askId: s.asks[0].id });
    expect(s.flags.eventSubjects.poached_by_bigco ?? []).toEqual([]);
  });

  it('a Yak message counts once it is on screen or answered; one that closes unseen comes again', () => {
    const open = () => {
      const s = company();
      fire(s, 'pet_request', s.staff.at(-1).id);
      dispatch(s, { type: 'presentAsk' });
      expect(s.firstAsksSeen).toEqual([]);
      return [s, s.chatPrompts.at(-1)];
    };
    const [shown, p] = open();
    dispatch(shown, { type: 'promptShown', promptId: p.id });
    expect(shown.firstAsksSeen).toEqual(['pet_request']);
    const [answered, q] = open();
    expect(dispatch(answered, { type: 'answerPrompt', promptId: q.id, choice: 1 }).ok).toBe(true);
    expect(answered.firstAsksSeen).toEqual(['pet_request']);
    const [missed, r] = open();
    missed.week = r.expiresWeek;
    promptsSystem(makeCtx(missed));
    expect(missed.firstAsksSeen).toEqual([]);
    expect(missed.flags.cd_pet_request).toBe(missed.week + B.askRates.firstAskRetryWeeks);
  });

  it('a letter counts once it is opened', () => {
    const s = company();
    s.era = { id: 'classic', since: 0 };
    s.mail = [];
    fire(s, 'blockchain_pitch', s.staff[0].id);
    dispatch(s, { type: 'presentAsk' });
    expect(s.firstAsksSeen).toEqual([]);
    dispatch(s, { type: 'readMail', mailId: s.mail[0].id });
    expect(s.firstAsksSeen).toEqual(['blockchain_pitch']);
  });

  it('is saved, and a save without the list asks each once more', () => {
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    const s = company();
    s.firstAsksSeen = ['pivot_pitch'];
    saveGame(s, storage);
    expect(loadGame(storage).state.firstAsksSeen).toEqual(['pivot_pitch']);
    delete s.firstAsksSeen;
    saveGame(s, storage);
    expect(loadGame(storage).state.firstAsksSeen).toEqual([]);
  });
});

describe('the careful bots end the four-day week once the team is well (#2239)', () => {
  const answer = (bot, moods) => {
    const s = company();
    moods.forEach((mood, i) => { s.staff[i].mood = mood; });
    raiseDecision(makeCtx(s), 'four_day_week_review', s.staff[0].id, { asked: true });
    expect(s.pendingDecision.eventId).toBe('four_day_week_review');
    let picked = null;
    botDecide(bot, s, { onEvents: (events) => { picked ??= events.find((e) => e.type === 'decisionResolved')?.choice ?? null; } });
    return EVENTS.four_day_week_review.choices[picked].label;
  };

  it.each(['balanced', 'sensible'])('%s keeps it only while someone is coasting or burnt out', (bot) => {
    expect(answer(bot, ['ok', 'ok', 'ok'])).toBe('Back to five days');
    expect(answer(bot, ['ok', 'away'])).toBe('Back to five days');
    expect(answer(bot, ['ok', 'coasting'])).toBe('Keep it');
    expect(answer(bot, ['ok', 'ok', 'burnout'])).toBe('Keep it');
  });
});

describe('a dated question goes ahead of everyday ones (#2239)', () => {
  const raise = (s, id, subjectId = null) => raiseDecision(makeCtx(s), id, subjectId);
  const ids = (s) => s.asks.map((a) => a.ref.eventId);

  it('marks the eleven, all real events with choices', () => {
    expect(DATED_ASKS).toHaveLength(11);
    for (const id of DATED_ASKS) expect(EVENTS[id]?.choices, id).toBeTruthy();
    expect(Object.values(EVENTS).filter((ev) => ev.dated).map((ev) => ev.id).sort()).toEqual([...DATED_ASKS].sort());
  });

  it('opens after emergencies and the ones that need an answer, before older everyday ones', () => {
    const s = company();
    for (const id of ['remote_debate', 'pivot_pitch', 'lockdown_start', 'work_policy', 'ransomware']) {
      raise(s, id, s.staff[0].id);
      s.week += 1;
    }
    const order = [];
    while (s.asks.length) {
      const head = headAsk(s);
      order.push(head.ref.eventId);
      s.asks = s.asks.filter((a) => a !== head);
    }
    expect(order).toEqual(['ransomware', 'work_policy', 'lockdown_start', 'remote_debate', 'pivot_pitch']);
  });

  it('a full queue neither drops it nor counts it', () => {
    const s = company();
    raise(s, 'lockdown_start', s.staff[0].id);
    raise(s, 'agent_bill');
    const everyday = Array.from({ length: B.attention.queueCap }, () => 'remote_debate');
    for (const id of everyday) raise(s, id);
    expect(ids(s)).toEqual(['lockdown_start', 'agent_bill', ...everyday]);
    raise(s, 'pivot_pitch', s.staff[0].id);
    expect(ids(s)).toEqual(['lockdown_start', 'agent_bill', ...everyday.slice(1), 'pivot_pitch']);
  });

  it('still runs out, and never opens early', () => {
    const s = company();
    raise(s, 'lockdown_start', s.staff[0].id);
    const [ask] = s.asks;
    expect(isDated(ask)).toBe(true);
    expect(opensEarly(ask)).toBe(false);
    expect(ask.expiresWeek).toBe(s.week + B.attention.staleWeeks);
    expect(dispatch(s, { type: 'expireAsk', askId: ask.id }).ok).toBe(true);
    expect(s.asks).toEqual([]);
  });

  it('isDated is false for everyday asks and ones with no event', () => {
    const s = company();
    other(s);
    expect(isDated(s.asks[0])).toBe(false);
    expect(isDated({ ref: { template: 'x' } })).toBe(false);
  });
});

describe('the office never takes anyone off a job (#2239)', () => {
  const jobs = (s) => s.staff.map((p) => p.assignment.type);

  it.each(['maintenance', 'support', 'mentor', 'hardProblem'])('a grumbling senior on %s stays there', (type) => {
    const s = company();
    const who = s.staff.at(-1);
    who.seniority = 'senior';
    who.assignment = { type, targetId: type === 'mentor' ? s.staff.at(-2).id : null };
    const before = jobs(s);
    expect(quiet(s, 'senior_grumble', who.id)).toBeTruthy();
    expect(jobs(s)).toEqual(before);
  });

  it.each(['junior_asks_mentor', 'junior_overwhelmed'])('%s pairs them with an idle senior, never a working one', (id) => {
    for (const type of ['idle', 'support']) {
      const s = company();
      const junior = s.staff.at(-1);
      junior.seniority = 'junior';
      for (const p of s.staff) if (p !== junior) p.assignment = { type, targetId: null };
      const mentor = freeMentor(s, junior);
      const before = jobs(s);
      quiet(s, id, junior.id);
      if (type === 'idle') expect(mentor.assignment, id).toEqual({ type: 'mentor', targetId: junior.id });
      else expect(jobs(s), id).toEqual(before);
    }
  });

  it('the player may still take someone off a job', () => {
    const s = company();
    const who = s.staff.at(-1);
    who.seniority = 'senior';
    fire(s, 'senior_grumble', who.id);
    dispatch(s, { type: 'presentAsk' });
    dispatch(s, { type: 'resolveDecision', choice: 0 });
    expect(who.assignment.type).toBe('hardProblem');
  });

  it('every event leaves the office a choice that moves nobody, and what an ignored message does moves nobody', () => {
    const s = company();
    const who = s.staff.at(-1);
    who.seniority = 'junior';
    for (const ev of Object.values(EVENTS).filter((e) => e.choices)) {
      expect(ev.choices.some((c) => !c.requires && !takesOffJob(s, c.quietEffects ?? c.effects, who.id)), ev.id).toBe(true);
      const ignore = ev.yak?.ignore ?? EVENT_MAIL[ev.id]?.ignore;
      if (Number.isInteger(ignore)) expect(takesOffJob(s, ev.choices[ignore].effects, who.id), ev.id).toBe(false);
    }
  });
});

describe('always told (#2239)', () => {
  const bid = (s, p) => applyEffects(makeCtx(s), EVENTS.enterprise_rfp.choices[0].effects, p.id, 'enterprise_rfp');

  it('the result of a bid, with the reason when it is lost', () => {
    const won = company();
    const p = won.products[0];
    p.model = null;
    bid(won, p);
    expect(important(won, /Ledgerly/)).toHaveLength(1);
    expect(important(won, /15%/)).toHaveLength(1);
    const lost = company();
    lost.products[0].model = 'grokk';
    bid(lost, lost.products[0]);
    expect(important(lost, /Ledgerly.*Grokk/)).toHaveLength(1);
  });

  it('a moonshot lab that carries on without an answer, with its weekly cost', () => {
    const s = company();
    moonshotEffect(makeCtx(s), 'start');
    s.week += B.moonshotCheckinWeeks;
    moonshotSystem(makeCtx(s));
    dispatch(s, { type: 'expireAsk', askId: waiting(s, 'moonshot_checkin')[0].id });
    const cost = /carries on, at \$[\d.]+[kM] a week/;
    expect(important(s, cost)).toHaveLength(1);
    s.week += B.moonshotCheckinWeeks;
    moonshotSystem(makeCtx(s));
    expect(s.flags.moonshot.checkins).toBe(2);
    expect(important(s, cost)).toHaveLength(2);
  });

  it('ops reordering a product that sold out, with what it cost', () => {
    const s = company();
    s.era = { id: 'preinternet', since: 0 };
    const p = s.products[0];
    p.boxed = { stock: 0, delivered: 500, deliveries: [], unmet: 10, installed: 100, unitsOrdered: 500, manufacturingCost: 0, soldOutWeek: s.week - B.preinternet.soldOutWeeks,
      sold: 500, demand: 50, weeklySold: 0, weeklyDemand: 50, salesWeek: s.week, weeklyNet: 0, salesHistory: [] };
    boxedStep(makeCtx(s));
    expect(p.boxed.deliveries).toHaveLength(1);
    expect(important(s, new RegExp(`Ledgerly.*\\$${p.boxed.deliveries[0].cost.toLocaleString('en-US')}`))).toHaveLength(1);
  });
});
