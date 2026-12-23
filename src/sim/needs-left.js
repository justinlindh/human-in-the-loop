import { B } from './balance.js';
import { registerAction } from './registry.js';

// The rows of the "things need you" list the player chose to leave. The sim only keeps them so they survive a
// save: ui owns the keys, counts the levels and decides when a row comes back. Entries stay in the order they were left.
registerAction('leaveNeed', ({ state }, { key, level }) => {
  if (typeof key !== 'string' || !key || key.length > B.needsLeft.keyLength) return { ok: false, reason: 'Bad key' };
  const at = level ?? 0;
  if (!Number.isFinite(at)) return { ok: false, reason: 'Bad level' };
  const left = state.needsLeft;
  delete left[key];
  const keys = Object.keys(left);
  if (keys.length >= B.needsLeft.max) delete left[keys.reduce((a, b) => (left[b].week < left[a].week ? b : a))];
  left[key] = { week: state.week, level: at };
  return { ok: true, noteOnly: true };
});

registerAction('returnNeed', ({ state }, { key }) => {
  delete state.needsLeft[key];
  return { ok: true, noteOnly: true };
});
