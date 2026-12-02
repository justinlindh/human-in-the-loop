import { describe, it, expect } from 'vitest';
import { makeCtx } from '../../src/sim/registry.js';
import { applyEffects, processScheduled } from '../../src/sim/effects.js';
import { needsSignals } from '../../src/sim/needs.js';
import { advice } from '../../src/sim/advisors.js';
import { weeklyRevenue, weeklyCosts } from '../../src/sim/economy.js';
import { EVENTS } from '../../src/data/events.js';
import { game, addProduct } from './helpers.js';

const netOf = (s) => weeklyRevenue(s) - Object.values(weeklyCosts(s)).reduce((a, v) => a + v, 0);
const schedule = (s, inWeeks, cash, note, source = 'bridge_loan') =>
  applyEffects(makeCtx(s), { later: [{ inWeeks, ...(note ? { note } : {}), effects: { cash } }] }, null, source);
const land = (s) => { const ctx = makeCtx(s); processScheduled(ctx); return ctx.events.filter((e) => e.type === 'toast'); };

describe('issue #2154: committed cash is seen coming and seen landing', () => {
  it('the bridge loan and the hosting savings name what they are', () => {
    expect(EVENTS.bridge_loan.choices[0].effects.later[0].note).toBe('Bridge loan repaid');
    const hosting = Object.values(EVENTS).flatMap((e) => e.choices ?? []).find((c) => c.label === 'Spend a sprint optimizing');
    expect(hosting.effects.later[0].note).toBe('Hosting savings arrived');
  });

  it('a scheduled cash change says what it was when it lands', () => {
    const s = game();
    schedule(s, 2, -72000, 'Bridge loan repaid');
    s.week += 1; expect(land(s)).toEqual([]);
    const cash = s.cash;
    s.week += 1;
    expect(land(s)).toEqual([{ type: 'toast', text: 'Bridge loan repaid: -$72,000.', tone: 'bad' }]);
    expect(s.cash).toBe(cash - 72000);
  });

  it('an inflow is good news, and an entry without a note is a plain payment or income', () => {
    const s = game();
    schedule(s, 1, 8000, null);
    schedule(s, 1, -500, null);
    s.week += 1;
    expect(land(s)).toEqual([{ type: 'toast', text: 'Scheduled income: +$8,000.', tone: 'good' },
      { type: 'toast', text: 'Scheduled payment: -$500.', tone: 'bad' }]);
  });

  it('needsSignals lists committed cash, soonest first, with labels', () => {
    const s = game();
    expect(needsSignals(s).committed).toEqual([]);
    schedule(s, 26, -72000, 'Bridge loan repaid');
    schedule(s, 8, 8000, null);
    applyEffects(makeCtx(s), { later: [{ inWeeks: 3, effects: { brand: 1 } }] }, null, 'x');
    expect(needsSignals(s).committed).toEqual([
      { week: s.week + 8, cash: 8000, label: 'Scheduled income' },
      { week: s.week + 26, cash: -72000, label: 'Bridge loan repaid' },
    ]);
  });

  it('a scheduled effect with no cash still lands quietly', () => {
    const s = game();
    applyEffects(makeCtx(s), { later: [{ inWeeks: 1, effects: { brand: 1 } }] }, null, 'x');
    s.week += 1;
    expect(land(s)).toEqual([]);
  });

  it('runway counts a repayment already due', () => {
    const s = game();
    const net = netOf(s);
    expect(net).toBeLessThan(0);
    s.cash = -net * 6 + 100;
    expect(needsSignals(s).runwayWeeks).toBe(6);
    schedule(s, 2, -72000, 'Bridge loan repaid');
    expect(needsSignals(s).runwayWeeks).toBe(1);
    expect(needsSignals(s).lowRunway).toBe(true);
    const tip = advice(s).find((a) => a.key === 'runway');
    expect(tip.tier).toBe(3);
    expect(tip.why).toMatch(/counting cash already committed/);
  });

  it('a cash-positive company with a repayment coming has a runway too', () => {
    const s = game();
    addProduct(s).mrr = 200000;
    const net = netOf(s);
    expect(net).toBeGreaterThan(0);
    s.cash = 10000;
    expect(needsSignals(s).runwayWeeks).toBe(null);
    schedule(s, 5, -(10000 + net * 5 + 1), 'Bridge loan repaid');
    expect(needsSignals(s).runwayWeeks).toBe(4);
    schedule(s, 3, 1e9, 'Windfall');
    expect(needsSignals(s).runwayWeeks).toBe(null);
  });
});
