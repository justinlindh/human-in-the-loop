import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { companyChoices, decisionSize } from '../../src/sim/sizes.js';
import { choiceEffects, costlyChoices, createGame, dispatch, tick } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { raiseDecision } from '../../src/sim/events.js';
import { defaultChoiceOf, mustAsk } from '../../src/sim/asks.js';
import { assertFinite, runBot } from '../../src/sim/bots.js';
import { EVENTS } from '../../src/data/events.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { game, addDesks, addProduct, addStaff, pinPacing, snapshot } from './helpers.js';

pinPacing({ askQueue: true, quietEvents: false, smallDecisions: true });

const marked = (s, id, subjectId = null) => {
  const { size, agree } = decisionSize(s, { eventId: id, subjectId });
  return { size, labels: EVENTS[id].choices.filter((c, i) => agree[i]).map((c) => c.label) };
};
const labels = (s, id, subjectId = null) => marked(s, id, subjectId).labels;

function company(cash = 900000) {
  const s = game(1);
  s.week = 60;
  s.cash = cash;
  addDesks(s, 4);
  addStaff(s, 'engineer', 'senior');
  addProduct(s, { customers: 1000, mrr: 10000 });
  return s;
}
// The same company once it has the Office Floor.
const floor = (cash) => Object.assign(company(cash), { officeStage: 1 });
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
    expect(labels(s, 'vc_offer')).toContain('Take the money');
    expect(labels(s, 'pivot_pitch', s.staff[0].id)).toEqual(['Pivot']);
    expect(labels(s, 'work_policy')).toHaveLength(EVENTS.work_policy.choices.length);
  });

  it('marks a pay rise for everyone', () => {
    const s = company();
    expect(marked(s, 'pay_equity_question', s.staff[0].id)).toEqual({ size: 'company', labels: ['Fix it across the team'] });
    expect(marked(s, 'rival_megaround')).toEqual({ size: 'company', labels: ['Match their offers'] });
  });

  it('marks only the choice that changes something, not the one that leaves things as they are', () => {
    const s = company();
    expect(marked(s, 'acquisition_offer')).toEqual({ size: 'company', labels: ['Accept and retire'] });
    expect(marked(s, 'dotcom_ipo_frenzy')).toEqual({ size: 'company', labels: ['Take the small float'] });
    expect(marked(s, 'moonshot_checkin')).toEqual({ size: 'company', labels: ['Pull the plug'] });
    expect(marked(s, 'moonshot_result')).toEqual({ size: 'company', labels: ['Pull back the curtain'] });
  });

  it('marks an effect that lasts for years, but not a one-year effect, ordinary spending or an office expansion', () => {
    const s = company();
    expect(marked(s, 'four_day_week_review').size).toBe('company');
    for (const id of ['era_agents', 'era_consolidation', 'era_plateau', 'hearing_report', 'dotcom_y2k_oncall', 'pre_cd_rom', 'floor_next_door']) {
      const m = marked(s, id);
      expect(m.labels, id).toEqual([]);
      expect(m.size, id).not.toBe('company');
    }
  });

  it('asks again about a price over half the cash in hand, without the mark', () => {
    expect(marked(floor(82000), 'conference_expo')).toMatchObject({ labels: [] });
    expect(marked(floor(82000), 'conference_expo').size).not.toBe('company');
    expect(marked(floor(78000), 'conference_expo')).toEqual({ size: 'company', labels: [] });
    expect(costlyChoices(floor(78000), { eventId: 'conference_expo', subjectId: null })).toEqual([false, false, true]);
    // With no cash in hand, any price is too much.
    expect(costlyChoices(floor(-5000), { eventId: 'conference_expo', subjectId: null })).toEqual([false, true, true]);
  });

  it('leaves out the price of a choice nobody can pick', () => {
    // The big booth needs the Office Floor.
    expect(costlyChoices(company(60000), { eventId: 'conference_expo', subjectId: null })).toEqual([false, false, false]);
    expect(marked(company(60000), 'conference_expo').size).not.toBe('company');
    expect(marked(floor(60000), 'conference_expo').size).toBe('company');
  });

  it('asks again about such a price even when the data calls the card ordinary or small', () => {
    const ev = EVENTS.conference_expo;
    try {
      for (const size of ['ordinary', 'small']) {
        ev.size = size;
        expect(marked(floor(900000), ev.id)).toEqual({ size, labels: [] });
        expect(marked(floor(78000), ev.id)).toEqual({ size: 'company', labels: [] });
      }
    } finally { delete ev.size; }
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

  it('is small only for the eleven questions designer listed, in any start, office or bank balance', () => {
    const small = new Set();
    for (const startEra of Object.keys(B.eraStarts)) for (const officeStage of [0, 1, 2]) {
      const s = createGame({ seed: 1, companyName: 'Test Co', startEra });
      Object.assign(s, { officeStage, week: 60 });
      for (const cash of [-5000, 50000, 200000, 1e6, 5e8]) {
        s.cash = cash;
        for (const ev of Object.values(EVENTS)) if (ev.choices && !ev.letter && !ev.id.startsWith('ai_interview') && size(s, ev.id, s.staff[0].id) === 'small') small.add(ev.id);
      }
    }
    expect([...small].sort()).toEqual(['agent_invoice', 'ai_skeptic_speech', 'app_store_rejection', 'cloud_bill', 'dotcom_sock_pivot', 'family_checkin',
      'incumbent_copies_flavor', 'pet_mishap', 'robot_kicked', 'tabs_or_spaces', 'web2_grey_png']);
  });

  it('is never small when a choice moves over a tenth of the cash in hand', () => {
    const s = createGame({ seed: 3, companyName: 'Test Co', startEra: 'agents' });
    // The agents' invoice has no amount in its data: only choiceEffects knows it.
    const bill = (cash) => { s.cash = cash; return size(s, 'agent_invoice'); };
    const due = -choiceEffects(s, { eventId: 'agent_invoice', subjectId: null })[0].find((x) => x.key === 'cash').amount;
    expect(due).toBeGreaterThan(0);
    expect(bill(100000)).not.toBe('small');
    expect(bill(5e6)).toBe('small');
    expect(bill(due * 10 - 10)).toBe('ordinary');
    expect(bill(due * 10 + 10)).toBe('small');
  });

  it('counts money coming in too, and money coming later, also when the data says small', () => {
    const ev = EVENTS[SMALL];
    const keep = ev.choices[0].effects;
    try {
      for (const effects of [{ cash: 20000 }, { cash: -20000 }, { later: [{ inWeeks: 4, effects: { cash: 20000 } }] }]) {
        ev.choices[0].effects = effects;
        for (const data of [undefined, 'small']) {
          if (data) ev.size = data;
          expect(size(company(199000), SMALL)).toBe('ordinary');
          expect(size(company(201000), SMALL)).toBe('small');
          delete ev.size;
        }
      }
      // A choice nobody can pick moves nothing.
      ev.choices[0].effects = { cash: 20000 };
      ev.choices[0].requires = 'stage1';
      ev.size = 'small';
      expect(size(company(199000), SMALL)).toBe('small');
      expect(size(floor(199000), SMALL)).toBe('ordinary');
    } finally { ev.choices[0].effects = keep; delete ev.choices[0].requires; delete ev.size; }
  });

  it('is never small for the bank install or the growth push, however rich the company', () => {
    for (const id of ['onprem_bank', 'investor_growth_push']) expect(size(company(5e7), id), id).toBe('ordinary');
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
      expect(s.pendingDecision.choices.map((c) => c.agree)).toEqual(companyChoices({ eventId: 'vc_offer' }));
      expect(s.pendingDecision.choices.some((c) => c.agree)).toBe(true);
      const dear = floor(30000);
      present(dear, 'conference_expo');
      expect(dear.pendingDecision.size).toBe('company');
      expect(dear.pendingDecision.choices.every((c) => c.agree === false)).toBe(true);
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

  it('opens as an ordinary card while the switch is off', () => {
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
    for (const bot of ['sensible', 'follower', 'recklessHumans']) for (const seed of [3, 4]) {
      let answered = 0;
      const r = runBot(bot, seed, 400, { onWeek: (s) => {
        // Small questions are too rare to count on one opening by itself.
        if (s.week === 50) present(s, SMALL, s.staff[0].id);
        expect(s.pendingDecision?.size).not.toBe('small');
        answered += s.chatPrompts.filter((p) => p.kind === SMALL && p.size === 'small' && p.resolved && p.resolved.choice !== null).length;
      } });
      assertFinite(r.state);
      expect(answered, `${bot} ${seed}`).toBeGreaterThan(0);
    }
  });
});
