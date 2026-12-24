import { describe, it, expect } from 'vitest';
import { createGame, dispatch, tick, isDated, awaitsFirstTest, choiceEffects, weeklyCosts } from '../../src/sim/index.js';
import { needsAnswer, opensEarly } from '../../src/sim/asks.js';
import { createAttention, createPacer } from '../../src/pacing.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { B } from '../../src/sim/balance.js';
import { pinPacing } from './helpers.js';

const STEP = 1 / 30;
const isTest = (a) => a.ref?.eventId === 'first_user_test';
const seeds = Array.from({ length: 20 }, (_, i) => i + 1);

function firstBuild(seed) {
  const s = createGame({ seed });
  const { projectId } = dispatch(s, { type: 'startProject', kind: 'new', name: 'Jotter', category: 'notes', angle: 'freemium', size: 'small' });
  for (const p of s.staff) dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'project', targetId: projectId } });
  return s;
}

// What can be on screen. Each gets { s, since, i }: the game, the running seconds since the question was raised (null
// before) and the step number, and says whether a card is up (it stops the clock) or a menu is open over a running game.
const near = (s, at) => { const j = s.projects[0]; return !!j && j.progress / j.pointsNeeded >= at; };
const once = (when) => { let left = 60; return (x) => ({ card: when(x) && left-- > 0 }); };
const SCREENS = {
  'nothing but the tutorial': () => () => ({}),
  'a card that closes just before halfway': () => once(({ s }) => near(s, 0.4)),
  'a card open as the question arrives': () => once(({ since }) => since !== null),
  'three cards, one after another': () => {
    const cards = [0, 4, 8].map((at) => once(({ since }) => since !== null && since >= at));
    return (x) => ({ card: cards.map((c) => c(x).card).some(Boolean) });
  },
  'a menu open over the running game for the rest of the build': () => ({ s, since }) => ({ menu: since !== null && near(s, 0) && !near(s, 1) }),
};

// Plays the first product on the page's own clocks, after a tutorial that closes as the company starts.
function play({ seed, speed, screen }) {
  const s = firstBuild(seed);
  const clock = createAttention({ ...B.attention, needsAnswer, opensEarly, isDated });
  const pacer = createPacer();
  clock.tick(STEP, { running: false, modal: true, speed });
  const shows = SCREENS[screen]();
  let opened = null, since = null;
  while (!s.products.length && s.week < 60) {
    if (since === null && s.asks.some(isTest)) since = 0;
    const { card = false, menu = false } = shows({ s, since });
    const out = clock.tick(STEP, { speed, running: !card, modal: card, panel: menu, asks: s.asks });
    if (out.present) dispatch(s, { type: 'presentAsk', askId: out.present });
    if (s.pendingDecision?.eventId === 'first_user_test') opened ??= s.week;
    while (s.pendingDecision) dispatch(s, { type: 'resolveDecision', choice: 1 });
    if (since !== null && !card) since += STEP;
    if (pacer.step(STEP, { speed, running: !card })) tick(s);
  }
  return { opened, launched: s.products[0]?.launchedWeek ?? null, left: s.asks.filter(isTest).length };
}

describe('the first user test opens before the first launch', () => {
  pinPacing({ firstTest: true });

  describe.each([1, 2, 4])('at %sx', (speed) => {
    it.each(Object.keys(SCREENS))('after %s', (screen) => {
      for (const seed of seeds) {
        const { opened, launched, left } = play({ seed, speed, screen });
        expect(launched, `seed ${seed} launches`).not.toBeNull();
        expect(opened, `seed ${seed} asks`).not.toBeNull();
        expect(opened, `seed ${seed}`).toBeLessThanOrEqual(launched);
        expect(left).toBe(0);
      }
    });
  });

  // A first build whose work is done while its question still waits.
  function finished(seed) {
    const s = firstBuild(seed);
    const j = s.projects[0];
    while (j.progress < j.pointsNeeded) { expect(awaitsFirstTest(s, j)).toBe(false); tick(s); }
    return { s, j };
  }
  const present = (s) => dispatch(s, { type: 'presentAsk', askId: s.asks.find(isTest).id });

  it('a finished build waits for its question and launches once it is answered', () => {
    const { s, j } = finished(4);
    const stats = structuredClone(j.stats);
    tick(s);
    expect(s.products).toHaveLength(0);
    expect(j.stats).toEqual(stats);
    expect(awaitsFirstTest(s, j)).toBe(true);
    present(s);
    dispatch(s, { type: 'resolveDecision', choice: 1 });
    expect(awaitsFirstTest(s, j)).toBe(false);
    tick(s);
    expect(s.products).toHaveLength(1);
  });

  it('waits three weeks at most, and then has money left', () => {
    for (const seed of seeds) {
      const { s } = finished(seed);
      const done = s.week;
      while (!s.products.length && s.week < 60) tick(s);
      expect(s.week - done, `seed ${seed}`).toBe(B.firstTest.holdWeeks);
      expect(s.products[0].userTest.fixed).toBeNull();
      expect(s.asks.some(isTest)).toBe(false);
      expect(s.cash, `seed ${seed}`).toBeGreaterThan(4 * Object.values(weeklyCosts(s)).reduce((a, b) => a + b, 0));
    }
  });

  it('skipping promises a week only while there is work left', () => {
    const skip = (s) => { present(s); return [s.pendingDecision.choices[2].hint, choiceEffects(s, s.pendingDecision)[2].map((p) => p.label)]; };
    const early = firstBuild(4);
    while (!early.asks.some(isTest)) tick(early);
    expect(skip(early)).toEqual(['Launch about a week sooner. Any problem is still there at launch', ['Launches about a week sooner']]);
    expect(skip(finished(4).s)).toEqual(['Launch right away. Any problem is still there at launch', ['Launches right away']]);
  });

  it('a question already waiting in an older save opens in time too', () => {
    const map = new Map();
    const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
    const s = firstBuild(4);
    while (!s.asks.some(isTest) && s.week < 40) tick(s);
    s.asks.find(isTest).rush = false;
    saveGame(s, storage);
    expect(loadGame(storage).state.asks.find(isTest).rush).toBe(true);
  });
});
