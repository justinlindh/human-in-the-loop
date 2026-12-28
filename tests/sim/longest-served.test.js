import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { createGame, dispatch, tick } from '../../src/sim/index.js';
import { applyEffects } from '../../src/sim/effects.js';
import { runBot } from '../../src/sim/bots.js';
import { makeCtx } from '../../src/sim/registry.js';
import { game, addStaff, paceOffHere } from './helpers.js';

const OWN_CHOICE = ['moved_on', 'poached', 'burnout', 'retired'];
const served = (s) => s.flags.longestServedLeft;

function company(week = 600) {
  const s = game(1);
  s.week = week;
  return s;
}
const hired = (s, weeks, over = {}) => addStaff(s, 'engineer', 'mid', { hiredWeek: s.week - weeks, ...over });
const leave = (s, p, resign = true) => applyEffects(makeCtx(s), { resign }, p.id);

describe('the longest service of anyone who left', () => {
  it('is missing until somebody leaves, and then keeps the longest', () => {
    const s = company();
    const [short, long, middle] = [100, 450, 300].map((w) => hired(s, w));
    expect(served(s)).toBeUndefined();
    leave(s, short);
    expect(served(s)).toBe(100);
    leave(s, long, 'poached');
    expect(served(s)).toBe(450);
    leave(s, middle);
    expect(served(s)).toBe(450);
  });

  it('leaves out anyone the company sent away', () => {
    const s = company();
    const p = hired(s, 500);
    expect(dispatch(s, { type: 'fire', staffId: p.id }).ok).toBe(true);
    hired(s, 500, { salary: 1 });
    const before = s.staff.length;
    applyEffects(makeCtx(s), { efficiencyCuts: 1 }, null);
    expect(s.staff.length).toBe(before - 1);
    expect(served(s)).toBeUndefined();
  });

  it('counts somebody who burns out and resigns', () => {
    paceOffHere();
    const s = company();
    const p = hired(s, 420, { mood: 'burnout', meaning: 0, burnoutWeeks: B.burnoutWeeksBeforeResign });
    for (let i = 0; i < 60 && s.staff.includes(p); i++) {
      Object.assign(p, { mood: 'burnout', meaning: 0, burnoutWeeks: B.burnoutWeeksBeforeResign });
      s.pendingDecision = null;
      s.cash = 1e6;
      tick(s);
    }
    expect(s.staff).not.toContain(p);
    expect(served(s)).toBeGreaterThanOrEqual(420);
  });

  it('counts nobody who left before the player took the company over', () => {
    let s, seed = 1;
    do s = createGame({ seed: seed++, startEra: 'agents', startMode: 'takeover' });
    while (!s.flags.departures && seed <= 12);
    expect(s.flags.departures).toBeGreaterThan(0);
    expect(served(s)).toBeUndefined();
    leave(s, hired(s, 50));
    expect(served(s)).toBe(50);
  });

  it('matches the resign events of whole games, and survives a save', () => {
    let left = 0;
    for (const seed of [1, 2, 3]) {
      const since = new Map();
      let longest = 0;
      let state = null;
      // The week moves on after a tick's systems, so somebody who left in a tick left the week before.
      const count = (events, week = state.week) => {
        for (const e of events) {
          if (e.type !== 'resign' || !OWN_CHOICE.includes(e.reason)) continue;
          left++;
          longest = Math.max(longest, week - since.get(e.staffId));
        }
        for (const p of state.staff) if (!p.founder) since.set(p.id, p.hiredWeek);
      };
      runBot('sensible', seed, 520, { setup: (s) => { state = s; }, onEvents: (events) => count(events), onWeek: (_, events) => count(events, state.week - 1) });
      expect(served(state) ?? 0).toBe(longest);
      expect(JSON.parse(JSON.stringify(state)).flags.longestServedLeft).toBe(served(state));
    }
    expect(left).toBeGreaterThan(0);
  });
});
