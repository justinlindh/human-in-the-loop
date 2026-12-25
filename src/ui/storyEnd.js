// The calendar year the story ends in, read off the game's own calendar: early chapters and late starts move it.
import { createGame } from '../sim/state.js';
import { calendarDate, earlyWeeks } from '../sim/util.js';
import { B } from '../sim/balance.js';

export const endYear = (s) => calendarDate(s, B.anniversaryWeek + earlyWeeks(s)).year;

// The seed the start screens found the company with: the typed one, or the one drawn for this draft.
export const draftSeed = (draft) => {
  const typed = draft.seed.trim();
  return /^\d+$/.test(typed) ? Number(typed) : draft.autoSeed;
};

// Before there is a company to ask. A later start's first week depends on the seed, so it is the player's
// own that counts. A company taken over keeps the ordinary run's calendar.
const starts = new Map();
export function startEndYear(startEra, takeover = false, seed = 1) {
  const era = takeover ? 'classic' : startEra;
  const key = `${era}:${seed}`;
  if (!starts.has(key)) starts.set(key, endYear(createGame({ seed, startEra: era })));
  return starts.get(key);
}

export const reachedEnd = (s) => s.flags?.anniversaryWeek !== undefined;

export function yearsLeft(s) {
  const left = endYear(s) - calendarDate(s).year;
  // A run can end partway through a year, so its whole last year is still to play.
  if (left <= 0) return 'this is the last year';
  return left === 1 ? '1 year left' : `${left} years left`;
}

export function endLine(s) {
  return reachedEnd(s) ? `The story ended in ${endYear(s)}` : `The story ends in ${endYear(s)}: ${yearsLeft(s)}`;
}
