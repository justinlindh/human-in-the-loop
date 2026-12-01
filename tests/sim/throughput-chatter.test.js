import { describe, it, expect } from 'vitest';
import { CHATTER } from '../../src/data/chatter.js';
import { createGame } from '../../src/sim/state.js';
import { eraAllowsText, eraLines } from '../../src/sim/eras.js';

const throughput = (key) => CHATTER[key].filter((l) => l.includes('Throughput'));

describe('issue #170: staff play Throughput on their monitors', () => {
  it('the coasting and idle pools each carry three Throughput lines', () => {
    expect(throughput('coasting')).toHaveLength(3);
    expect(throughput('idle')).toHaveLength(3);
  });

  it('every Throughput line fits every start, from a brand new company on', () => {
    const lines = [...throughput('coasting'), ...throughput('idle')];
    for (const startEra of ['preinternet', 'dotcom', 'classic', 'agents']) {
      const s = createGame({ seed: 3, startEra });
      for (const l of lines) {
        expect(eraAllowsText(s, l), `${l} in ${startEra}`).toBe(true);
        expect(eraLines(s, [l])[0], `${l} in ${startEra}`).toContain('Throughput');
      }
    }
  });

  it('the lines say company, never startup, and stay under 60 characters', () => {
    for (const l of [...throughput('coasting'), ...throughput('idle')]) {
      expect(l.length, l).toBeLessThan(60);
      expect(/startup/i.test(l), l).toBe(false);
    }
  });
});
