import { describe, it, expect } from 'vitest';
import { createGame, dispatch } from '../../src/sim/index.js';
import { B } from '../../src/sim/balance.js';
import { makeCtx } from '../../src/sim/registry.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { newInventory, sellBoxes, boxedStep } from '../../src/sim/boxed.js';
import { needsSignals } from '../../src/sim/needs.js';
import { checkUnlocks } from '../../src/sim/unlocks.js';
import { runBot } from '../../src/sim/bots.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { addProduct, pinPacing } from './helpers.js';

pinPacing({ askQueue: true, askExpiry: true });

const RETIRED = ['pre_first_order', 'pre_master_disk', 'pre_sold_out'];
const [small] = B.preinternet.batches;
const PTS = { features: 10000, reliability: 10000, polish: 10000, novelty: 10000 };

// Finishes a project in one projects pass; returns the tick's events. before(s) runs once the project is
// started, just before it ships; atShip holds the cash at that moment.
let atShip = null;
function finish(s, angle = 'boxed', before = () => {}) {
  expect(dispatch(s, { type: 'startProject', kind: 'new', category: 'notes', angle, size: 'small' }).ok).toBe(true);
  before(s);
  atShip = s.cash;
  const j = s.projects.at(-1), ctx = makeCtx(s);
  ctx.weekEffort = { [j.id]: PTS }; ctx.weekStats = { [j.id]: PTS }; ctx.contributors = {};
  projectsSystem(ctx);
  return ctx.events;
}
const pre = (seed = 17) => createGame({ seed, startEra: 'preinternet' });
const yak = (s) => s.chatLog.map((m) => m.text);
const boxedProduct = (s) => { const p = addProduct(s); p.angle = 'boxed'; p.customers = p.mrr = 0; p.boxed = newInventory(); return p; };
const step = (s) => { const ctx = makeCtx(s); boxedStep(ctx); return ctx.events; };

describe('issue #2066: a boxed launch asks for its first order on the launch card', () => {
  it('queues no first-order or gold-master card and flags the launch event', () => {
    const s = pre();
    const events = finish(s);
    const p = s.products[0];
    expect(events).toContainEqual({ type: 'launch', productId: p.id, boxed: true, orderPending: true, prevScore: null, scoreReason: p.scoreReason, card: true, prevAudienceFit: null });
    expect(s.pendingDecision).toBeNull();
    expect((s.asks ?? []).map((a) => a.ref.eventId)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^pre_/)]));
    expect(s.scheduled.some((x) => RETIRED.includes(x.payload?.eventId))).toBe(false);
  });

  it('a subscription launch carries boxed and orderPending false', () => {
    const s = createGame({ seed: 17 });
    const events = finish(s, 'web');
    expect(events).toContainEqual({ type: 'launch', productId: s.products[0].id, boxed: false, orderPending: false, prevScore: null, scoreReason: s.products[0].scoreReason, card: true, prevAudienceFit: null });
  });

  it('with no order within firstOrderWeeks, the team orders the smallest batch and says so once', () => {
    const s = pre();
    finish(s);
    const p = s.products[0];
    s.week = p.launchedWeek + B.preinternet.firstOrderWeeks - 1;
    step(s);
    expect(p.boxed.deliveries).toEqual([]);
    s.week += 1;
    const cash = s.cash;
    step(s);
    expect(p.boxed.deliveries.map((d) => d.units)).toEqual([small]);
    expect(s.cash).toBeLessThan(cash);
    expect(yak(s).filter((t) => t.includes(p.name) && t.includes('ordered'))).toHaveLength(1);
    s.week += 1;
    step(s);
    expect(p.boxed.deliveries).toHaveLength(1);
  });

  it('an order placed from the launch card leaves nothing for the fallback', () => {
    const s = pre();
    finish(s);
    const p = s.products[0];
    expect(dispatch(s, { type: 'orderBatch', productId: p.id, units: B.preinternet.batches[1] }).ok).toBe(true);
    s.week = p.launchedWeek + B.preinternet.firstOrderWeeks + 1;
    const before = yak(s).length;
    step(s);
    expect(p.boxed.deliveries.map((d) => d.units)).toEqual([B.preinternet.batches[1]]);
    expect(yak(s).length).toBe(before);
  });
});

describe('issue #2066: the gold master is a standing policy', () => {
  it('off by default: every boxed launch ships on the deadline', () => {
    const s = pre();
    const debt = s.comprehensionDebt;
    finish(s);
    const p = s.products[0];
    expect(p.boxed.master).toBe('rush');
    expect(s.cash).toBe(atShip + B.preinternet.rushCash);
    expect(s.comprehensionDebt).toBeGreaterThan(debt);
  });

  it('on: every boxed launch pays to verify and gains reliability', () => {
    const s = pre();
    s.unlocks['policy.verify_masters'] = 0;
    expect(dispatch(s, { type: 'setPolicy', id: 'verify_masters', on: true }).ok).toBe(true);
    finish(s);
    const p = s.products[0];
    expect(p.boxed.master).toBe('verify');
    expect(s.cash).toBe(atShip - B.preinternet.verifyCost);
    finish(s);
    expect(s.products[1].boxed.master).toBe('verify');
  });

  it('on but short of the verify cost: ships on the deadline', () => {
    const s = pre();
    s.policies.verify_masters = true;
    finish(s, 'boxed', (st) => { st.cash = B.preinternet.verifyCost - 1; });
    expect(s.products[0].boxed.master).toBe('rush');
  });

  it('opens silently with the first launch in a pre-internet company, never in Classic', () => {
    const s = pre();
    expect(dispatch(s, { type: 'setPolicy', id: 'verify_masters', on: true }).ok).toBe(false);
    finish(s);
    const ctx = makeCtx(s);
    checkUnlocks(ctx);
    expect(s.unlocks['policy.verify_masters']).toBe(s.week);
    expect(ctx.events.filter((e) => e.type === 'unlock').map((e) => e.key)).not.toContain('policy.verify_masters');
    const c = createGame({ seed: 17 });
    finish(c, 'web');
    checkUnlocks(makeCtx(c));
    expect(c.unlocks['policy.verify_masters']).toBeUndefined();
  });
});

describe('issue #2066: a sell-out goes to NEEDS YOU', () => {
  const soldOut = (s) => {
    const p = boxedProduct(s);
    p.boxed.stock = 5; p.boxed.stockCost = 40; p.boxed.delivered = 100;
    sellBoxes(makeCtx(s), p, 50);
    return p;
  };

  it('lists the product in outOfStock and raises no card', () => {
    const s = pre();
    const p = soldOut(s);
    expect(p.boxed.stock).toBe(0);
    expect(s.pendingDecision).toBeNull();
    expect((s.asks ?? []).length).toBe(0);
    expect(needsSignals(s).outOfStock).toEqual([p.id]);
  });

  it('is not out of stock with a batch on the way, stock left, or no buyers', () => {
    const s = pre();
    const p = soldOut(s);
    p.boxed.deliveries.push({ units: 100, cost: 800, dueWeek: s.week + 2 });
    expect(needsSignals(s).outOfStock).toEqual([]);
    const q = pre();
    const r = boxedProduct(q);
    r.boxed.stock = 500; r.boxed.delivered = 500;
    sellBoxes(makeCtx(q), r, 10);
    expect(needsSignals(q).outOfStock).toEqual([]);
    expect(needsSignals(pre()).outOfStock).toEqual([]);
  });

  it('after soldOutWeeks with nothing ordered, the team orders the smallest batch and says so once', () => {
    const s = pre();
    const p = soldOut(s);
    const from = s.week;
    s.week = from + B.preinternet.soldOutWeeks - 1;
    step(s);
    expect(p.boxed.deliveries).toEqual([]);
    s.week = from + B.preinternet.soldOutWeeks;
    step(s);
    expect(p.boxed.deliveries.map((d) => d.units)).toEqual([small]);
    expect(needsSignals(s).outOfStock).toEqual([]);
    expect(yak(s).filter((t) => t.includes(p.name) && t.includes('ordered'))).toHaveLength(1);
  });

  it('leaves the list, and restarts its clock, once a week passes with no unserved buyers', () => {
    const s = pre();
    const p = soldOut(s);
    s.week += 1;
    sellBoxes(makeCtx(s), p, 0);
    expect(needsSignals(s).outOfStock).toEqual([]);
    expect(p.boxed.soldOutWeek).toBeNull();
    s.week += B.preinternet.soldOutWeeks;
    step(s);
    expect(p.boxed.deliveries).toEqual([]);
    sellBoxes(makeCtx(s), p, 50);
    expect(needsSignals(s).outOfStock).toEqual([p.id]);
    expect(p.boxed.soldOutWeek).toBe(s.week);
  });

  it('a delivery ends the sell-out', () => {
    const s = pre();
    const p = soldOut(s);
    dispatch(s, { type: 'orderBatch', productId: p.id, units: small });
    s.week += B.preinternet.leadWeeks;
    sellBoxes(makeCtx(s), p, 0);
    expect(p.boxed.soldOutWeek).toBeNull();
  });
});

describe('issue #2066: saves and bots', () => {
  it('a saved first-order or sold-out card is dropped on load', () => {
    const s = pre();
    const p = boxedProduct(s);
    s.pendingDecision = { eventId: 'pre_sold_out', subjectId: p.id, choices: [] };
    s.asks = [{ id: 'a1', kind: 'decision', priority: 'normal', week: s.week, expiresWeek: s.week + 50, defaultChoice: 0, ref: { eventId: 'pre_first_order', subjectId: p.id } },
      { id: 'a2', kind: 'decision', priority: 'normal', week: s.week, expiresWeek: s.week + 50, defaultChoice: 0, ref: { eventId: 'four_day_week', subjectId: null } }];
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    saveGame(s, storage);
    const res = loadGame(storage);
    expect(res.ok).toBe(true);
    expect(res.state.pendingDecision).toBeNull();
    expect(res.state.asks.map((a) => a.id)).toEqual(['a2']);
    expect(res.state.policies.verify_masters).toBeUndefined();
  });

  it('a pre-internet save from before the policy, already past its first launch, opens it silently', () => {
    const s = pre();
    s.unlocks.marketing = 0;
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    saveGame(s, storage);
    const loaded = loadGame(storage).state;
    const ctx = makeCtx(loaded);
    checkUnlocks(ctx);
    expect(loaded.unlocks['policy.verify_masters']).toBe(loaded.week);
    expect(ctx.events.filter((e) => e.type === 'unlock').map((e) => e.key)).not.toContain('policy.verify_masters');
    expect(dispatch(loaded, { type: 'setPolicy', id: 'verify_masters', on: true }).ok).toBe(true);
    const c = createGame({ seed: 17 });
    c.unlocks.marketing = 0;
    checkUnlocks(makeCtx(c));
    expect(c.unlocks['policy.verify_masters']).toBeUndefined();
  });

  it('a boxed product still waiting on its first order when the dot-com era arrives gets the fallback order', () => {
    const s = pre();
    finish(s);
    const p = s.products[0];
    s.era = { id: 'dotcom', since: s.week };
    s.week = p.launchedWeek + B.preinternet.firstOrderWeeks;
    step(s);
    expect(p.boxed.deliveries.map((d) => d.units)).toEqual([small]);
  });

  it('bots order boxes and set the gold master policy themselves', () => {
    let policyOn = false, ordered = 0;
    runBot('sensible', 3, 60, {
      founding: { startEra: 'preinternet' },
      onWeek: (st) => { policyOn ||= !!st.policies.verify_masters; ordered = Math.max(ordered, st.products.reduce((n, p) => n + (p.boxed?.unitsOrdered ?? 0), 0)); },
    });
    expect(policyOn).toBe(true);
    expect(ordered).toBeGreaterThan(0);
  });
});
