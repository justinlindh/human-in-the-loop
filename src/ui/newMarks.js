// The menu marks that an unlock or the ten-year news leaves, kept per company until the player opens
// the menu, so a reload doesn't lose them.
import { companyKey } from './saveKey.js';

const storeKey = (company) => `hitl.menu.new.${company}`;
const read = (company) => {
  try { const v = JSON.parse(localStorage.getItem(storeKey(company)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};

export function createNewMarks() {
  const ids = new Set();
  let company = null;
  function write() {
    if (!company) return;
    try {
      if (ids.size) localStorage.setItem(storeKey(company), JSON.stringify([...ids]));
      else localStorage.removeItem(storeKey(company));
    } catch { /* private mode or blocked storage */ }
  }
  return {
    add(id) { ids.add(id); write(); },
    opened(id) { if (ids.delete(id)) write(); },
    // Follows the company being played, and returns the marks it was left with.
    load(s) {
      ids.clear();
      company = companyKey(s);
      if (company) for (const id of read(company)) ids.add(id);
      return [...ids];
    },
    // A new company gets its save slot after it may already have marks.
    sync(s) {
      const c = companyKey(s);
      if (c && c !== company) { company = c; write(); }
    },
  };
}
