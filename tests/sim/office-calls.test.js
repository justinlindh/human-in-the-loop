import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { makeCtx } from '../../src/sim/registry.js';
import { raiseDecision, carefulChoice, hasStakes } from '../../src/sim/events.js';
import { processScheduled, freeMentor } from '../../src/sim/effects.js';
import { founderCall, structural } from '../../src/sim/value.js';
import { cashWarning, runway } from '../../src/sim/needs.js';
import { weeklyRevenue, weeklyCosts } from '../../src/sim/economy.js';
import { defaultChoiceOf } from '../../src/sim/asks.js';
import { game, addStaff, addDesks, addProduct, pinPacing } from './helpers.js';

pinPacing({ quietEvents: true, askRates: true, askQueue: false });

function company() {
  const s = game(1);
  s.week = 60;
  s.cash = 500000;
  addDesks(s, 6);
  const senior = addStaff(s, 'engineer', 'senior', { remote: false, hiredWeek: 0 });
  const junior = addStaff(s, 'engineer', 'junior', { remote: false, hiredWeek: 0 });
  addProduct(s, { name: 'Ledgerly', customers: 300, mrr: 1000 });
  return { s, senior, junior };
}
// Sets cash so that `weeks` whole weeks of it are left at this week's net.
function leaveWeeks(s, weeks) {
  const net = weeklyRevenue(s) - Object.values(weeklyCosts(s)).reduce((a, v) => a + v, 0);
  expect(net).toBeLessThan(0);
  s.cash = -net * (weeks + 0.5);
  expect(runway(s).weeks).toBe(weeks);
}
const quietly = (s, eventId, subjectId = null) => {
  const ctx = makeCtx(s);
  expect(raiseDecision(ctx, eventId, subjectId, { quiet: true })).toBe(true);
  return ctx.events.find((e) => e.type === 'quietEvent').choice;
};
const label = (id, i) => EVENTS[id].choices[i].label;
const build = (s, person, kind) => {
  s.projects.push({ id: `j_${kind}`, kind, name: 'Build', productId: null, progress: 10, pointsNeeded: 100 });
  person.assignment = { type: 'project', targetId: `j_${kind}` };
};
const withEvent = (ev, fn) => {
  EVENTS[ev.id] = ev;
  try { return fn(ev); } finally { delete EVENTS[ev.id]; }
};

describe('issue #2200: the four-day week is the founder\'s call', () => {
  it('unseen, the office does not start the trial', () => {
    const { s } = company();
    const founder = s.staff.find((p) => p.founder);
    expect(founderCall(s, EVENTS.four_day_week.choices[0], founder.id)).toBe(true);
    expect(label('four_day_week', quietly(s, 'four_day_week', founder.id))).toBe('Not now');
    expect(s.modifiers).toEqual([]);
  });

  it('an unseen review goes back to five days', () => {
    const { s } = company();
    expect(label('four_day_week_review', quietly(s, 'four_day_week_review'))).toBe('Back to five days');
    expect(s.modifiers).toEqual([]);
    expect(s.scheduled.filter((x) => x.kind === 'event')).toEqual([]);
  });

  it('a trial the player started brings its review as a card', () => {
    const { s } = company();
    s.scheduled = [{ id: 'sch_t', week: s.week, kind: 'event', payload: { eventId: 'four_day_week_review', subjectId: null } }];
    processScheduled(makeCtx(s));
    expect(s.pendingDecision?.eventId).toBe('four_day_week_review');
  });

  it('a review card nobody answers goes back to five days as well', () => {
    expect(label('four_day_week_review', defaultChoiceOf(EVENTS.four_day_week_review))).toBe('Back to five days');
  });

  it('a choice is judged on what it does when nobody sees it', () => {
    const { s, senior } = company();
    const c = EVENTS.no_show.choices[defaultChoiceOf(EVENTS.no_show)];
    expect(structural(s, c.effects, senior.id)).toBe(true);
    expect(founderCall(s, c, senior.id)).toBe(false);
  });
});

describe('issue #2200: nobody is moved off a product being built', () => {
  it.each(['new', 'update'])('a mentor busy on a project of kind %s stays on it', (kind) => {
    const { s, senior, junior } = company();
    for (const p of s.staff) if (p !== senior && p !== junior) p.assignment = { type: 'mentor', targetId: 'someone' };
    build(s, senior, kind);
    expect(freeMentor(s, junior)).toBe(senior);
    expect(founderCall(s, { effects: { assign: { type: 'mentor' } } }, junior.id)).toBe(true);
    const i = quietly(s, 'junior_asks_mentor', junior.id);
    expect(EVENTS.junior_asks_mentor.choices[i].effects.assign).toBeUndefined();
    expect(senior.assignment).toEqual({ type: 'project', targetId: `j_${kind}` });
  });

  it('a mentor who is free, or on other work, can still be paired up', () => {
    const { s, senior, junior } = company();
    const fx = { effects: { assign: { type: 'mentor' } } };
    for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
    expect(founderCall(s, fx, junior.id)).toBe(false);
    for (const kind of ['craft', 'research', 'refactor', 'migration']) {
      build(s, senior, kind);
      expect(founderCall(s, fx, junior.id), kind).toBe(false);
    }
  });

  it('the junior being on the build does not block the pairing, since they stay where they are', () => {
    const { s, senior, junior } = company();
    senior.assignment = { type: 'idle', targetId: null };
    build(s, junior, 'new');
    expect(freeMentor(s, junior)).not.toBe(junior);
    for (const p of s.staff) if (p !== junior) p.assignment = { type: 'idle', targetId: null };
    expect(founderCall(s, { effects: { assign: { type: 'mentor' } } }, junior.id)).toBe(false);
  });

  it('a hard problem or a sabbatical moves the person themselves', () => {
    const { s, senior } = company();
    for (const type of ['hardProblem', 'sabbatical']) {
      senior.assignment = { type: 'idle', targetId: null };
      expect(founderCall(s, { effects: { assign: { type } } }, senior.id), type).toBe(false);
      s.projects = [];
      build(s, senior, 'new');
      expect(founderCall(s, { effects: { assign: { type } } }, senior.id), type).toBe(true);
    }
  });
});

describe('issue #2200: near the end of the runway the office takes the free skip', () => {
  const small = { effects: { cash: -1 } };
  const hurt = { effects: { modifier: { key: 'output', value: -0.01, weeks: 2 } } };

  it('follows the NEEDS YOU runway line, and the red', () => {
    const { s } = company();
    leaveWeeks(s, B.needsYou.runwayWeeks + 1);
    expect(cashWarning(s)).toBe(false);
    leaveWeeks(s, B.needsYou.runwayWeeks);
    expect(cashWarning(s)).toBe(true);
    s.cash = -100;
    expect(cashWarning(s)).toBe(true);
  });

  it('any cash spend or harmful modifier is a founder call then, however small, and not before', () => {
    const { s } = company();
    leaveWeeks(s, B.needsYou.runwayWeeks + 1);
    expect(founderCall(s, small)).toBe(false);
    expect(founderCall(s, hurt)).toBe(false);
    leaveWeeks(s, B.needsYou.runwayWeeks);
    expect(founderCall(s, small)).toBe(true);
    expect(founderCall(s, hurt)).toBe(true);
    expect(founderCall(s, { effects: { modifier: { key: 'churn', value: 0.05, weeks: 4 } } })).toBe(true);
    expect(founderCall(s, { effects: { later: [{ inWeeks: 2, effects: { cash: -1 } }] } })).toBe(true);
    for (const fx of [{ consultants: true }, { ransom: true }, { agentAudit: true }, { agentInvoice: 1 }, { summit: 'small' }]) {
      expect(founderCall(s, { effects: fx }), JSON.stringify(fx)).toBe(true);
    }
  });

  it('free choices, helpful modifiers and declining a summit stay with the office', () => {
    const { s } = company();
    leaveWeeks(s, 4);
    for (const fx of [undefined, {}, { teamMeaning: -1 }, { summit: 'skip' },
      { modifier: { key: 'output', value: 0.05, weeks: 4 } }, { modifier: { key: 'churn', value: -0.05, weeks: 4 } }]) {
      expect(founderCall(s, { effects: fx }), JSON.stringify(fx)).toBe(false);
    }
  });

  it('a rolled event takes the free choice over a better one that costs a little', () => {
    const { s } = company();
    withEvent({ id: '__test_spend', kind: 'staff', title: 'Test card', subject: null, defaultChoice: 0,
      choices: [{ label: 'Spend', effects: { cash: -50, brand: 3 } }, { label: 'Skip', effects: {} }] }, (ev) => {
      expect(carefulChoice(s, ev, [0, 1])).toBe(0);
      leaveWeeks(s, 8);
      expect(quietly(s, ev.id)).toBe(1);
    });
  });

  it('an event marked quiet leaves its default for a free choice too', () => {
    const { s } = company();
    expect(label('pet_mishap', quietly(s, 'pet_mishap'))).toBe('Laugh it off');
    leaveWeeks(s, 6);
    expect(label('pet_mishap', quietly(s, 'pet_mishap'))).toBe('Pets stay home on demo days');
  });

  it('when every choice costs something, the default stands', () => {
    const { s } = company();
    leaveWeeks(s, 6);
    expect(label('printer_jam', quietly(s, 'printer_jam'))).toBe('Call the repair line');
  });

  it.each([12000, 40000, 100000])('a rolled event whose every choice costs something is judged without the cash warning (cash %i)', (cash) => {
    const { s } = company();
    s.era.id = 'classic';
    s.products[0].mrr = 0;
    s.cash = cash;
    while (!cashWarning(s)) addStaff(s, 'engineer', 'senior', { hiredWeek: 0 });
    expect(EVENTS.cloud_bill.choices.every((c) => founderCall(s, c))).toBe(true);
    expect(label('cloud_bill', quietly(s, 'cloud_bill'))).toBe('Spend a sprint optimizing');
    expect(s.cash).toBe(cash);
  });

  it('that fallback keeps the other founder calls, and the default when nothing else is left', () => {
    const { s } = company();
    leaveWeeks(s, 6);
    const ev = { id: '__test_all', defaultChoice: 0, choices: [{ effects: { cash: -s.cash / 2 } }, { effects: { pivot: true, brand: 9 } }, { effects: { cash: -10 } }] };
    expect(carefulChoice(s, ev, [0, 1, 2])).toBe(2);
    expect(carefulChoice(s, ev, [0, 1])).toBe(0);
  });

  it('a spend near the end of the runway gives an event stakes', () => {
    const { s } = company();
    const ev = { choices: [small, { effects: {} }] };
    expect(hasStakes(s, ev)).toBe(false);
    leaveWeeks(s, 8);
    expect(hasStakes(s, ev)).toBe(true);
  });
});
