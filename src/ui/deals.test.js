import { describe, it, expect } from 'vitest';
import { createSalesBeats } from './deals.js';

// A company with $52K a month in revenue, so a deal matters from about $1,040 a month.
const company = (over = {}) => ({
  seed: 1, week: 9, founding: {},
  staff: [{ id: 's1', name: 'Dana Kim' }, { id: 's2', name: 'Lee Park' }],
  products: [{ id: 'p1', name: 'Notes', mrr: 52000 }, { id: 'p2', name: 'Mail', mrr: 0 }],
  ...over,
});
const deal = (o) => ({ type: 'deal', productId: 'p1', customer: 'Initech', customers: 4, mrr: 400, week: 9, sellerId: 's1', first: false, ...o });
const box = (o) => ({ type: 'deal', productId: 'p1', units: 100, revenue: 800, week: 9, boxed: true, first: false, ...o });

describe('sales beats', () => {
  it('says nothing without deals', () => {
    expect(createSalesBeats()([{ type: 'launch' }], company())).toEqual({ line: null, wins: [] });
  });

  it('keeps a small deal in #wins, a first sale included', () => {
    const r = createSalesBeats()([deal({ mrr: 42, customers: 1, first: true })], company());
    expect(r.line).toBe(null);
    expect(r.wins).toEqual(['Sales: 1 new customer this week, +$42/mo.']);
  });

  it('lets the seller say a deal that matters, and records it in #wins', () => {
    const r = createSalesBeats()([deal({ mrr: 1500, customer: 'Acme', productId: 'p2', sellerId: 's2' })], company());
    expect(r.line).toMatchObject({ name: 'Lee', text: 'Closed Acme on Mail: +$1,500/mo.', productId: 'p2' });
    expect(r.line.person.id).toBe('s2');
    expect(r.wins).toEqual(['Lee closed Acme on Mail: +$1,500/mo']);
  });

  it('adds up the quarter in one line, led by its biggest deal and that seller', () => {
    const beat = createSalesBeats();
    beat([deal({ mrr: 1200 })], company());
    beat([deal({ mrr: 100 })], company({ week: 10 }));
    const r = beat([deal({ mrr: 1700, customer: 'Globex', sellerId: 's2' })], company({ week: 11 }));
    expect(r.line.text).toBe('Closed 3 deals this quarter, +$3,000/mo. The biggest: Globex.');
    expect(r.line.name).toBe('Lee');
    expect(beat([deal({ mrr: 1100 })], company({ week: 14 })).line.text).toBe('Closed Initech on Notes: +$1,100/mo.');
  });

  it('counts the biggest deal so far whatever its share, from the quarter after the first it heard', () => {
    const beat = createSalesBeats();
    const big = (week) => company({ week, products: [{ id: 'p1', name: 'Notes', mrr: 5e6 }] });
    expect(beat([deal({ mrr: 500 })], big(9)).line).toBe(null);
    expect(beat([deal({ mrr: 900 })], big(10)).line).toBe(null);
    expect(beat([deal({ mrr: 300 })], big(14)).line).toBe(null);
    expect(beat([deal({ mrr: 1000 })], big(15)).line).not.toBe(null);
  });

  it('ends on one full stop after a name that has its own', () => {
    const beat = createSalesBeats();
    beat([deal({ mrr: 1200 })], company());
    expect(beat([deal({ mrr: 1700, customer: 'Whisperers Inc.' })], company({ week: 10 })).line.text).toMatch(/The biggest: Whisperers Inc\.$/);
  });

  it('starts over with another game', () => {
    const beat = createSalesBeats();
    beat([deal({ mrr: 1500 })], company());
    expect(beat([deal({ mrr: 1500 })], company({ seed: 2 })).line.text).toBe('Closed Initech on Notes: +$1,500/mo.');
  });

  it('names the sales team when the seller left', () => {
    const r = createSalesBeats()([deal({ mrr: 1500, sellerId: 'gone' })], company());
    expect(r.line).toMatchObject({ name: 'Sales', person: null });
  });

  it('holds boxed sales to the same rule, in the same line', () => {
    const beat = createSalesBeats();
    const small = beat([box({ revenue: 500 })], company());
    expect(small.line).toBe(null);
    expect(small.wins).toEqual(['Retail: 100 copies sold this week, $500 net.']);
    const r = beat([box({ revenue: 9000, units: 300 })], company({ week: 10 }));
    expect(r.line).toMatchObject({ name: 'Retail', person: null, text: 'Sold 400 copies this quarter, $9,500 net. The best seller: Notes.' });
    const both = beat([deal({ mrr: 1500 })], company({ week: 11 }));
    expect(both.line.text).toBe('Closed Initech on Notes: +$1,500/mo. Retail: 400 copies, $9,500 net.');
  });
});
