import { describe, it, expect } from 'vitest';
import { clockHeld, createGame, dispatch, tick } from '../../src/sim/index.js';
import { B } from '../../src/sim/balance.js';
import { runBot } from '../../src/sim/bots.js';
import { ERA_STARTS } from '../../src/data/era-modes.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { snapshot } from './helpers.js';

const STARTS = Object.keys(ERA_STARTS);
const found = (over = {}) => createGame({ seed: 5, companyName: 'Holder', clock: 'firstProduct', ...over });
const act = (s, type, over = {}) => dispatch(s, { type, ...over });
const start = (s, over = {}) => act(s, 'startProject', { kind: 'new', name: 'Ledgerly', category: s.market.unlockedCategories[0], angle: s.market.unlockedAngles[0], model: null, size: 'small', ...over });
const save = (s) => {
  const slots = new Map();
  const store = { getItem: (k) => slots.get(k) ?? null, setItem: (k, v) => slots.set(k, String(v)), removeItem: (k) => slots.delete(k) };
  saveGame(s, store);
  return loadGame(store).state;
};

describe('time starts with the first product', () => {
  it('only when the company is founded that way', () => {
    const s = createGame({ seed: 5, companyName: 'Holder' });
    expect(clockHeld(s)).toBe(false);
    tick(s);
    expect(s.week).toBe(1);
    expect(clockHeld(createGame({ seed: 5, clock: 'nonsense' }))).toBe(false);
  });

  it.each(STARTS)('%s: a held company is unchanged however often the clock is asked to move', (startEra) => {
    const s = found({ startEra });
    expect(clockHeld(s)).toBe(true);
    const before = snapshot(s);
    for (let i = 0; i < 200; i++) expect(tick(s)).toEqual([]);
    expect(snapshot(s)).toBe(before);
  });

  it.each(STARTS)('%s: the first product ends the hold, and the company is the one founded without it', (startEra) => {
    const s = found({ startEra });
    const free = createGame({ seed: 5, companyName: 'Holder', startEra });
    for (let i = 0; i < 10; i++) tick(s);
    for (const x of [s, free]) expect(start(x).ok).toBe(true);
    expect(clockHeld(s)).toBe(false);
    for (const x of [s, free]) for (let i = 0; i < 8; i++) tick(x);
    expect(s.week).toBe(8);
    expect(snapshot(s)).toBe(snapshot(free));
  });

  it('actions work while it is held and cost what they cost, and only a new product ends it', () => {
    const s = found({ startEra: 'agents' });
    const { cash } = s;
    expect(act(s, 'hire', { candidateId: s.candidates[0].id }).ok).toBe(true);
    expect(s.cash).toBeLessThan(cash);
    expect(act(s, 'startProject', { kind: 'refactor' }).ok).toBe(true);
    expect(start(s, { size: 'nonsense' }).ok).toBe(false);
    expect(clockHeld(s)).toBe(true);
    tick(s);
    expect(s.week).toBe(0);
  });

  it('stays over when that product is canceled', () => {
    const s = found();
    start(s);
    expect(act(s, 'cancelProject', { projectId: s.projects[0].id }).ok).toBe(true);
    expect(s.projects).toEqual([]);
    expect(clockHeld(s)).toBe(false);
    tick(s);
    expect(s.week).toBe(1);
  });

  it('asks who is paying when the product starts, never at a tick', () => {
    const s = found({ funding: 'ask' });
    for (let i = 0; i < 5; i++) expect(tick(s)).toEqual([]);
    expect(s.pendingDecision).toBeNull();
    start(s);
    expect(s.pendingDecision.eventId).toBe('founding_funding');
    expect(clockHeld(s)).toBe(false);
    act(s, 'resolveDecision', { choice: 0 });
    tick(s);
    expect(s.week).toBe(1);
  });

  it('ends for a company that can no longer start any product', () => {
    const broke = found();
    broke.cash = B.sizes.small.cost - 1;
    act(broke, 'dismissAdvice', { key: 'nothing' });
    expect(clockHeld(broke)).toBe(false);
    const alone = found();
    for (const p of alone.staff) expect(act(alone, 'timeOff', { staffId: p.id }).ok).toBe(true);
    expect(clockHeld(alone)).toBe(false);
    tick(alone);
    expect(alone.week).toBe(1);
    const enough = found();
    enough.cash = B.sizes.small.cost;
    act(enough, 'dismissAdvice', { key: 'nothing' });
    expect(clockHeld(enough)).toBe(true);
    expect(start(enough).ok).toBe(true);
  });

  it('is kept by a save, and a save from before it runs', () => {
    const s = save(found());
    expect(clockHeld(s)).toBe(true);
    expect(tick(s)).toEqual([]);
    expect(s.week).toBe(0);
    expect(clockHeld(save(createGame({ seed: 5 })))).toBe(false);
  });

  it('never holds a company the player took over', () => {
    const s = found({ startEra: 'chatgbt', startMode: 'takeover' });
    expect(clockHeld(s)).toBe(false);
    const { week } = s;
    s.pendingDecision = null;
    tick(s);
    expect(s.week).toBe(week + 1);
  }, 60000);

  it('changes nothing for a player who starts a product at once', () => {
    for (const bot of ['balanced', 'follower']) {
      const play = (founding) => snapshot(runBot(bot, 3, 52, { founding }).state);
      expect(play({ clock: 'firstProduct' })).toBe(play({}));
    }
  }, 60000);
});
