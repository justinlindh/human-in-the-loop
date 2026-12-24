import { describe, it, expect } from 'vitest';
import { game, addStaff, addProduct, dispatch, tick } from './helpers.js';
import { B } from '../../src/sim/balance.js';
import { customerPrice, forSaleIncome, totalMrr } from '../../src/sim/index.js';
import { salesForce } from '../../src/sim/products.js';
import { loadGame, saveGame } from '../../src/save/save.js';

const memory = () => {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
};
const reload = (s) => {
  const store = memory();
  saveGame(s, store);
  return loadGame(store).state;
};
// A company with this much monthly online revenue and nobody selling.
const company = (mrr, week = 300) => {
  const s = game();
  s.week = week;
  for (const f of s.staff) f.assignment = { type: 'idle', targetId: null };
  if (mrr) addProduct(s, { category: 'notes', customers: Math.round(mrr / 12), mrr });
  return s;
};
// The same company as a build without the size rule saved it, where people had a speed and a know-how of their own.
const old = (s) => {
  for (const p of [...s.staff, ...s.candidates]) Object.assign(p, { speed: 1, knowledge: 40 });
  return s;
};
const haggling = (events) => events.filter((e) => e.type === 'chat' && e.text.includes('started to haggle'));

describe('a company from before the size rule grows into it', () => {
  it('its size counts for nothing on the day it is loaded and for all of it a quarter later', () => {
    const s = reload(old(company(600000)));
    const at = (weeks) => { s.week = 300 + weeks; return customerPrice(s, 'notes').sizeOff; };
    expect(at(0)).toBe(0);
    expect(at(1)).toBeCloseTo(B.companySize.price / 13, 6);
    expect(at(6.5)).toBeCloseTo(B.companySize.price / 2, 6);
    expect(at(13)).toBeCloseTo(B.companySize.price, 6);
    expect(at(200)).toBeCloseTo(B.companySize.price, 6);
  });

  it('the loss to unanswered support grows with it', () => {
    const s = reload(old(company(600000)));
    expect(salesForce(s).supportLoss).toBe(1);
    s.week += 13;
    expect(salesForce(s).supportLoss).toBeCloseTo(1 + B.companySize.support, 6);
  });

  it('starts once: saving and loading again changes nothing', () => {
    const s = reload(old(company(600000)));
    s.week += 5;
    const again = reload(s);
    expect(again.flags.sizeEaseWeek).toBe(300);
    expect(customerPrice(again, 'notes')).toEqual(customerPrice(s, 'notes'));
  });

  it('a company founded with the rule has it in full, also after loading', () => {
    const s = company(600000);
    expect(customerPrice(s, 'notes').sizeOff).toBeCloseTo(B.companySize.price, 6);
    const loaded = reload(s);
    expect(loaded.flags).not.toHaveProperty('sizeEaseWeek');
    expect(customerPrice(loaded, 'notes').sizeOff).toBeCloseTo(B.companySize.price, 6);
  });
});

describe('the word that customers haggle', () => {
  it('comes once, in the first week, from someone in sales, with the full cut at that size', () => {
    const before = old(company(470000));
    const seller = addStaff(before, 'sales', 'mid', { speed: 1, knowledge: 40 });
    const s = reload(before);
    const first = haggling(tick(s));
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ fromId: seller.id, from: seller.name, important: true });
    expect(first[0].text).toBe("We're big enough now that customers have started to haggle. Over the next three months they'll talk our prices down by up to 14%.");
    s.pendingDecision = null;
    expect(haggling(tick(s))).toHaveLength(0);
  });

  it('comes from a founder when nobody sells', () => {
    const s = reload(old(company(600000)));
    const [line] = haggling(tick(s));
    expect(s.staff.find((p) => p.id === line.fromId).founder).toBe(true);
  });

  it('stays away while the full cut is under 1%, and from a company founded with the rule', () => {
    expect(haggling(tick(reload(old(company(70000)))))).toHaveLength(0);
    expect(haggling(tick(reload(company(600000))))).toHaveLength(0);
  });
});

describe('what a company for sale would really earn', () => {
  const listed = (s, over = {}) => {
    s.market.forSale = [{ id: 'fs1', name: 'Mintable', categoryId: 'notes', arr: 480000, price: 4000000, staff: 1, expiresWeek: 999, ...over }];
    return s;
  };

  it('is its listed revenue at the price customers pay a company of the joint size', () => {
    const s = listed(company(235000));
    const before = structuredClone(s);
    // 235,000 and the deal's 40,000 a month are halfway into the rule.
    expect(forSaleIncome(s, 'fs1')).toBe(Math.round(480000 * (1 - B.companySize.price / 2)));
    expect(s).toEqual(before);
    expect(forSaleIncome(listed(company(0)), 'fs1')).toBe(480000);
    expect(forSaleIncome(listed(company(5000000)), 'fs1')).toBe(Math.round(480000 * (1 - B.companySize.price)));
  });

  it('is null for a company nobody can buy', () => {
    expect(forSaleIncome(listed(company(0)), 'fs2')).toBe(null);
    expect(forSaleIncome(listed(company(0), { expiresWeek: 300 }), 'fs1')).toBe(null);
  });

  it('counts good salespeople', () => {
    const s = listed(company(5000000)), without = forSaleIncome(s, 'fs1');
    addStaff(s, 'sales', 'senior', { traits: [], skills: { features: 100, polish: 100, reliability: 100, novelty: 100 }, assignment: { type: 'sales', targetId: null } });
    expect(forSaleIncome(s, 'fs1')).toBeGreaterThan(without);
  });

  it('promises the year to come, so a company still growing into the rule sees its full cut', () => {
    const s = listed(reload(old(company(5000000))));
    expect(customerPrice(s, 'notes').sizeOff).toBe(0);
    expect(forSaleIncome(s, 'fs1')).toBe(Math.round(480000 * (1 - B.companySize.price)));
  });

  it('is close to what the deal brings in its first week', () => {
    const s = listed(company(600000), { staff: 0 });
    s.cash = 1e8;
    const promised = forSaleIncome(s, 'fs1');
    expect(dispatch(s, { type: 'acquire', targetId: 'fs1' }).ok).toBe(true);
    const bought = s.products.at(-1);
    expect(totalMrr(s)).toBeGreaterThan(600000);
    tick(s);
    expect((bought.mrr * 12) / promised).toBeGreaterThan(0.95);
    expect((bought.mrr * 12) / promised).toBeLessThan(1.1);
  });
});
