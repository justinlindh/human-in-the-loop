import { describe, expect, it } from 'vitest';
import { createGame } from '../sim/state.js';
import { B } from '../sim/balance.js';
import { calendarDate } from '../sim/util.js';
import { endLine, endYear, startEndYear } from './storyEnd.js';

describe('when the story ends', () => {
  it('names the same year before and after a company is founded, whatever the seed and founders', () => {
    for (const startEra of Object.keys(B.eraStarts)) {
      for (let seed = 1; seed <= 24; seed++) {
        const founded = createGame({ seed, startEra, founders: ['sales', 'support'], clock: 'firstProduct' });
        expect(startEndYear(startEra, false, seed)).toBe(endYear(founded));
      }
    }
  });

  it('calls the final calendar year the last one, not zero years left', () => {
    const s = createGame({ seed: 7 });
    const end = endYear(s);
    while (calendarDate(s).year < end) s.week++;
    expect(endLine(s)).toBe(`The story ends in ${end}: this is the last year`);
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
