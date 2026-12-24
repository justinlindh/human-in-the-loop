import { describe, it, expect } from 'vitest';
import { dispatch } from '../../src/sim/index.js';
import { incidentsSystem, landIncident, startOutage, clearOutage } from '../../src/sim/incidents.js';
import { raiseDecision } from '../../src/sim/events.js';
import { makeCtx } from '../../src/sim/registry.js';
import { B } from '../../src/sim/balance.js';
import { INCIDENT_EVENT } from '../../src/data/events.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { game, addStaff, addProduct } from './helpers.js';

const RESCUE = 'outage_unfixable';
const waiting = (s, id) => (s.asks ?? []).filter((a) => a.ref.eventId === id);

// A company nobody can debug: one product, a pile of debt, and staff who know as little of it as anyone can.
function lost(seed) {
  const s = game(seed);
  s.cash = 1e6;
  s.asks = [];
  s.comprehensionDebt = 100;
  for (const p of s.staff) { p.level = 1; p.skills.reliability = 1; }
  return { s, product: addProduct(s) };
}
const learn = (s) => {
  s.comprehensionDebt = 0;
  for (let i = 0; i < 4; i++) addStaff(s, 'engineer', 'senior', { level: 15, assignment: { type: 'maintenance', targetId: null } });
};
const attack = (s, more) => { const ctx = makeCtx(s); landIncident(ctx, { kind: 'supply_chain', severity: 5, caught: false, model: null, ...more }); return ctx; };

describe('the marks on a waiting ask', () => {
  it('the cards one attack raises share its id, and only the rescue card cannot wait', () => {
    const { s } = lost(1);
    attack(s);
    const [own] = waiting(s, INCIDENT_EVENT.supply_chain);
    const [rescue] = waiting(s, RESCUE);
    expect(own.attackId).toEqual(expect.any(String));
    expect(rescue.attackId).toBe(own.attackId);
    expect([own.rush, rescue.rush]).toEqual([false, true]);
  });

  it('a second attack gets an id of its own', () => {
    const { s } = lost(2);
    attack(s);
    s.week += B.cyberCalmWeeks;
    attack(s);
    const ids = waiting(s, INCIDENT_EVENT.supply_chain).map((a) => a.attackId);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it('a rescue card that comes up weeks into the outage still carries the attack', () => {
    const { s } = lost(3);
    s.comprehensionDebt = 0;
    learn(s);
    attack(s);
    expect(waiting(s, RESCUE)).toEqual([]);
    const id = waiting(s, INCIDENT_EVENT.supply_chain)[0].attackId;
    s.staff = s.staff.slice(0, 1);
    s.comprehensionDebt = 100;
    incidentsSystem(makeCtx(s));
    expect(waiting(s, RESCUE)[0]).toMatchObject({ attackId: id, rush: true });
  });

  it('an outage with no attack behind it gets an id of its own', () => {
    const { s, product } = lost(4);
    attack(s);
    const first = waiting(s, RESCUE)[0].attackId;
    clearOutage(makeCtx(s), '');
    startOutage(makeCtx(s), { productId: product.id, kind: 'bad_deploy', severity: 5 });
    const [rescue] = waiting(s, RESCUE);
    expect(rescue).toMatchObject({ attackId: expect.any(String), rush: true });
    expect(rescue.attackId).not.toBe(first);
  });

  it('askPresented carries both marks', () => {
    const { s } = lost(10);
    attack(s);
    const { id, attackId } = waiting(s, RESCUE)[0];
    const { events } = dispatch(s, { type: 'presentAsk', askId: id });
    expect(events.find((e) => e.type === 'askPresented')).toMatchObject({ askId: id, attackId, rush: true });
  });

  it('an ask saved without the marks loads with them empty, and one with them keeps them', () => {
    const { s } = lost(11);
    raiseDecision(makeCtx(s), 'rival_appears', null, { queue: true });
    attack(s);
    delete s.asks[0].attackId;
    delete s.asks[0].rush;
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    saveGame(s, storage);
    const { asks } = loadGame(storage).state;
    expect(asks[0]).toMatchObject({ attackId: null, rush: false });
    expect(asks.slice(1)).toEqual(s.asks.slice(1));
  });

  it('any other ask carries both marks, empty', () => {
    const { s } = lost(5);
    raiseDecision(makeCtx(s), 'rival_appears', null, { queue: true });
    expect(s.asks[0]).toMatchObject({ attackId: null, rush: false });
  });
});

describe('which ask comes first', () => {
  const next = (s) => { s.pendingDecision = null; return dispatch(s, { type: 'presentAsk' }).events.find((e) => e.type === 'askPresented'); };

  it('a rescue card goes ahead of an older emergency, then its own attack follows it', () => {
    const { s } = lost(12);
    attack(s, { severity: 4 });
    s.asks = waiting(s, INCIDENT_EVENT.supply_chain);
    s.outage = null;
    const older = s.asks[0].attackId;
    s.week += B.cyberCalmWeeks;
    attack(s);
    const mine = waiting(s, RESCUE)[0].attackId;
    expect(next(s)).toMatchObject({ rush: true, attackId: mine });
    expect(next(s)).toMatchObject({ rush: false, attackId: mine });
    expect(next(s)).toMatchObject({ rush: false, attackId: older });
  });

  it('a card from the attack just shown goes ahead of another outage\'s rescue card', () => {
    const { s, product } = lost(13);
    attack(s);
    const [own] = waiting(s, INCIDENT_EVENT.supply_chain);
    dispatch(s, { type: 'presentAsk', askId: waiting(s, RESCUE)[0].id });
    s.outage = null;
    startOutage(makeCtx(s), { productId: product.id, kind: 'bad_deploy', severity: 5 });
    expect(next(s).askId).toBe(own.id);
    expect(next(s)).toMatchObject({ rush: true });
  });

  it('asks with no attack are never taken for follow-ups of one another', () => {
    const { s } = lost(14);
    raiseDecision(makeCtx(s), 'rival_appears', null, { queue: true });
    raiseDecision(makeCtx(s), 'team_offsite', null, { queue: true });
    const [first, second] = s.asks.map((a) => a.id);
    s.asks.reverse();
    expect(next(s).askId).toBe(first);
    expect(next(s).askId).toBe(second);
  });
});

describe('a rescue card that no longer applies', () => {
  it('goes when the outage is over', () => {
    const { s } = lost(6);
    attack(s);
    clearOutage(makeCtx(s), '');
    expect(waiting(s, RESCUE)).toEqual([]);
    expect(waiting(s, INCIDENT_EVENT.supply_chain)).toHaveLength(1);
  });

  it('goes when someone can now fix it, and comes back if they no longer can', () => {
    const { s } = lost(7);
    attack(s);
    const before = s.staff.slice();
    learn(s);
    incidentsSystem(makeCtx(s));
    expect(s.outage.unrecoverable).toBe(false);
    expect(waiting(s, RESCUE)).toEqual([]);
    s.staff = before;
    s.comprehensionDebt = 100;
    incidentsSystem(makeCtx(s));
    expect(waiting(s, RESCUE)).toHaveLength(1);
  });

  it('is asked once per outage when the player has seen it', () => {
    const { s } = lost(8);
    attack(s);
    dispatch(s, { type: 'presentAsk', askId: waiting(s, RESCUE)[0].id });
    expect(s.pendingDecision.eventId).toBe(RESCUE);
    dispatch(s, { type: 'resolveDecision', choice: 2 });
    incidentsSystem(makeCtx(s));
    expect(s.outage.unrecoverable).toBe(true);
    expect(waiting(s, RESCUE)).toEqual([]);
  });

  it('opens only for the product that is down', () => {
    const { s, product } = lost(9);
    const other = addProduct(s);
    startOutage(makeCtx(s), { productId: product.id, kind: 'bad_deploy', severity: 5 });
    const raise = (id) => raiseDecision(makeCtx(s), RESCUE, id, { asked: true });
    expect(raise(other.id)).toBe(false);
    expect(raise(product.id)).toBe(true);
    s.pendingDecision = null;
    s.outage.unrecoverable = false;
    expect(raise(product.id)).toBe(false);
    s.outage = null;
    expect(raise(product.id)).toBe(false);
  });
});
