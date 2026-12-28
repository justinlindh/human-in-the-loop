import { describe, it, expect, afterEach } from 'vitest';
import { createGame, dispatch } from '../../src/sim/index.js';
import { B } from '../../src/sim/balance.js';
import { makeCtx } from '../../src/sim/registry.js';
import { raiseDecision } from '../../src/sim/events.js';
import { openEventPrompt, openQueuedStaffPrompt, promptsSystem } from '../../src/sim/prompts.js';
import { openEventMail, sendTemplate, mailSystem } from '../../src/sim/mail.js';
import { newInventory, boxedStep } from '../../src/sim/boxed.js';
import { assertFinite, runBot } from '../../src/sim/bots.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { EVENTS } from '../../src/data/events.js';
import { ITEMS } from '../../src/data/items.js';
import { game, addStaff, addDesks, addProduct, paceOffHere, pinPacing } from './helpers.js';

pinPacing({ quietEvents: true, shownExpiry: true, askQueue: true, askExpiry: true });

function company(seed = 1) {
  const s = game(seed);
  s.week = 60;
  s.cash = 1e6;
  s.brand = 40;
  addDesks(s, 6);
  for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  addProduct(s, { name: 'Ledgerly', customers: 300, mrr: 6000 });
  s.stats.launches = 1;
  s.chatPrompts = [];
  s.mail = [];
  return s;
}

const TEST = '__test_log';
afterEach(() => { delete EVENTS[TEST]; });
// Plays an event with these choices by itself, taking the first one.
function settle(s, choices, { subjectId = null, title = 'The kettle again', ...over } = {}) {
  EVENTS[TEST] = { ...EVENTS.pet_mishap, id: TEST, quiet: 'notice', defaultChoice: 0, title, text: 'It hums.', choices, stage: undefined, ...over };
  const ctx = makeCtx(s);
  raiseDecision(ctx, TEST, subjectId);
  expect(ctx.events).toContainEqual(expect.objectContaining({ type: 'quietEvent', eventId: TEST, choice: 0 }));
  return s.officeLog.at(-1);
}
const ignore = (s, kind, x) => {
  dispatch(s, kind === 'letter' ? { type: 'readMail', mailId: x.id } : { type: 'promptShown', promptId: x.id });
  x.shownWeek ??= s.week;
  const res = dispatch(s, { type: 'expireOpen', kind, id: x.id });
  expect(res.ok).toBe(true);
  return res;
};
const cashOf = (e) => e.parts.filter((p) => p.key === 'cash').map((p) => p.amount);

describe('what the office settled by itself', () => {
  it('a new company starts with an empty log', () => {
    expect(createGame({ seed: 3 }).officeLog).toEqual([]);
  });

  it('records the week, the words and what it cost', () => {
    const s = company();
    const who = s.staff[2];
    const e = settle(s, [{ label: 'Buy {name} a new one', hint: '', effects: { cash: -400, meaning: 5 } }], { subjectId: who.id, title: '{name} broke the kettle' });
    expect(e).toEqual({
      id: expect.any(String), week: 60, by: 'office', how: 'settled', eventId: TEST, subjectId: who.id,
      title: `${who.name} broke the kettle`, choice: `Buy ${who.name} a new one`, parts: expect.any(Array),
    });
    expect(cashOf(e)).toEqual([-400]);
    expect(e.parts).toContainEqual(expect.objectContaining({ key: 'meaning', amount: 5, whoIds: [who.id] }));
  });

  it('works the parts out before the choice lands, so a nearly full meter shows the room it had', () => {
    const s = company();
    s.brand = 98;
    expect(settle(s, [{ label: 'Wave', hint: '', effects: { brand: 5 } }]).parts).toEqual([expect.objectContaining({ key: 'brand', amount: 2 })]);
  });

  it('counts an item the choice brings in', () => {
    const s = company();
    const cash = s.cash;
    const e = settle(s, [{ label: 'Buy a plant', hint: '', effects: {}, grant: { item: 'plant' } }]);
    expect(cashOf(e)).toEqual([s.cash - cash]);
    expect(e.parts).toContainEqual(expect.objectContaining({ key: 'item', label: ITEMS.plant.name, amount: 1 }));
  });

  it('says what a gamble really did, not that it was hard to say', () => {
    const s = company();
    const won = settle(s, [{ label: 'Roll', hint: '', effects: { cash: -1000, gamble: { p: 1, effects: { cash: 5000, brand: 3, teamSalaryPct: 10 }, else: { cash: -9000 } } } }]);
    expect(won.parts.some((p) => p.vague)).toBe(false);
    expect(cashOf(won)).toEqual([4000]);
    expect(won.parts).toContainEqual(expect.objectContaining({ key: 'brand', amount: 3 }));
    expect(won.parts).toContainEqual(expect.objectContaining({ key: 'payroll', unit: 'cashPerWeek', good: false }));
    const lost = settle(s, [{ label: 'Roll', hint: '', effects: { cash: -1000, gamble: { p: 0, effects: { cash: 5000 }, else: { cash: -9000 } } } }]);
    expect(cashOf(lost)).toEqual([-10000]);
  });

  it('leaves out a choice that changed nothing', () => {
    const s = company();
    s.brand = 100;
    expect(settle(s, [{ label: 'Shrug', hint: '', effects: {} }])).toBeUndefined();
    expect(settle(s, [{ label: 'Wave', hint: '', effects: { brand: 5 } }])).toBeUndefined();
    expect(settle(s, [{ label: 'Joke', hint: '', effects: { chat: { channel: 'random', text: 'Ha.' } } }])).toBeUndefined();
  });

  it('names no subject the player cannot open', () => {
    const s = company();
    expect(settle(s, [{ label: 'Pay', hint: '', effects: { cash: -5 } }], { subjectId: 'cand99' }).subjectId).toBeNull();
  });

  it('keeps the newest ones, oldest first, each with its own id', () => {
    const s = company();
    for (let i = 0; i < B.officeLog.kept + 5; i++) { s.week = 60 + i; settle(s, [{ label: 'Pay', hint: '', effects: { cash: -1 } }]); }
    expect(s.officeLog).toHaveLength(B.officeLog.kept);
    expect(s.officeLog.map((e) => e.week)).toEqual(Array.from({ length: B.officeLog.kept }, (_, i) => 65 + i));
    expect(new Set(s.officeLog.map((e) => e.id)).size).toBe(B.officeLog.kept);
  });
});

describe('questions the player saw and left', () => {
  it('keeps the words it was asked in once the person has left', () => {
    paceOffHere();
    const s = company();
    const who = s.staff[2];
    EVENTS[TEST] = { ...EVENTS.pet_request, id: TEST, title: 'A dog for {name}?', yak: { ignore: 0 }, stage: undefined, choices: [{ label: 'Tell {name} no', hint: '', effects: { cash: -50 } }] };
    openEventPrompt(makeCtx(s), EVENTS[TEST], who.id);
    s.staff = s.staff.filter((p) => p !== who);
    ignore(s, 'prompt', s.chatPrompts.at(-1));
    expect(s.officeLog).toEqual([expect.objectContaining({ title: `A dog for ${who.name}?`, choice: `Tell ${who.name} no`, subjectId: null })]);
  });

  it('a Yak question takes its default', () => {
    const s = company();
    const who = s.staff[2];
    openEventPrompt(makeCtx(s), EVENTS.pet_request, who.id);
    const p = s.chatPrompts.at(-1);
    ignore(s, 'prompt', p);
    expect(s.officeLog).toEqual([expect.objectContaining({ week: 60, by: 'office', how: 'unanswered', eventId: 'pet_request', subjectId: who.id,
      title: EVENTS.pet_request.title, choice: p.options[EVENTS.pet_request.yak.ignore].label })]);
    expect(s.officeLog[0].parts).toEqual([expect.objectContaining({ key: 'meaning', amount: -5 })]);
  });

  it('a post from staff that got no answer', () => {
    const s = company();
    const who = s.staff[2];
    who.meaning = 60;
    expect(openQueuedStaffPrompt(makeCtx(s), { promptTemplate: 'coasting_check', posterId: who.id })).toBe(true);
    const p = s.chatPrompts.at(-1);
    const post = s.chatLog.find((m) => m.id === p.chatId).text;
    s.chatLog = [];
    ignore(s, 'prompt', p);
    expect(s.officeLog).toEqual([expect.objectContaining({ how: 'unanswered', eventId: null, subjectId: who.id, title: post, choice: 'Nobody answered' })]);
    expect(s.officeLog[0].parts).toContainEqual(expect.objectContaining({ key: 'meaning', whoIds: [who.id] }));
  });

  it('a letter that was opened and left', () => {
    const s = company();
    const mc = { kind: 'customer_complaint', productId: s.products.at(-1).id };
    expect(sendTemplate(makeCtx(s), 'customer_complaint', mc)).toBe(true);
    const m = s.mail.at(-1);
    ignore(s, 'letter', m);
    expect(s.officeLog).toEqual([expect.objectContaining({ how: 'unanswered', eventId: null, subjectId: mc.productId, title: m.subject, choice: 'Nobody answered' })]);
    expect(s.officeLog[0].parts).toEqual([expect.objectContaining({ key: 'brand', good: false })]);
  });

  it('a letter from an event names its event and its default', () => {
    const s = company();
    openEventMail(makeCtx(s), EVENTS.app_store_rejection, s.products.at(-1).id);
    const m = s.mail.at(-1);
    ignore(s, 'letter', m);
    expect(s.officeLog).toEqual([expect.objectContaining({ eventId: 'app_store_rejection', title: m.subject, choice: m.options[0].label })]);
  });

  it('nothing the player answered, archived or never saw', () => {
    const s = company();
    const mc = { kind: 'customer_complaint', productId: s.products.at(-1).id };
    openEventPrompt(makeCtx(s), EVENTS.pet_request, s.staff[2].id);
    dispatch(s, { type: 'answerPrompt', promptId: s.chatPrompts.at(-1).id, choice: 1 });
    openEventPrompt(makeCtx(s), EVENTS.pet_request, s.staff[2].id);
    sendTemplate(makeCtx(s), 'customer_complaint', mc);
    const brand = s.brand;
    expect(dispatch(s, { type: 'archiveMail', mailId: s.mail.at(-1).id }).ok).toBe(true);
    expect(s.brand).toBeLessThan(brand);
    sendTemplate(makeCtx(s), 'customer_complaint', mc);
    expect(dispatch(s, { type: 'answerMail', mailId: s.mail.find((m) => !m.resolved).id, choice: 0 }).ok).toBe(true);
    sendTemplate(makeCtx(s), 'customer_complaint', mc);
    s.week += 20;
    promptsSystem(makeCtx(s));
    mailSystem(makeCtx(s));
    expect(s.chatPrompts.filter((p) => !p.resolved && p.week === 60)).toEqual([]);
    expect(s.officeLog).toEqual([]);
  });
});

describe('copies ops ordered by itself', () => {
  it('names the product, the copies and the bill', () => {
    const s = createGame({ seed: 17, startEra: 'preinternet' });
    const p = addProduct(s);
    Object.assign(p, { angle: 'boxed', customers: 0, mrr: 0, boxed: newInventory() });
    s.cash = 1e6;
    s.week = p.launchedWeek + B.preinternet.firstOrderWeeks;
    boxedStep(makeCtx(s));
    const { units, cost } = p.boxed.deliveries[0];
    expect(s.officeLog).toEqual([expect.objectContaining({ week: s.week, by: 'ops', how: 'settled', eventId: null, subjectId: p.id,
      title: `${p.name} had no copies`, choice: `Order ${units.toLocaleString('en-US')} copies` })]);
    expect(cashOf(s.officeLog[0])).toEqual([-cost]);
    expect(s.officeLog[0].parts).toContainEqual(expect.objectContaining({ key: 'copies', amount: units, whoIds: [p.id] }));
    Object.assign(p.boxed, { deliveries: [], delivered: units, unmet: 10, soldOutWeek: s.week });
    s.week += B.preinternet.soldOutWeeks;
    boxedStep(makeCtx(s));
    expect(s.officeLog.at(-1).title).toBe(`${p.name} sold out`);
  });

  it('nothing for copies the player ordered', () => {
    const s = createGame({ seed: 17, startEra: 'preinternet' });
    const p = addProduct(s);
    Object.assign(p, { angle: 'boxed', customers: 0, mrr: 0, boxed: newInventory() });
    s.cash = 1e6;
    expect(dispatch(s, { type: 'orderBatch', productId: p.id, units: B.preinternet.batches[0] }).ok).toBe(true);
    expect(s.officeLog).toEqual([]);
  });
});

describe('the log changes nothing', () => {
  it('a game plays out the same with and without it', () => {
    const play = (kept, startEra) => {
      const keep = B.officeLog.kept;
      B.officeLog.kept = kept;
      try { return runBot('sensible', 4, 160, { founding: { startEra } }).state; } finally { B.officeLog.kept = keep; }
    };
    for (const era of ['classic', 'preinternet']) {
      const on = play(40, era);
      const off = play(0, era);
      expect(on.officeLog.length).toBeGreaterThan(0);
      expect(off.officeLog).toEqual([]);
      assertFinite(on);
      expect(JSON.stringify({ ...on, officeLog: [] })).toBe(JSON.stringify(off));
    }
  }, 120000);

  it('saves with the game, and an older save starts an empty one', () => {
    const map = new Map();
    const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
    const s = company();
    settle(s, [{ label: 'Pay', hint: '', effects: { cash: -5 } }]);
    saveGame(s, storage);
    expect(loadGame(storage).state.officeLog).toEqual(s.officeLog);
    delete s.officeLog;
    saveGame(s, storage);
    expect(loadGame(storage).state.officeLog).toEqual([]);
  });
});
