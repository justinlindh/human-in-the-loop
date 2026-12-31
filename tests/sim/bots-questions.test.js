// How the bots answer the big questions (#3459): well, badly, or as the office would.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PLAY, assertFinite, botDecide, runBot } from '../../src/sim/bots.js';
import { QUESTION_STYLES } from '../../src/sim/bots-questions.js';
import { makeCtx } from '../../src/sim/registry.js';
import { officeAnswer, raiseDecision } from '../../src/sim/events.js';
import { EVENTS } from '../../src/data/events.js';
import { B } from '../../src/sim/balance.js';
import { game, addStaff, addProduct, addDesks } from './helpers.js';

const SWITCHES = ['bigQuestions', 'falling', 'squadLeads', 'bigTraining'];
let keep;
const switches = (on) => { for (const k of ['bigQuestions', 'falling', 'squadLeads']) B[k].enabled = on; };
beforeEach(() => { keep = SWITCHES.map((k) => B[k].enabled); });
afterEach(() => { SWITCHES.forEach((k, i) => { B[k].enabled = keep[i]; }); });

function play(questions, enabled, { seed = 3, weeks = 420, bot = 'balanced', startEra = 'classic', more = {} } = {}) {
  switches(enabled);
  const answered = [];
  const r = runBot(bot, seed, weeks, { founding: { startEra }, options: { ...(questions ? { questions } : {}), ...more },
    onEvents: (events) => answered.push(...events.filter((e) => e.type === 'botAnswered')),
    onWeek: (s) => { if (s.week % 50 === 0) assertFinite(s); } });
  return { s: r.state, answered };
}

// A company at week 300 with a floor, four people and one product with a model behind it.
function company({ mrr = 40000, score = 6, launchedWeek = 100 } = {}) {
  const s = game(1);
  Object.assign(s, { week: 300, candidatesWeek: 300, cash: 1e6, rival: null, officeStage: 1, asks: [], scheduled: [], pendingDecision: null });
  addDesks(s, 4);
  addStaff(s, 'engineer', 'senior');
  addStaff(s, 'designer', 'senior');
  addProduct(s, { mrr, customers: 400, score, launchedWeek, model: 'chatgbt' });
  return s;
}
const open = (s, id, subjectId = null) => {
  const { eras } = EVENTS[id];
  if (eras && !eras.includes(s.era.id)) s.era = { ...s.era, id: eras[0] };
  raiseDecision(makeCtx(s), id, subjectId, { asked: true });
  expect(s.pendingDecision?.eventId).toBe(id);
  return s;
};
// What a bot told to answer in this style does with the card that is open.
function reply(from, style, bot = 'balanced') {
  const s = structuredClone(from);
  let told = null;
  botDecide(bot, s, { questions: style, onEvents: (events) => { told ??= events.find((e) => e.type === 'botAnswered') ?? null; } });
  return told;
}
const choice = (s, style) => reply(s, style)?.choice;

describe('switched off', () => {
  it.each([['preinternet', 'sensible', 1], ['classic', 'balanced', 2], ['agents', 'automateAll', 2]])(
    'no way to answer reaches a game from %s by %s (seed %i)', (startEra, bot, seed) => {
      const plain = JSON.stringify(play(null, false, { startEra, bot, seed, weeks: 700 }).s);
      for (const style of ['well', 'office', 'badly']) {
        const x = play(style, false, { startEra, bot, seed, weeks: 700 });
        expect(JSON.stringify(x.s)).toBe(plain);
        expect(x.answered).toEqual([]);
      }
    }, 120000);
});

describe('how they answer', () => {
  it('is a part of how every bot plays, as it would by itself unless told', () => {
    expect(PLAY.questions).toEqual(QUESTION_STYLES);
    expect(PLAY.questions[0]).toBe('usual');
    const x = play('usual', true);
    expect(JSON.stringify(x.s)).toBe(JSON.stringify(play(null, true).s));
    expect(x.answered).toEqual([]);
  }, 90000);

  it('leaves a small question to the bot', () => {
    switches(true);
    const s = company();
    raiseDecision(makeCtx(s), 'coffee_wanted', s.staff[1].id, { asked: true });
    expect(s.pendingDecision?.big).toBeFalsy();
    expect(reply(s, 'well')).toBe(null);
  });

  it('SaaSCon: the big booth for a product that has just launched, home for an old one', () => {
    switches(true);
    const fresh = open(company({ launchedWeek: 295 }), 'conference_expo');
    expect([choice(fresh, 'well'), choice(fresh, 'badly')]).toEqual([2, 0]);
    const old = open(company({ launchedWeek: 100 }), 'conference_expo');
    expect([choice(old, 'well'), choice(old, 'badly')]).toEqual([0, 2]);
  });

  it('AI Summit: the big part only when it will probably go well', () => {
    switches(true);
    expect(choice(open(company({ score: 9 }), 'ai_summit'), 'well')).toBe(2);
    const weak = open(company({ score: 3 }), 'ai_summit');
    expect(choice(weak, 'well')).not.toBe(2);
    expect(choice(weak, 'badly')).toBe(2);
  });

  it('a recruiter: keeps somebody who leads a squad, and lets somebody easy to replace go', () => {
    switches(true);
    const s = company();
    const p = s.staff.at(-1);
    s.squads = [{ id: 'sq1', name: 'A', memberIds: [p.id], leadId: p.id, cohesion: 0 }];
    const lead = open(s, 'poached_by_bigco', p.id);
    expect([choice(lead, 'well'), choice(lead, 'badly')]).toEqual([0, 1]);
    const t = company();
    t.squads = [];
    const other = open(t, 'poached_by_bigco', t.staff.at(-1).id);
    expect([choice(other, 'well'), choice(other, 'badly')]).toEqual([2, 0]);
  });

  it('the biggest customer: calls the bluff behind a good product and pays behind a weak one', () => {
    switches(true);
    const at = (score) => { const s = company({ score }); return open(s, 'big_customer_threat', s.products.at(-1).id); };
    expect([choice(at(9), 'well'), choice(at(9), 'badly')]).toEqual([1, 0]);
    expect([choice(at(3), 'well'), choice(at(3), 'badly')]).toEqual([0, 1]);
  });

  it('takes the next best when the best is closed', () => {
    switches(true);
    const s = open(company({ launchedWeek: 295 }), 'conference_expo');
    s.pendingDecision.choices[2].available = false;
    expect(choice(s, 'well')).toBe(1);
  });

  it('counts a price in weeks of income, so cash in the bank and a price that grew with income change nothing', () => {
    switches(true);
    const best = (id, mrr, cash) => {
      const s = Object.assign(company({ mrr }), { cash });
      return reply(open(s, id, EVENTS[id].subject ? s.staff.at(-1).id : null), 'well').best;
    };
    for (const id of ['efficiency_consultants', 'ai_summit_panel', 'rebrand']) {
      const small = best(id, 100000, 1e6);
      expect(best(id, 100000, 1e9), id).toBe(small);
      expect(best(id, 4e6, 1e9), id).toBe(small);
    }
  });

  it('as the office would: what it did with the question before, also for somebody it was asked about already', () => {
    switches(true);
    const s = company();
    const p = s.staff.at(-1);
    const first = open(s, 'pay_equity_question', p.id);
    const fresh = structuredClone(first);
    expect(choice(first, 'office')).toBe(officeAnswer(fresh, EVENTS.pay_equity_question, p.id));
    const expo = open(company(), 'conference_expo');
    expect(choice(expo, 'office')).toBe(officeAnswer(expo, EVENTS.conference_expo, null));
    // Asked about the same person again, the office settles it another way.
    const again = company();
    const who = again.staff.find((x) => x.founder).id;
    const told = [], office = [];
    for (const repeat of [false, true]) {
      open(again, 'rebrand', who);
      office.push(officeAnswer(again, EVENTS.rebrand, who, repeat));
      botDecide('balanced', again, { questions: 'office', onEvents: (events) => told.push(...events.filter((e) => e.type === 'botAnswered')) });
      again.pendingDecision = null;
    }
    expect(office[0]).not.toBe(office[1]);
    expect(told.map((e) => e.choice)).toEqual(office);
    // Nobody answers a letter today.
    const mail = company();
    mail.era = { ...mail.era, id: 'chatgbt' };
    mail.stats.launches = 1;
    const deal = open(mail, 'mail:partnership_offer', mail.products.at(-1).id);
    expect(choice(deal, 'office')).toBe(EVENTS['mail:partnership_offer'].choices.length - 1);
  });
});

describe('whole games', () => {
  it.each(['well', 'office', 'badly'])('%s answers every big question, and says how good its answer was', (style) => {
    B.bigTraining.enabled = true;
    const x = play(style, true, { startEra: 'chatgbt', weeks: 500, more: { leads: 'good', training: 'little', updates: 'well' } });
    expect(x.answered.length).toBeGreaterThan(5);
    for (const a of x.answered) {
      expect(EVENTS[a.eventId].big, a.eventId).toBeTruthy();
      expect(a.open).toContain(a.choice);
      expect(a.open).toContain(a.best);
      if (a.open.length > 1) expect(a.best).not.toBe(a.worst);
      if (style !== 'office') expect(a.choice).toBe(style === 'well' ? a.best : a.worst);
    }
    assertFinite(x.s);
  }, 120000);
});
