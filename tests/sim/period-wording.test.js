import { describe, it, expect } from 'vitest';
import { createGame } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { fillText } from '../../src/sim/events.js';
import { startOutage, clearOutage } from '../../src/sim/incidents.js';
import { newInventory } from '../../src/sim/boxed.js';
import { EVENTS } from '../../src/data/events.js';
import { addProduct } from './helpers.js';

const shown = (s, ev) => [ev.title, ev.text, ...ev.choices.flatMap((c) => [c.label, c.hint, c.outcome])]
  .map((t) => fillText(s, s.rng, t, null)).join(' ');

function boxed(s) {
  const p = addProduct(s, { name: 'ClipNet' });
  p.angle = 'boxed'; p.customers = p.mrr = 0; p.boxed = newInventory();
  return p;
}

const recoveryOf = (s, p, kind) => {
  startOutage(makeCtx(s), { productId: p.id, kind, severity: 3 });
  const ctx = makeCtx(s);
  clearOutage(ctx, '');
  return ctx.events.find((e) => e.type === 'toast' && e.tone === 'good').text;
};

describe('issue #2153: a boxed product recovers in its own words', () => {
  it('fixed disks go back on shelves, broken installs work again, a service is back up', () => {
    const s = createGame({ seed: 1, startEra: 'preinternet' });
    const p = boxed(s);
    expect(recoveryOf(s, p, 'supply_chain')).toBe("ClipNet's fixed disks are back on shelves.");
    expect(recoveryOf(s, p, 'ransomware')).toBe("ClipNet works on customers' machines again.");
    const c = createGame({ seed: 1 });
    expect(recoveryOf(c, addProduct(c, { name: 'Ledgerly' }), 'supply_chain')).toBe('Ledgerly is back up.');
  });
});

const toastOf = (s, p, kind) => {
  const ctx = makeCtx(s);
  startOutage(ctx, { productId: p.id, kind, severity: 3 });
  return ctx.events.find((e) => e.type === 'toast').text;
};

describe('issue #2153: early-era wording', () => {
  it('the rival in a period game has no drone shot, likes or online reply', () => {
    for (const era of ['preinternet', 'dotcom', 'web2']) {
      const text = shown(createGame({ seed: 1, startEra: era }), EVENTS.rival_appears);
      expect(text, era).not.toMatch(/drone|likes|launch video/i);
    }
    expect(shown(createGame({ seed: 1, startEra: 'preinternet' }), EVENTS.rival_appears)).not.toMatch(/online|internet/i);
  });

  it('keeps the modern rival wording in the AI era', () => {
    expect(shown(createGame({ seed: 1 }), EVENTS.rival_appears)).toMatch(/drone shot/);
  });

  it('a 1990 supply chain compromise comes on a borrowed disk, not a download', () => {
    const text = shown(createGame({ seed: 1, startEra: 'preinternet' }), EVENTS.supply_chain);
    expect(text).not.toMatch(/download|left-pad|package/i);
    expect(text).toMatch(/disk/);
    expect(shown(createGame({ seed: 1, startEra: 'dotcom' }), EVENTS.supply_chain)).toMatch(/download mirror/);
  });

  it('a boxed product is never "down": an infected batch ships, other faults break installed copies', () => {
    const s = createGame({ seed: 1, startEra: 'preinternet' });
    const p = boxed(s);
    expect(toastOf(s, p, 'supply_chain')).toMatch(/^ClipNet ships infected disks\./);
    s.outage = null;
    expect(toastOf(s, p, 'ransomware')).toMatch(/^ClipNet is broken on customers' machines\./);
  });

  it('a service product still goes down', () => {
    const s = createGame({ seed: 1 });
    const p = addProduct(s, { name: 'Ledgerly' });
    expect(toastOf(s, p, 'supply_chain')).toMatch(/^Ledgerly is down\./);
  });
});
