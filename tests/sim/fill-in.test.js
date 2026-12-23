import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { fillInProduct } from '../../src/sim/fill-in.js';
import { createGame, dispatch, fillInProduct as fromIndex } from '../../src/sim/index.js';
import { ANGLES } from '../../src/data/angles.js';
import { CATEGORIES } from '../../src/data/categories.js';
import { ERA_STARTS } from '../../src/data/era-modes.js';
import { comboFit } from '../../src/data/combos.js';
import { addProduct, classicGame, game, snapshot } from './helpers.js';

const pair = (f) => `${f.category}:${f.angle}`;
// A Classic company that has shipped `known` (pairs with the fit it learned) and no longer sells any of them.
function shipped(known, over = {}) {
  const s = classicGame(over.seed ?? 1);
  s.week = over.week ?? 60;
  s.stats.launches = Object.keys(known).length;
  s.discoveredCombos = { ...known };
  s.market.trend = over.trend ?? 'steady';
  return s;
}

describe('the product a new one comes filled in with', () => {
  it('starts with a good pair that differs between games, and says it is a starter', () => {
    const seen = new Set();
    for (let seed = 1; seed <= 60; seed++) {
      const f = fillInProduct(createGame({ seed, companyName: 'x' }));
      expect(f).toMatchObject({ why: 'starter', size: 'small', model: null });
      expect(comboFit(f.category, f.angle)).toBeGreaterThanOrEqual(B.fillIn.starterFit);
      seen.add(pair(f));
    }
    expect(seen.size).toBe(6);
  });

  it('offers something the game accepts on every start, never agentic or compliance-heavy when it picks for the player', () => {
    for (const startEra of [undefined, ...Object.keys(ERA_STARTS)]) for (let seed = 1; seed <= 12; seed++) {
      const s = createGame({ seed, companyName: 'x', startEra });
      const f = fillInProduct(s);
      expect(f.why, startEra).toBe('starter');
      expect([ANGLES[f.angle].agentic, CATEGORIES[f.category].compliance], startEra).toEqual([false, false]);
      s.cash = 1e6;
      for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
      expect(dispatch(s, { type: 'startProject', kind: 'new', name: 'Ledgerly', category: f.category, angle: f.angle, model: f.model, size: f.size }).ok, `${startEra} ${pair(f)}`).toBe(true);
    }
  });

  it('may start a 1990 company on any boxed product', () => {
    const seen = new Set();
    for (let seed = 1; seed <= 60; seed++) seen.add(pair(fillInProduct(createGame({ seed, companyName: 'x', startEra: 'preinternet' }))));
    expect([...seen].filter((k) => k.endsWith(':boxed')).length).toBeGreaterThan(1);
  });

  it('then offers the best pair the player knows, in a category they do not sell in', () => {
    const s = shipped({ 'notes:mobile': 1.2, 'pm:web': 1.3, 'email:web': 0.9 });
    expect(fillInProduct(s)).toMatchObject({ category: 'pm', angle: 'web', why: 'known' });
    addProduct(s, { category: 'pm', angle: 'web' });
    expect(fillInProduct(s)).toMatchObject({ category: 'notes', angle: 'mobile', why: 'known' });
  });

  it('goes by the fit the player saw, not the hidden one', () => {
    // email:freemium is a strong pair in the data; this player shipped it badly and knows it as a weak one.
    const s = shipped({ 'email:freemium': 0.8, 'notes:web': 1.05 });
    expect(fillInProduct(s)).toMatchObject({ category: 'notes', angle: 'web', why: 'known' });
  });

  it('otherwise offers an untried pair marked as new, in one of the three strongest open categories', () => {
    const strength = (c) => Math.log10(CATEGORIES[c].tam * CATEGORIES[c].price);
    for (let seed = 1; seed <= 20; seed++) {
      const s = shipped({ 'notes:web': 0.7 }, { seed });
      addProduct(s, { category: 'notes', angle: 'web' });
      const f = fillInProduct(s);
      expect(f.why).toBe('new');
      const top = s.market.unlockedCategories.filter((c) => c !== 'notes' && !CATEGORIES[c].compliance).sort((a, b) => strength(b) - strength(a)).slice(0, 3);
      expect(top).toContain(f.category);
      expect(s.discoveredCombos[pair(f)]).toBeUndefined();
    }
  });

  it('takes a trending angle for an untried pair when there is one', () => {
    for (let seed = 1; seed <= 20; seed++) expect(fillInProduct(shipped({ 'notes:web': 0.7 }, { seed, trend: 'mobile_rush' })).angle).toBe('mobile');
  });

  it('never picks an untried pair by how well it would do', () => {
    const got = {};
    for (let seed = 1; seed <= 400; seed++) { const f = fillInProduct(shipped({ 'notes:web': 0.7 }, { seed })); if (f.why === 'new') got[pair(f)] = comboFit(f.category, f.angle); }
    expect(Math.min(...Object.values(got))).toBeLessThan(1);
    expect(Object.keys(got).length).toBeGreaterThan(5);
  });

  it('falls back to the best known pair once every such category has a product', () => {
    const s = shipped({ 'notes:web': 0.7, 'pm:web': 1.3 });
    for (const category of s.market.unlockedCategories) addProduct(s, { category, angle: 'web' });
    expect(fillInProduct(s)).toMatchObject({ category: 'pm', angle: 'web', why: 'known' });
  });

  it('then spreads new products over the known pairs instead of piling into the best one', () => {
    const s = shipped({ 'notes:web': 1.1, 'pm:web': 1.3 });
    s.cash = 1e9;
    for (const category of s.market.unlockedCategories) addProduct(s, { category, angle: 'web' });
    addProduct(s, { category: 'pm', angle: 'web' });
    expect(fillInProduct(s)).toMatchObject({ category: 'notes', angle: 'web', why: 'known' });
    // One being built counts as well.
    expect(dispatch(s, { type: 'startProject', kind: 'new', name: 'Ledgerly', category: 'notes', angle: 'web', model: null, size: 'small' }).ok).toBe(true);
    expect(fillInProduct(s)).toMatchObject({ category: 'pm', angle: 'web', why: 'known' });
  });

  it('marks its last resort as new, since the player has never shipped it', () => {
    // Nothing known, and every open category is one the game doesn't pick for the player.
    const s = shipped({});
    s.stats.launches = 1;
    s.market.unlockedCategories = Object.keys(CATEGORIES).filter((c) => CATEGORIES[c].compliance);
    const f = fillInProduct(s);
    expect(f.why).toBe('new');
    expect([s.market.unlockedCategories.includes(f.category), s.market.unlockedAngles.includes(f.angle)]).toEqual([true, true]);
    // With an easy category open but already sold in, it still picks that over one with rules to meet.
    const t = shipped({});
    t.stats.launches = 1;
    t.market.unlockedCategories = ['legal', 'notes'];
    addProduct(t, { category: 'notes', angle: 'web' });
    expect(fillInProduct(t)).toMatchObject({ category: 'notes', why: 'new' });
  });

  it('is what the interface reads', () => {
    expect(fromIndex).toBe(fillInProduct);
  });

  it('counts a product still being built, so two forms in a row never offer the same category', () => {
    const s = createGame({ seed: 4, companyName: 'x' });
    s.cash = 1e6;
    const f = fillInProduct(s);
    dispatch(s, { type: 'startProject', kind: 'new', name: 'Ledgerly', category: f.category, angle: f.angle, model: f.model, size: f.size });
    expect(fillInProduct(s).category).not.toBe(f.category);
  });

  it('gives the same answer all week, changes nothing, and draws no game randomness', () => {
    for (const s of [createGame({ seed: 9, companyName: 'x' }), shipped({ 'notes:web': 0.7 }), game(3)]) {
      const before = snapshot(s);
      const f = fillInProduct(s);
      for (let i = 0; i < 5; i++) expect(fillInProduct(s)).toEqual(f);
      expect(snapshot(s)).toBe(before);
    }
  });

  it('brings a model with an AI angle', () => {
    const s = game(1);
    s.stats.launches = 1;
    s.discoveredCombos = { 'notes:summarizer': 1.4 };
    const f = fillInProduct(s);
    expect(f).toMatchObject({ category: 'notes', angle: 'summarizer', why: 'known' });
    expect(s.models[f.model].available).toBe(true);
  });
});
