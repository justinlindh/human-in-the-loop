// Prices in the questions that come to the player grow with the company's income (#3459), behind B.bigQuestions.enabled.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { choiceEffects, costlyChoices, dispatch, priceScale, questionPrice } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { scales } from '../../src/sim/question-prices.js';
import { fillText, raiseDecision, summitCost } from '../../src/sim/events.js';
import { processScheduled } from '../../src/sim/effects.js';
import { EVENTS } from '../../src/data/events.js';
import { B } from '../../src/sim/balance.js';
import { game, addStaff, addProduct, addDesks, pinPacing } from './helpers.js';

const Q = B.bigQuestions;
let keep;
const switches = (on) => { for (const k of ['bigQuestions', 'falling', 'squadLeads']) B[k].enabled = on; };
beforeEach(() => { keep = structuredClone({ bigQuestions: Q, falling: B.falling, squadLeads: B.squadLeads }); switches(true); });
afterEach(() => { for (const [k, v] of Object.entries(keep)) Object.assign(B[k], v); });
pinPacing({ askQueue: true, askExpiry: true, askRates: true, quietEvents: true, smallDecisions: true });

const raise = (s, id, subjectId = null) => raiseDecision(makeCtx(s), id, subjectId);
const present = (s) => dispatch(s, { type: 'presentAsk' });
// Opens the card as the player gets it: through the line, or at once when `asked`.
function open(s, id, subjectId = null) {
  expect(raise(s, id, subjectId), `${id} is raised`).toBe(true);
  if (!s.pendingDecision) expect(present(s).ok, `${id} opens`).toBe(true);
  expect(s.pendingDecision?.eventId).toBe(id);
  return s.pendingDecision;
}
const answer = (s, choice) => dispatch(s, { type: 'resolveDecision', choice });

// A company at week 300 that earned `income` a month in each of the last 13 weeks.
function company(income = 470000) {
  const s = game(1);
  Object.assign(s, { week: 300, candidatesWeek: 300, cash: 5e6, rival: null, officeStage: 1, asks: [], scheduled: [], pendingDecision: null });
  addDesks(s, 4);
  addStaff(s, 'engineer', 'senior');
  addStaff(s, 'designer', 'senior');
  addProduct(s, { mrr: income, customers: 400 });
  earned(s, income);
  return s;
}
function earned(s, income, weeks = 20) {
  s.history = Array.from({ length: weeks }, (_, i) => ({ week: s.week - weeks + i, mrr: income }));
}

describe('how much prices grow', () => {
  it('not at all up to $100K a month, and with income above that', () => {
    for (const [income, scale] of [[0, 1], [90000, 1], [100000, 1], [470000, 4.7], [2.4e6, 24]]) {
      expect(priceScale(company(income)), `${income}`).toBeCloseTo(scale, 9);
    }
  });

  it('rounds to two digits, and leaves an amount alone at today\'s price', () => {
    expect(questionPrice(company(470000), 40000)).toBe(190000);
    expect(questionPrice(company(300000), 40000)).toBe(120000);
    expect(questionPrice(company(2.4e6), 40000)).toBe(960000);
    expect(questionPrice(company(90000), 12345)).toBe(12345);
    expect(questionPrice(company(101000), 1290), 'never below today\'s').toBe(1300);
    expect(questionPrice(company(100100), 1240)).toBe(1240);
  });

  it('takes the last 13 weeks, or as many as a young company has', () => {
    const s = company(0);
    s.history = Array.from({ length: 30 }, (_, i) => ({ week: 270 + i, mrr: i < 17 ? 9e6 : 200000 }));
    expect(priceScale(s)).toBeCloseTo(2, 9);
    earned(s, 300000, 4);
    expect(priceScale(s)).toBeCloseTo(3, 9);
  });

  it('counts boxes by the week, as a month, with nothing for a week without a sale', () => {
    const s = company(0);
    const net = 100000;
    s.products[0].boxed = { salesHistory: [{ week: 200, net: 9e6 }, ...Array.from({ length: 6 }, (_, i) => ({ week: 294 + i, net }))] };
    expect(priceScale(s)).toBeCloseTo((6 * net) / 13 * (52 / 12) / Q.income, 9);
    s.products[0].boxed.salesHistory = [{ week: 299, net: -9e6 }];
    earned(s, 50000);
    expect(priceScale(s), 'refunds never take it below zero').toBe(1);
  });

  it('is 1 while the feature is off', () => {
    switches(false);
    const s = company();
    expect(priceScale(s)).toBe(1);
    expect(questionPrice(s, 40000)).toBe(40000);
  });
});

describe('a card with grown prices', () => {
  it('names the price, shows it, and takes it', () => {
    const s = company();
    const d = open(s, 'conference_expo');
    expect(d.priceScale).toBeCloseTo(4.7, 9);
    expect(d.choices[2].hint).toMatch(/^-\$190k, brand \+5, hype \+25\. Needs the Office Floor/);
    expect(d.choices[1].hint).toMatch(/^-\$71k, brand \+2, hype \+10 on newest product/);
    expect(choiceEffects(s, d)[2].find((p) => p.key === 'cash').amount).toBe(-190000);
    const { cash } = s;
    expect(answer(s, 2).ok).toBe(true);
    expect(cash - s.cash).toBe(190000);
  });

  it('keeps its price when income changes while it is open', () => {
    const s = company();
    open(s, 'conference_expo');
    earned(s, 2e6);
    const { cash } = s;
    answer(s, 2);
    expect(cash - s.cash).toBe(190000);
  });

  it('says what each choice costs, in dollars and in weeks of income', () => {
    const d = open(company(), 'conference_expo');
    expect(d.choices.map((c) => c.cost)).toEqual([null, { amount: 71000, incomeWeeks: 0.7 }, { amount: 190000, incomeWeeks: 1.8 }]);
  });

  it('has no weeks of income without any income', () => {
    const d = open(company(0), 'conference_expo');
    expect(d.choices[1].cost).toEqual({ amount: 15000, incomeWeeks: null });
  });

  it('grows what comes in too', () => {
    const s = company();
    const d = open(s, 'is_it_kielbasa');
    const sell = EVENTS.is_it_kielbasa.choices.findIndex((c) => c.effects.cash > 0);
    expect(d.choices[sell].hint).toMatch(/pays \$120k$/);
    expect(d.choices[sell].cost).toBe(null);
    const { cash } = s;
    answer(s, sell);
    expect(s.cash - cash).toBe(120000);
  });

  it('asks for a second press by the grown price', () => {
    const s = company();
    s.cash = 300000;
    const d = open(s, 'conference_expo');
    expect(costlyChoices(s, d)).toEqual([false, false, true]);
    expect(d.size).toBe('company');
  });

  it('also grows a gamble, with the odds untouched', () => {
    const s = company();
    const d = open(s, 'agent_runaway_spend');
    const beg = EVENTS.agent_runaway_spend.choices.findIndex((c) => c.effects.gamble);
    expect(d.choices[beg].hint).toBe('Half the time you still pay $140k');
    const seen = new Set();
    for (let i = 0; i < 20; i++) {
      const t = structuredClone(s);
      t.rng.s += i * 7919;
      const { cash } = t;
      expect(answer(t, beg).ok).toBe(true);
      seen.add(cash - t.cash);
    }
    for (const x of seen) expect([0, 140000]).toContain(x);
  });
});

describe('what an answer brings later', () => {
  let effects;
  beforeEach(() => { effects = EVENTS.rebrand.choices[0].effects; });
  afterEach(() => { EVENTS.rebrand.choices[0].effects = effects; });

  it('uses the price of the day the card opened, in the list of coming cash and in the toast', () => {
    EVENTS.rebrand.choices[0].effects = { cash: -20000, later: [{ inWeeks: 6, note: 'Logo invoice', effects: { cash: -10000, cond: { test: 'stage1', then: { cash: -1000 } } } }] };
    const s = company();
    const d = open(s, 'rebrand', s.staff[0].id);
    expect(d.choices[0].cost.amount, 'now and later together').toBe(94000 + 47000 + 4700);
    answer(s, 0);
    expect(s.scheduled[0].payload.effects.cash).toBe(-47000);
    expect(EVENTS.rebrand.choices[0].effects.later[0].effects.cash, 'the data is untouched').toBe(-10000);
    earned(s, 2e6);
    s.week += 6;
    const { cash } = s;
    const ctx = makeCtx(s);
    processScheduled(ctx);
    expect(cash - s.cash).toBe(47000 + 4700);
    expect(ctx.events.find((e) => e.type === 'toast').text).toBe('Logo invoice: -$47,000.');
  });

  it('passes its scale on to a follow-up question, also through the line', () => {
    const s = company();
    open(s, 'hearing_summons');
    answer(s, EVENTS.hearing_summons.choices.findIndex((c) => c.effects.followUp && c.effects.cash));
    earned(s, 2e6);
    s.week += 13;
    processScheduled(makeCtx(s));
    if (!s.pendingDecision) present(s);
    expect(s.pendingDecision.eventId).toBe('hearing_report');
    expect(s.pendingDecision.priceScale).toBeCloseTo(4.7, 9);
    expect(s.pendingDecision.choices[0].hint).toMatch(/^-\$190k; /);
  });
});

describe('the AI Summit', () => {
  it('costs the larger of today\'s price and the scale without the era', () => {
    const s = company();
    const today = summitCost(s, 'small');
    expect(summitCost(s, 'small', 1)).toBe(today);
    expect(summitCost(s, 'small', 4.7)).toBe(Math.max(today, 94000));
    expect(summitCost(s, 'big', 1.01)).toBe(Math.max(summitCost(s, 'big'), 81000));
  });

  it('takes the price it names', () => {
    const s = company();
    const d = { eventId: 'ai_summit', subjectId: null, vars: { priceScale: 4.7 } };
    expect(fillText(s, null, EVENTS.ai_summit.choices[1].hint, null, d.vars)).toMatch(/^-\$94k, /);
    expect(choiceEffects(s, d)[1].find((p) => p.key === 'cash').amount).toBe(-94000);
  });
});

describe('Clive, the millennium consultant', () => {
  it('charges and checks the grown fee', () => {
    const s = company();
    expect(scales(EVENTS.dotcom_y2k_oncall)).toBe(true);
    const at = EVENTS.dotcom_y2k_oncall.choices.findIndex((c) => c.requires);
    const d = { eventId: 'dotcom_y2k_oncall', subjectId: null, vars: { priceScale: 4.7 } };
    s.cash = 30000;
    s.pendingDecision = { ...d, choices: EVENTS.dotcom_y2k_oncall.choices.map(() => ({})) };
    expect(answer(s, at).ok).toBe(false);
    expect(fillText(s, null, EVENTS.dotcom_y2k_oncall.choices[at].hint, null, d.vars)).toMatch(/^\$42k\. /);
  });
});

describe('what keeps today\'s price', () => {
  it('every exception, as a whole question', () => {
    for (const id of ['founding_funding', 'vc_offer', 'incubator_house', 'bridge_loan', 'family_checkin', 'outage_unfixable', 'pre_cd_rom', 'dotcom_ipo_frenzy', 'dotcom_bust']) {
      expect(scales(EVENTS[id]), id).toBe(false);
    }
    const s = company();
    const d = open(s, 'bridge_loan');
    expect(d.priceScale).toBe(1);
    expect(d.choices[0].hint).toMatch(/^\+\$60k now; repay \$72k /);
    const { cash } = s;
    answer(s, 0);
    expect(s.cash - cash).toBe(60000);
    expect(s.scheduled[0].payload.effects.cash).toBe(-72000);
  });

  it('the small questions the office answers', () => {
    for (const id of ['hackathon', 'team_offsite', 'cloud_bill', 'rival_jab', 'alumni_reunion', 'printer_jam', 'banner_company']) expect(scales(EVENTS[id]), id).toBe(false);
  });

  it('but not attacks, new eras, the lockdown, the hearing and the mission\'s tests', () => {
    for (const id of ['supply_chain', 'data_exfiltration', 'agent_db_wipe', 'era_agents', 'era_consolidation', 'era_plateau', 'web2_recovery', 'lockdown_start', 'hearing_summons', 'mission_test_support']) {
      expect(scales(EVENTS[id]), id).toBe(true);
    }
  });
});

describe('the words', () => {
  const texts = (ev) => [ev.title, ev.text, ...ev.choices.flatMap((c) => [c.label, c.hint, c.outcome])].filter(Boolean);
  const asked = Object.values(EVENTS).filter((ev) => ev.choices);

  it('name no fixed amount in a question whose prices grow', () => {
    for (const ev of asked.filter(scales)) {
      for (const t of texts(ev)) expect(t.replace(/\{[^}]*\}/g, ''), ev.id).not.toMatch(/\$\d/);
    }
  });

  it('name each amount the answer moves, and read as today at today\'s price', () => {
    const s = company(0);
    for (const ev of asked) {
      for (const t of texts(ev)) {
        for (const [, amount, today] of t.matchAll(/\{\$(\d+)\|([^}]+)\}/g)) {
          const n = parseFloat(today.replace(/[$,]/g, '')) * (/k$/i.test(today) ? 1000 : 1);
          expect(n, `${ev.id}: ${today}`).toBe(Number(amount));
          expect(fillText(s, null, t, null, {})).toContain(today);
        }
        expect(fillText(s, null, t, null, {}), ev.id).not.toMatch(/\{\$/);
      }
    }
  });
});

describe('switched off', () => {
  it('a card is as today, with none of the new fields', () => {
    switches(false);
    const s = company();
    const d = open(s, 'conference_expo');
    expect(d).not.toHaveProperty('priceScale');
    expect(d.vars).not.toHaveProperty('priceScale');
    expect(d.choices[2]).not.toHaveProperty('cost');
    expect(d.choices[2].hint).toBe('-$40k, brand +5, hype +25. Needs the Office Floor');
  });
});
