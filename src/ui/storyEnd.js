// The calendar year the story ends in, read off the game's own calendar: early chapters and late starts move it.
import { createGame } from '../sim/state.js';
import { calendarDate, earlyWeeks } from '../sim/util.js';
import { B } from '../sim/balance.js';

export const endYear = (s) => calendarDate(s, B.anniversaryWeek + earlyWeeks(s)).year;

// Before there is a company to ask. A company taken over keeps the ordinary run's calendar.
const starts = new Map();
export function startEndYear(startEra, takeover = false) {
  const era = takeover ? 'classic' : startEra;
  if (!starts.has(era)) starts.set(era, endYear(createGame({ startEra: era })));
  return starts.get(era);
}

export const reachedEnd = (s) => s.flags?.anniversaryWeek !== undefined;

export function yearsLeft(s) {
  const left = Math.max(0, endYear(s) - calendarDate(s).year);
  return left === 1 ? '1 year left' : `${left} years left`;
}

export function endLine(s) {
  return reachedEnd(s) ? `The story ended in ${endYear(s)}` : `The story ends in ${endYear(s)}: ${yearsLeft(s)}`;
}
