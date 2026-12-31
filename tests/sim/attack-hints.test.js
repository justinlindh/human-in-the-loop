// An answer to an attack that leaves something to chance says how likely that is and what it costs (#3459).
import { describe, it, expect } from 'vitest';
import { raiseDecision } from '../../src/sim/events.js';
import { makeCtx } from '../../src/sim/registry.js';
import { EVENTS } from '../../src/data/events.js';
import { game, addStaff, addProduct } from './helpers.js';

const RISKY = [
  ['data_exfiltration', 'Say nothing', 0.5, 'Half the time it comes out anyway: -$30k and a big brand hit'],
  ['phishing_ceo', 'Laugh it off', 0.3, '3 in 10 that it happens again: -$25k'],
  ['credential_stuffing', 'Patch it quietly', 0.4, '4 in 10 that it leaks: a brand hit'],
  ['supply_chain', 'Remove it and move on', 0.5, 'Half the time: a brand hit, and the code gets messier'],
];

describe('risky answers to an attack', () => {
  it.each(RISKY)('%s: "%s" gives its chance and its price', (id, label, p, hint) => {
    expect(EVENTS[id].choices.find((c) => c.label === label).effects.gamble.p).toBe(p);
    const s = game(1);
    addStaff(s, 'engineer', 'senior');
    const product = addProduct(s, { mrr: 40000, customers: 400 });
    raiseDecision(makeCtx(s), id, product.id, { fromQueue: true, asked: true });
    expect(s.pendingDecision.eventId).toBe(id);
    expect(s.pendingDecision.choices.find((c) => c.label === label).hint).toBe(hint);
  });

  it('leaves no answer to an attack with a hidden chance', () => {
    const hidden = Object.values(EVENTS).filter((e) => e.kind === 'cyber')
      .flatMap((e) => (e.choices ?? []).filter((c) => c.effects?.gamble && !/half the time|\d in 10/i.test(c.hint)).map((c) => `${e.id}: ${c.label}`));
    expect(hidden).toEqual([]);
  });
});
