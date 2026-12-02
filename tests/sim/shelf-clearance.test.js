import { describe, it, expect } from 'vitest';
import { createGame, dispatch } from '../../src/sim/index.js';
import { B } from '../../src/sim/balance.js';
import { makeCtx } from '../../src/sim/registry.js';
import { newInventory, sellBoxes } from '../../src/sim/boxed.js';
import { addProduct, pinPacing } from './helpers.js';

pinPacing({ askQueue: false, askExpiry: false });

function boxed(units) {
  const s = createGame({ seed: 17, startEra: 'preinternet' });
  const p = addProduct(s, { name: 'ClipNet' }); p.angle = 'boxed'; p.customers = p.mrr = 0; p.boxed = newInventory(); p.score = 8;
  expect(dispatch(s, { type: 'orderBatch', productId: p.id, units }).ok).toBe(true);
  return { s, p };
}

// Plays the sales weeks from the first delivery up to the week before the clearance, selling `perWeek` a week.
function sellUntilClearance(s, p, perWeek) {
  const toasts = [];
  for (let week = 1; week + 1 < p.boxed.buybackWeek || p.boxed.buybackWeek === null; week++) {
    s.week = week; const ctx = makeCtx(s); sellBoxes(ctx, p, perWeek); toasts.push(...ctx.events);
  }
  return toasts;
}

const clearanceWeek = (s, p, demand) => {
  s.week = p.boxed.buybackWeek - 1;
  const ctx = makeCtx(s); sellBoxes(ctx, p, demand);
  return ctx.events.filter((e) => e.type === 'toast');
};

describe('issue #2151: the retailer clears only what it cannot sell', () => {
  it('keeps shelfWeeks of the selling rate and withdraws the rest, billing only the withdrawn share', () => {
    const { s, p } = boxed(500);
    expect(sellUntilClearance(s, p, 10).filter((e) => e.type === 'toast' && /cleared/.test(e.text))).toEqual([]);
    expect(p.boxed.unitsSold).toBe(40);
    const stockCost = p.boxed.stockCost * (450 / 460), cash = s.cash;
    const toasts = clearanceWeek(s, p, 10);
    // Five sales weeks since the first delivery, at 10 a week: the shelf keeps ceil(8 x 10) = 80.
    const keep = Math.ceil(B.preinternet.shelfWeeks * 10);
    expect(p.boxed.stock).toBe(keep);
    expect(p.boxed.withdrawn).toBe(450 - keep);
    const bill = Math.min(B.preinternet.buybackCap, B.preinternet.buybackShare * stockCost * (450 - keep) / 450);
    expect(s.cash).toBeCloseTo(cash - bill, 6);
    expect(p.boxed.buybackCost).toBeCloseTo(bill, 6);
    expect(p.boxed.stockCost).toBeCloseTo(stockCost - stockCost * (450 - keep) / 450, 6);
    expect(p.boxed.returnsSettled).toBe(true);
    expect(toasts.map((t) => t.text)).toEqual([`The boxes came back: The retailer cleared ${450 - keep} unsold ClipNet boxes. Buyback $${Math.round(bill).toLocaleString('en-US')}.`]);
  });

  it('withdraws nothing and says nothing when the stock will sell within shelfWeeks', () => {
    const { s, p } = boxed(100);
    sellUntilClearance(s, p, 10);
    const cash = s.cash, toasts = clearanceWeek(s, p, 10);
    expect(p.boxed.stock).toBe(50); expect(p.boxed.withdrawn).toBe(0);
    expect(s.cash).toBe(cash);
    expect(p.boxed.returnsSettled).toBe(true);
    expect(toasts).toEqual([]);
  });

  it('settles after the clearance week sells, once', () => {
    const { s, p } = boxed(500);
    sellUntilClearance(s, p, 0);
    clearanceWeek(s, p, 30);
    expect(p.boxed.unitsSold).toBe(30);
    // Thirty sold over five weeks: six a week, so the shelf keeps 48 of the 470 left.
    expect(p.boxed.stock).toBe(Math.ceil(B.preinternet.shelfWeeks * 6));
    const after = { ...p.boxed };
    s.week++; const ctx = makeCtx(s); sellBoxes(ctx, p, 0);
    expect(p.boxed.withdrawn).toBe(after.withdrawn); expect(p.boxed.buybackCost).toBe(after.buybackCost);
    expect(ctx.events.filter((e) => e.type === 'toast')).toEqual([]);
  });
});
