import { describe, it, expect } from 'vitest';
import { createGame, dispatch, tick, opensEarly } from '../../src/sim/index.js';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { FIRST_TEST_PROBLEMS } from '../../src/data/first-test.js';
import { choiceEffects } from '../../src/sim/choice-effects.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { pinPacing } from './helpers.js';

const [WATCH, EXPLAIN, SKIP] = [0, 1, 2];
const isTest = (a) => a.ref?.eventId === 'first_user_test';
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};

const build = (s, name = 'Jotter') => {
  const { projectId } = dispatch(s, { type: 'startProject', kind: 'new', name, category: 'notes', angle: 'freemium', size: 'small' });
  for (const p of s.staff) dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'project', targetId: projectId } });
  return s.projects.find((j) => j.id === projectId);
};
const step = (s) => {
  while (s.pendingDecision) dispatch(s, { type: 'resolveDecision', choice: 0 });
  return tick(s);
};
// A game whose user test is waiting in the queue.
function waiting(seed = 4) {
  const s = createGame({ seed });
  const j = build(s);
  while (!s.asks.some(isTest) && s.week < 40) step(s);
  return { s, j };
}
const present = (s) => dispatch(s, { type: 'presentAsk', askId: s.asks.find(isTest).id });
const answer = (s, choice) => { present(s); return dispatch(s, { type: 'resolveDecision', choice }); };
const launch = (s) => { while (!s.products.length && s.week < 80) step(s); return s.products[0]; };

describe('the first user test with the switch off', () => {
  pinPacing({ firstTest: false });

  it('keeps its choices, can run out and leaves no test behind', () => {
    const { s, j } = waiting();
    expect(EVENTS.first_user_test.choices[WATCH].effects.modifier.key).toBe('xp');
    expect(s.asks.find(isTest).expiresWeek).not.toBeNull();
    const { pointsNeeded } = j;
    answer(s, WATCH);
    expect([j.userTest, j.pointsNeeded]).toEqual([null, pointsNeeded]);
    expect(launch(s).userTest).toBeNull();
  });
});

describe('the first user test', () => {
  pinPacing({ firstTest: true });

  it('picks a problem as the question is raised, from the seed and without drawing from the game', () => {
    const { s, j } = waiting();
    expect(Object.keys(FIRST_TEST_PROBLEMS)).toEqual(['save_button', 'long_form', 'ok_cancel', 'logo_click']);
    expect(FIRST_TEST_PROBLEMS[j.userTest.problem]).toBeDefined();
    expect(j.userTest.fixed).toBeNull();
    B.pacing.firstTest = false;
    const off = waiting().s;
    expect(off.rng).toEqual(s.rng);
    B.pacing.firstTest = true;
    const seen = new Set(Array.from({ length: 24 }, (_, i) => waiting(i + 1).j.userTest.problem));
    expect(seen.size).toBe(4);
  });

  it('waits for an answer and never runs out', () => {
    const { s } = waiting();
    const ask = s.asks.find(isTest);
    expect(ask.expiresWeek).toBeNull();
    expect(opensEarly(ask)).toBe(true);
    expect(dispatch(s, { type: 'expireAsk', askId: ask.id })).toMatchObject({ ok: false, reason: 'This one needs an answer' });
  });

  it('Watch names the problem and adds the work to fix it', () => {
    const { s, j } = waiting();
    const { pointsNeeded, userTest: { problem } } = j;
    const meaning = s.staff.map((p) => p.meaning);
    const { events } = answer(s, WATCH);
    expect(events.find((e) => e.type === 'toast').text).toBe(`${FIRST_TEST_PROBLEMS[problem].stuck} Fixing it takes about a week.`);
    expect(j.userTest).toEqual({ problem, fixed: true });
    expect(j.pointsNeeded).toBeCloseTo(pointsNeeded * (1 + B.firstTest.fixWork));
    expect(s.staff.map((p) => p.meaning)).toEqual(meaning);
    expect(s.modifiers).toEqual([]);
  });

  it('Explain lifts the team and leaves the problem', () => {
    const { s, j } = waiting();
    const { pointsNeeded } = j;
    for (const p of s.staff) p.meaning = 50;
    answer(s, EXPLAIN);
    expect(s.staff.map((p) => p.meaning)).toEqual(s.staff.map(() => 53));
    expect([j.userTest.fixed, j.pointsNeeded]).toEqual([false, pointsNeeded]);
  });

  it('Skip takes work off, but never below what is already done', () => {
    const { s, j } = waiting();
    const { pointsNeeded } = j;
    answer(s, SKIP);
    expect(j.userTest.fixed).toBe(false);
    expect(j.pointsNeeded).toBeCloseTo(pointsNeeded * (1 - B.firstTest.skipWork));

    const late = waiting();
    late.j.progress = late.j.pointsNeeded * 0.97;
    const { progress, stats } = structuredClone(late.j);
    answer(late.s, SKIP);
    expect(late.j.pointsNeeded).toBe(progress);
    step(late.s);
    expect(late.s.products[0].stats).toMatchObject(stats);
  });

  it('a fixed problem lifts every review by a point, 10 at most, and the best one praises it', () => {
    const run = (fixed) => {
      const { s, j } = waiting();
      answer(s, EXPLAIN);
      j.userTest.fixed = fixed;
      return launch(s);
    };
    const [left, fixed] = [run(false), run(true)];
    expect(fixed.reviews.map((r) => r.score)).toEqual(left.reviews.map((r) => Math.min(10, r.score + B.firstTest.reviewBonus)));
    expect(fixed.score).toBeCloseTo(fixed.reviews.reduce((a, r) => a + r.score, 0) / fixed.reviews.length, 1);
    expect(fixed.reviewBase).toBe(left.reviewBase);
    const text = FIRST_TEST_PROBLEMS[fixed.userTest.problem];
    const by = (p, quote) => p.reviews.filter((r) => r.quote === quote).map((r) => r.score);
    expect(by(fixed, text.fixed)).toEqual([Math.max(...fixed.reviews.map((r) => r.score))]);
    expect(by(left, text.notFixed)).toEqual([Math.min(...left.reviews.map((r) => r.score))]);
    expect(left.userTest).toEqual({ problem: fixed.userTest.problem, fixed: false });
  });

  it('goes away unseen when the project ends first, and the launch says nothing of it', () => {
    const { s, j } = waiting();
    const { problem } = j.userTest;
    const p = launch(s);
    expect(s.asks.some(isTest)).toBe(false);
    expect(p.userTest).toEqual({ problem, fixed: null });
    expect(p.reviews.some((r) => [FIRST_TEST_PROBLEMS[problem].fixed, FIRST_TEST_PROBLEMS[problem].notFixed].includes(r.quote))).toBe(false);

    const shelved = waiting();
    dispatch(shelved.s, { type: 'cancelProject', projectId: shelved.j.id });
    expect(shelved.s.asks.some(isTest)).toBe(false);
    expect(build(shelved.s, 'Second').userTest).toBeNull();
  });

  it('tells the player what each choice does, without touching the game', () => {
    const { s, j } = waiting();
    present(s);
    const before = structuredClone(j);
    const labels = choiceEffects(s, s.pendingDecision).map((parts) => parts.map((p) => p.label));
    expect(labels[WATCH]).toEqual(['A week later, with better reviews']);
    expect(labels[EXPLAIN]).toEqual(['Meaning']);
    expect(labels[SKIP]).toEqual(['Launches about a week sooner']);
    expect(j).toEqual(before);
    const hints = s.pendingDecision.choices.map((c) => c.hint);
    expect(hints[WATCH]).toMatch(/fix it$/);
    for (const i of [EXPLAIN, SKIP]) expect(hints[i]).toMatch(/still there at launch$/);
  });

  // A save written with the switch off, loaded with it on. `prepare` gets the game while its question waits.
  const fromBefore = (prepare, seed = 4) => {
    const storage = memory();
    B.pacing.firstTest = false;
    const { s, j } = waiting(seed);
    prepare(s, j);
    delete j.userTest;
    saveGame(s, storage);
    B.pacing.firstTest = true;
    return loadGame(storage).state;
  };

  it('a card already open in a save from before the switch works like one in a new game', () => {
    for (const choice of [WATCH, EXPLAIN, SKIP]) {
      const loaded = fromBefore(present);
      const fresh = waiting().s;
      present(fresh);
      const { problem } = fresh.projects[0].userTest;
      expect(loaded.projects[0].userTest).toEqual({ problem, fixed: null });
      expect(loaded.pendingDecision.choices).toEqual(fresh.pendingDecision.choices);
      expect(loaded.rng).toEqual(fresh.rng);

      const [a, b] = [loaded, fresh].map((s) => dispatch(s, { type: 'resolveDecision', choice }).events.filter((e) => e.type === 'toast').map((e) => e.text));
      expect(a).toEqual(b);
      expect(loaded.projects).toEqual(fresh.projects);
      expect(loaded.modifiers).toEqual(fresh.modifiers);
      expect(loaded.staff.map((p) => p.meaning)).toEqual(fresh.staff.map((p) => p.meaning));
      const [p, q] = [launch(loaded), launch(fresh)];
      expect([p.launchedWeek, p.userTest, p.reviews]).toEqual([q.launchedWeek, q.userTest, q.reviews]);
    }
  });

  it('a scheduled question in a save from before the switch gets its problem too', () => {
    const loaded = fromBefore((s) => {
      s.asks = s.asks.filter((a) => !isTest(a));
      s.scheduled.push({ id: 'sch_test', week: s.week + 1, kind: 'event', payload: { eventId: 'first_user_test', subjectId: null } });
    });
    expect(loaded.projects[0].userTest).toMatchObject({ fixed: null });
  });

  it('a question from before the switch goes away when the first product has launched, and no later one gets a test', () => {
    const launched = (open) => fromBefore((s) => {
      const ask = structuredClone(s.asks.find(isTest));
      launch(s);
      build(s, 'Second');
      s.pendingDecision = null;
      s.asks = [...s.asks.filter((a) => !isTest(a)), ask];
      if (open) present(s);
      expect(s.pendingDecision?.eventId === 'first_user_test').toBe(open);
    });
    for (const open of [false, true]) {
      const s = launched(open);
      expect(s.asks.some(isTest)).toBe(false);
      expect(s.pendingDecision).toBeNull();
      expect([...s.projects, ...s.products].map((x) => x.userTest)).toEqual([null, null]);
    }
  });

  it('with the switch off, a save with the card open loads as it was', () => {
    B.pacing.firstTest = false;
    const storage = memory();
    const { s } = waiting();
    present(s);
    saveGame(s, storage);
    const loaded = loadGame(storage).state;
    expect(loaded.pendingDecision).toEqual(s.pendingDecision);
    expect(loaded.projects[0].userTest).toBeNull();
  });

  it('an old save loads with no test, and one whose question still waits gets its problem', () => {
    const storage = memory();
    const { s, j } = waiting();
    delete j.userTest;
    saveGame(s, storage);
    const loaded = loadGame(storage).state;
    expect(loaded.projects[0].userTest).toMatchObject({ fixed: null });
    answer(loaded, WATCH);
    expect(loaded.projects[0].userTest.fixed).toBe(true);
    s.asks = [];
    launch(s);
    delete s.products[0].userTest;
    build(s, 'Second');
    delete s.projects[0].userTest;
    saveGame(s, storage);
    const later = loadGame(storage).state;
    expect([later.products[0].userTest, later.projects[0].userTest]).toEqual([null, null]);
  });
});
