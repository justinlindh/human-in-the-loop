// The next office, promoted once: when a move becomes possible and stays possible for
// STABLE_WEEKS game weeks, a "Needs you" row names it with its price and the Office button gets a
// New pip. Both clear for good for that office once the player opens Office while the move is
// possible, or taps Later. They never open anything or pause the game. Whether a move is possible
// is the Office panel's own test: the sim's officeGateReason passes and the cash covers it.
import { officeGateReason, officeStage } from '../sim/products.js';
import { fmtMoney } from './dom.js';
import { leftAfter } from './officeLeft.js';
import { companyKey } from './saveKey.js';

const STABLE_WEEKS = 2;
const seenKey = (company) => `hitl.office.promoted.${company}`;

export function moveAvailable(s) {
  const next = s ? officeStage(s, s.officeStage + 1) : null;
  return next && !officeGateReason(s, next) && s.cash >= next.upgradeCost ? next : null;
}

export function createOfficePrompt() {
  let since = null;     // the game week the current move first became possible
  let sinceStage = null;
  const seenMem = new Set();

  const read = (company) => { try { const v = JSON.parse(localStorage.getItem(seenKey(company)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  function isSeen(s) {
    if (seenMem.has(s.officeStage)) return true;
    const company = companyKey(s);
    return !!company && read(company).includes(s.officeStage);
  }
  function markSeen(s) {
    seenMem.add(s.officeStage);
    const company = companyKey(s);
    if (!company) return;
    const list = read(company);
    if (!list.includes(s.officeStage)) list.push(s.officeStage);
    try { localStorage.setItem(seenKey(company), JSON.stringify(list)); } catch { /* private mode or blocked storage */ }
  }

  // The move to promote now, or null.
  function current(s) {
    const next = moveAvailable(s);
    if (sinceStage !== s.officeStage) { since = null; sinceStage = s.officeStage; }
    // The wait starts over whenever the move stops being possible.
    if (!next) { since = null; return null; }
    if (since === null) since = s.week;
    if (s.week - since < STABLE_WEEKS || isSeen(s)) return null;
    return next;
  }

  return {
    current,
    // The Needs you row, for the HUD.
    rows(s) {
      const next = current(s);
      if (!next) return [];
      const low = leftAfter(s, { ...s, officeStage: s.officeStage + 1 }, next.upgradeCost);
      const gets = low ? `leaves ${low.weeks} in the bank` : 'has room for more people';
      return [{
        key: `office-move-${s.officeStage}`, icon: 'office', text: `You can move to the ${next.name}`,
        note: `It costs ${fmtMoney(next.upgradeCost)} and ${gets}. There's no hurry.`, verb: 'See the office',
        go: ['office'], later: { label: 'Later', run: () => markSeen(s) },
      }];
    },
    // The player opened Office: a possible move counts as seen.
    opened(s) { if (moveAvailable(s)) markSeen(s); },
    reset() { since = null; sinceStage = null; seenMem.clear(); },
  };
}
