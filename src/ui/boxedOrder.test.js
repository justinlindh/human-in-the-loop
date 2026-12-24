import { describe, it, expect } from 'vitest';
import { createGame } from '../sim/index.js';
import { B } from '../sim/balance.js';
import { newInventory } from '../sim/boxed.js';
import { goalText } from '../sim/goals.js';
import { GOALS } from '../data/goals.js';
import { batchOptions, masterLine, stockLine } from './panels/boxedOrder.js';
import { needList as needsYou } from './needs.js';
import { addProduct } from '../../tests/sim/helpers.js';

function boxedGame() {
  const s = createGame({ seed: 17, startEra: 'preinternet' });
  const p = addProduct(s);
  p.angle = 'boxed'; p.customers = p.mrr = 0; p.boxed = newInventory();
  s.cash = 1e6;
  return [s, p];
}

describe('batch order options', () => {
  it('lists the three sizes with the sim quote and greys the ones it refuses', () => {
    const [s, p] = boxedGame();
    s.cash = B.preinternet.batches[0] * B.preinternet.unitCost + 1;
    const opts = batchOptions(s, p);
    expect(opts.map((o) => o.units)).toEqual(B.preinternet.batches);
    expect(opts[0].reason).toBeNull();
    expect(opts[1].reason).toBe('Not enough cash');
    p.boxed.deliveries.push({ units: 100, cost: 800, dueWeek: s.week + 2 });
    expect(batchOptions(s, p).every((o) => o.reason === 'A batch is already on its way')).toBe(true);
  });

});

describe('gold master line', () => {
  it('names the result of a new boxed product, and nothing for updates or other products', () => {
    const [, p] = boxedGame();
    p.version = 1;
    p.boxed.master = 'rush';
    expect(masterLine(p)).toBe(`Shipped on the deadline: +$${B.preinternet.rushCash.toLocaleString('en-US')}, +${B.preinternet.rushDebt} messy code. Change it in Policies.`);
    p.boxed.master = 'verify';
    expect(masterLine(p)).toMatch(/^Master verified/);
    p.version = 2;
    expect(masterLine(p)).toBeNull();
    expect(masterLine({ version: 1 })).toBeNull();
  });
});

describe('stock line', () => {
  it('reads stock, sold out and what is on the way', () => {
    const [, p] = boxedGame();
    p.boxed.stock = 240; p.boxed.delivered = 240;
    expect(stockLine(p)).toEqual({ text: 'Stock 240', warn: false });
    p.boxed.stock = 0; p.boxed.unmet = true;
    expect(stockLine(p)).toEqual({ text: 'Sold out', warn: true });
    p.boxed.deliveries.push({ units: 100, cost: 800, dueWeek: 5 });
    expect(stockLine(p)).toEqual({ text: 'Sold out · 100 on the way', warn: true });
  });

  it('says the retailer cleared a shelf that never sold, and sold out once anything has', () => {
    const [s, p] = boxedGame();
    Object.assign(p.boxed, { delivered: 100, withdrawn: 100, unmet: true });
    expect(stockLine(p)).toEqual({ text: 'Cleared by the retailer', warn: true });
    expect(needsYou(s).find((n) => n.key === `sold:${p.id}`).text).toBe(`Shops sent ${p.name} back`);
    p.boxed.unitsSold = 40;
    expect(stockLine(p)).toEqual({ text: 'Sold out', warn: true });
    expect(needsYou(s).find((n) => n.key === `sold:${p.id}`).text).toBe(`${p.name} is sold out`);
  });
});

describe('NEEDS YOU sold-out row', () => {
  it('comes after the runway line and carries the product to order for', () => {
    const [s, p] = boxedGame();
    p.boxed.delivered = 100; p.boxed.unmet = true; p.boxed.soldOutWeek = s.week;
    const rows = needsYou(s);
    const row = rows.find((n) => n.key === `sold:${p.id}`);
    expect(row).toMatchObject({ text: `${p.name} is sold out`, orders: p.id, urgent: true });
    p.boxed.deliveries.push({ units: 100, cost: 800, dueWeek: s.week + 2 });
    expect(needsYou(s).some((n) => n.key === `sold:${p.id}`)).toBe(false);
  });
});

describe('era goal text', () => {
  it('reads copies in use before the internet', () => {
    const s = createGame({ seed: 17, startEra: 'preinternet' });
    const g = GOALS.find((x) => x.id === 'customers_1k');
    expect(goalText(s, g).name).toBe('1,000 copies in use');
  });
});
