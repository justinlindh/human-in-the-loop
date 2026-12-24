// The menu marks that an unlock or a company moment leaves, with what each was about, kept per company until
// the player opens the menu, so a reload doesn't lose them.
import { companyKey } from './saveKey.js';

const NOTES_MAX = 4;
const storeKey = (company) => `hitl.menu.new.${company}`;
const read = (company) => {
  try {
    const v = JSON.parse(localStorage.getItem(storeKey(company)) ?? '[]');
    // An entry is an id, or [id, notes].
    return Array.isArray(v) ? v.map((e) => (Array.isArray(e) ? e : [e, []])) : [];
  } catch { return []; }
};

// The marks that opening `id` takes off: every one under the same menu key, where `keyOf` names a panel's key.
export const openedMarks = (fresh, id, keyOf = (m) => m) =>
  (id ? [...fresh].filter((m) => keyOf(m) === keyOf(id)) : []);

export function createNewMarks() {
  const marks = new Map(); // menu id -> what was new there
  let company = null;
  function write() {
    if (!company) return;
    try {
      if (marks.size) localStorage.setItem(storeKey(company), JSON.stringify([...marks]));
      else localStorage.removeItem(storeKey(company));
    } catch { /* private mode or blocked storage */ }
  }
  return {
    add(id, note) {
      const notes = marks.get(id) ?? [];
      marks.set(id, note && !notes.includes(note) ? [...notes, note].slice(-NOTES_MAX) : notes);
      write();
    },
    // Takes the mark off, and returns what it was about.
    opened(id) {
      const notes = marks.get(id) ?? [];
      if (marks.delete(id)) write();
      return notes;
    },
    // Follows the company being played, and returns the marks it was left with.
    load(s) {
      marks.clear();
      company = companyKey(s);
      if (company) for (const [id, notes] of read(company)) marks.set(id, notes);
      return [...marks.keys()];
    },
    // A new company gets its save slot after it may already have marks.
    sync(s) {
      const c = companyKey(s);
      if (c && c !== company) { company = c; write(); }
    },
  };
}
