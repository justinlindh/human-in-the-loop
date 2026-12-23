// What the player left on "things need you", kept per saved company: each key with the week it was left.
import { companyKey } from './saveKey.js';
import { comesBack, standing, IDLE_LEFT_WEEKS } from './needs.js';

const storeKey = (company) => `hitl.needs.left.${company}`;

export function createLeftNeeds() {
  let company = null;
  let state = null;
  let map = new Map();

  const load = (key) => { try { return new Map(Object.entries(JSON.parse(localStorage.getItem(storeKey(key)) ?? '{}'))); } catch { return new Map(); } };
  const save = () => {
    if (!company) return;
    try { localStorage.setItem(storeKey(company), JSON.stringify(Object.fromEntries(map))); } catch { /* private mode or blocked storage */ }
  };
  // A company not saved yet has no key, so what it left is held here until the first save gives it one.
  function sync(s) {
    const key = companyKey(s);
    if (s === state && key === company) return;
    const carried = s === state ? map : new Map();
    state = s;
    company = key;
    map = new Map([...(key ? load(key) : []), ...carried]);
    if (carried.size) save();
  }

  return {
    // The test needList takes. Forgets what has been solved since it was left.
    for(s) {
      sync(s);
      if (map.size) {
        const there = standing(s);
        let forgot = false;
        for (const [key, week] of map) {
          if ((comesBack(key) && !there.has(key)) || (key.startsWith('idle:') && s.week - week >= IDLE_LEFT_WEEKS) || week > s.week) { map.delete(key); forgot = true; }
        }
        if (forgot) save();
      }
      return (key) => map.has(key);
    },
    leave(s, keys) {
      sync(s);
      for (const k of keys) map.set(k, s.week);
      save();
    },
    // Changes whenever what is left changes.
    signature: () => [...map.keys()].join(),
  };
}
