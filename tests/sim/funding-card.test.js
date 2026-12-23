import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { choiceEffects, createGame, dispatch, scoreRun, tick } from '../../src/sim/index.js';
import { botDecide, botTurn, runBot } from '../../src/sim/bots.js';
import { ERA_STARTS } from '../../src/data/era-modes.js';
import { FUNDING_IDS } from '../../src/data/funding.js';
import { EVENTS } from '../../src/data/events.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { snapshot } from './helpers.js';

const ask = (over = {}) => createGame({ seed: 5, companyName: 'Payer', funding: 'ask', ...over });
const start = (s, over = {}) => dispatch(s, { type: 'startProject', kind: 'new', name: 'Ledgerly', category: s.market.unlockedCategories[0], angle: s.market.unlockedAngles[0], model: null, size: 'small', ...over });
const answer = (s, id) => dispatch(s, { type: 'resolveDecision', choice: FUNDING_IDS.indexOf(id) });
const types = (events) => events.map((e) => e.type);
function reload(s) {
  const slots = new Map();
  const store = { getItem: (k) => slots.get(k) ?? null, setItem: (k, v) => slots.set(k, String(v)), removeItem: (k) => slots.delete(k) };
  saveGame(s, store);
  return loadGame(store).state;
}

describe('founding with funding: "ask"', () => {
  it('starts on the founders\' savings with the funding open, and only when asked to', () => {
    const s = ask({ startEra: 'agents' });
    const own = createGame({ seed: 5, companyName: 'Payer', startEra: 'agents' });
    expect(s.founding.funding).toBe(null);
    expect(own.founding.funding).toBe('bootstrapped');
    s.founding.funding = 'bootstrapped';
    expect(snapshot(s)).toBe(snapshot(own));
  });

  it.each(Object.keys(ERA_STARTS).flatMap((startEra) => FUNDING_IDS.map((id) => [startEra, id])))('%s, %s: answered first, it is the company that funding founds today', (startEra, id) => {
    const s = ask({ startEra });
    tick(s);
    expect(answer(s, id).ok).toBe(true);
    const today = createGame({ seed: 5, companyName: 'Payer', startEra, funding: id });
    // Any company's first action grants the goals and unlocks its start already meets, and answering is one.
    const { goals: _, unlocks: __, ...now } = s;
    const { goals: ___, unlocks: ____, ...then } = today;
    expect(snapshot(now)).toBe(snapshot(then));
    for (const x of [s, today]) { start(x); tick(x); }
    expect(snapshot(s)).toBe(snapshot(today));
  });

  it.each(FUNDING_IDS)('%s: a year of play on, it is still the same company', (id) => {
    const play = (s) => { for (let i = 0; i < 52; i++) { botDecide('balanced', s); botTurn('balanced', s); tick(s); } return s; };
    const s = ask();
    tick(s);
    answer(s, id);
    expect(snapshot(play(s))).toBe(snapshot(play(createGame({ seed: 5, companyName: 'Payer', funding: id }))));
  });

  it('never asks a company that was taken over', () => {
    expect(createGame({ seed: 1, companyName: 'Bought', startEra: 'agents', startMode: 'takeover', funding: 'ask' }).founding.funding).toBe('bootstrapped');
  }, 120000);

  it('scores an unanswered company as bootstrapped', () => {
    const s = ask();
    s.stats.launches = 1;
    const own = { ...s, founding: { ...s.founding, funding: 'bootstrapped' } };
    expect(scoreRun(s).score).toBe(scoreRun(own).score);
  });
});

describe('Who is paying for this?', () => {
  it('opens when the first product starts, naming it and a founder', () => {
    const s = ask();
    const rng = snapshot(s.rng);
    const res = start(s);
    expect(res.ok).toBe(true);
    const d = s.pendingDecision;
    expect(d).toMatchObject({ eventId: 'founding_funding', size: 'company', vars: { product: 'Ledgerly' } });
    expect(s.staff.filter((p) => p.founder).map((p) => p.name)).toContain(d.vars.founder);
    expect(d.text).toContain(`${d.vars.founder} has started on Ledgerly.`);
    expect(d.choices.map((c) => [c.available, c.agree])).toEqual([[true, false], [true, true], [true, true]]);
    expect(s.projects).toHaveLength(1);
    expect(snapshot(s.rng)).toBe(rng);
  });

  it('is asked by a founder who is in, one already on the product first', () => {
    const s = ask();
    const [a, b] = s.staff;
    a.mood = 'away';
    start(s);
    expect(s.pendingDecision.vars.founder).toBe(b.name);
    a.mood = 'ok';
    s.pendingDecision = null;
    b.assignment = { type: 'project', targetId: s.projects[0].id };
    tick(s);
    expect(s.pendingDecision.vars.founder).toBe(b.name);
  });

  it('opens instead of the first week when no product was started, and that week does not pass', () => {
    const s = ask();
    const events = tick(s);
    expect(types(events)).toEqual(['decision']);
    expect(s.week).toBe(0);
    expect(s.pendingDecision.vars).toMatchObject({ product: null });
    expect(s.pendingDecision.text).not.toMatch(/\{|null|undefined|production|has started on/);
    for (let i = 0; i < 5; i++) expect(tick(s)).toEqual([]);
    expect(s.week).toBe(0);
    answer(s, 'bootstrapped');
    tick(s);
    expect(s.week).toBe(1);
  });

  it('is asked once, and never for a later product', () => {
    const s = ask();
    start(s);
    answer(s, 'family');
    s.projects = [];
    start(s, { name: 'Second' });
    expect(s.pendingDecision).toBe(null);
    expect(s.founding.funding).toBe('family');
  });

  it('stays out of the queue and leaves no trace in the spacing of later cards', () => {
    const s = ask();
    const opened = start(s).events;
    const closed = answer(s, 'preseed').events;
    expect(types([...opened, ...closed])).not.toContain('askQueued');
    expect(types([...opened, ...closed])).not.toContain('askPresented');
    expect(s.asks).toEqual([]);
    for (const k of ['lastDecisionWeek', 'lastPauseWeek', 'lastAskWeek', 'askSeq']) expect(s.flags[k]).toBeUndefined();
  });

  it('gives the same money and people after the product starts as before it', () => {
    for (const id of FUNDING_IDS) {
      const [s, today] = [ask(), createGame({ seed: 5, companyName: 'Payer', funding: id })];
      start(s);
      answer(s, id);
      start(today);
      // The investor's two candidates are numbered after the project rather than before it, and a voice goes by number.
      const what = (x) => [x.cash, x.brand, x.founding, x.candidates.map(({ id: _, voice: __, ...c }) => c), x.rng];
      expect(what(s)).toEqual(what(today));
    }
  });

  it('shows what each choice adds over the founders\' savings, from B.funding', () => {
    const s = ask();
    start(s);
    const shown = choiceEffects(s, s.pendingDecision).map((parts) => Object.fromEntries(parts.map((p) => [p.key, p.amount])));
    const { bootstrapped: own, family, preseed } = B.funding;
    const pct = (f) => Math.round((f.scoreMult - 1) * 100);
    expect(shown).toEqual([{},
      { cash: family.cash - own.cash, score: pct(family) },
      { cash: preseed.cash - own.cash, brand: preseed.brand, candidates: preseed.seniorCandidates, score: pct(preseed) }]);
    expect(pct(family)).toBe(-1);
    const hints = s.pendingDecision.choices.map((c) => c.hint);
    expect(hints[0]).toMatch(/no extra cash, full final score/i);
    expect(hints[1]).toContain('+$40K, final score -1%');
    expect(hints[2]).toContain('+$190K, brand +8, two senior candidates, final score -4%');
  });

  it('survives a save with the card open', () => {
    const s = ask();
    start(s);
    const back = reload(s);
    expect(back.founding.funding).toBe(null);
    expect(snapshot(back.pendingDecision)).toBe(snapshot(s.pendingDecision));
    answer(back, 'preseed');
    expect(back.founding.funding).toBe('preseed');
    expect(back.cash).toBe(s.cash + B.funding.preseed.cash - B.funding.bootstrapped.cash);
  });

  it('is never rolled, and its choices follow the order of the funding data', () => {
    const ev = EVENTS.founding_funding;
    expect(ev).toMatchObject({ random: false, noExpire: true, size: 'company' });
    expect(ev.choices.map((c) => c.effects)).toEqual(FUNDING_IDS.map((funding) => ({ funding })));
  });

  it('lets every bot found with it, and the follower takes any of the three', () => {
    for (const name of ['balanced', 'automateAll', 'recklessHumans']) expect(runBot(name, 2, 20, { founding: { funding: 'ask' } }).state).toMatchObject({ week: 20, founding: { funding: 'bootstrapped' } });
    const picked = new Set();
    for (let seed = 1; seed <= 30; seed++) picked.add(runBot('follower', seed, 2, { founding: { funding: 'ask' } }).state.founding.funding);
    expect([...picked].sort()).toEqual([...FUNDING_IDS].sort());
  });
});
