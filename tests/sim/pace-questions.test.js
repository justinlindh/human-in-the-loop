import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { cardChance, hasStakes } from '../../src/sim/events.js';
import { sensibleValue } from '../../src/sim/value.js';
import { botAsks } from '../../src/sim/bots.js';
import { attentionSizes } from '../../src/sim/index.js';
import { game } from './helpers.js';

beforeEach(() => { B.pace.enabled = true; });
afterEach(() => { B.pace.enabled = false; });

const state = () => { const s = game(1); s.week = 60; s.cash = 5e6; return s; };
const ask = (...effects) => ({ id: 'x', kind: 'misc', choices: effects.map((e) => ({ label: 'x', effects: e })) });
// Brand worth `n` to a careful player.
const worth = (s, n) => ({ brand: n / sensibleValue(s, { brand: 1 }) });

describe('issue #3192: which questions reach the player', () => {
  it('every question whose answers are worth clearly different amounts, and none where they are not', () => {
    const s = state();
    const { stakes } = B.pace;
    expect(cardChance(s, ask(worth(s, stakes + 0.1), {}))).toBe(1);
    expect(cardChance(s, ask(worth(s, stakes - 0.1), {}))).toBe(0);
    // Two answers that are both good, and about equally so, are not a choice worth stopping for.
    const alike = ask(worth(s, 8), worth(s, 7));
    expect(hasStakes(s, alike)).toBe(true);
    expect(cardChance(s, alike)).toBe(0);
  });

  it('a decision only the founder should make, whatever it is worth', () => {
    const s = state();
    expect(cardChance(s, ask({ cash: -s.cash / 2 }, { cash: -s.cash / 2 }))).toBe(1);
  });

  it('leaves the chances alone with the switch off', () => {
    B.pace.enabled = false;
    const s = state();
    expect(cardChance(s, ask(worth(s, 8), {}))).toBeCloseTo(B.askRates.cardChance * B.askRates.stakesCardMult);
    expect(cardChance(s, ask({}, {}))).toBeCloseTo(B.askRates.cardChance);
  });
});

describe('issue #3192: the time between two questions', () => {
  it('is longer with the switch on, and nothing else about the clock changes', () => {
    const { gap, botGapWeeks } = B.pace.attention;
    expect(gap).toBeGreaterThan(B.attention.gap);
    expect(attentionSizes()).toEqual({ ...B.attention, gap, botGapWeeks });
    B.pace.enabled = false;
    expect(attentionSizes()).toEqual(B.attention);
  });

  it('is what the bots wait too', () => {
    const waits = (since) => {
      const s = state();
      s.flags.lastAskWeek = s.week - since;
      s.asks = [{ id: 'ask1', kind: 'decision', priority: 'normal', week: s.week, expiresWeek: s.week + 50, defaultChoice: 0, ref: { eventId: 'team_offsite', subjectId: null }, attackId: null, rush: false }];
      botAsks(s);
      return s.asks.length === 1;
    };
    const { botGapWeeks } = B.pace.attention;
    expect([waits(botGapWeeks - 1), waits(botGapWeeks)]).toEqual([true, false]);
    B.pace.enabled = false;
    expect([waits(B.attention.botGapWeeks - 1), waits(B.attention.botGapWeeks)]).toEqual([true, false]);
  });
});
