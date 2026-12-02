import { describe, it, expect } from 'vitest';
import { makeCtx } from '../../src/sim/registry.js';
import { tick } from '../../src/sim/index.js';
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

// Every `later` entry in an effects tree, with where it sits.
function laterEntries(fx, where, out = []) {
  if (!fx || typeof fx !== 'object') return out;
  for (const l of fx.later ?? []) { out.push({ where, effects: l.effects }); laterEntries(l.effects, `${where} later`, out); }
  for (const branch of [fx.gamble?.effects, fx.gamble?.else, fx.cond?.then, fx.cond?.else]) laterEntries(branch, where, out);
  return out;
}
// Cash under a gamble or a condition anywhere inside a delayed effect.
function hiddenCash(fx) {
  if (!fx || typeof fx !== 'object') return false;
  const branches = [fx.gamble?.effects, fx.gamble?.else, fx.cond?.then, fx.cond?.else].filter(Boolean);
  return branches.some((b) => b.cash !== undefined || hiddenCash(b)) || (fx.later ?? []).some((l) => hiddenCash(l.effects));
}

describe('issue #2154: delayed cash is known in advance', () => {
  it('the check catches cash under a gamble or a condition inside a later entry', () => {
    expect(laterEntries({ later: [{ inWeeks: 2, effects: { gamble: { p: 0.5, effects: { cash: -1 } } } }] }, 'x').some((l) => hiddenCash(l.effects))).toBe(true);
    expect(laterEntries({ later: [{ inWeeks: 2, effects: { cond: { test: 'ik40', then: {}, else: { cash: 5 } } } }] }, 'x').some((l) => hiddenCash(l.effects))).toBe(true);
    expect(laterEntries({ later: [{ inWeeks: 2, effects: { cash: -1, gamble: { p: 0.5, effects: { brand: 1 } } } }] }, 'x').some((l) => hiddenCash(l.effects))).toBe(false);
  });

  it('no event schedules cash under a gamble or a condition', () => {
    const entries = Object.values(EVENTS).flatMap((e) => [
      ...(e.choices ?? []).flatMap((c, i) => laterEntries(c.effects, `${e.id} choice ${i}`)),
      ...laterEntries(e.auto, `${e.id} auto`),
    ]);
    expect(entries.length).toBeGreaterThan(10);
    expect(entries.filter((l) => hiddenCash(l.effects)).map((l) => l.where)).toEqual([]);
  });
});

describe('issue #2154: committed cash is seen coming and seen landing', () => {
  it('the bridge loan and the hosting savings name what they are', () => {
    expect(EVENTS.bridge_loan.choices[0].effects.later[0].note).toBe('Bridge loan repayment');
    const hosting = Object.values(EVENTS).flatMap((e) => e.choices ?? []).find((c) => c.label === 'Spend a sprint optimizing');
    expect(hosting.effects.later[0].note).toBe('Hosting savings');
  });

  it('a scheduled cash change says what it was when it lands', () => {
    const s = game();
    schedule(s, 2, -72000, 'Bridge loan repayment');
    s.week += 1; expect(land(s)).toEqual([]);
    const cash = s.cash;
    s.week += 1;
    expect(land(s)).toEqual([{ type: 'toast', text: 'Bridge loan repayment: -$72,000.', tone: 'bad' }]);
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
    schedule(s, 26, -72000, 'Bridge loan repayment');
    schedule(s, 8, 8000, null);
    applyEffects(makeCtx(s), { later: [{ inWeeks: 3, effects: { brand: 1 } }] }, null, 'x');
    expect(needsSignals(s).committed).toEqual([
      { week: s.week + 8, cash: 8000, label: 'Scheduled income' },
      { week: s.week + 26, cash: -72000, label: 'Bridge loan repayment' },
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
    schedule(s, 2, -72000, 'Bridge loan repayment');
    // It lands in the third tick: two weeks survive.
    expect(needsSignals(s).runwayWeeks).toBe(2);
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
    schedule(s, 5, -(10000 + net * 6 + 1), 'Bridge loan repayment');
    expect(needsSignals(s).runwayWeeks).toBe(5);
    schedule(s, 3, 1e9, 'Windfall');
    expect(needsSignals(s).runwayWeeks).toBe(null);
  });

  // Ticks a quiet copy of the game until cash goes below zero: the weeks that end at or above zero.
  function survived(s, cap = 60) {
    const t = structuredClone(s);
    let weeks = 0;
    while (weeks < cap) {
      if (t.pendingDecision) { t.pendingDecision = null; continue; }
      tick(t);
      if (t.cash < 0) return weeks;
      weeks++;
    }
    return null;
  }

  it.each([
    ['no commitment', 6, null],
    ['a repayment of 72K due in 2', 6, [2, -72000]],
    ['38 weeks of net due in 4, with 40 weeks of cash', 40, [4, (n) => 38 * n]],
    ['an inflow that lands the week after the cash runs out', 4, [5, (n) => -10 * n]],
    ['the same inflow a week sooner', 4, [4, (n) => -10 * n]],
    ['the hosting savings landing after the cash runs out', 7, [8, 8000]],
  ])('runway matches the real ticks: %s', (_, cashWeeks, entry) => {
    const s = game();
    const net = netOf(s);
    s.cash = -net * cashWeeks + 100;
    if (entry) schedule(s, entry[0], typeof entry[1] === 'function' ? entry[1](net) : entry[1]);
    expect(needsSignals(s).runwayWeeks).toBe(survived(s));
  });
});
