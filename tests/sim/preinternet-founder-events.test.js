import { describe, it, expect } from 'vitest';
import { createGame, dispatch } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { eligibleEvents, hasStakes, raiseDecision, resolveSubjects } from '../../src/sim/events.js';
import { productsSystem } from '../../src/sim/products.js';
import { eraOnlyAllowsText } from '../../src/sim/eras.js';
import { newInventory } from '../../src/sim/boxed.js';
import { modifierBonus } from '../../src/sim/modifiers.js';
import { EVENTS } from '../../src/data/events.js';
import { addProduct, pinPacing } from './helpers.js';

pinPacing({ quietEvents: false, askQueue: false, askExpiry: false });

const IDS = ['pre_trade_show', 'pre_magazine_review', 'pre_distributor_exclusive', 'pre_shareware_bbs'];

// A 1990 company still made of its founders, a few weeks after its first boxed launch.
function founders(seed = 1) {
  const s = createGame({ seed, startEra: 'preinternet' });
  const p = addProduct(s, { score: 7.5 });
  p.angle = 'boxed'; p.customers = p.mrr = 0; p.boxed = newInventory();
  s.stats.launches = 1;
  s.week = 40;
  // Goal rewards would land during a dispatch and blur the cash checks.
  for (const g of Object.values(s.goals)) { g.done = true; g.week = 0; }
  delete s.flags.lastPauseWeek;
  delete s.flags.lastDecisionWeek;
  return s;
}
const allText = (ev) => [ev.title, ev.text, ...ev.choices.flatMap((c) => [c.label, c.hint, c.outcome])].join(' ');

describe('issue #2128: the 1990 founders-only stretch has more to ask', () => {
  it('adds four random 1990 choice events with market-event cooldowns', () => {
    for (const id of IDS) {
      const ev = EVENTS[id];
      expect(ev, id).toBeTruthy();
      expect(ev.eras, id).toEqual(['preinternet']);
      expect(ev.random, id).toBe(true);
      expect(ev.weight, id).toBe(2);
      expect(ev.cooldownWeeks, id).toBeGreaterThanOrEqual(26);
      expect(ev.cooldownWeeks, id).toBeLessThanOrEqual(30);
      expect(ev.choices.length, id).toBeGreaterThanOrEqual(2);
    }
  });

  it('can be asked by three founders with no hires, and only in the 1990 chapter', () => {
    const s = founders();
    expect(s.staff.every((p) => p.founder)).toBe(true);
    const ids = eligibleEvents(s).map((e) => e.id);
    for (const id of IDS) expect(ids, id).toContain(id);
    const later = founders();
    later.era = { id: 'dotcom', since: later.week };
    for (const id of IDS) expect(eligibleEvents(later).map((e) => e.id), id).not.toContain(id);
  });

  it('has stakes like big_customer_threat, so the card rate stays where cardChance puts it', () => {
    const s = founders();
    expect(hasStakes(s, EVENTS.big_customer_threat)).toBe(true);
    for (const id of IDS) expect(hasStakes(s, EVENTS[id]), id).toBe(true);
  });

  it('speaks the era: period-safe text, no company called a startup, no real names', () => {
    const s = founders();
    for (const id of IDS) {
      const text = allText(EVENTS[id]);
      expect(eraOnlyAllowsText(s, text), id).toBe(true);
      expect(text, id).not.toMatch(/startup/i);
      expect(text, id).not.toMatch(/COMDEX|CES|PC Magazine|Byte|Egghead|Babbage|Ingram|CompUSA/);
    }
  });

  it('plays out as its hints say', () => {
    const play = (id, label, setup = () => {}) => {
      const s = founders();
      setup(s);
      const subject = ['randomProduct', 'boxedProduct'].includes(EVENTS[id].subject) ? s.products[0].id : null;
      expect(raiseDecision(makeCtx(s), id, subject), id).toBe(true);
      const before = { cash: s.cash, brand: s.brand, hype: s.products[0].hype, acq: modifierBonus(s, 'acquisition') };
      const choice = EVENTS[id].choices.findIndex((c) => c.label === label);
      expect(choice, label).toBeGreaterThanOrEqual(0);
      expect(dispatch(s, { type: 'resolveDecision', choice }).ok).toBe(true);
      return { s, before, p: s.products[0] };
    };
    let r = play('pre_trade_show', 'Book the booth');
    expect(r.s.cash).toBeLessThan(r.before.cash);
    expect(r.s.brand).toBeGreaterThan(r.before.brand);
    r = play('pre_magazine_review', 'Send the current build');
    expect(r.s.brand).toBeGreaterThan(r.before.brand);
    r = play('pre_magazine_review', 'Send the current build', (s) => { s.products[0].score = 5; });
    expect(r.s.brand).toBeLessThan(r.before.brand);
    r = play('pre_distributor_exclusive', 'Sign the exclusive');
    expect(modifierBonus(r.s, 'boxDemand')).toBeCloseTo(0.3);
    expect(modifierBonus(r.s, 'acquisition')).toBe(r.before.acq);
    expect(r.s.cash).toBeLessThan(r.before.cash);
    r = play('pre_shareware_bbs', 'Let them post it');
    expect(r.s.brand).toBeGreaterThan(r.before.brand);
    expect(modifierBonus(r.s, 'boxDemand')).toBeCloseTo(-0.15);
    expect(modifierBonus(r.s, 'acquisition')).toBe(r.before.acq);
    for (const [id, label] of [['pre_trade_show', 'Walk the floor'], ['pre_magazine_review', 'Wait for the next issue'],
      ['pre_distributor_exclusive', 'Keep every channel'], ['pre_shareware_bbs', 'Keep it in the box']]) {
      r = play(id, label);
      expect(r.s.cash, id).toBe(r.before.cash);
      expect(modifierBonus(r.s, 'acquisition'), id).toBe(r.before.acq);
      expect(modifierBonus(r.s, 'boxDemand'), id).toBe(0);
    }
  });

  it('offers the end cap only to a boxed product, even beside a service product', () => {
    const s = founders();
    const service = addProduct(s, { score: 8 });
    expect(service.boxed).toBeFalsy();
    expect(resolveSubjects(s, EVENTS.pre_distributor_exclusive).map((p) => p.id)).toEqual([s.products[0].id]);
    s.products[0].killed = true;
    expect(eligibleEvents(s).map((e) => e.id)).not.toContain('pre_distributor_exclusive');
  });

  it('moves box sales only: a service product signs up just as fast', () => {
    const week = (boxDemand) => {
      const s = founders();
      const box = s.products[0];
      box.boxed.stock = 1e6;
      const service = addProduct(s, { score: 8 });
      service.customers = 0;
      if (boxDemand) s.modifiers.push({ id: 'm1', key: 'boxDemand', value: boxDemand, label: 'test', untilWeek: s.week + 10, source: 'test' });
      productsSystem(makeCtx(s));
      return { sold: box.boxed.unitsSold, signups: service.customers };
    };
    const base = week(0), up = week(0.3), down = week(-0.15);
    expect(base.sold).toBeGreaterThan(0);
    expect(up.sold).toBeGreaterThan(base.sold);
    expect(down.sold).toBeLessThan(base.sold);
    expect(up.signups).toBe(base.signups);
    expect(down.signups).toBe(base.signups);
  });
});
