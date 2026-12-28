import { describe, it, expect, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { createGame, dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { announceLaunch } from '../../src/sim/launch-note.js';
import { launchMoonshot } from '../../src/sim/moonshot.js';
import { acquireCompany } from '../../src/sim/acquire.js';
import { newInventory } from '../../src/sim/boxed.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { runBot } from '../../src/sim/bots.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { CATEGORIES } from '../../src/data/categories.js';
import { game, addProduct, addDesks, expectFail, paceOffHere } from './helpers.js';

const { updateNotes } = B.launchCard;
afterEach(() => { B.launchCard.updateNotes = updateNotes; });

const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};
const reload = (s, change = () => {}) => {
  const storage = memory(), copy = structuredClone(s);
  change(copy);
  saveGame(copy, storage);
  const res = loadGame(storage);
  expect(res.ok, res.reason).toBe(true);
  return res.state;
};
// Launches a product with this category and score, and returns it with the event.
function launch(s, category, score, over = {}) {
  const p = addProduct(s, { category, score, ...over });
  const ctx = makeCtx(s);
  announceLaunch(ctx, p);
  return { p, event: ctx.events.find((e) => e.type === 'launch') };
}
const dismiss = (productId) => ({ type: 'dismissLaunchNote', productId });

describe('issue #2777: which launches get a card', () => {
  it('the first product and the first in each category do, and later ordinary ones leave a note', () => {
    const s = game();
    const cards = [['notes', 6], ['notes', 6], ['email', 7], ['email', 7], ['notes', 7]].map(([c, score]) => launch(s, c, score));
    expect(cards.map(({ event }) => event.card)).toEqual([true, false, true, false, false]);
    expect(cards.map(({ p }) => p.launchNote)).toEqual([false, true, false, true, true]);
  });

  it('a score of 9 or more or under 5 does', () => {
    const s = game();
    launch(s, 'notes', 6);
    expect([4.9, 5, 8.9, 9, 10].map((score) => launch(s, 'notes', score).event.card)).toEqual([true, false, false, true, true]);
  });

  it('a boxed product waiting for its first order does, and one with stock does not', () => {
    const s = game();
    launch(s, 'notes', 6);
    expect(launch(s, 'notes', 6, { angle: 'boxed', boxed: newInventory() }).event).toMatchObject({ orderPending: true, card: true });
    expect(launch(s, 'notes', 6, { angle: 'boxed', boxed: { ...newInventory(), stock: 50 } }).event).toMatchObject({ orderPending: false, card: false });
  });

  it('a category stays launched in after its product is shut down', () => {
    const s = game();
    const { p } = launch(s, 'notes', 6);
    expect(dispatch(s, { type: 'killProduct', productId: p.id }).ok).toBe(true);
    expect(launch(s, 'notes', 6).event.card).toBe(false);
  });

  it('an acquired product launches nothing: no note, and the first one built in its category still gets the card', () => {
    const s = game();
    addDesks(s, 3);
    s.cash = 1e7;
    s.market.forSale = [{ id: 'fs1', name: 'Bought', categoryId: 'notes', price: 1000, arr: 12000, staff: 0, expiresWeek: s.week + 5 }];
    const ctx = makeCtx(s);
    expect(acquireCompany(ctx, 'fs1').ok).toBe(true);
    expect(s.products.at(-1).launchNote).toBe(false);
    expect(ctx.events.some((e) => e.type === 'launch')).toBe(false);
    expect(launch(s, 'notes', 6).event.card).toBe(true);
  });

  it('a moonshot counts as a launch in its category', () => {
    const s = game();
    const ctx = makeCtx(s);
    launchMoonshot(ctx, { name: 'Sunbeam' });
    expect(ctx.events.find((e) => e.type === 'launch').card).toBe(true);
    expect(launch(s, s.products[0].category, 6).event.card).toBe(false);
  });

  it('an update never has a card, and leaves one note for its product while updateNotes is on', () => {
    paceOffHere();
    const s = game();
    const p = addProduct(s, { category: 'notes', score: 9.5 });
    for (const [on, note] of [[true, false], [true, true], [false, false], [false, true]]) {
      B.launchCard.updateNotes = on;
      p.launchNote = note;
      expect(dispatch(s, { type: 'startProject', kind: 'update', productId: p.id }).ok).toBe(true);
      const j = s.projects.at(-1), ctx = makeCtx(s);
      j.progress = j.pointsNeeded;
      projectsSystem(ctx);
      expect(ctx.events.find((e) => e.type === 'launch').card).toBe(false);
      expect(p.launchNote).toBe(on || note);
    }
  });
});

describe('issue #2777: the note a launch without a card leaves', () => {
  const noted = () => {
    const s = game();
    launch(s, 'notes', 6);
    return { s, p: launch(s, 'notes', 6).p };
  };

  it('goes when the player dismisses it, once, and changes nothing else', () => {
    const { s, p } = noted();
    const before = structuredClone(s);
    expect(dispatch(s, dismiss(p.id))).toEqual({ ok: true, events: [] });
    before.products.at(-1).launchNote = false;
    expect(s).toEqual(before);
    for (const id of [p.id, s.products[0].id, 'nope', undefined]) expectFail(expect, dispatch, s, dismiss(id), 'No note for that product');
  });

  it('goes when the product is shut down', () => {
    const { s, p } = noted();
    dispatch(s, { type: 'killProduct', productId: p.id });
    expect(p.launchNote).toBe(false);
  });

  it('survives a save, and an older save has none and knows where it has launched', () => {
    const { s, p } = noted();
    expect(reload(s).products.at(-1).launchNote).toBe(true);
    const bought = addProduct(s, { category: 'email', reviews: [] });
    p.reviews = s.products[0].reviews = [{ outlet: 'x', score: 6, quote: 'y' }];
    const old = reload(s, (o) => { delete o.flags.launchedIn; for (const x of o.products) delete x.launchNote; });
    expect(old.products.map((x) => x.launchNote)).toEqual([false, false, false]);
    expect(launch(old, 'notes', 6).event.card).toBe(false);
    expect(launch(old, bought.category, 6).event.card).toBe(true);
  });

  it('a whole game marks every launch, and dismissing notes changes nothing in it', () => {
    const play = (seed, dismissAll) => {
      let last, seen = 0, launches = [];
      runBot('sensible', seed, 260, { onWeek: (s, events) => {
        launches.push(...events.filter((e) => e.type === 'launch'));
        seen += s.products.filter((p) => p.launchNote).length;
        if (dismissAll) for (const p of s.products) if (p.launchNote) dispatch(s, dismiss(p.id));
        last = s;
      } });
      return { launches, seen, notes: last.products.filter((p) => p.launchNote).length, rest: JSON.stringify(last, (k, v) => (k === 'launchNote' ? undefined : v)) };
    };
    // Some companies only ever launch in new categories and leave no note.
    let seed = 1, kept = play(seed, false);
    while (!kept.seen && seed < 8) kept = play(++seed, false);
    const gone = play(seed, true);
    expect(kept.launches[0].card).toBe(true);
    expect(kept.launches.every((e) => typeof e.card === 'boolean' && (e.prevScore === null || !e.card))).toBe(true);
    // Counted over the weeks: a product that is shut down takes its note with it.
    expect(gone.seen).toBeGreaterThan(0);
    expect(kept.seen).toBeGreaterThan(gone.seen);
    expect(gone.notes).toBe(0);
    // Compared as a boolean: a failure would print two whole games.
    expect(gone.rest === kept.rest).toBe(true);
  });

  it('a new company has launched nowhere', () => {
    expect(reload(createGame({ seed: 4 })).flags.launchedIn).toEqual({});
  });
});

describe('issue #2777: a company the player took over', () => {
  const taken = () => createGame({ seed: 1, startEra: 'chatgbt', startMode: 'takeover' });

  it('starts with no notes, and its own launch in a category it already sells in gets the card', () => {
    const s = taken();
    expect(s.products.length).toBeGreaterThan(0);
    expect(s.products.filter((p) => p.launchNote)).toEqual([]);
    expect(s.flags.launchedIn).toEqual({});
    const { category } = s.products[0];
    s.week++;
    expect([launch(s, category, 6), launch(s, category, 6)].map(({ event }) => event.card)).toEqual([true, false]);
  });

  it('counts only the launches since the takeover in an older save', () => {
    const s = taken();
    const sold = s.products.map((p) => p.category), category = Object.keys(CATEGORIES).find((c) => !sold.includes(c));
    s.week++;
    addProduct(s, { category, reviews: s.products[0].reviews });
    expect(reload(s, (o) => { delete o.flags.launchedIn; }).flags.launchedIn).toEqual({ [category]: true });
  });
});

it('issue #2777: a launch works in a state with no record of the categories', () => {
  const s = game();
  delete s.flags.launchedIn;
  expect(launch(s, 'notes', 6).event.card).toBe(true);
  expect(s.flags.launchedIn).toEqual({ notes: true });
});
