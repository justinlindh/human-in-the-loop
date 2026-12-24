import { describe, it, expect } from 'vitest';
import { needRows } from './next/model.js';
import { needList as needsYou } from './needs.js';
import { game, addProduct } from '../../tests/sim/helpers.js';
import { B } from '../sim/balance.js';

// A company with a product out long enough, money, and somebody listed.
function ready() {
  const s = game(1);
  addProduct(s, { launchedWeek: 0 });
  s.week = B.firstHire.afterLaunchWeeks;
  s.cash = 1e7;
  s.stats.hires = 0;
  return s;
}
const row = (s, left) => needRows(s, [], left).find((r) => r.key === 'firstHire');

describe('the first hire suggestion', () => {
  it('names the cheapest person listed and opens Hire', () => {
    const s = ready();
    const cheapest = [...s.candidates].sort((a, b) => a.salary - b.salary)[0];
    expect(row(s)).toMatchObject({ go: ['staff', { tab: 'hire', candidateId: cheapest.id }], tone: 'ask' });
    expect(row(s).note).toContain(cheapest.name.split(' ')[0]);
  });

  it('waits for the launch to be a while behind, and for money', () => {
    const s = ready();
    s.week -= 1;
    expect(row(s)).toBeUndefined();
    s.week += 1;
    s.cash = 0;
    expect(row(s)).toBeUndefined();
  });

  it('never shows after a hire, with nothing listed, once left, or on the old screen', () => {
    const s = ready();
    expect(row(s, (key) => key === 'firstHire')).toBeUndefined();
    expect(needsYou(s).map((n) => n.key)).not.toContain('firstHire');
    s.stats.hires = 1;
    expect(row(s)).toBeUndefined();
    s.stats.hires = 0;
    s.candidates = [];
    expect(row(s)).toBeUndefined();
  });
});
