// What the player left on "things need you". The save keeps it (state.needsLeft); this decides when a left row
// is owed to them again. A key that comes back is returned once its problem is over.
import { comesBack, standing, IDLE_LEFT_WEEKS } from './needs.js';

// act dispatches to the game in progress; live() is that game, the only one anything is written to.
export function createLeftNeeds({ act, live }) {
  return {
    // The test needList takes: whether this problem, at this level, is still left.
    for(s) {
      const kept = s.needsLeft ?? {};
      const over = new Set();
      if (Object.keys(kept).length) {
        const there = standing(s);
        for (const [key, { week }] of Object.entries(kept)) {
          if ((comesBack(key) && !there.has(key)) || (key.startsWith('idle:') && s.week - week >= IDLE_LEFT_WEEKS)) over.add(key);
        }
        if (s === live()) for (const key of over) act({ type: 'returnNeed', key });
      }
      return (key, level = 0) => !over.has(key) && !!kept[key] && kept[key].level >= level;
    },
    leave(keys, level = 0) {
      for (const key of keys) act({ type: 'leaveNeed', key, level });
    },
    // Changes whenever what is left changes.
    signature: (s) => Object.keys(s.needsLeft ?? {}).join(),
  };
}
