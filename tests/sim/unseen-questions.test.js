import { describe, it, expect } from 'vitest';
import { dispatch, tick, opensEarly } from '../../src/sim/index.js';
import { raiseDecision, fireEvent } from '../../src/sim/events.js';
import { headAsk, needsAnswer, cardWaiting, queueStaffPrompt, queueTemplateLetter } from '../../src/sim/asks.js';
import { promptsSystem } from '../../src/sim/prompts.js';
import { mailSystem } from '../../src/sim/mail.js';
import { purposeSystem } from '../../src/sim/purpose.js';
import { ladderSystem } from '../../src/sim/ladder.js';
import { moonshotSystem, moonshotEffect } from '../../src/sim/moonshot.js';
import { nocSystem } from '../../src/sim/noc.js';
import { beatsSystem } from '../../src/sim/beats.js';
import { weeklyCosts } from '../../src/sim/economy.js';
import { checkUnlocks } from '../../src/sim/unlocks.js';
import { checkMenus } from '../../src/sim/menus.js';
import { makeCtx } from '../../src/sim/registry.js';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { EVENT_MAIL, MAIL_TEMPLATES } from '../../src/data/mail.js';
import { PROMPTS } from '../../src/data/prompts.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addDesks, addProduct, expectFail, withItem, paceOffHere, withoutPace } from './helpers.js';

function company(seed = 1) {
  const s = game(seed);
  s.week = 60;
  s.cash = 5e6;
  addDesks(s, 6);
  for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  for (const p of s.staff) { p.mood = 'ok'; p.strain = 0; p.meaning = 60; }
  addProduct(s, { name: 'Ledgerly', customers: 300, mrr: 6000 });
  // Every dispatch grants whatever has opened up, so do that first.
  for (let i = 0; i < 3; i++) checkUnlocks(makeCtx(s));
  checkMenus(makeCtx(s));
  s.asks = [];
  return s;
}
const raise = (s, id, subjectId = null) => { const ctx = makeCtx(s); raiseDecision(ctx, id, subjectId); return ctx; };
const run = (s, system) => { const ctx = makeCtx(s); system(ctx); return ctx; };
const waiting = (s, id) => s.asks.filter((a) => a.ref.eventId === id);
const answer = (s, id, choice) => {
  dispatch(s, { type: 'presentAsk', askId: waiting(s, id)[0].id });
  expect(s.pendingDecision.eventId).toBe(id);
  return dispatch(s, { type: 'resolveDecision', choice });
};
// Everything but the queue and the random stream.
const world = (s) => { const { asks, rng, flags, ...rest } = s; return JSON.stringify(rest); };
const reload = (s) => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  saveGame(s, storage);
  return loadGame(storage).state;
};
const RIVAL = { name: 'Copyable', founderName: 'Ann Lee', logoColor: '#fff', categoryId: 'notes', strength: 40, status: 'rising' };

describe('a question the player never saw changes nothing', () => {
  withoutPace();

  it.each(['senior_grumble', 'rival_megaround', 'remote_debate', 'agent_bill'])('%s runs out with no effect and no line', (id) => {
    const s = company();
    s.rival = { ...RIVAL };
    raise(s, id, s.staff.at(-1).id);
    const before = world(s);
    const res = dispatch(s, { type: 'expireAsk', askId: s.asks[0].id });
    expect(res.events).toEqual([{ type: 'askExpired', askId: expect.any(String), kind: 'decision' }]);
    expect(s.asks).toEqual([]);
    expect(world(s)).toBe(before);
  });

  it('nor does one pushed out of a full queue', () => {
    const s = company();
    for (const id of ['senior_grumble', 'team_offsite', 'open_plan_office']) raise(s, id, s.staff.at(-1).id);
    const before = world(s);
    raise(s, 'remote_debate');
    expect(waiting(s, 'senior_grumble')).toEqual([]);
    expect(world(s)).toBe(before);
  });

  it('nor a letter or a staff message that waited in the queue', () => {
    const s = company();
    for (const t of PROMPTS) queueStaffPrompt(makeCtx(s), t.id, { posterId: s.staff.at(-1).id });
    s.asks = s.asks.slice(-1);
    queueTemplateLetter(makeCtx(s), Object.values(MAIL_TEMPLATES)[0].id, { staffId: s.staff.at(-1).id });
    const before = world(s);
    for (const { id } of [...s.asks]) expect(dispatch(s, { type: 'expireAsk', askId: id }).ok).toBe(true);
    expect(world(s)).toBe(before);
  });

  it('nor an open message the player has not seen; one they have seen still takes its ignored outcome', () => {
    const effect = (shown) => {
      const s = company();
      const ctx = makeCtx(s);
      fireEvent(ctx, EVENTS.pet_request, s.staff.at(-1).id);
      dispatch(s, { type: 'presentAsk' });
      const p = s.chatPrompts.at(-1);
      const meaning = s.staff.at(-1).meaning;
      const lines = s.chatLog.length;
      if (shown) { dispatch(s, { type: 'promptShown', promptId: p.id }); dispatch(s, { type: 'expireOpen', kind: 'prompt', id: p.id }); } else {
        s.week = p.expiresWeek;
        B.chatPromptChance = 0;
        run(s, promptsSystem);
      }
      expect(p.resolved.choice).toBeNull();
      return { meaning: s.staff.at(-1).meaning - meaning, lines: s.chatLog.length - lines };
    };
    const chance = B.chatPromptChance;
    try {
      expect(effect(false)).toEqual({ meaning: 0, lines: 0 });
      expect(effect(true).meaning).toBeLessThan(0);
    } finally { B.chatPromptChance = chance; }
  });

  it('nor an unread letter', () => {
    const s = company();
    s.mail = [];
    const id = Object.keys(EVENT_MAIL).find((x) => EVENTS[x]?.choices && EVENT_MAIL[x].letter);
    fireEvent(makeCtx(s), EVENTS[id], null);
    dispatch(s, { type: 'presentAsk' });
    const m = s.mail[0];
    const keep = { ...B.mail };
    Object.assign(B.mail, { replyAllChance: 0, letterChance: 0, actionChance: 0, ambientChance: 0 });
    try {
      s.week = m.expiresWeek;
      const before = JSON.stringify([s.cash, s.brand, s.staff, s.modifiers, s.candidates, s.mail.length]);
      run(s, mailSystem);
      expect(m.resolved).toMatchObject({ choice: null });
      expect(JSON.stringify([s.cash, s.brand, s.staff, s.modifiers, s.candidates, s.mail.length])).toBe(before);
    } finally { Object.assign(B.mail, keep); }
  });

  it('the rival still shuts down when its merger offer goes unseen, by running out or by going stale', () => {
    for (const how of ['expire', 'stale']) {
      const s = company();
      s.rival = { ...RIVAL };
      raise(s, 'rival_merge');
      if (how === 'expire') dispatch(s, { type: 'expireAsk', askId: s.asks[0].id });
      else { s.week += B.attention.staleWeeks; tick(s); }
      expect(waiting(s, 'rival_merge'), how).toEqual([]);
      expect(s.rival.status, how).toBe('dead');
    }
  });

  it('an unseen moonshot check-in lets the lab carry on', () => {
    const s = company();
    moonshotEffect(makeCtx(s), 'start');
    s.week += B.moonshotCheckinWeeks;
    run(s, moonshotSystem);
    dispatch(s, { type: 'expireAsk', askId: waiting(s, 'moonshot_checkin')[0].id });
    expect(s.flags.moonshot).toMatchObject({ active: true, checkins: 1 });
  });
});

describe('questions that wait until they are answered', () => {
  const WAIT = ['mission_statement', 'work_policy', 'moonshot_result'];

  it.each(WAIT)('%s never runs out, goes stale or counts toward the queue limit', (id) => {
    const s = company();
    raise(s, id);
    const ask = s.asks[0];
    expect(ask.expiresWeek).toBeNull();
    expect(needsAnswer(ask)).toBe(true);
    expectFail(expect, dispatch, s, { type: 'expireAsk', askId: ask.id }, 'This one needs an answer');
    for (const x of ['senior_grumble', 'team_offsite', 'open_plan_office']) raise(s, x, s.staff.at(-1).id);
    expect(s.asks).toHaveLength(4);
  });

  it('the mission and the unveiling may open early above 1x, as an era choice may; the work policy may not', () => {
    const s = company();
    for (const id of [...WAIT, 'era_agents', 'team_offsite']) raise(s, id);
    expect(s.asks.filter(opensEarly).map((a) => a.ref.eventId)).toEqual(['mission_statement', 'moonshot_result', 'era_agents']);
  });

  it('bots take them ahead of older everyday questions, in the order they were raised, behind an emergency', () => {
    const s = company();
    const order = ['team_offsite', 'era_agents', 'mission_statement', 'agent_db_wipe'];
    for (const id of order) { raise(s, id); s.week++; }
    const got = [];
    while (s.asks.length) { got.push(headAsk(s).ref.eventId); s.asks = s.asks.filter((a) => a !== headAsk(s)); }
    expect(got).toEqual(['agent_db_wipe', 'era_agents', 'mission_statement', 'team_offsite']);
  });

  it('the mission is asked again only if it was asked, never answered, and no card is left', () => {
    const s = company();
    s.week = B.missionAfterWeeks;
    run(s, purposeSystem);
    run(s, purposeSystem);
    expect(waiting(s, 'mission_statement')).toHaveLength(1);
    expect(cardWaiting(s, 'mission_statement')).toBe(true);
    s.asks = [];
    run(s, purposeSystem);
    expect(waiting(s, 'mission_statement')).toHaveLength(1);
    answer(s, 'mission_statement', 1);
    run(s, purposeSystem);
    expect(s.asks).toEqual([]);
    expect(s.purpose.mission).toBe('people');
  });

  it('so is the work policy; until it is answered everyone works from the office', () => {
    const s = company();
    s.lockdown = { since: 0, until: s.week, stayerId: null };
    s.flags.lockdownWeek = 0;
    run(s, ladderSystem);
    expect(waiting(s, 'work_policy')).toHaveLength(1);
    s.asks = [];
    run(s, ladderSystem);
    expect(waiting(s, 'work_policy')).toHaveLength(1);
    expect(s.workPolicy).toBeNull();
    run(s, ladderSystem);
    expect(s.staff.some((p) => p.remote)).toBe(false);
    answer(s, 'work_policy', 1);
    run(s, ladderSystem);
    expect(waiting(s, 'work_policy')).toEqual([]);
  });
});

describe('the moonshot unveiling', () => {
  function atUnveiling() {
    const s = company();
    moonshotEffect(makeCtx(s), 'start');
    s.flags.moonshot.checkins = B.moonshotCheckins - 1;
    s.week = s.flags.moonshot.since + B.moonshotCheckins * B.moonshotCheckinWeeks;
    run(s, moonshotSystem);
    return s;
  }

  it('is asked, and the weekly cost stops while it waits', () => {
    const s = atUnveiling();
    expect(waiting(s, 'moonshot_result')).toHaveLength(1);
    expect(weeklyCosts(s).moonshot).toBe(0);
    s.week += 40;
    run(s, moonshotSystem);
    expect(waiting(s, 'moonshot_result')).toHaveLength(1);
  });

  it('six more months run from the answer, with the cost back on, and then it is asked again', () => {
    const s = atUnveiling();
    s.week += 40;
    answer(s, 'moonshot_result', 1);
    expect(weeklyCosts(s).moonshot).toBe(s.flags.moonshot.weekly);
    s.week += B.moonshotCheckinWeeks - 1;
    run(s, moonshotSystem);
    expect(waiting(s, 'moonshot_result')).toEqual([]);
    s.week += 1;
    run(s, moonshotSystem);
    expect(waiting(s, 'moonshot_result')).toHaveLength(1);
    answer(s, 'moonshot_result', 0);
    expect(s.flags.moonshot.active).toBe(false);
    expect(weeklyCosts(s).moonshot).toBe(0);
  });
});

describe('questions that became notices', () => {
  const told = (ctx, id) => {
    expect(ctx.events).toContainEqual(expect.objectContaining({ type: 'quietEvent', eventId: id }));
    const line = ctx.events.find((e) => e.type === 'chat' && e.important);
    expect(line?.text).toMatch(/\w/);
    expect(line.text).not.toMatch(/[{}]/);
    return line.text;
  };

  it('people keep watching the NOC, and the switch in Ops is open at once', () => {
    const s = withItem(company(), 'noc', 2);
    s.era = { id: 'agents', since: 0 };
    const ctx = run(s, nocSystem);
    expect(s.asks).toEqual([]);
    expect(told(ctx, 'noc_bet')).toMatch(/Ops/);
    expect(s.ops.noc).toBe('humans');
    expect(run(s, nocSystem).events).toEqual([]);
    expect(dispatch(s, { type: 'setNocMode', mode: 'agents' }).ok).toBe(true);
  });

  it('the invoice is paid in full, and the line says how much', () => {
    const s = company();
    for (const fn of Object.keys(s.automation)) s.automation[fn].level = 1;
    const cash = s.cash;
    const ctx = raise(s, 'agent_invoice');
    expect(s.asks).toEqual([]);
    expect(s.cash).toBeLessThan(cash);
    expect(told(ctx, 'agent_invoice')).toContain(`$${Math.round((cash - s.cash) / 1000)}k`);
  });

  it('a short bank account does not turn the invoice into a gamble', () => {
    const s = company();
    s.cash = 1000;
    const ctx = raise(s, 'agent_invoice');
    expect(ctx.events.find((e) => e.type === 'quietEvent').choice).toBe(0);
  });

  it('the floor next door and the first companies for sale are only mentioned', () => {
    const s = company();
    s.era = { id: 'consolidation', since: s.week };
    s.market.forSale = [{ id: 'fs1', name: 'Tidybox', categoryId: 'crm', arr: 120000, price: 900000, staff: 2, expiresWeek: s.week + 10 }];
    const cash = s.cash;
    const floor = told(raise(s, 'floor_next_door'), 'floor_next_door');
    expect(floor).toMatch(/Office/);
    s.flags.beats = { agent_bill: 0, rival_megaround: 0, floor_next_door: 0 };
    expect(told(run(s, beatsSystem), 'deals_open')).toContain('Tidybox');
    expect([s.asks, s.cash, s.office.expansion ?? 0, s.market.forSale.length]).toEqual([[], cash, 0, 1]);
  });
});

describe('older saves', () => {
  it('a waiting mission or work policy stops running out', () => {
    paceOffHere();
    const s = company();
    for (const id of ['mission_statement', 'work_policy', 'team_offsite']) raise(s, id);
    for (const a of s.asks) a.expiresWeek = s.week + 5;
    expect(reload(s).asks.map((a) => a.expiresWeek)).toEqual([null, null, s.week + 5]);
  });

  it('a NOC whose choice came up and was never answered loads with people watching, and can be switched', () => {
    const s = withItem(company(), 'noc', 2);
    s.flags.nocBetAsked = true;
    B.pacing.quietEvents = false;
    try { raise(s, 'noc_bet'); } finally { B.pacing.quietEvents = true; }
    expect(waiting(s, 'noc_bet')).toHaveLength(1);
    const back = reload(s);
    expect(back.ops).toMatchObject({ noc: 'humans', nocSince: null });
    expect([back.asks, back.scheduled.filter((x) => x.kind === 'event')]).toEqual([[], []]);
    expect(dispatch(back, { type: 'setNocMode', mode: 'agents' }).ok).toBe(true);
    delete s.flags.nocBetAsked;
    s.asks = [];
    expect(reload(s).ops.noc).toBeNull();
  });

  it('a waiting question that is now a notice plays as one the next week', () => {
    const s = company();
    for (const fn of Object.keys(s.automation)) s.automation[fn].level = 1;
    B.pacing.quietEvents = false;
    try { raise(s, 'agent_invoice'); raise(s, 'team_offsite'); } finally { B.pacing.quietEvents = true; }
    expect(waiting(s, 'agent_invoice')).toHaveLength(1);
    const back = reload(s);
    expect(back.asks.map((a) => a.ref.eventId)).toEqual(['team_offsite']);
    const events = tick(back);
    expect(events).toContainEqual(expect.objectContaining({ type: 'quietEvent', eventId: 'agent_invoice' }));
  });
});
