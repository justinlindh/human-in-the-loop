import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { companyChoices, decisionSize } from '../../src/sim/sizes.js';
import { choiceEffects, dispatch, tick } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { raiseDecision } from '../../src/sim/events.js';
import { defaultChoiceOf, mustAsk } from '../../src/sim/asks.js';
import { assertFinite, runBot } from '../../src/sim/bots.js';
import { EVENTS } from '../../src/data/events.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { game, addDesks, addProduct, addStaff, pinPacing, snapshot } from './helpers.js';

pinPacing({ askQueue: true, quietEvents: false, smallDecisions: true });

const labels = (s, id, subjectId = null) => EVENTS[id].choices.filter((c, i) => companyChoices(s, { eventId: id, subjectId })[i]).map((c) => c.label);

function company(cash = 900000) {
  const s = game(1);
  s.week = 60;
  s.cash = cash;
  addDesks(s, 4);
  addStaff(s, 'engineer', 'senior');
  addProduct(s, { customers: 1000, mrr: 10000 });
  return s;
}
// Puts an event through the queue the way the attention clock does.
function present(s, id, subjectId = EVENTS[id].subject ? s.staff.at(-1).id : null) {
  raiseDecision(makeCtx(s), id, subjectId, { queue: true });
  const ask = s.asks.at(-1);
  expect(ask.kind).toBe('decision');
  return dispatch(s, { type: 'presentAsk', askId: ask.id }).events;
}
function reload(s) {
  const slots = new Map();
  const store = { getItem: (k) => slots.get(k) ?? null, setItem: (k, v) => slots.set(k, String(v)), removeItem: (k) => slots.delete(k) };
  saveGame(s, store);
  return loadGame(store).state;
}
const SMALL = 'tabs_or_spaces';

describe('which choices change the company', () => {
  it('marks selling it, setting its course and giving equity away, but not saying no', () => {
    const s = company();
    expect(labels(s, 'acquisition_offer')).toEqual(expect.arrayContaining(['Accept and retire', 'Keep it on the table']));
    expect(labels(s, 'vc_offer')).toContain('Take the money');
    expect(labels(s, 'pivot_pitch', s.staff[0].id)).toEqual(['Pivot']);
    expect(labels(s, 'work_policy')).toHaveLength(EVENTS.work_policy.choices.length);
  });

  it('marks a certain cost over a quarter of the cash in hand, and only then', () => {
    const rich = company(10000000), poor = company(20000);
    const id = Object.keys(EVENTS).find((k) => EVENTS[k].choices?.some((c) => c.effects?.cash < -5000 && Object.keys(c.effects).every((x) => ['cash', 'teamMeaning', 'brand'].includes(x))));
    const i = EVENTS[id].choices.findIndex((c) => c.effects?.cash < -5000);
    expect(choiceEffects(poor, { eventId: id, subjectId: null })[i].some((x) => x.key === 'cash' && x.amount < 0)).toBe(true);
    expect(companyChoices(rich, { eventId: id, subjectId: null })[i]).toBe(false);
    expect(companyChoices(poor, { eventId: id, subjectId: null })[i]).toBe(true);
  });
});

describe('how big a decision is', () => {
  const size = (s, id, subjectId = null) => decisionSize(s, { eventId: id, subjectId }).size;

  it('is company-changing, small, or ordinary, and never small for an emergency, one that needs an answer, or four choices', () => {
    const s = company();
    expect(size(s, 'vc_offer')).toBe('company');
    expect(size(s, SMALL)).toBe('small');
    expect(size(s, 'poached_by_bigco', s.staff[0].id)).toBe('ordinary');
    for (const ev of Object.values(EVENTS)) {
      // Interview cards are about a candidate, not someone on staff.
      if (!ev.choices || ev.id.startsWith('ai_interview') || size(s, ev.id, s.staff[0].id) !== 'small') continue;
      expect([mustAsk(ev), !!ev.happensUnseen, ['incident', 'cyber'].includes(ev.kind) && ev.emergency !== false], ev.id).toEqual([false, false, false]);
      expect(ev.choices.length, ev.id).toBeLessThanOrEqual(3);
      expect(defaultChoiceOf(ev), ev.id).not.toBeNull();
    }
  });

  it('lets the data override it, and an ordinary card never asks for a second press', () => {
    const s = company();
    expect(EVENTS.rival_appears.size).toBe('ordinary');
    expect(EVENTS.oat_milk.size).toBe('ordinary');
    expect(decisionSize(s, { eventId: 'oat_milk', subjectId: null })).toEqual({ size: 'ordinary', agree: [false, false, false] });
    // A card set to 'company' says in its data which choices ask.
    const ev = EVENTS[SMALL];
    const keep = [ev.size, ev.choices[0].agree];
    try {
      ev.size = 'company';
      ev.choices[0].agree = true;
      expect(decisionSize(s, { eventId: SMALL, subjectId: null })).toEqual({ size: 'company', agree: ev.choices.map((c, i) => i === 0) });
    } finally { [ev.size, ev.choices[0].agree] = keep; if (keep[0] === undefined) delete ev.size; if (keep[1] === undefined) delete ev.choices[0].agree; }
  });

  it('puts the size and the second press on the open card, with the switch on or off', () => {
    for (const on of [true, false]) {
      B.pacing.smallDecisions = on;
      const s = company();
      present(s, 'vc_offer');
      expect(s.pendingDecision.size).toBe('company');
      expect(s.pendingDecision.choices.map((c) => c.agree)).toEqual(companyChoices(s, { eventId: 'vc_offer', subjectId: null }));
      const o = company();
      present(o, 'poached_by_bigco', o.staff.at(-1).id);
      expect(o.pendingDecision.size).toBe('ordinary');
      expect(o.pendingDecision.choices.every((c) => c.agree === false)).toBe(true);
    }
  });
});

describe('a small decision', () => {
  it('opens as a prompt that leaves the clock running, and says so on askPresented', () => {
    const s = company();
    const events = present(s, SMALL);
    expect(s.pendingDecision).toBeNull();
    const p = s.chatPrompts.at(-1);
    expect(p).toMatchObject({ kind: SMALL, size: 'small', resolved: null });
    expect(p.options.map((o) => o.label)).toEqual(EVENTS[SMALL].choices.map((c) => c.label));
    expect(events).toContainEqual(expect.objectContaining({ type: 'askPresented', kind: 'prompt', promptId: p.id }));
    const week = s.week;
    tick(s);
    expect(s.week).toBe(week + 1);
    assertFinite(s);
  });

  it('is answered like a prompt, with the choice\'s own effects', () => {
    const s = company();
    present(s, 'incumbent_copies_flavor');
    const p = s.chatPrompts.at(-1);
    const parts = choiceEffects(s, p);
    expect(parts).toHaveLength(p.options.length);
    const brand = s.brand;
    const i = parts.findIndex((list) => list.some((x) => x.key === 'brand' && x.inWeeks === 0 && x.amount));
    expect(dispatch(s, { type: 'answerPrompt', promptId: p.id, choice: Math.max(0, i) }).ok).toBe(true);
    expect(p.resolved).toMatchObject({ choice: Math.max(0, i) });
    if (i >= 0) expect(s.brand - brand).toBeCloseTo(parts[i].find((x) => x.key === 'brand').amount, 5);
  });

  it('takes its ask default when nobody answers', () => {
    const s = company();
    present(s, SMALL);
    const p = s.chatPrompts.at(-1);
    p.shownWeek = s.week;
    const res = dispatch(s, { type: 'expireOpen', kind: 'prompt', id: p.id });
    expect(res.ok).toBe(true);
    expect(p.resolved.choice).toBeNull();
    const picked = EVENTS[SMALL].choices[defaultChoiceOf(EVENTS[SMALL])];
    if (picked.outcome) expect(s.chatLog.at(-1).text).toMatch(/^Nobody answered, so: /);
  });

  it('closes with nothing done and nothing said when the player never saw it', () => {
    const s = company();
    B.pacing.shownExpiry = true;
    present(s, SMALL);
    const p = s.chatPrompts.at(-1);
    expect(p.shownWeek).toBeNull();
    const lines = s.chatLog.length;
    p.expiresWeek = s.week;
    tick(s);
    expect(p.resolved).toMatchObject({ choice: null, replyId: null });
    expect(s.chatLog.slice(lines).some((m) => /Nobody answered/.test(m.text))).toBe(false);
  });

  it('keeps its stage', () => {
    const s = company();
    const ev = EVENTS[SMALL];
    ev.stage = { prop: 'whiteboard_scrawl', anchor: 'whiteboard' };
    try {
      present(s, SMALL);
      expect(s.chatPrompts.at(-1).stage).toMatchObject(ev.stage);
    } finally { delete ev.stage; }
  });

  it('opens as an ordinary card while the switch is off, which is how the game ships', () => {
    const s = company();
    B.pacing.smallDecisions = false;
    present(s, SMALL);
    expect(s.pendingDecision).toMatchObject({ eventId: SMALL, size: 'ordinary' });
    expect(s.pendingDecision.choices.every((c) => c.agree === false)).toBe(true);
    expect(s.chatPrompts.some((p) => p.kind === SMALL)).toBe(false);
  });

  it('sizing a card changes nothing in the game', () => {
    const s = company();
    const before = snapshot(s);
    for (const ev of Object.values(EVENTS)) if (ev.choices && !ev.id.startsWith('ai_interview')) decisionSize(s, { eventId: ev.id, subjectId: s.staff[0].id });
    expect(snapshot(s)).toBe(before);
  });

  it('loads old saves with ordinary cards and plain prompts', () => {
    const s = company();
    present(s, SMALL);
    present(s, 'vc_offer');
    expect(reload(s).chatPrompts.at(-1).size).toBe('small');
    delete s.pendingDecision.size;
    for (const c of s.pendingDecision.choices) delete c.agree;
    for (const p of s.chatPrompts) delete p.size;
    const old = reload(s);
    expect(old.pendingDecision.size).toBe('ordinary');
    expect(old.pendingDecision.choices.every((c) => c.agree === false)).toBe(true);
    expect(old.chatPrompts.at(-1).size).toBeNull();
  });

  it('plays whole games with bots answering them', () => {
    // A game rolls few small decisions by itself, so each one is handed one at week 100.
    const answered = new Set(), games = [];
    for (const bot of ['sensible', 'follower', 'recklessHumans']) for (const seed of [3, 4]) {
      games.push(`${bot} ${seed}`);
      const r = runBot(bot, seed, 400, { onWeek: (s) => {
        if (s.week === 100) present(s, SMALL);
        expect(s.pendingDecision?.size).not.toBe('small');
        for (const p of s.chatPrompts) if (p.size === 'small' && p.resolved && p.resolved.choice !== null) answered.add(`${bot} ${seed}`);
      } });
      assertFinite(r.state);
    }
    expect([...answered]).toEqual(games);
  });
});
