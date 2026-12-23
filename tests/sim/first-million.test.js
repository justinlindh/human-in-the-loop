import { describe, it, expect } from 'vitest';
import { tick } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { checkGoals, goalHelpers } from '../../src/sim/goals.js';
import { GOALS } from '../../src/data/goals.js';
import { EVENTS } from '../../src/data/events.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { classicGame, addProduct } from './helpers.js';

const LINE = 'We made a million dollars this month. I checked it twice. Then I checked it a third time, for fun.';
const goal = () => GOALS.find((g) => g.id === 'mrr_1m');
const check = (s) => { const c = makeCtx(s); checkGoals(c); return c.events; };
const million = (mrr = 1_000_000) => {
  const s = classicGame();
  addProduct(s, { model: null, angle: 'web', customers: 12000, mrr });
  s.brand = 40;
  return s;
};
const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
// A save written before the goal existed.
const oldSave = (s) => {
  delete s.goals.mrr_1m;
  const store = memory();
  saveGame(s, store);
  return loadGame(store).state;
};

describe('the first $1M month', () => {
  it('is a trophy goal in the big leagues, worth 3 brand and no cash', () => {
    expect(goal()).toMatchObject({ name: '$1M a month', group: 'The big leagues', trophy: true, reward: { cash: 0, brand: 3 }, rewardText: '+3 brand' });
  });

  it('comes at $1M a month, not a dollar before', () => {
    const under = check(million(999_999));
    expect(under.some((e) => e.goalId === 'mrr_1m')).toBe(false);
    const s = million();
    s.week = 385;
    const events = check(s);
    expect(events.filter((e) => e.goalId === 'mrr_1m')).toEqual([{ type: 'goal', goalId: 'mrr_1m' }]);
    expect(s.goals.mrr_1m).toEqual({ done: true, week: 385 });
  });

  it('comes once, even when income falls and climbs back', () => {
    const s = million();
    check(s);
    s.products[0].mrr = 400_000;
    expect(check(s)).toEqual([]);
    s.products[0].mrr = 2_000_000;
    expect(check(s)).toEqual([]);
    expect(s.goals.mrr_1m.done).toBe(true);
  });

  it('a founder says so in #general, and the line takes no id from the game', () => {
    const s = million();
    const before = s.nextId;
    const said = check(s).filter((e) => e.type === 'chat');
    expect(said).toHaveLength(1);
    const founder = s.staff.find((p) => p.founder);
    expect(said[0]).toMatchObject({ channel: 'general', from: founder.name, fromId: founder.id, text: LINE, important: true });
    expect(s.chatLog.at(-1)).toEqual(said[0]);
    expect(s.nextId).toBe(before);
  });

  it('a founder who is away leaves it to the other one', () => {
    const s = million();
    const [a, b] = s.staff.filter((p) => p.founder);
    a.mood = 'away';
    expect(check(s).find((e) => e.type === 'chat').fromId).toBe(b.id);
  });

  it('no other goal posts a line of its own', () => {
    expect(check(million(999_999)).filter((e) => e.type === 'goal').length).toBeGreaterThan(0);
    expect(check(million(999_999)).filter((e) => e.type === 'chat')).toEqual([]);
  });

  it('shows how far along it is', () => {
    const s = million(999_999.5);
    expect(goal().progress(s, goalHelpers(s))).toEqual({ n: 999_999, of: 1_000_000 });
    expect(goal().progress(million(3_000_000), goalHelpers(million(3_000_000)))).toEqual({ n: 1_000_000, of: 1_000_000 });
  });
});

describe('a save from before the goal', () => {
  it('already past $1M has it done on load, with the week it happened, and says nothing', () => {
    const s = million(1_400_000);
    s.week = 400;
    s.stats.peakMrr = 1_400_000;
    s.history = [{ week: 379, mrr: 990_000 }, { week: 380, mrr: 1_010_000 }, { week: 381, mrr: 1_200_000 }];
    const { brand } = s;
    const chat = s.chatLog.length;
    const loaded = oldSave(s);
    expect(loaded.goals.mrr_1m).toEqual({ done: true, week: 380 });
    expect(loaded.brand).toBe(brand);
    expect(loaded.chatLog).toHaveLength(chat);
    expect(tick(loaded).some((e) => e.goalId === 'mrr_1m')).toBe(false);
  });

  it('counts a best month that has since passed, and uses the save\'s week when the record is gone', () => {
    const s = million(600_000);
    s.week = 700;
    s.stats.peakMrr = 1_100_000;
    s.history = [{ week: 699, mrr: 600_000 }];
    expect(oldSave(s).goals.mrr_1m).toEqual({ done: true, week: 700 });
  });

  it('not there yet has it open', () => {
    const s = million(600_000);
    s.stats.peakMrr = 999_999;
    expect(oldSave(s).goals.mrr_1m).toEqual({ done: false, week: null });
  });

  it('a save that knows the goal keeps it as it was', () => {
    const s = million(600_000);
    s.stats.peakMrr = 1_100_000;
    const store = memory();
    saveGame(s, store);
    expect(loadGame(store).state.goals.mrr_1m).toEqual({ done: false, week: null });
  });
});

it('the game writes "check", never "cheque"', () => {
  const words = (v, key) => (typeof v === 'string' ? (key === 'prop' ? [] : [v]) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => words(x, k)) : []);
  expect(words(EVENTS).filter((t) => /cheque/i.test(t))).toEqual([]);
});
