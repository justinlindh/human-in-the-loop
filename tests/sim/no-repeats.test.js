import { describe, it, expect } from 'vitest';
import { makeCtx } from '../../src/sim/registry.js';
import { annualSystem } from '../../src/sim/calendar.js';
import { pressReviews, noteRelease } from '../../src/sim/projects.js';
import { PRESS, REVIEW_QUOTES } from '../../src/data/press.js';
import * as PRODUCT_NAMES from '../../src/data/product-names.js';
import { B } from '../../src/sim/balance.js';
import { game, classicGame, addProduct } from './helpers.js';

// Every product ships a new version that week, so the judges can consider all of them.
const atWeekOfYear = (s, year, w) => { s.week = year * 52 + w - 1; for (const p of s.products) noteRelease(s, p); };
const run = (s) => { const c = makeCtx(s); annualSystem(c); return c.events; };
const awards = (ev) => ev.filter((e) => e.type === 'award').map((e) => e.text);
const wins = (ev) => ev.filter((e) => e.type === 'chat' && e.from === '@saasies').map((e) => e.text);

describe('issue #2064: Product of the Year', () => {
  it('skips last year\'s winner when another product qualifies', () => {
    const s = classicGame();
    addProduct(s, { name: 'Planio', score: 9.5 });
    addProduct(s, { name: 'Deskhub', score: 8.2 });
    atWeekOfYear(s, 1, 50);
    expect(awards(run(s))).toContain('Product of the Year: Planio');
    atWeekOfYear(s, 2, 50);
    expect(awards(run(s))).toContain('Product of the Year: Deskhub');
    atWeekOfYear(s, 3, 50);
    expect(awards(run(s))).toContain('Product of the Year: Planio');
  });

  it('names a sole qualifying winner "again", in the toast, the party and #wins', () => {
    const s = classicGame();
    addProduct(s, { name: 'Planio', score: 9.5 });
    addProduct(s, { name: 'Meh', score: 6 });
    atWeekOfYear(s, 1, 50);
    run(s);
    atWeekOfYear(s, 2, 50);
    const ev = run(s);
    expect(awards(ev)).toContain('Product of the Year again: Planio');
    expect(ev).toContainEqual(expect.objectContaining({ type: 'celebrate', cause: 'Product of the Year again: Planio' }));
    expect(wins(ev)).toContain('And the Saasie for Product of the Year goes to... Planio. Again!');
  });

  it('a winner that is also the best AI product gets one award line for both, and both still count', () => {
    const s = game();
    s.week = 330;
    addProduct(s, { name: 'Summarizzle', score: 9 });
    const p = s.products.at(-1);
    p.hype = 10;
    atWeekOfYear(s, 6, 50);
    const awardsBefore = s.stats.awards;
    const ev = run(s);
    expect(awards(ev).filter((t) => t.includes('Summarizzle'))).toEqual(['Product of the Year + Best AI: Summarizzle']);
    expect(wins(ev).filter((t) => t.includes('Summarizzle'))).toHaveLength(1);
    expect(s.stats.awards - awardsBefore).toBeGreaterThanOrEqual(2);
    expect(p.hype).toBe(10 + B.awardAiHype);
  });

  it('the longest award line, a repeat winner of both with the longest name, fits the party caption', () => {
    const longest = Object.values(PRODUCT_NAMES).flat(Infinity).filter((n) => typeof n === 'string').sort((a, b) => b.length - a.length)[0];
    const s = game();
    s.week = 330;
    addProduct(s, { name: longest, score: 9 });
    atWeekOfYear(s, 6, 50);
    run(s);
    atWeekOfYear(s, 7, 50);
    const { cause } = run(s).find((e) => e.type === 'celebrate' && e.staffId === null);
    expect(cause).toBe(`Product of the Year again + Best AI: ${longest}`);
    expect(cause.length).toBeLessThanOrEqual(60);
  });

  it('never names one product in two awards the same week, over many years', () => {
    const s = game();
    s.week = 330;
    addProduct(s, { name: 'Summarizzle', score: 9 });
    addProduct(s, { name: 'Draftly', score: 8.6 });
    for (let y = 6; y < 16; y++) {
      atWeekOfYear(s, y, 50);
      const names = awards(run(s)).map((t) => t.replace(/^[^:]+: /, '').replace(/\..*$/, ''));
      expect(new Set(names).size, names.join()).toBe(names.length);
    }
  });
});

describe('issue #2064: review quotes', () => {
  const quotes = (reviews) => reviews.map((r) => r.quote);

  it('two launches in one run show no quote twice while the band has quotes left', () => {
    const s = classicGame();
    const a = quotes(pressReviews(s, 9, { remember: true }));
    const b = quotes(pressReviews(s, 9, { remember: true }));
    expect(new Set([...a, ...b]).size).toBe(2 * PRESS.length);
  });

  it('once a band is used up it starts over, still with no quote twice in one review', () => {
    const s = classicGame();
    const band = REVIEW_QUOTES.high.filter((q) => typeof q === 'string' || q.when === 'first').length;
    const shown = [];
    for (let i = 0; i < 6; i++) {
      const q = quotes(pressReviews(s, 9.5, { remember: true }));
      expect(new Set(q).size).toBe(q.length);
      shown.push(...q);
    }
    // Each full pass through the band shows every quote once before any comes back.
    const firstPass = shown.slice(0, band);
    expect(new Set(firstPass).size).toBe(firstPass.length);
  });

  it('neighbouring launches never share a quote, across many passes', () => {
    const s = classicGame(2);
    let prev = [];
    for (let i = 0; i < 30; i++) {
      const q = quotes(pressReviews(s, 9.5, { remember: true }));
      expect(q.filter((x) => prev.includes(x)), `launch ${i}`).toEqual([]);
      prev = q;
    }
  });

  it('a review that is not remembered leaves the run\'s memory alone, and memory never moves the random stream', () => {
    const a = classicGame(5);
    const b = classicGame(5);
    pressReviews(a, 6);
    expect(a.flags.shownQuotes ?? []).toEqual([]);
    pressReviews(b, 6, { remember: true });
    expect(a.rng).toEqual(b.rng);
    pressReviews(a, 6, { remember: true });
    pressReviews(b, 6, { remember: true });
    expect(a.rng).toEqual(b.rng);
  });
});
