import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGame, dispatch } from '../../src/sim/index.js';
import { productsSystem } from '../../src/sim/products.js';
import { makeCtx } from '../../src/sim/registry.js';
import { raiseDecision } from '../../src/sim/events.js';
import { B } from '../../src/sim/balance.js';
import { game, addStaff, addDesks, addProduct } from './helpers.js';

let pacing, group;
beforeEach(() => { pacing = { ...B.pacing }; group = B.dealGroupWeeks; });
afterEach(() => { Object.assign(B.pacing, pacing); B.dealGroupWeeks = group; });

function boxedCompany() {
  const s = createGame({ seed: 4, startEra: 'preinternet' });
  const p = addProduct(s, { category: 'notes', angle: 'boxed', model: null, customers: 0, hype: 5 });
  p.boxed = { stock: 100000, stockCost: 8000, installed: 0, deliveries: [], unitsOrdered: 100000, unitsSold: 0, returns: 0, returnUnits: 0,
    salesHistory: [], grossSales: 0, retailerFees: 0, refunds: 0, manufacturingCost: 8000, patchCost: 0, patches: 0, patchedVersion: 1,
    weeklyNet: 0, salesWeek: null, delivered: 100000, buybackCost: 0, withdrawn: 0, buybackWeek: 999, returnsSettled: false, master: null };
  s.brand = 40;
  return { s, p };
}
const boxDeals = (s) => { const ctx = makeCtx(s); productsSystem(ctx); return ctx.events.filter((e) => e.type === 'deal' && e.boxed); };

describe('issue #2066: box sales toast only in a product\'s first sales week', () => {
  it('the first week of sales is notable; a later week that beats the company\'s pace is not', () => {
    B.dealGroupWeeks = 1;
    const { s } = boxedCompany();
    const [firstWeek] = boxDeals(s);
    expect(firstWeek).toMatchObject({ first: true, notable: true });
    s.flags.deals.paceBox = Array(B.dealBeatWeeks).fill(0);
    s.week += 1;
    const [later] = boxDeals(s);
    expect(later.revenue).toBeGreaterThanOrEqual(B.dealBeatFloor);
    expect(later).toMatchObject({ first: false, notable: false });
  });

  it('a second boxed product gets its own first week', () => {
    B.dealGroupWeeks = 1;
    const { s, p } = boxedCompany();
    boxDeals(s);
    const q = addProduct(s, { category: 'email', angle: 'boxed', model: null, customers: 0, hype: 5 });
    q.boxed = structuredClone({ ...p.boxed, salesHistory: [], salesWeek: null });
    s.week += 1;
    const out = boxDeals(s);
    expect(out.find((d) => d.productId === q.id)).toMatchObject({ first: true, notable: true });
    expect(out.find((d) => d.productId === p.id)).toMatchObject({ first: false, notable: false });
  });

  it('this week\'s net box sales are readable for the HUD', async () => {
    const { boxRevenue } = await import('../../src/sim/boxed.js');
    B.dealGroupWeeks = 1;
    const { s, p } = boxedCompany();
    boxDeals(s);
    expect(boxRevenue(s)).toBe(p.boxed.weeklyNet);
    expect(boxRevenue(s)).toBeGreaterThan(0);
  });
});

function company() {
  const s = game(1);
  s.week = 60;
  addDesks(s, 6);
  for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'mid', { hiredWeek: 0 });
  for (const p of s.staff) { p.mood = 'ok'; p.strain = 0; p.meaning = 60; }
  addProduct(s, { name: 'Ledgerly', customers: 300, mrr: 6000 });
  return s;
}

describe('issue #2066: an ask the player never saw expires without blame', () => {
  const BLAME = /nobody got back|left on read|in your absence|gave up waiting|for you/;

  it('expireAsk posts "{title}: the team went with {picked}."', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    raiseDecision(makeCtx(s), 'senior_grumble', s.staff[1].id);
    const [ask] = s.asks;
    const res = dispatch(s, { type: 'expireAsk', askId: ask.id });
    expect(res.ok).toBe(true);
    const line = s.chatLog.at(-1).text;
    expect(line).toMatch(/^.+: the team went with (".+"|let it go)\.$/);
    expect(line).not.toMatch(BLAME);
  });

  it('an ask pushed out by a full queue gets the same neutral line', () => {
    B.pacing.askQueue = true;
    B.pacing.askExpiry = true;
    const s = company();
    const ctx = makeCtx(s);
    for (let i = 0; i <= B.attention.queueCap; i++) raiseDecision(ctx, 'senior_grumble', s.staff[i % s.staff.length].id);
    const expired = ctx.events.filter((e) => e.type === 'askExpired');
    expect(expired.length).toBeGreaterThan(0);
    const lines = s.chatLog.filter((m) => m.from === '@officebot').map((m) => m.text);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l).toMatch(/: the team went with /);
      expect(l).not.toMatch(BLAME);
    }
  });
});
