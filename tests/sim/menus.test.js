import { describe, it, expect } from 'vitest';
import { advice, createGame, dispatch, runwayAfterHire, tick } from '../../src/sim/index.js';
import { B } from '../../src/sim/balance.js';
import { runBot } from '../../src/sim/bots.js';
import { cashWarning } from '../../src/sim/needs.js';
import { loadGame, saveGame } from '../../src/save/save.js';
import { ERA_STARTS } from '../../src/data/era-modes.js';
import { addProduct } from './helpers.js';

const game = (over = {}) => createGame({ seed: 1, companyName: 'Loopworks', ...over });
const act = (s, type, over = {}) => dispatch(s, { type, ...over });
// An action that changes nothing else and still counts as playing.
const look = (s) => act(s, 'dismissAdvice', { key: 'nothing' });
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};
const reload = (s, change = () => {}) => {
  const old = structuredClone(s);
  change(old);
  const store = memory();
  saveGame(old, store);
  return loadGame(store).state;
};
const PANELS = { office: ['office'], company: ['reports', 'policies'] };

describe('the Office menu', () => {
  it('is hidden at first, on every start', () => {
    for (const startEra of Object.keys(ERA_STARTS)) {
      const s = game({ startEra });
      expect(s.unlocks.office).toBeUndefined();
      look(s);
      expect(s.unlocks.office, startEra).toBeUndefined();
      expect(s.unlocks.company, startEra).toBeUndefined();
    }
  });

  it('arrives once a product has launched and a third person is affordable', () => {
    const s = game();
    s.cash = 5e6;
    look(s);
    expect(s.unlocks.office).toBeUndefined();
    s.stats.launches = 1;
    s.week = 9;
    look(s);
    expect(s.unlocks.office).toBe(9);
  });

  it('waits while the cheapest hire would leave too little money', () => {
    const s = game();
    s.stats.launches = 1;
    s.cash = 30000;
    const { id } = s.candidates.reduce((a, b) => (a.salary <= b.salary ? a : b));
    expect(runwayAfterHire(s, { candidateId: id }).warn).toBe(true);
    look(s);
    expect(s.unlocks.office).toBeUndefined();
  });

  it('arrives with the third person, and with a bigger office', () => {
    const s = game();
    s.staff.push({ ...structuredClone(s.staff[0]), id: 'x1' });
    look(s);
    expect(s.unlocks.office).toBe(0);
    const t = game();
    t.officeStage = t.office.stage = 1;
    look(t);
    expect(t.unlocks.office).toBe(0);
  });

  it('arrives when a hire is refused for want of a desk, and not for want of cash', () => {
    const s = game();
    expect(act(s, 'hire', { candidateId: s.candidates[0].id })).toEqual({ ok: false, reason: 'No free desk', events: [] });
    expect(s.unlocks.office).toBe(0);
    const t = game({ startEra: 'agents' });
    t.cash = 0;
    expect(act(t, 'hire', { candidateId: t.candidates[0].id }).reason).toBe('Not enough cash');
    expect(t.unlocks.office).toBeUndefined();
  });

  it('arrives when the player places a desk on the way to a hire', () => {
    const s = game();
    expect(act(s, 'placeItem', { itemId: 'desk', x: 0, y: 0 }).ok || act(s, 'placeItem', { itemId: 'desk', x: 6, y: 0 }).ok).toBe(true);
    expect(s.unlocks.office).toBe(0);
  });

  it('arrives with a chat question that has a button into it, or a choice it could unblock', () => {
    const s = game();
    s.chatPrompts.push({ id: 'cp1', resolved: null, options: [{ label: 'A desk', opens: { panel: 'office', arg: 'desk' } }] });
    look(s);
    expect(s.unlocks.office).toBe(0);
    const t = game();
    t.chatPrompts.push({ id: 'cp1', resolved: { choice: 0 }, options: [{ label: 'A desk', opens: { panel: 'office' } }] });
    look(t);
    expect(t.unlocks.office).toBeUndefined();
    t.pendingDecision = { eventId: 'x', choices: [{ label: 'Hire', available: false, reason: 'No free desk' }] };
    look(t);
    expect(t.unlocks.office).toBe(0);
  });

  it('arrives in week 26 at the latest', () => {
    const s = game();
    s.week = B.menus.office.afterWeek - 1;
    look(s);
    expect(s.unlocks.office).toBeUndefined();
    tick(s);
    expect(s.week).toBe(26);
    expect(s.unlocks.office).toBe(26);
  });
});

describe('the Company menu', () => {
  it('arrives as the first quarter ends', () => {
    const s = game();
    s.week = 12;
    look(s);
    expect(s.unlocks.company).toBeUndefined();
    tick(s);
    expect(s.week).toBe(13);
    expect(s.unlocks.company).toBe(13);
  });

  it('arrives with the first policy or standups, but not for the ones it was founded with', () => {
    const s = game({ startEra: 'chatgbt' });
    expect(Object.keys(s.unlocks)).toContain('policy.pair');
    look(s);
    expect(s.unlocks.company).toBeUndefined();
    const t = game();
    while (t.staff.length < 8) t.staff.push({ ...structuredClone(t.staff[0]), id: `x${t.staff.length}` });
    const res = look(t);
    expect(res.events.some((e) => e.type === 'unlock' && (e.key === 'standups' || e.key.startsWith('policy.')))).toBe(true);
    expect(t.unlocks.company).toBe(0);
  });

  it('arrives with a money warning, and with a boxed product, whose stock lives there', () => {
    const s = game();
    s.cash = -1;
    look(s);
    expect(s.unlocks.company).toBe(0);
    const t = game({ startEra: 'preinternet' });
    addProduct(t, { boxed: { stock: 0, deliveries: [], delivered: 0, installed: 0, salesHistory: [], patchedVersion: 1, soldOutWeek: null, unmet: 0 } });
    look(t);
    expect(t.unlocks.company).toBe(0);
  });
});

describe('both menus', () => {
  it('arrive quietly: no event, no pause, and no other unlock waits for them', () => {
    const s = game();
    s.stats.launches = 1;
    s.cash = 5e6;
    s.week = 13;
    const { events } = look(s);
    expect(s.unlocks).toMatchObject({ office: 13, company: 13, marketing: 13 });
    expect(events.filter((e) => e.type === 'unlock').map((e) => e.key)).toEqual(['marketing']);
    expect(s.flags.lastUnlockWeek).toBe(13);
  });

  it('never go away again', () => {
    const s = game();
    act(s, 'hire', { candidateId: s.candidates[0].id });
    s.cash = -1;
    look(s);
    s.cash = 50000;
    s.week = 5;
    look(s);
    expect(s.unlocks).toMatchObject({ office: 0, company: 0 });
  });

  it('are there long before the player takes a company over', () => {
    const s = game({ startEra: 'chatgbt', startMode: 'takeover' });
    expect(s.unlocks.office).toBeLessThan(s.week);
    expect(s.unlocks.company).toBeLessThan(s.week);
    expect(s.tipsSeen).toEqual({});
  }, 60000);

  it('stay hidden through a save, and are both there in a save from before them', () => {
    const s = reload(game());
    expect(s.unlocks.office).toBeUndefined();
    expect(s.unlocks.company).toBeUndefined();
    expect(s.tipsSeen).toEqual({});
    const old = reload(game(), (o) => { delete o.tipsSeen; });
    expect(old.unlocks).toMatchObject({ office: 0, company: 0 });
    expect(old.tipsSeen).toBeNull();
    expect(reload(old).tipsSeen).toBeNull();
  });

  // Whatever a bot does, a week never ends with something pointing at a menu that isn't there.
  it('are there before anything needs them', () => {
    const weeks = { office: [], company: [] };
    for (const startEra of Object.keys(ERA_STARTS)) for (const bot of ['balanced', 'recklessHumans']) for (const seed of [1, 2]) {
      const { state } = runBot(bot, seed, 40, { founding: { startEra }, onWeek: (s) => {
        const where = `${startEra} ${bot} ${seed} week ${s.week}`;
        const open = s.chatPrompts.filter((p) => !p.resolved).flatMap((p) => p.options);
        const targets = [...advice(s).flatMap((a) => [a.target, ...a.options.map((o) => o.target)]), ...open.map((o) => o.opens)];
        for (const [menu, panels] of Object.entries(PANELS)) {
          if (s.unlocks[menu] === undefined) expect(targets.filter((t) => panels.includes(t?.panel)), where).toEqual([]);
        }
        if (s.unlocks.company === undefined) {
          expect(cashWarning(s), where).toBe(false);
          expect(s.products.some((p) => p.boxed && !p.killed), where).toBe(false);
        }
        if (s.unlocks.office === undefined) expect(s.staff.length, where).toBeLessThan(3);
      } });
      for (const menu of Object.keys(PANELS)) weeks[menu].push(state.unlocks[menu]);
    }
    for (const list of Object.values(weeks)) expect(list.every(Number.isInteger)).toBe(true);
    expect(Math.max(...weeks.office)).toBeLessThanOrEqual(B.menus.office.afterWeek);
    expect(Math.max(...weeks.company)).toBeLessThanOrEqual(B.menus.company.afterWeek);
  }, 60000);
});

describe('one-time tips', () => {
  it('are kept with the week they were first seen, and change nothing else', () => {
    const s = game();
    expect(s.tipsSeen).toEqual({});
    s.stats.launches = 1;
    s.week = 4;
    const before = structuredClone(s);
    expect(act(s, 'seeTip', { key: 'office' })).toEqual({ ok: true, events: [] });
    expect(s).toEqual({ ...before, tipsSeen: { office: 4 } });
    s.week = 9;
    act(s, 'seeTip', { key: 'office' });
    act(s, 'seeTip', { key: 'toString' });
    expect(s.tipsSeen).toEqual({ office: 4, toString: 9 });
    expect(reload(s).tipsSeen).toEqual({ office: 4, toString: 9 });
  });

  it('refuse a bad key', () => {
    const s = game();
    const before = structuredClone(s);
    for (const key of [undefined, null, 7, {}, '', 'x'.repeat(81)]) expect(act(s, 'seeTip', { key })).toMatchObject({ ok: false, reason: 'Bad key' });
    expect(s).toEqual(before);
    expect(act(s, 'seeTip', { key: 'x'.repeat(80) }).ok).toBe(true);
  });

  it('stay off in a save from before them', () => {
    const old = reload(game(), (o) => { delete o.tipsSeen; });
    expect(act(old, 'seeTip', { key: 'office' }).ok).toBe(true);
    expect(old.tipsSeen).toBeNull();
  });
});
