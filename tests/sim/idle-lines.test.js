import { describe, it, expect, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { CHATTER } from '../../src/data/chatter.js';
import { STANDUP } from '../../src/data/standup.js';
import { game, tick, dispatch } from './helpers.js';

// Matches a line whatever its placeholders were filled with.
const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const IDLE = [...CHATTER.idle, ...STANDUP.idle].map((t) => new RegExp(`^${t.split(/\{\w+\}/).map(escape).join('.+')}$`));
const isIdle = (text) => !!text && IDLE.some((r) => r.test(text));

// Plays `weeks` with nobody given any work, and returns the weeks someone said an idle line, by person.
function play(s, weeks) {
  const said = {};
  for (let i = 0; i < weeks; i++) {
    while (s.pendingDecision) dispatch(s, { type: 'resolveDecision', choice: 0 });
    for (const e of tick(s)) {
      if (e.type === 'chat' && isIdle(e.text)) (said[e.fromId] ??= []).push(s.week);
      if (e.type === 'standup') for (const l of e.lines) if (isIdle(l.text)) (said[l.staffId] ??= []).push(s.week);
    }
  }
  return said;
}

function office(seed, policy) {
  const s = game(seed);
  s.cash = 1e7;
  s.policies[policy] = true;
  return s;
}

const seeds = Array.from({ length: 12 }, (_, i) => i + 1);
const limit = B.idleLineWeeks;

describe('people with nothing to do', () => {
  afterEach(() => { B.idleLineWeeks = limit; });

  it.each(['daily_standups', 'async_standups'])('talk about it for four weeks, then stop (%s)', (policy) => {
    let lines = 0;
    for (const seed of seeds) {
      const s = office(seed, policy);
      const start = s.week;
      for (const weeks of Object.values(play(s, 40))) {
        lines += weeks.length;
        expect(Math.max(...weeks) - start).toBeLessThanOrEqual(4);
      }
    }
    expect(lines).toBeGreaterThan(0);
  });

  it('start again the next time they have nothing to do', () => {
    let lines = 0;
    for (const seed of seeds) {
      const s = office(seed, 'daily_standups');
      play(s, 12);
      const [p] = s.staff;
      p.assignment = { type: 'maintenance', targetId: null };
      expect(play(s, 2)[p.id]).toBeUndefined();
      p.assignment = { type: 'idle', targetId: null };
      const again = s.week;
      for (const week of play(s, 12)[p.id] ?? []) { lines++; expect(week - again).toBeLessThanOrEqual(4); }
    }
    expect(lines).toBeGreaterThan(0);
  });

  it('change nothing else in the game by keeping quiet', () => {
    for (const policy of ['daily_standups', 'async_standups']) for (const seed of seeds.slice(0, 6)) {
      const end = (weeks) => {
        B.idleLineWeeks = weeks;
        const s = office(seed, policy);
        play(s, 40);
        return { rng: s.rng, cash: s.cash, staff: s.staff.map((p) => [p.name, p.meaning, p.stamina, p.mood]), brand: s.brand, asks: s.asks.length };
      };
      expect(end(limit)).toEqual(end(Infinity));
    }
  });
});
