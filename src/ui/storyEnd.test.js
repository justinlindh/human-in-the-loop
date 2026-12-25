import { describe, expect, it } from 'vitest';
import { createGame } from '../sim/state.js';
import { B } from '../sim/balance.js';
import { endLine, endYear, startEndYear } from './storyEnd.js';

describe('when the story ends', () => {
  it('names the same year before and after a company is founded', () => {
    for (const startEra of Object.keys(B.eraStarts)) {
      expect(startEndYear(startEra)).toBe(endYear(createGame({ seed: 7, startEra })));
    }
  });

  it('gives a company taken over the ordinary year', () => {
    expect(startEndYear('plateau', true)).toBe(startEndYear('classic'));
  });

  it('counts down the calendar years, then says it is over', () => {
    const s = createGame({ seed: 7 });
    const end = endYear(s);
    expect(endLine(s)).toContain(`ends in ${end}: 20 years left`);
    s.week = B.anniversaryWeek - 1;
    expect(endLine(s)).toContain('1 year left');
    s.flags.anniversaryWeek = s.week;
    expect(endLine(s)).toBe(`The story ended in ${end}`);
  });
});
