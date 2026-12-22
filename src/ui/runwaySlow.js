// The first time a game shows the "weeks of cash left" line, a fast clock drops to normal speed, once, and a
// toast says why. Whether it has happened is remembered per save, so reloading does not repeat it.
import { needsSignals } from '../sim/needs.js';
import { companyKey } from './saveKey.js';

const seenKey = (company) => `hitl.runway.slowed.${company}`;

export function createRunwaySlow() {
  let done = false;
  let stored = false;
  let checked = null; // the week and cash last looked at, so the sim is only asked when they change
  let loadedFor = null;

  const has = (key) => { try { return localStorage.getItem(seenKey(key)) === '1'; } catch { return false; } };
  const save = (key) => { try { localStorage.setItem(seenKey(key), '1'); stored = true; } catch { /* private mode or blocked storage */ } };

  return {
    // Called while the clock runs. Returns the weeks of cash left when the speed should drop now, else null.
    check(s, speed) {
      const key = companyKey(s);
      if (key && key !== loadedFor) {
        loadedFor = key;
        if (has(key)) { done = true; stored = true; }
      }
      if (done) {
        if (key && !stored) save(key);
        return null;
      }
      const sig = `${s.week}|${s.cash}`;
      if (sig === checked) return null;
      checked = sig;
      // The same condition as the Needs you runway line.
      if (s.cash < 0) return null;
      const { lowRunway, runwayWeeks } = needsSignals(s);
      if (!lowRunway) return null;
      done = true;
      if (key) save(key);
      return speed > 1 ? { weeks: runwayWeeks } : null;
    },
    reset() { done = false; stored = false; checked = null; loadedFor = null; },
  };
}

export function runwaySlowText(weeks) {
  const left = weeks ? `${weeks} ${weeks === 1 ? 'week' : 'weeks'}` : 'under a week';
  return `Slowed to 1x: ${left} of cash left`;
}
