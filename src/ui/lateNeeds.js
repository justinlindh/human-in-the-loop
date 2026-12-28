// With the paced weeks on, the office's weekly round fixes most of these by itself: a person or project shows
// for one only if it had the same trouble at the week's check before as well. Kept per game, in memory only, so
// a loaded save starts with no check behind it.
import { B } from './content.js';

export const LATE = /^(strain|idle|proj):/;
const games = new WeakMap();

// `now` are the late keys in trouble at this moment; the first call of a new week is that week's check.
// Returns the test a key has to pass to be shown.
export function weekChecks(s, now) {
  if (!B.pace?.enabled) return () => true;
  const there = new Set(now);
  let m = games.get(s);
  if (!m || s.week < m.week) games.set(s, m = { week: s.week, before: new Set(), at: there });
  else if (s.week > m.week) Object.assign(m, { week: s.week, before: m.at, at: there });
  // Solved is forgotten, so the same trouble coming back starts at its first week.
  for (const set of [m.before, m.at]) for (const key of set) if (!there.has(key)) set.delete(key);
  return (key) => !LATE.test(key) || (m.before.has(key) && m.at.has(key));
}
