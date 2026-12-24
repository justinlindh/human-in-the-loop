import { describe, it, expect } from 'vitest';
import { createGame, dispatch, tick, isDated } from '../../src/sim/index.js';
import { needsAnswer, opensEarly } from '../../src/sim/asks.js';
import { createAttention, createPacer } from '../../src/pacing.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { B } from '../../src/sim/balance.js';
import { pinPacing } from './helpers.js';

const STEP = 1 / 30;
const isTest = (a) => a.ref?.eventId === 'first_user_test';
const seeds = Array.from({ length: 20 }, (_, i) => i + 1);

// Plays the first product on the page's own clocks. The tutorial closes as the company starts, and with `cardAsRaised`
// another card closes as the question is raised. Returns the week the question opened and the week the product launched.
function play({ seed, speed, cardAsRaised = false }) {
  const s = createGame({ seed });
  const { projectId } = dispatch(s, { type: 'startProject', kind: 'new', name: 'Jotter', category: 'notes', angle: 'freemium', size: 'small' });
  for (const p of s.staff) dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'project', targetId: projectId } });
  const clock = createAttention({ ...B.attention, needsAnswer, opensEarly, isDated });
  const pacer = createPacer();
  clock.tick(STEP, { running: false, modal: true, speed });
  let opened = null, carded = false;
  while (!s.products.length && s.week < 60) {
    const card = cardAsRaised && !carded && s.asks.some(isTest);
    carded ||= card;
    const out = clock.tick(STEP, { speed, running: !card, modal: card, asks: s.asks });
    if (out.present) dispatch(s, { type: 'presentAsk', askId: out.present });
    if (s.pendingDecision?.eventId === 'first_user_test') opened ??= s.week;
    while (s.pendingDecision) dispatch(s, { type: 'resolveDecision', choice: 1 });
    if (pacer.step(STEP, { speed, running: !card })) tick(s);
  }
  return { opened, launched: s.products[0]?.launchedWeek ?? null, left: s.asks.filter(isTest).length };
}

describe('the first user test opens before the first launch', () => {
  pinPacing({ firstTest: true });

  for (const speed of [1, 2, 4]) {
    it(`at ${speed}x, after the tutorial, and after a card that closes as it is raised`, () => {
      for (const cardAsRaised of [false, true]) for (const seed of seeds) {
        const { opened, launched, left } = play({ seed, speed, cardAsRaised });
        expect(launched, `seed ${seed} launches`).not.toBeNull();
        expect(opened, `seed ${seed} asks`).not.toBeNull();
        expect(opened, `seed ${seed}`).toBeLessThan(launched);
        expect(left).toBe(0);
      }
    });
  }

  it('a question already waiting in an older save opens in time too', () => {
    const map = new Map();
    const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
    const s = createGame({ seed: 4 });
    const { projectId } = dispatch(s, { type: 'startProject', kind: 'new', name: 'Jotter', category: 'notes', angle: 'freemium', size: 'small' });
    for (const p of s.staff) dispatch(s, { type: 'assign', staffId: p.id, assignment: { type: 'project', targetId: projectId } });
    while (!s.asks.some(isTest) && s.week < 40) tick(s);
    s.asks.find(isTest).rush = false;
    saveGame(s, storage);
    expect(loadGame(storage).state.asks.find(isTest).rush).toBe(true);
  });
});
