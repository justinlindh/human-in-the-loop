import { describe, it, expect } from 'vitest';
import { cashLines } from './cashBreakdown.js';
import { weeklyNet } from './money.js';
import { effectBlurb } from './effectInfo.js';
import { MODIFIER_KEYS } from '../data/modifiers.js';
import { game, addProduct } from '../../tests/sim/helpers.js';

describe('the cash breakdown', () => {
  it('lists the non-zero lines, biggest cost first, and nets to the weekly change the cash chip shows', () => {
    const s = game(1);
    addProduct(s).mrr = 52000;
    const { income, costs, net } = cashLines(s);
    expect(income.map((l) => l.key)).toContain('subscriptions');
    expect(costs.every((l) => l.amount > 0)).toBe(true);
    expect(costs.map((l) => l.amount)).toEqual([...costs.map((l) => l.amount)].sort((a, b) => b - a));
    expect(net).toBeCloseTo(weeklyNet(s), 5);
  });

  it('puts salaries on their own line, equal to what the Staff list adds up', () => {
    const s = game(1);
    const salaries = cashLines(s).costs.find((l) => l.key === 'salaries');
    expect(salaries.label).toBe('Salaries');
    expect(salaries.amount).toBe(s.staff.reduce((n, p) => n + p.salary, 0));
  });

  it('has no income lines before anything earns', () => {
    const s = game(1);
    s.products = [];
    expect(cashLines(s).income).toEqual([]);
  });
});

describe('the effect descriptions', () => {
  it('has a sentence for every modifier a decision can apply', () => {
    for (const key of Object.keys(MODIFIER_KEYS)) expect(effectBlurb(key), key).not.toBe('');
  });
});
