import { describe, it, expect } from 'vitest';
import { runBot } from '../../src/sim/bots.js';
import { cardWaiting } from '../../src/sim/asks.js';

// Issue #1906: the lockdown card comes before the lockdown itself. Over bot games with the game's own
// pacing (the ask queue on), nobody is remote or on a call, and no lockdown exists, until the
// lockdown_start card has opened, or has run out in a full queue, where its default answer is taken.
describe('issue #1906: the lockdown decision comes before its scene', () => {
  it('no call, remote worker or lockdown while the lockdown card is still to come', () => {
    let games = 0;
    let opened = 0;
    for (const bot of ['balanced', 'sensible']) {
      for (let seed = 1; seed <= 6; seed++) {
        const r = { s: null, opened: false, settled: false, early: [] };
        const look = () => {
          const s = r.s;
          if (s.pendingDecision?.eventId === 'lockdown_start') r.opened = true;
          if (r.opened || (s.flags.lockdownWeek !== undefined && !cardWaiting(s, 'lockdown_start'))) r.settled = true;
          if (r.settled) return;
          if (s.lockdown) r.early.push(`week ${s.week}: lockdown set`);
          if (s.staff.some((p) => p.call)) r.early.push(`week ${s.week}: a call`);
          if (s.staff.some((p) => p.remote) && s.workPolicy === null) r.early.push(`week ${s.week}: remote`);
        };
        runBot(bot, seed, null, {
          setup: (s) => { r.s = s; },
          onEvents: look,
          onWeek: look,
          stopWhen: (s) => r.settled || (s.flags.lockdownWeek !== undefined && s.week > s.flags.lockdownWeek + 30),
        });
        if (r.s.flags.lockdownWeek === undefined) continue;
        games++;
        if (r.opened) opened++;
        expect(r.settled, `${bot} seed ${seed}: the card is still waiting`).toBe(true);
        expect(r.early, `${bot} seed ${seed}`).toEqual([]);
      }
    }
    expect(games).toBeGreaterThan(8);
    expect(opened).toBeGreaterThan(8);
  });
});
